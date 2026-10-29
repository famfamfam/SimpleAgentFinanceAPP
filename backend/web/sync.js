import * as db from "./db.js";
let running = false;
export async function api(path, body, method) {
  const response = await fetch(path, {
    method: method || (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(path.includes("assistant") ? 85000 : 20000),
  });
  if (!response.ok) {
    let message = "Сервер временно недоступен";
    try {
      message = (await response.json()).error || message;
    } catch {}
    const error = Error(message);
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return response.json();
}
export async function sync() {
  if (running || !navigator.onLine) return;
  running = true;
  try {
    const settings = await db.meta("settings");
    if (!settings.connected || settings.revoked) return;
    const operation = async () => {
      for (let batch = 0; batch < 100; batch++) {
        if ((await db.meta("settings")).bookId !== settings.bookId) break;
        const commands = await db.prepareBatch(settings.bookId);
        const snapshot = await api(
          `/api/books/${settings.bookId}/sync`,
          commands.length ? { commands } : undefined,
        );
        await db.accept(snapshot, settings.bookId);
        if (!commands.length) break;
      }
      window.dispatchEvent(new Event("finance-updated"));
    };
    if (navigator.locks)
      await navigator.locks.request(
        "finance-sync",
        { ifAvailable: true },
        (lock) => (lock ? operation() : undefined),
      );
    else await operation();
  } catch (error) {
    if (error.status === 403) {
      const settings = await db.meta("settings");
      await db.setMeta("settings", { ...settings, revoked: true });
    }
    window.dispatchEvent(new CustomEvent("finance-error", { detail: error }));
    throw error;
  } finally {
    running = false;
  }
}
