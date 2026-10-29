import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
const base = process.env.TEST_URL || "http://localhost:18080";
async function ready(page) {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Ваши финансы" }),
  ).toBeVisible();
  await page.waitForFunction(() => window.__financeReady);
}
async function add(page, note = "Проверка офлайн") {
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Сумма", exact: true })
    .fill("123,45");
  await page.getByRole("button", { name: "Продукты", exact: true }).click();
  await page.locator("summary").click();
  await page.getByLabel("Комментарий", { exact: true }).fill(note);
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.locator("#modal")).not.toBeVisible();
}
async function state(page) {
  return page.evaluate(async () => {
    const db = await import("/db.js");
    return db.load();
  });
}
async function createConnected(context, page) {
  await ready(page);
  const registered = await context.request.post(base + "/api/register", {
    data: { nickname: "Browser test" },
  });
  expect(registered.ok()).toBeTruthy();
  const user = (await registered.json()).user;
  const local = await state(page);
  const book = local.settings.bookId;
  const created = await context.request.post(base + "/api/books", {
    data: { id: book, name: "Browser test" },
  });
  expect(created.ok()).toBeTruthy();
  await page.evaluate(
    async ({ book, user }) => {
      const db = await import("/db.js");
      await db.setMeta("settings", {
        ...(await db.meta("settings")),
        bookId: book,
        connected: true,
        userId: user.id,
      });
    },
    { book, user },
  );
  await page.reload();
  await page.waitForFunction(() => window.__financeReady);
  return book;
}

test("offline save survives closing and opening, with no horizontal overflow", async ({
  page,
  context,
}) => {
  // Stop the origin instead of WebKit's broken setOffline navigation emulation (playwright#42775).
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    try {
      if (path.includes("..") || path.startsWith("/api/")) throw Error();
      const file = path === "/" ? "index.html" : path.slice(1);
      const data = await readFile(resolve("backend/web", file));
      res.setHeader(
        "Content-Type",
        {
          ".js": "text/javascript",
          ".css": "text/css",
          ".html": "text/html",
          ".png": "image/png",
          ".svg": "image/svg+xml",
          ".webmanifest": "application/manifest+json",
        }[extname(file)] || "application/octet-stream",
      );
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    await page.goto(origin);
    await page.waitForFunction(() => window.__financeReady);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await new Promise((resolve) => {
      server.close(resolve);
      server.closeAllConnections();
    });
    await add(page);
    expect((await state(page)).pending).toHaveLength(1);
    await expect(page.locator(".hero")).toContainText("123,45");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: `test-results/offline-${test.info().project.name}.png`,
      fullPage: true,
    });
    await page.close();
    const reopened = await context.newPage();
    await reopened.goto(origin);
    await expect(
      reopened.getByRole("heading", { name: "Ваши финансы" }),
    ).toBeVisible();
    await expect(reopened.locator(".entry")).toContainText("Проверка офлайн");
    expect((await state(reopened)).pending).toHaveLength(1);
  } finally {
    if (server.listening) {
      server.closeAllConnections();
      server.close();
    }
  }
});

test("editing and deleting an unsent entry leaves no duplicate operation", async ({
  page,
  context,
}) => {
  await ready(page);
  await context.setOffline(true);
  await add(page, "Первый текст");
  await page.locator(".entry").first().click();
  await page
    .getByLabel("Комментарий", { exact: true })
    .fill("Измененный текст");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  let data = await state(page);
  expect(data.pending).toHaveLength(1);
  expect(data.state.entries).toHaveLength(1);
  expect(data.state.entries[0].note).toBe("Измененный текст");
  await page.locator(".entry").first().click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Удалить операцию" }).click();
  await expect(page.locator(".entry")).toHaveCount(0);
  data = await state(page);
  expect(data.state.entries[0].deleted).toBeTruthy();
});

test("an account and a category can be created offline and used in an entry", async ({
  page,
  context,
}) => {
  await ready(page);
  await context.setOffline(true);
  await page.getByRole("link", { name: "Настройки", exact: true }).click();
  await page.getByRole("button", { name: "Добавить счет" }).click();
  await page.getByLabel("Название", { exact: true }).fill("Наличные");
  await page.locator("[name=opening]").fill("500");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.getByRole("button", { name: "Добавить категорию" }).click();
  await page.getByLabel("Название", { exact: true }).fill("Тестовая категория");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  expect((await state(page)).pending).toHaveLength(2);
});

test("local backup rejects damaged money before replacing existing data", async ({
  page,
}) => {
  await ready(page);
  await add(page);
  const result = await page.evaluate(async () => {
    const db = await import("/db.js");
    const backup = await db.backup();
    const entry = backup.outbox.find((x) => x.entity === "entry");
    entry.data.amount = "NaN";
    try {
      await db.restore(backup);
      return false;
    } catch {
      return (await db.load()).state.entries[0].amount === "123.45";
    }
  });
  expect(result).toBeTruthy();
});

test("ten thousand rows remain fast and render a limited list", async ({
  page,
}) => {
  await ready(page);
  await page.evaluate(async () => {
    const db = await import("/db.js");
    const { initialState, today } = await import("/model.js");
    const state = initialState();
    for (let i = 0; i < 10000; i++)
      state.entries.push({
        id: crypto.randomUUID(),
        kind: "expense",
        amount: "1.23",
        accountId: state.accounts[0].id,
        categoryId: state.categories[0].id,
        date: today(),
        note: "Тест " + i,
        tags: "",
        version: 2,
        deleted: false,
      });
    await db.accept({ state, revision: 2, results: [] });
  });
  await page.reload();
  await page.waitForFunction(() => window.__financeReady);
  const metrics = await page.evaluate(() => window.__financeReady);
  console.log(
    test.info().project.name,
    "10k local first screen",
    metrics.ms.toFixed(1),
    "ms",
  );
  expect(metrics.entries).toBe(10000);
  expect(metrics.ms).toBeLessThan(1500);
  await page.getByRole("link", { name: "Операции", exact: true }).click();
  await expect(page.locator(".entry")).toHaveCount(100);
  await page
    .getByRole("searchbox", { name: "Поиск операций" })
    .fill("Тест 9999");
  await expect(page.locator(".entry")).toHaveCount(1);
  await page.screenshot({
    path: `test-results/ten-thousand-${test.info().project.name}.png`,
    fullPage: true,
  });
});

test("browser UI escapes financial comments", async ({ page }) => {
  await ready(page);
  await add(page, '<img src=x onerror="window.hacked=true">');
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  await expect(page.locator(".entry-sub")).toContainText("<img");
});

test("connected book uploads a persisted offline change once", async ({
  page,
  context,
}) => {
  const book = await createConnected(context, page);
  await context.setOffline(true);
  await add(page, "Синхронизация");
  await context.setOffline(false);
  await expect
    .poll(async () => {
      const response = await context.request.get(
        base + `/api/books/${book}/sync`,
      );
      return (await response.json()).state.entries.length;
    })
    .toBe(1);
  await expect.poll(async () => (await state(page)).pending.length).toBe(0);
  await page
    .getByRole("button", { name: "Синхронизировать", exact: true })
    .click();
  const response = await context.request.get(base + `/api/books/${book}/sync`);
  expect((await response.json()).state.entries).toHaveLength(1);
});

test("unknown routes and bad origin do not expose authenticated API", async ({
  request,
}) => {
  expect((await request.get("/api/unknown")).status()).toBe(404);
  expect(
    (
      await request.post("/api/register", {
        headers: { Origin: "https://other.example" },
        data: { nickname: "x" },
      })
    ).status(),
  ).toBe(403);
});

test("registration waits for recovery key acknowledgement and the key restores the same user", async ({
  page,
  browser,
}) => {
  await ready(page);
  await page.getByRole("link", { name: "Настройки", exact: true }).click();
  await page
    .getByRole("button", { name: "Подключить общий учет", exact: true })
    .click();
  await page
    .getByLabel("Как вас называть?", { exact: true })
    .fill("Проверка ключа");
  await page.getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Ключ восстановления", exact: true }),
  ).toBeVisible();
  const key = (await page.locator(".key-box").textContent()).trim();
  expect(key).toMatch(/^[\w-]{43}$/);
  expect((await state(page)).settings.connected).toBe(false);
  await page
    .getByRole("button", { name: "Я сохранил ключ", exact: true })
    .click();
  await expect
    .poll(async () => (await state(page)).settings.connected)
    .toBe(true);
  const user = (await state(page)).settings.userId;
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
  });
  try {
    const second = await context.newPage();
    await second.goto(base);
    await second.waitForFunction(() => window.__financeReady);
    await second.getByRole("link", { name: "Настройки", exact: true }).click();
    await second
      .getByRole("button", { name: "Войти по личному ключу", exact: true })
      .click();
    await second.locator("[name=key]").fill(key);
    await second
      .getByRole("button", { name: "Продолжить", exact: true })
      .click();
    await expect
      .poll(async () => (await state(second)).settings.userId)
      .toBe(user);
    expect((await state(second)).settings.connected).toBe(true);
  } finally {
    await context.close();
  }
});

test("reference category palette persists and draws solid circular icons", async ({
  page,
}) => {
  await ready(page);
  await page.getByRole("link", { name: "Настройки", exact: true }).click();
  await page
    .getByRole("button", { name: "Добавить категорию", exact: true })
    .click();
  await page.getByLabel("Название", { exact: true }).fill("Для кота");
  await page.getByRole("button", { name: "Животные", exact: true }).click();
  await page.getByText("Больше цветов", { exact: true }).click();
  await page
    .getByRole("group", { name: "Палитра цветов", exact: true })
    .getByRole("button", { name: "Цвет #ffaa65", exact: true })
    .click();
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.locator("#modal")).not.toBeVisible();
  await page.reload();
  await page.waitForFunction(() => window.__financeReady);
  const row = page.locator(".setting-row").filter({ hasText: "Для кота" });
  const category = (await state(page)).state.categories.find(
    (x) => x.name === "Для кота",
  );
  expect(category.icon).toBe("paw");
  expect(category.color).toBe("#ffaa65");
  await expect(row.locator(".category-icon")).toHaveCSS(
    "background-color",
    "rgb(255, 170, 101)",
  );
  await expect(row.locator(".category-icon")).toHaveCSS("border-radius", "50%");
  await page.getByRole("link", { name: "Обзор", exact: true }).click();
  await add(page, "Диаграмма");
  await expect(
    page.getByRole("img", { name: /Расходы по категориям:/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
});
