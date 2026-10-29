import { initialState, cents } from "./model.js";
const name =
  location.pathname === "/benchmark.html"
    ? "finance-benchmark-v1"
    : "finance-v1";
let connection;
export function openDB() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const r = indexedDB.open(name, 2);
    r.onupgradeneeded = (event) => {
      for (const store of ["meta", "base", "outbox"])
        if (!r.result.objectStoreNames.contains(store))
          r.result.createObjectStore(store, { keyPath: "id" });
      if (event.oldVersion === 1) {
        const store = r.transaction.objectStore("base"),
          rows = store.getAll();
        rows.onsuccess = () => {
          store.clear();
          store.put({ id: "snapshot", data: stateFromRows(rows.result) });
        };
      }
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => r.result.close();
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
    r.onblocked = () =>
      reject(Error("Закройте другие вкладки приложения и повторите"));
  });
  return connection;
}
const request = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
async function transaction(stores, fn, durability = "strict") {
  const db = await openDB();
  const tx = db.transaction(stores, "readwrite", { durability });
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error || Error("Не удалось сохранить данные"));
    tx.onerror = () => {};
  });
  try {
    const out = await fn(tx);
    await done;
    return out;
  } catch (e) {
    try {
      tx.abort();
    } catch {}
    await done.catch(() => {});
    throw e;
  }
}
export async function meta(id) {
  const db = await openDB();
  return (await request(db.transaction("meta").objectStore("meta").get(id)))
    ?.value;
}
export async function setMeta(id, value) {
  return transaction(["meta"], (tx) =>
    tx.objectStore("meta").put({ id, value }),
  );
}
const recordId = (entity, id) => `${entity}:${id}`;
const keyFor = (entity) =>
  ({ entry: "entries", account: "accounts", category: "categories" })[entity];
function stateFromRows(rows) {
  const snapshot = rows.find((x) => x.id === "snapshot");
  if (snapshot) return snapshot.data;
  const state = { accounts: [], categories: [], entries: [] };
  for (const row of rows) state[keyFor(row.entity)].push(row.data);
  return state;
}
function expandBase(rows) {
  const snapshot = rows.find((x) => x.id === "snapshot");
  if (!snapshot) return rows;
  const out = [];
  for (const entity of ["account", "category", "entry"])
    for (const data of snapshot.data[keyFor(entity)])
      out.push({ id: recordId(entity, data.id), entity, data });
  return out;
}
export async function initialize() {
  await openDB();
  if (await meta("settings")) return;
  const settings = {
    bookId: crypto.randomUUID(),
    bookName: "Личный учет",
    connected: false,
    nickname: "Я",
    revision: 0,
  };
  await transaction(["meta", "base"], (tx) => {
    tx.objectStore("meta").put({ id: "settings", value: settings });
    tx.objectStore("base").put({ id: "snapshot", data: initialState() });
  });
}
export async function load() {
  const db = await openDB();
  const tx = db.transaction(["base", "outbox", "meta"]);
  const [base, pending, settings] = await Promise.all([
    request(tx.objectStore("base").getAll()),
    request(tx.objectStore("outbox").getAll()),
    request(tx.objectStore("meta").get("settings")),
  ]);
  pending.sort((a, b) => a.order - b.order);
  return { state: viewState(base, pending), pending, settings: settings.value };
}
function viewState(base, pending) {
  const map = new Map(expandBase(base).map((x) => [x.id, x]));
  for (const c of pending)
    map.set(recordId(c.entity, c.data.id), {
      id: recordId(c.entity, c.data.id),
      entity: c.entity,
      data: {
        ...c.data,
        _pending: true,
        _issue: c.status === "pending" ? "" : c.error || "Конфликт версий",
      },
    });
  const state = { accounts: [], categories: [], entries: [] };
  for (const v of map.values()) state[keyFor(v.entity)].push(v.data);
  return state;
}

export async function save(entity, data, expectedBook) {
  return saveMany([{ entity, data }], expectedBook);
}
export async function saveMany(items, expectedBook, imported) {
  return transaction(["meta", "base", "outbox"], async (tx) => {
    const settings = await request(tx.objectStore("meta").get("settings"));
    if (expectedBook && settings.value.bookId !== expectedBook)
      throw Error(
        "Книга переключена в другой вкладке. Обновите экран перед сохранением",
      );
    const outbox = tx.objectStore("outbox"),
      all = await request(outbox.getAll()),
      snapshot = await request(tx.objectStore("base").get("snapshot"));
    if (imported) {
      const previous = await request(
        tx
          .objectStore("meta")
          .get(`local-import:${expectedBook}:${imported.hash}`),
      );
      if (previous) return { alreadyApplied: true, imported: 0 };
      all.sort((a, b) => a.order - b.order);
      if (
        JSON.stringify(viewState(snapshot ? [snapshot] : [], all)) !==
        imported.expectedState
      )
        throw Error(
          "Учет изменился после предпросмотра. Откройте файл заново.",
        );
    }
    let order = Math.max(Date.now(), ...all.map((x) => x.order + 1));
    for (const { entity, data } of items) {
      if (!keyFor(entity) || typeof data?.id !== "string")
        throw Error("Неверная локальная запись");
      const clean = JSON.parse(JSON.stringify(data));
      delete clean._pending;
      delete clean._issue;
      if (entity === "entry") {
        // Freeze referenced catalogs so a later offline archive follows this entry.
        const refs = {
          account: [clean.accountId, clean.toAccountId],
          category: [clean.categoryId],
        };
        for (const parent of all)
          if (!parent.sent && refs[parent.entity]?.includes(parent.data.id)) {
            parent.sent = true;
            outbox.put(parent);
          }
      }
      const relevant = all
          .filter((x) => x.entity === entity && x.data.id === clean.id)
          .sort((a, b) => a.order - b.order),
        last = relevant.at(-1);
      if (last?.status !== "pending" && last)
        throw Error("Сначала разрешите конфликт этой записи");
      if (last && !last.sent) {
        last.data = clean;
        outbox.put(last);
        continue;
      }
      const base = snapshot?.data[keyFor(entity)].find(
          (x) => x.id === clean.id,
        ),
        command = {
          id: crypto.randomUUID(),
          entity,
          data: clean,
          base: last ? null : base?.version || 0,
          depends: last?.id || "",
          order: order++,
          status: "pending",
          sent: false,
        };
      outbox.put(command);
      all.push(command);
    }
    if (imported) {
      tx.objectStore("meta").put({
        id: `local-import:${expectedBook}:${imported.hash}`,
        value: { at: new Date().toISOString(), entries: imported.count },
      });
      return { imported: imported.count };
    }
  });
}
export async function prepareBatch(expectedBook) {
  return transaction(["meta", "outbox"], async (tx) => {
    const settings = await request(tx.objectStore("meta").get("settings"));
    if (expectedBook && settings.value.bookId !== expectedBook) return [];
    const store = tx.objectStore("outbox");
    const all = (await request(store.getAll())).sort(
      (a, b) => a.order - b.order,
    );
    const selected = [],
      entities = new Set();
    for (const c of all) {
      const key = recordId(c.entity, c.data.id);
      if (c.status !== "pending" || c.depends || entities.has(key)) continue;
      entities.add(key);
      store.put({ ...c, sent: true });
      selected.push({ id: c.id, entity: c.entity, base: c.base, data: c.data });
      if (selected.length === 100) break;
    }
    return selected;
  });
}
export async function accept(snapshot, expectedBook) {
  return transaction(
    ["meta", "base", "outbox"],
    async (tx) => {
      const store = tx.objectStore("outbox");
      const pending = await request(store.getAll());
      const settings = await request(tx.objectStore("meta").get("settings"));
      if (expectedBook && settings.value.bookId !== expectedBook) return;
      // One confirmed snapshot avoids thousands of IndexedDB writes on WebKit.
      if (snapshot.revision >= settings.value.revision)
        tx.objectStore("base").put({ id: "snapshot", data: snapshot.state });
      for (const result of snapshot.results || []) {
        const command = pending.find((x) => x.id === result.id);
        if (!command) continue;
        if (result.status === "ok") {
          store.delete(command.id);
          for (const child of pending.filter((x) => x.depends === command.id))
            store.put({ ...child, depends: "", base: result.version });
        } else {
          store.put({
            ...command,
            status: result.status,
            error:
              result.error ||
              (result.status === "conflict"
                ? "Запись изменена на другом устройстве"
                : "Изменение не принято"),
          });
        }
      }
      tx.objectStore("meta").put({
        id: "settings",
        value: {
          ...settings.value,
          revision: Math.max(snapshot.revision, settings.value.revision),
          lastSync: new Date().toISOString(),
          revoked: false,
        },
      });
      // Confirmed snapshots can be downloaded again; unsent local edits keep strict durability.
    },
    "relaxed",
  );
}
export async function resolveConflict(entity, id, keepLocal, expectedBook) {
  return transaction(["meta", "base", "outbox"], async (tx) => {
    const settings = await request(tx.objectStore("meta").get("settings"));
    if (expectedBook && settings.value.bookId !== expectedBook)
      throw Error("Книга переключена. Обновите экран");
    const store = tx.objectStore("outbox");
    const all = await request(store.getAll());
    const relevant = all
      .filter((c) => c.entity === entity && c.data.id === id)
      .sort((a, b) => a.order - b.order);
    for (const c of relevant) store.delete(c.id);
    if (keepLocal && relevant.length) {
      const snapshot = await request(tx.objectStore("base").get("snapshot"));
      const current = snapshot?.data[keyFor(entity)].find((x) => x.id === id);
      store.put({
        id: crypto.randomUUID(),
        entity,
        data: relevant.at(-1).data,
        base: current?.version || 0,
        depends: "",
        order: Date.now(),
        sent: false,
        status: "pending",
      });
    }
  });
}
export async function switchBook(settings, snapshot) {
  return transaction(["meta", "base", "outbox"], async (tx) => {
    const oldBase = await request(tx.objectStore("base").getAll());
    const oldQueue = await request(tx.objectStore("outbox").getAll());
    const previous = await request(tx.objectStore("meta").get("settings"));
    tx.objectStore("meta").put({
      id: "archive:" + Date.now(),
      value: { settings: previous?.value, base: oldBase, pending: oldQueue },
    });
    tx.objectStore("outbox").clear();
    tx.objectStore("base").put({ id: "snapshot", data: snapshot.state });
    tx.objectStore("meta").put({
      id: "settings",
      value: {
        ...settings,
        revision: snapshot.revision,
        lastSync: new Date().toISOString(),
      },
    });
  });
}
export async function backup() {
  const db = await openDB();
  const tx = db.transaction(["base", "outbox", "meta"]);
  const [base, outbox, meta] = await Promise.all([
    request(tx.objectStore("base").getAll()),
    request(tx.objectStore("outbox").getAll()),
    request(tx.objectStore("meta").getAll()),
  ]);
  return {
    format: "finance-backup-v2",
    createdAt: new Date().toISOString(),
    base,
    outbox,
    meta,
  };
}
export async function restore(backup) {
  if (
    !["finance-backup-v1", "finance-backup-v2"].includes(backup?.format) ||
    !Array.isArray(backup.base) ||
    !Array.isArray(backup.outbox) ||
    !Array.isArray(backup.meta) ||
    !backup.meta.some((x) => x.id === "settings")
  )
    throw Error("Это не резервная копия приложения");
  const rows = expandBase(backup.base);
  if (rows.length > 51000 || backup.outbox.length > 10000)
    throw Error("Копия слишком велика");
  const check = (item) => {
    if (
      !item ||
      !["entry", "account", "category"].includes(item.entity) ||
      typeof item.data?.id !== "string"
    )
      throw Error("Поврежденная запись в копии");
    const d = item.data;
    if (item.entity === "entry") {
      cents(d.amount);
      if (
        !["expense", "income", "transfer"].includes(d.kind) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(d.date) ||
        typeof d.note !== "string" ||
        typeof d.tags !== "string"
      )
        throw Error("Поврежденная операция");
    } else {
      if (typeof d.name !== "string") throw Error("Поврежденный справочник");
      if (item.entity === "account") cents(d.opening);
    }
  };
  rows.forEach((item) => {
    check(item);
    if (item.id !== recordId(item.entity, item.data.id))
      throw Error("Неверный ключ записи");
  });
  backup.outbox.forEach((item) => {
    check(item);
    if (
      typeof item.id !== "string" ||
      typeof item.order !== "number" ||
      !["pending", "conflict", "invalid"].includes(item.status)
    )
      throw Error("Поврежденная очередь");
  });
  const settings = backup.meta.find((x) => x.id === "settings").value;
  if (
    !settings ||
    typeof settings.bookId !== "string" ||
    typeof settings.bookName !== "string"
  )
    throw Error("Поврежденные настройки");
  await transaction(["base", "outbox", "meta"], (tx) => {
    for (const name of ["base", "outbox", "meta"]) tx.objectStore(name).clear();
    tx.objectStore("base").put({ id: "snapshot", data: stateFromRows(rows) });
    for (const [store, items] of [
      ["outbox", backup.outbox],
      ["meta", backup.meta],
    ])
      for (const item of items) tx.objectStore(store).put(item);
  });
}
