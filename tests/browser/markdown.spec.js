import { test, expect } from "@playwright/test";
import { connectedChat, send } from "./helpers/chat.js";

test.use({ serviceWorkers: "block" });

test("assistant Markdown is formatted safely without changing user messages", async ({ page }) => {
  const reply = "# Итог\n\n**Расходы**\n\n- Кофе\n- Обед\n\n| Категория | Сумма |\n| --- | --- |\n| Кафе | 500 |\n\n[Ссылка](https://example.com) [опасно](javascript:alert(1))\n\n```js\nconst x = 1;\n```\n\n<img src=x onerror=alert(1)>\n\n![картинка](https://example.com/image.png)";
  const { inputs } = await connectedChat(page, async () => ({ text: reply, action: "answer", entries: [] }));
  await send(page, inputs, "**Мой текст**");
  const answer = page.locator(".assistant-result");
  await expect(answer.locator("h1")).toHaveText("Итог");
  await expect(answer.locator("strong")).toHaveText("Расходы");
  await expect(answer.locator("li")).toHaveText(["Кофе", "Обед"]);
  await expect(answer.locator("table td")).toHaveText(["Кафе", "500"]);
  await expect(answer.locator("pre code")).toHaveText("const x = 1;\n");
  await expect(answer.getByRole("link", { name: "Ссылка" })).toHaveAttribute("href", "https://example.com");
  await expect(answer.locator('a[href^="javascript:"]')).toHaveCount(0);
  await expect(answer.locator("img")).toHaveCount(0);
  await expect(answer).toContainText("картинка");
  await expect(page.locator(".chat-user .message-body > p")).toHaveText("**Мой текст**");
  await page.reload();
  await page.getByRole("link", { name: "Помощник", exact: true }).click();
  await expect(page.locator(".assistant-result h1")).toHaveText("Итог");
});
