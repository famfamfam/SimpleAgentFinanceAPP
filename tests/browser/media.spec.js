import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
test.use({ serviceWorkers: "block" });

test("sending waits for image processing and then queues the attachment", async ({ page }) => {
  await page.goto("/#assistant");
  await page.waitForFunction(() => window.__financeReady);
  await page.evaluate(() => {
    const decode = window.createImageBitmap;
    window.createImageBitmap = async file => {
      await new Promise(resolve => window.finishImage = resolve);
      return decode(file);
    };
  });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Приложить фото чека", exact: true }).click();
  await (await chooser).setFiles({ name: "test-receipt.png", mimeType: "image/png", buffer: await readFile("backend/web/icon-192.png") });
  await page.locator("#ai-text").fill("Разобрать чек");
  await page.getByRole("button", { name: /Отправить/ }).click();
  await expect(page.locator("#toast")).toContainText("Дождитесь обработки");
  expect(await page.evaluate(async () => (await (await import("/db.js")).meta("ai-queue")) || [])).toEqual([]);
  await page.evaluate(() => window.finishImage());
  await expect(page.locator("#ai-attachment")).toContainText("Фото чека");
  await page.getByRole("button", { name: /Отправить/ }).click();
  await expect.poll(() => page.evaluate(async () => ((await (await import("/db.js")).meta("ai-queue")) || []).length)).toBe(1);
  expect(await page.evaluate(async () => (await (await import("/db.js")).meta("ai-queue"))[0].input.image)).toMatch(/^data:image\/jpeg;base64,/);
});

test("leaving the assistant stops recording and releases microphone tracks", async ({ page }) => {
  await page.goto("/#assistant");
  await page.waitForFunction(() => window.__financeReady);
  await page.evaluate(() => {
    if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: {}, configurable: true });
    navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop: () => window.trackReleased = true }] });
    window.MediaRecorder = class {
      state = "inactive";
      constructor() { window.testRecorder = this; }
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.onstop(); }
    };
  });
  await page.getByRole("button", { name: "Записать голос", exact: true }).click();
  await expect(page.locator("#ai-attachment")).toContainText("Идет запись");
  await page.getByRole("button", { name: /Отправить/ }).click();
  await expect(page.locator("#toast")).toContainText("Сначала остановите");
  await page.getByRole("link", { name: "Обзор", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.trackReleased)).toBe(true);
  expect(await page.evaluate(() => window.testRecorder.state)).toBe("inactive");
});

test("a recorder start failure releases the microphone", async ({ page }) => {
  await page.goto("/#assistant");
  await page.waitForFunction(() => window.__financeReady);
  await page.evaluate(() => {
    if (!navigator.mediaDevices) Object.defineProperty(navigator, "mediaDevices", { value: {}, configurable: true });
    navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop: () => window.trackReleased = true }] });
    window.MediaRecorder = class { start() { throw new DOMException("Codec unavailable", "NotSupportedError"); } };
  });
  await page.getByRole("button", { name: "Записать голос", exact: true }).click();
  await expect(page.locator("#toast")).toContainText("Не удалось начать запись");
  expect(await page.evaluate(() => window.trackReleased)).toBe(true);
  await page.locator("#ai-text").fill("Кофе 250");
  await page.getByRole("button", { name: /Отправить/ }).click();
  await expect.poll(() => page.evaluate(async () => ((await (await import("/db.js")).meta("ai-queue")) || []).length)).toBe(1);
});
