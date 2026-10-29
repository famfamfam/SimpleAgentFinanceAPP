import { test, expect } from "@playwright/test";
import { initialState } from "../../backend/web/model.js";
test.use({ serviceWorkers: "block" });

test("AI queue changes are atomic across enqueue, completion and cancellation", async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => window.__financeReady);
  const result = await page.evaluate(async () => {
    const db = await import("/db.js"), settings = await db.meta("settings");
    const items = [0, 1, 2, 3].map(i => ({ bookId: settings.bookId, input: { id: crypto.randomUUID(), text: "request " + i } }));
    await Promise.all(items.slice(0, 3).map(item => db.enqueueAI(item)));
    await Promise.all([db.completeAI(items[0], { text: "ready", entries: [] }), db.enqueueAI(items[3])]);
    await db.editAI(items[1].input.id, settings.bookId, null);
    await db.completeAI(items[1], { text: "too late", entries: [] });
    await Promise.all([db.markAISaved(items[0].input.id, settings.bookId), db.completeAI(items[2], { text: "second", entries: [] })]);
    let rejected = false;
    try { await db.enqueueAI({ ...items[0], bookId: crypto.randomUUID() }); } catch { rejected = true; }
    return { queue: (await db.meta("ai-queue")).map(x => x.input.text).sort(), results: (await db.meta("ai-results")).map(x => [x.result.text, x.saved]), rejected };
  });
  expect(result).toEqual({ queue: ["request 3"], results: [["ready", true], ["second", false]], rejected: true });
});

test("AI retries stop after three failures and the user can retry or cancel", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/assistant")) {
      calls++;
      await route.fulfill({ status: calls <= 3 ? 502 : 200, json: calls <= 3 ? { error: "Провайдер временно недоступен" } : { text: "Готово", entries: [] } });
    } else if (path.endsWith("/sync")) await route.fulfill({ json: { revision: 1, state: initialState(), results: [] } });
    else if (path === "/api/me") await route.fulfill({ json: { user: { id: "test-user", nickname: "Тест" }, books: [], aiAvailable: true } });
    else await route.fulfill({ json: [] });
  });
  await page.goto("/");
  await page.waitForFunction(() => window.__financeReady);
  await page.evaluate(async () => {
    const db = await import("/db.js"), settings = await db.meta("settings");
    await db.setMeta("settings", { ...settings, connected: true, userId: "test-user" });
  });
  await page.reload();
  await page.getByRole("link", { name: "Помощник", exact: true }).click();
  await page.locator("#ai-text").fill("Кофе 250");
  await page.getByRole("button", { name: /Отправить/ }).click();
  for (let attempt = 1; attempt <= 3; attempt++) {
    await expect.poll(() => page.evaluate(async () => ((await (await import("/db.js")).meta("ai-queue")) || [])[0]?.attempts)).toBe(attempt);
    if (attempt < 3) {
      await page.evaluate(async () => {
        const db = await import("/db.js"), item = (await db.meta("ai-queue"))[0];
        await db.editAI(item.input.id, item.bookId, { retryAt: 0 });
        window.dispatchEvent(new Event("online"));
      });
    }
  }
  expect(calls).toBe(3);
  expect(await page.evaluate(async () => (await (await import("/db.js")).meta("ai-queue"))[0].paused)).toBe(true);
  await page.reload();
  await expect(page.getByRole("button", { name: "Повторить", exact: true })).toBeVisible();
  expect(calls).toBe(3);
  await page.getByRole("button", { name: "Повторить", exact: true }).click();
  await expect(page.locator(".assistant-result")).toContainText("Готово");
  expect(calls).toBe(4);
  expect(await page.evaluate(async () => (await (await import("/db.js")).meta("ai-queue")).length)).toBe(0);
});
