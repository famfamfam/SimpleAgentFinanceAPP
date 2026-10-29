import * as db from "./db.js";
import { api, sync } from "./sync.js";
import {
  initialState,
  cents,
  decimal,
  rub,
  today,
  clock,
  dayLabel,
  escapeHTML as esc,
  summarize,
  validateEntry,
  entrySignature,
  colors,
  icons,
} from "./model.js";

const root = document.querySelector("#app"),
  dialog = document.querySelector("#modal");
let current,
  me,
  view = location.hash.slice(1) || "overview",
  month = today().slice(0, 7),
  account = "",
  kind = "",
  query = "",
  category = "",
  toastTimer,
  aiAttachment = null,
  aiResults = [],
  aiText = "",
  draftBook = "",
  draftTimer,
  recording = null,
  readyMs = 0,
  swRegistration;
const paths = {
  apple:
    "M12 7c-8-5-12 3-8 10 3 6 5 4 8 4s5 2 8-4c4-7 0-15-8-10Zm0 0c0-5 3-6 5-6M12 7 9 3",
  bread: "M4 10a5 5 0 0 1 1-10h14a5 5 0 0 1 1 10v11H4V10Zm4 0v5m4-5v5m4-5v5",
  pizza:
    "M3 20 11 3a20 20 0 0 1 11 11L3 20Zm6-12a17 17 0 0 1 9 9M10 13h.01m4 2h.01",
  cake: "M3 10h18v12H3V10Zm0 5c3-3 3 3 6 0s3 3 6 0 3 3 6 0M8 10V6m8 4V6M8 3v1m8-1v1",
  bottle: "M9 2h6v5l3 5v10H6V12l3-5V2Zm-3 12h12M9 5h6",
  restaurant:
    "M4 2v7a3 3 0 0 0 6 0V2M7 2v20M18 2c-4 4-4 9 0 10h2V2h-2Zm2 10v10",
  baby: "M12 4a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0V1l4 2-4 1M8 12h.01m8 0h.01M8 16c2 3 6 3 8 0",
  family:
    "M8 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm9 1a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM2 22v-7a6 6 0 0 1 10-4m3 1a5 5 0 0 1 7 4v6M12 13a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm-4 9v-2a4 4 0 0 1 8 0v2",
  gift: "M3 8h18v5H3V8Zm2 5v9h14v-9M12 8v14M12 8C2 8 4 0 9 3l3 5Zm0 0c10 0 8-8 3-5l-3 5Z",
  flowers:
    "M12 8c-5-10-13 0-5 3-9 5 0 12 5 5 5 7 14 0 5-5 8-3 0-13-5-3Zm0 8v7m0-3-5-2m5 4 5-3",
  beauty: "m7 3 7 7M5 6l3-3 13 13-3 3L5 6Zm-2 8 4-4 6 6-4 4-6-6Zm0 0-1 8 7-2",
  scissors:
    "M5 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm0 10a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm2-5L21 1M7 15l14 8M8 8l8 8",
  dumbbell:
    "m6 4-3 3 14 14 3-3L6 4ZM4 2 1 5m21 14-3 3M10 14l4-4M2 10l8-8m4 20 8-8",
  football:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 5 5 4-2 6H9l-2-6 5-4Zm0 0V2M7 11 3 8m14 3 4-3M9 17l-3 3m9-3 3 3",
  music:
    "M9 18V4l12-2v14M9 8l12-2M5 16a4 3 0 1 0 0 6 4 3 0 0 0 0-6Zm12-2a4 3 0 1 0 0 6 4 3 0 0 0 0-6Z",
  cinema:
    "M3 3h18v18H3V3Zm4 0v18m10-18v18M3 8h4M3 16h4m10-8h4m-4 8h4M10 8l5 4-5 4V8Z",
  camera: "M3 6h5l2-3h4l2 3h5v15H3V6Zm9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z",
  beach:
    "M2 12c2-14 18-14 20 0-4-3-6 3-10 0-4 3-6-3-10 0Zm10-10v18c0 4 5 4 5 0",
  hotel: "M5 2h14v20H5V2Zm4 20v-5h6v5M8 6h2m4 0h2M8 10h2m4 0h2M8 14h2m4 0h2",
  world:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 0c-7 6-7 14 0 20 7-6 7-14 0-20ZM2 12h20M4 6h16M4 18h16",
  fuel: "M3 22V4h11v18H3Zm0-12h11M14 13h2v6a3 3 0 0 0 6 0V8l-5-5M18 4v6h4",
  bike: "M5 13a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm14 0a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM5 17l5-9 5 9H5Zm5-9h7l2 9M8 5h4m3-2h3l1 4",
  train:
    "M5 4c0-3 14-3 14 0v14H5V4Zm0 7h14M8 18l-3 4m11-4 3 4M8 15h.01m8 0h.01M12 3v8",
  parking: "M3 2h18v20H3V2Zm6 16V6h5a4 4 0 0 1 0 8H9",
  ship: "M3 14 12 9l9 5-4 7H7l-4-7Zm4-2V5h10v7M12 5V1M2 23c3-3 4 1 7 0s4-1 6 0 4-3 7 0",
  bank: "m2 7 10-5 10 5H2Zm2 4v7m5-7v7m6-7v7m5-7v7M2 22h20M3 19h18",
  cash: "M2 5h20v14H2V5Zm10 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM5 8v1m14 6v1M5 16v-1m14-6V8",
  coins:
    "M4 9c0-5 16-5 16 0s-16 5-16 0Zm0 0v4c0 5 16 5 16 0V9M4 13v5c0 5 16 5 16 0v-5",
  card: "M2 4h20v16H2V4Zm0 5h20M5 16h5",
  briefcase: "M3 7h18v15H3V7Zm5 0V2h8v5M3 13l9 3 9-3M10 13h4v5h-4v-5Z",
  computer: "M2 3h20v14H2V3Zm10 14v5M7 22h10",
  phone: "M6 2h12v20H6V2Zm4 3h4m-3 16h2",
  wifi: "M2 7c6-6 14-6 20 0M5 11c4-4 10-4 14 0M8 15c2-2 6-2 8 0M12 20h.01",
  bulb: "M8 16c-8-8-2-17 4-14 10-3 11 8 4 14v4H8v-4Zm1 7h6M9 16h6",
  water: "M12 2C8 9 3 12 3 16a9 7 0 0 0 18 0c0-4-5-7-9-14ZM7 16c0 3 2 4 4 4",
  hammer: "m3 5 6-4 8 8-3 3-4-4-3 1-4-4Zm9 5L3 20l2 2 10-10",
  charity: "M2 15h5l4-4c3-3 6 1 3 3l-3 3h5l5-5c3-3 5 1 2 4l-6 6H6l-4-2V15Z",
  doctor:
    "M4 2v8a5 5 0 0 0 10 0V2M2 2h4m6 0h4M9 15v3a5 5 0 0 0 10 0v-4M19 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  star: "m12 2 3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1 3-7Z",

  book: "M12 5C8 2 4 3 2 4v15c4-2 7-1 10 1 3-2 6-3 10-1V4c-4-2-7-1-10 1Zm0 0v15M5 8l4 1M15 9l4-1M5 12l4 1M15 13l4-1",
  tent: "m3 21 9-18 9 18H3Zm5 0 4-9 4 9M9 3l3 6 3-6",
  tag: "M3 3h9l10 10-9 9L3 12V3Zm5 4h.01",
  parcel: "m3 7 9-5 9 5v11l-9 5-9-5V7Zm0 0 9 5 9-5M12 12v11M7 5l9 5v4",
  shirt: "m8 3-6 4 3 5 3-2v11h8V10l3 2 3-5-6-4a4 4 0 0 1-8 0Z",
  paw: "M8 12c2-4 6-4 8 0l3 4c3 5-3 7-7 4-4 3-10 1-7-4l3-4ZM6 4a2 3 0 1 0 0 6 2 3 0 0 0 0-6Zm6-3a2 3 0 1 0 0 6 2 3 0 0 0 0-6Zm6 3a2 3 0 1 0 0 6 2 3 0 0 0 0-6Z",
  receipt:
    "m5 2 2 1 2-1 3 1 3-1 2 1 2-1v20l-3-2-4 2-4-2-3 2V2ZM8 7h8M8 11h8M8 15h5",
  plane: "m2 11 8-2 6-7 3 1-3 6 6 3-1 2-7-1-4 8-2-1 1-8-5 2-2-3Z",
  devices: "M3 3h18v12H3V3Zm5 12v5m-3 1h10M15 10h7v12h-7V10Z",
  pot: "M4 8h16v12H4V8Zm-2 4h2m16 0h2M3 5h18M8 5a4 4 0 0 1 8 0",
  brush: "m14 2 8 8-7 7-8-8 7-7ZM7 9 4 12l3 3-5 5 2 2 5-5 3 3 3-3",
  washer:
    "M3 2h18v20H3V2Zm0 5h18M7 4h.01M11 4h.01M12 10a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9Z",
  gamepad:
    "M7 6h10c4 0 6 13 3 14-2 1-4-3-5-3H9c-1 0-3 4-5 3C1 19 3 6 7 6Zm1 3v6m-3-3h6m6-2h.01m2 3h.01M12 6V2h5",
  car: "m5 4-3 8v7h20v-7l-3-8H5ZM2 12h20M5 19v3m14-3v3M6 15h.01M18 15h.01",
  medical: "M3 7h18v15H3V7Zm5 0V3h8v4M10 10h4v3h3v4h-3v3h-4v-3H7v-4h3v-3Z",
  shoe: "m3 4 6 2 3 6 9 4v5H2V10l1-6Zm9 8-3 2m7 0-2 2M2 18h19",
  plus: "M12 5v14M5 12h14",
  overview: "M4 13h6v7H4zM14 4h6v16h-6zM4 4h6v5H4z",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  spark: "m12 3 2.7 6.3L21 12l-6.3 2.7L12 21l-2.7-6.3L3 12l6.3-2.7z",
  settings:
    "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
  left: "m14 6-6 6 6 6",
  right: "m10 6 6 6-6 6",
  close: "m6 6 12 12M6 18 18 6",
  sync: "M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1",
  down: "m6 9 6 6 6-6",
  arrowDown: "M12 4v16m-6-6 6 6 6-6",
  arrowUp: "M12 20V4m-6 6 6-6 6 6",
  basket: "m4 9 2 11h12l2-11H4Zm4 0 4-6 4 6M9 13v3m6-3v3",
  cup: "M5 4h11v10a5.5 5.5 0 0 1-11 0V4Zm11 2h3a3 3 0 0 1 0 6h-3M3 22h15",
  bus: "M5 5c0-2 14-2 14 0v13H5V5Zm0 6h14M8 18v3m8-3v3M8 14h.01M16 14h.01",
  home: "m3 11 9-8 9 8M5 10v11h14V10M10 21v-7h4v7",
  heart:
    "M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z",
  bag: "M5 7h14l1 14H4L5 7Zm3 0V5a4 4 0 0 1 8 0v2",
  sun: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  wallet: "M3 6h17v15H3V6Zm0 0 14-4v4M16 12h5v5h-5z",
  mic: "M9 4a3 3 0 0 1 6 0v8a3 3 0 0 1-6 0V4Zm-3 8a6 6 0 0 0 12 0M12 18v4M9 22h6",
  photo: "M3 5h18v15H3V5Zm0 11 6-6 7 7 3-3 2 2M16 9h.01",
  edit: "m15 4 5 5M4 20l4-1L21 6l-5-5L3 14l-1 7z",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  cloud: "M7 18a5 5 0 1 1 0-10 6 6 0 0 1 11 2 4 4 0 0 1 0 8H7Z",
  users:
    "M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M2 21v-3a7 7 0 0 1 14 0v3M17 4a4 4 0 0 1 0 7M19 15a5 5 0 0 1 3 5",
  key: "M8 5a5 5 0 1 0 0 10A5 5 0 0 0 8 5Zm5 5h9m-4 0v4m3-4v3",
  transfer: "M3 7h17m-5-5 5 5-5 5M21 17H4m5-5-5 5 5 5",
};
const icon = (name, cls = "") =>
  `<svg class="svg ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] || paths.dots}"/></svg>`;
const btn = (action, label, cls = "secondary", extra = "") =>
  `<button type="button" class="${cls}" data-action="${action}" ${extra}>${label}</button>`;
const coloredIcon = (category, fallback) =>
  `<span class="category-icon" data-color="${esc(category?.color || "#5b8b67")}">${icon(fallback || category?.icon)}</span>`;
function paintColors() {
  document.querySelectorAll("[data-color]").forEach((node) => {
    const color = node.dataset.color;
    if (/^#[0-9a-f]{6}$/i.test(color)) {
      node.style.color = "#fff8e7";
      node.style.backgroundColor = color;
    }
  });
}
const opts = (items, selected) =>
  items
    .map(
      (x) =>
        `<option value="${esc(x.id)}" ${x.id === selected ? "selected" : ""}>${esc(x.name)}</option>`,
    )
    .join("");
const accountName = (id) =>
  current.state.accounts.find((x) => x.id === id)?.name || "Счет";
const categoryInfo = (id) => current.state.categories.find((x) => x.id === id);
function toast(message) {
  const el = document.querySelector("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 5000);
}
function fail(error) {
  toast(error?.message || String(error));
}
async function refresh() {
  current = await db.load();
  if (draftBook !== current.settings.bookId) {
    draftBook = current.settings.bookId;
    aiText = (await db.meta("ai-draft:" + draftBook)) || "";
    aiAttachment = null;
  }
  current.settings.aiPending = ((await db.meta("ai-queue")) || []).filter(
    (x) => x.bookId === current.settings.bookId,
  ).length;
  render();
}
function selectedEntries() {
  return current.state.entries
    .filter(
      (e) =>
        !e.deleted &&
        e.date.startsWith(month) &&
        (!account || e.accountId === account || e.toAccountId === account) &&
        (!kind || e.kind === kind) &&
        (!category || e.categoryId === category) &&
        (!query ||
          `${e.note} ${e.tags} ${categoryInfo(e.categoryId)?.name || ""}`
            .toLocaleLowerCase()
            .includes(query.toLocaleLowerCase())),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.time || "").localeCompare(a.time || "") ||
        b.id.localeCompare(a.id),
    );
}
function period() {
  const label = new Intl.DateTimeFormat("ru-RU", {
    month: "long",
    year: "numeric",
  }).format(new Date(month + "-15T12:00:00"));
  return `<div class="period">${btn("prev", icon("left"), "icon-button", 'aria-label="Предыдущий месяц"')}<span>${esc(label)}</span>${btn("next", icon("right"), "icon-button", 'aria-label="Следующий месяц"')}</div>`;
}
function accountPills() {
  return `<div class="accounts">${btn("account-filter", "Все счета", `pill ${!account ? "active" : ""}`, 'data-id=""')}${current.state.accounts
    .filter((x) => !x.deleted)
    .map((x) =>
      btn(
        "account-filter",
        esc(x.name),
        `pill ${account === x.id ? "active" : ""}`,
        `data-id="${x.id}"`,
      ),
    )
    .join("")}</div>`;
}
function empty(
  title = "Пока нет операций",
  text = "Добавьте первый расход или доход.<br>Запись сохранится, даже если нет сети.",
) {
  return `<div class="empty"><div class="category-icon">${icon("wallet")}</div><h3>${title}</h3><p>${text}</p></div>`;
}
function entryHTML(e) {
  const cat = categoryInfo(e.categoryId);
  return `<button class="entry" data-action="edit-entry" data-id="${e.id}">${coloredIcon(cat, e.kind === "transfer" ? "transfer" : undefined)}<span class="grow"><span class="entry-name">${esc(e.kind === "transfer" ? accountName(e.accountId) + " → " + accountName(e.toAccountId) : cat?.name || "Без категории")}</span><span class="entry-sub">${e.time ? `<time datetime="${esc(e.date)}T${esc(e.time)}">${esc(e.time)}</time> · ` : ""}${esc(e.note || accountName(e.accountId))}${e.author && e.author !== "local" ? " · " + esc(current.settings.members?.find((m) => m.id === e.author)?.nickname || "Участник") : ""}</span></span><span><span class="entry-sum ${e.kind}">${e.kind === "income" ? "+" : e.kind === "expense" ? "−" : ""}${rub(cents(e.amount))}</span>${e._pending ? `<span class="pending">${e._issue ? "Требует внимания" : "Ожидает отправки"}</span>` : ""}</span></button>`;
}
function expenseChart(groups, total) {
  let offset = 0;
  const arcs = groups
    .map(([id, sum]) => {
      const share = (sum / total) * 100;
      const color = categoryInfo(id)?.color || colors[0];
      const arc = `<circle cx="60" cy="60" r="48" pathLength="100" stroke="${/^#[0-9a-f]{6}$/i.test(color) ? color : colors[0]}" stroke-dasharray="${Math.max(0, share - Math.min(0.8, share / 8))} 100" stroke-dashoffset="${-offset}"/>`;
      offset += share;
      return arc;
    })
    .join("");
  return `<div class="expense-chart" role="img" aria-label="Расходы по категориям: ${esc(rub(total))}"><svg viewBox="0 0 120 120" aria-hidden="true">${arcs}</svg><div class="chart-total"><span class="small">Расходы</span><strong>${rub(total)}</strong></div></div>`;
}
function overview() {
  const entries = selectedEntries(),
    totals = summarize(current.state, entries),
    all = summarize(current.state, current.state.entries),
    balance = account
      ? all.balances[account] || 0
      : Object.values(all.balances).reduce((a, b) => a + b, 0);
  const groups = Object.entries(totals.categories).sort((a, b) => b[1] - a[1]);
  return `<div class="heading"><div><p class="eyebrow">ДЕНЬГИ ПОД РУКОЙ</p><h1>Ваши финансы</h1></div>${btn("new-entry", icon("plus") + "Добавить", "add-button")}</div><div class="hero"><p class="eyebrow">${account ? esc(accountName(account)) : "Общий остаток"}</p><p class="balance">${rub(balance)}</p><div class="hero-bottom"><div><p class="hero-label">Доходы за месяц</p><p class="hero-value"><span class="amount-icon">↙</span>${rub(totals.income)}</p></div><div><p class="hero-label">Расходы за месяц</p><p class="hero-value"><span class="amount-icon">↗</span>${rub(totals.expense)}</p></div></div></div>${accountPills()}<div class="heading spaced"><h2>Этот месяц</h2>${period()}</div><div class="layout"><section class="panel"><div class="panel-head"><h3>Расходы по категориям</h3><span class="small">${rub(totals.expense)}</span></div>${
    groups.length
      ? expenseChart(groups, totals.expense) +
        groups
          .map(([id, sum]) => {
            const c = categoryInfo(id);
            return `<button class="category-row" data-action="category-filter" data-id="${esc(id)}">${coloredIcon(c)}<span class="grow"><span class="category-label">${esc(c?.name || "Категория")}</span><span class="bar"><i data-width="${totals.expense ? (sum / totals.expense) * 100 : 0}"></i></span></span><span class="cat-sum">${rub(sum)}<span class="cat-share">${Math.round((sum / totals.expense) * 100)}%</span></span></button>`;
          })
          .join("")
      : empty(
          "Здесь будут ваши расходы",
          "Категории появятся после первой записи.",
        )
  }</section><section class="panel"><div class="panel-head"><h3>Последние операции</h3>${btn("all-entries", "Все", "text-button")}</div>${entries.length ? entries.slice(0, 6).map(entryHTML).join("") : empty()}</section></div>`;
}
function entryList() {
  const entries = selectedEntries();
  let day = "";
  return `${
    entries
      .slice(0, 100)
      .map((e) => {
        let header = "";
        if (e.date !== day) {
          day = e.date;
          header = `<p class="day-heading">${esc(dayLabel(day))}</p>`;
        }
        return header + entryHTML(e);
      })
      .join("") || empty()
  }${entries.length > 100 ? `<p class="small spaced">Показаны первые 100 из ${entries.length}. Уточните поиск или период.</p>` : ""}`;
}
function entriesView() {
  const entries = selectedEntries(),
    sum = entries.reduce(
      (n, e) => n + (e.kind === "transfer" ? 0 : cents(e.amount)),
      0,
    );
  return `<div class="heading"><div><p class="eyebrow">ИСТОРИЯ УЧЕТА</p><h1>Операции</h1></div>${btn("new-entry", icon("plus") + "Добавить", "add-button")}</div><div class="row between">${period()}${category ? btn("clear-category", "Сбросить категорию", "text-button") : ""}</div>${accountPills()}<div class="search"><input id="search" type="search" placeholder="Поиск по записям" value="${esc(query)}" aria-label="Поиск операций"><select id="kind-filter" aria-label="Тип операции"><option value="">Все операции</option>${[
    ["expense", "Расходы"],
    ["income", "Доходы"],
    ["transfer", "Переводы"],
  ]
    .map(
      ([v, n]) =>
        `<option value="${v}" ${kind === v ? "selected" : ""}>${n}</option>`,
    )
    .join(
      "",
    )}</select></div><p class="list-total" id="list-total">Записей: ${entries.length} · ${rub(sum)}</p><p class="small edit-hint">Нажмите на операцию, чтобы изменить её.</p><section id="entries-list">${entryList()}</section>`;
}
function settingsView() {
  const connected = current.settings.connected;
  return `<div class="heading"><div><p class="eyebrow">ВАШЕ ПРОСТРАНСТВО</p><h1>Настройки</h1></div></div><div class="settings-grid"><section class="panel"><div class="panel-head"><h3>${icon("cloud")} Синхронизация</h3><span class="badge">${connected ? "Подключен" : "На этом устройстве"}</span></div><p class="small">${connected ? "Изменения отправляются при открытии приложения и работе с сетью." : "Учет уже работает без аккаунта. Подключите синхронизацию для резервного хранения, совместного учета и помощника."}</p><div class="stack spaced">${connected ? btn("members", "Участники и приглашение") + btn("nickname", "Изменить имя") + btn("recovery", "Новый ключ восстановления") + btn("sessions", "Устройства") + btn("integrations", "MCP и внешние агенты") + btn("logout", "Выйти на этом устройстве", "text-button") : btn("connect", "Подключить синхронизацию", "primary")}${btn("join", "Присоединиться по коду")}${btn("recover", "Войти по личному ключу", "text-button")}</div></section><section class="panel"><div class="panel-head"><h3>Счета</h3>${btn("new-account", icon("plus"), "icon-button", 'aria-label="Добавить счет"')}</div>${current.state.accounts
    .filter((x) => !x.deleted)
    .map(
      (x) =>
        `<div class="setting-row"><span class="category-icon">${icon("wallet")}</span><span class="grow">${esc(x.name)}</span>${btn("edit-account", icon("edit"), "icon-button", `data-id="${x.id}" aria-label="Изменить счет"`)}</div>`,
    )
    .join(
      "",
    )}</section><section class="panel"><div class="panel-head"><h3>Категории</h3>${btn("new-category", icon("plus"), "icon-button", 'aria-label="Добавить категорию"')}</div>${current.state.categories
    .filter((x) => !x.deleted)
    .map(
      (x) =>
        `<div class="setting-row">${coloredIcon(x)}<span class="grow">${esc(x.name)}<span class="small"> · ${x.kind === "expense" ? "расход" : "доход"}</span></span>${btn("edit-category", icon("edit"), "icon-button", `data-id="${x.id}" aria-label="Изменить категорию"`)}</div>`,
    )
    .join(
      "",
    )}</section><section class="panel"><h3>Данные и приложение</h3><div class="stack spaced">${btn("import", "Импортировать XLSX")}${btn("export", "Выгрузить XLSX")}${btn("backup", "Скачать локальную резервную копию")}${btn("archives", "Локальные архивы книг")}${btn("restore", "Восстановить локальную копию")}${btn("storage", "Проверить постоянное хранение")}${btn("diagnostics", "Скорость и диагностика")}</div><p class="small spaced">Импорт и экспорт XLSX работают без аккаунта через сервер. Без сети можно сохранить резервную копию JSON.</p><p class="install-hint">iPhone: Safari → Поделиться → На экран «Домой».<br>Android: меню Chrome → Установить приложение.<br>После загрузки отметки «Готово без сети» приложение можно открывать в авиарежиме.</p><p class="small spaced" id="offline-ready">Проверяем офлайн-запуск…</p></section></div>`;
}
function assistantView() {
  const queued = current.settings.aiPending || 0;
  return `<div class="assistant"><div class="assistant-intro"><span class="brand-mark">✧</span><p class="eyebrow">МЕНЬШЕ РУЧНОГО ВВОДА</p><h1>Расскажите, что потратили</h1><p class="small">Напишите, запишите голос или приложите чек. Помощник подготовит операции — вы сможете проверить их перед сохранением.</p><div class="suggestions">${["Вчера продукты 850 рублей", "Сколько потратили на кафе в этом месяце?"].map((x) => btn("suggestion", esc(x), "pill", `data-text="${esc(x)}"`)).join("")}</div></div>${!current.settings.connected ? '<div class="error-banner">Подключите синхронизацию в настройках для работы помощника. Введенный запрос можно сохранить в очередь.</div>' : ""}<form id="ai-form" class="ai-input"><label hidden for="ai-text">Сообщение помощнику</label><textarea id="ai-text" placeholder="Например: вчера кофе 250 и продукты 1 380" maxlength="4096">${esc(aiText)}</textarea><p class="attachment" id="ai-attachment">${aiAttachment ? esc(aiAttachment.label) : ""}</p><div class="ai-tools"><div class="row">${btn("ai-photo", icon("photo"), "icon-button", 'aria-label="Приложить фото чека"')}${btn("ai-record", icon("mic"), "icon-button", 'aria-label="Записать голос"')}${aiAttachment ? btn("ai-clear", icon("close"), "icon-button", 'aria-label="Убрать вложение"') : ""}</div><button class="primary" type="submit">Отправить ${icon("arrowUp")}</button></div></form><p class="small spaced" id="ai-status">${queued ? `Запросов в очереди: ${queued}` : "Данные передаются модели только после отправки."}</p>${aiResults
    .filter((x) => x.bookId === current.settings.bookId)
    .slice(-5)
    .reverse()
    .map(
      (x, i) =>
        `<section class="assistant-result"><p>${esc(x.result.text)}</p>${x.result.entries?.length ? `<p class="small spaced">${x.result.entries.length} операций${x.result.total ? " · итог чека " + esc(x.result.total) + " ₽" : ""}</p>${btn("ai-review", x.saved ? "Посмотреть операции" : "Проверить и сохранить", "primary spaced", `data-id="${esc(x.id)}"`)}` : ""}</section>`,
    )
    .join("")}</div>`;
}
function render() {
  if (!current) return;
  const focused = document.activeElement;
  const focusState = ["ai-text", "search"].includes(focused?.id)
    ? {
        id: focused.id,
        start: focused.selectionStart,
        end: focused.selectionEnd,
      }
    : null;
  const issues = current.pending.filter((x) => x.status !== "pending");
  const offline = !navigator.onLine;
  const status = current.settings.revoked
    ? "Доступ отозван"
    : !current.settings.connected
      ? "Локальный учет"
      : offline
        ? "Без сети"
        : current.pending.length
          ? `${current.pending.length} в очереди`
          : "Сохранено";
  root.innerHTML = `<div class="shell"><header class="topbar"><div class="brand"><span class="brand-mark">₽</span><span>свои</span></div><div class="row"><span class="status"><i class="dot ${offline || current.pending.length ? "offline" : ""}"></i>${status}</span>${btn("sync", icon("sync"), "icon-button", 'aria-label="Синхронизировать"')}</div></header>${current.settings.revoked ? '<div class="error-banner">Доступ к общей книге отозван. Локальная копия закрыта. Скачайте свою резервную копию и выйдите в настройках.</div>' : ""}${issues.length ? `<div class="error-banner">${issues.length} изменений требуют внимания. ${btn("conflicts", "Разобрать", "text-button")}</div>` : ""}${current.settings.revoked && view !== "settings" ? "" : view === "entries" ? entriesView() : view === "assistant" ? assistantView() : view === "settings" ? settingsView() : overview()}</div><nav class="nav" aria-label="Основная навигация">${[
    ["overview", "Обзор", "overview"],
    ["entries", "Операции", "list"],
    ["assistant", "Помощник", "spark"],
    ["settings", "Настройки", "settings"],
  ]
    .map(
      ([v, label, i]) =>
        `<a href="#${v}" class="${view === v ? "active" : ""}" ${view === v ? 'aria-current="page"' : ""}>${icon(i)}${label}</a>`,
    )
    .join("")}</nav>`;
  document
    .querySelectorAll("[data-width]")
    .forEach((el) => (el.style.width = el.dataset.width + "%"));
  if (focusState) {
    const next = document.getElementById(focusState.id);
    if (next) {
      next.focus({ preventScroll: true });
      next.setSelectionRange(focusState.start, focusState.end);
    }
  }
  paintColors();
  if (view === "settings") offlineReady();
}
function modal(title, content, submit, cancel) {
  dialog.dataset.bookId = current.settings.bookId;
  dialog.innerHTML = `<div class="dialog-head"><h2>${title}</h2>${btn("close", icon("close"), "icon-button", 'aria-label="Закрыть"')}</div>${content}`;
  dialog.querySelectorAll("label").forEach((label, index) => {
    const field = label.nextElementSibling;
    if (
      !label.htmlFor &&
      !label.querySelector("input,select,textarea") &&
      field?.matches("input:not([type=hidden]),select,textarea")
    ) {
      field.id ||= "dialog-field-" + index;
      label.htmlFor = field.id;
    }
  });
  dialog
    .querySelectorAll(".form-error")
    .forEach((node) => node.setAttribute("role", "alert"));
  paintColors();
  if (!dialog.open) dialog.showModal();
  dialog.oncancel = cancel
    ? (event) => {
        event.preventDefault();
        cancel();
      }
    : null;
  if (cancel)
    dialog.querySelectorAll('[data-action="close"]').forEach((button) =>
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        cancel();
      }),
    );
  const form = dialog.querySelector("form");
  if (form && submit)
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector("[type=submit]");
      button.disabled = true;
      const error = form.querySelector(".form-error");
      if (error) error.textContent = "";
      try {
        await submit(new FormData(form), form);
      } catch (e) {
        if (error) error.textContent = e.message;
        else fail(e);
      } finally {
        button.disabled = false;
      }
    });
}
function entryForm(entry) {
  const bookId = current.settings.bookId;
  const existing = !!entry;
  if (
    entry &&
    (current.state.accounts.some(
      (x) =>
        x.deleted && (x.id === entry.accountId || x.id === entry.toAccountId),
    ) ||
      current.state.categories.some(
        (x) => x.deleted && x.id === entry.categoryId,
      ))
  ) {
    // Read-only history avoids silently selecting a different account after the original was archived.
    modal(
      "Архивная операция",
      `<p>${esc(entry.date)} · ${rub(cents(entry.amount))}</p><p class="small spaced">${esc(entry.note)}</p><p class="small spaced">Счет или категория в архиве. Эта запись доступна для просмотра и удаления.</p><div class="form-actions">${btn("delete-entry", "Удалить операцию", "danger", `data-id="${entry.id}"`)}</div>`,
    );
    return;
  }
  let draft = entry
    ? { ...entry }
    : {
        id: crypto.randomUUID(),
        kind: "expense",
        amount: "",
        accountId:
          account || current.state.accounts.find((a) => !a.deleted)?.id,
        categoryId: "",
        date: today(),
        time: clock(),
        note: "",
        tags: "",
        version: 0,
        deleted: false,
        author: me?.user.id || "local",
        editor: me?.user.id || "local",
      };
  let expanded = false;
  const remember = () => {
    draft = {
      ...draft,
      ...Object.fromEntries(new FormData(dialog.querySelector("form"))),
    };
  };
  const draw = () => {
    const cats = current.state.categories.filter(
      (c) => !c.deleted && c.kind === draft.kind,
    );
    const shown = expanded ? cats : cats.slice(0, 6);
    const selected = cats.find((c) => c.id === draft.categoryId);
    if (!expanded && selected && !shown.includes(selected)) shown[5] = selected;
    const quickDates = [0, 1, 2]
      .map((days) => {
        const date = new Date();
        date.setDate(date.getDate() - days);
        const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        return btn(
          "quick-date",
          ["Сегодня", "Вчера", "Позавчера"][days],
          `pill ${draft.date === value ? "active" : ""}`,
          `data-date="${value}"`,
        );
      })
      .join("");
    modal(
      existing ? "Изменить операцию" : "Новая операция",
      `<form id="entry-form">
      <div class="segmented">${[
        ["expense", "Расход"],
        ["income", "Доход"],
        ["transfer", "Перевод"],
      ]
        .map(([type, name]) =>
          btn(
            "entry-kind",
            name,
            draft.kind === type ? "active" : "",
            `data-kind="${type}" aria-pressed="${draft.kind === type}"`,
          ),
        )
        .join("")}</div>
      <input class="amount-input" name="amount" inputmode="decimal" enterkeyhint="done" placeholder="0" value="${esc(draft.amount)}" aria-label="Сумма" required autocomplete="off"><p class="amount-currency">РОССИЙСКИЙ РУБЛЬ</p>
      <div class="row between field-heading"><label for="entry-account">${draft.kind === "transfer" ? "Откуда" : "Счет"}</label>${btn("entry-new-account", icon("plus") + "Новый счет", "text-button")}</div><select id="entry-account" name="accountId">${opts(
        current.state.accounts.filter((x) => !x.deleted),
        draft.accountId,
      )}</select>
      <div class="form-grid"><div><label for="entry-date">Дата</label><input id="entry-date" name="date" type="date" value="${esc(draft.date)}" required></div><div><label for="entry-time">Время</label><input id="entry-time" name="time" type="time" step="60" value="${esc(draft.time || "")}"></div></div>
      <div class="quick-dates">${quickDates}</div>
      ${
        draft.kind === "transfer"
          ? `<label for="entry-to">Куда</label><select id="entry-to" name="toAccountId"><option value="">Выберите счет</option>${opts(
              current.state.accounts.filter(
                (x) => !x.deleted && x.id !== draft.accountId,
              ),
              draft.toAccountId,
            )}</select>`
          : `
        <div class="row between field-heading"><label>Категория</label>${btn("entry-new-category", icon("plus") + "Новая категория", "text-button")}</div>
        <input type="hidden" name="categoryId" value="${esc(draft.categoryId || "")}">
        ${expanded && cats.length > 6 ? '<input id="category-search" type="search" placeholder="Найти категорию" aria-label="Поиск категории">' : ""}
        <div class="categories-grid">${shown.map((c) => btn("choose-category", `${coloredIcon(c)}${esc(c.name)}`, `category-choice ${draft.categoryId === c.id ? "selected" : ""}`, `data-id="${c.id}" aria-pressed="${draft.categoryId === c.id}"`)).join("")}</div>
        <p class="small" id="category-empty" hidden>Категория не найдена. Можно создать новую.</p>
        ${cats.length > 6 ? btn("entry-more-categories", expanded ? "Свернуть категории" : `Все категории (${cats.length})`, "secondary full", `aria-expanded="${expanded}"`) : ""}
      `
      }
      <details ${draft.note || draft.tags ? "open" : ""}><summary>Комментарий и теги</summary><label for="entry-note">Комментарий</label><textarea id="entry-note" name="note" maxlength="4096">${esc(draft.note)}</textarea><label for="entry-tags">Теги</label><input id="entry-tags" name="tags" value="${esc(draft.tags)}" maxlength="512"></details>
      <p class="form-error" role="alert"></p><div class="form-actions">${existing ? btn("delete-entry", icon("trash"), "danger", `data-id="${draft.id}" aria-label="Удалить операцию"`) : ""}<button class="primary" type="submit">Сохранить</button></div>
    </form>`,
      async (data) => {
        const item = {
          ...draft,
          amount: decimal(cents(data.get("amount"))),
          accountId: data.get("accountId"),
          categoryId: draft.kind === "transfer" ? "" : data.get("categoryId"),
          toAccountId: draft.kind === "transfer" ? data.get("toAccountId") : "",
          date: data.get("date"),
          time: data.get("time") || "",
          note: data.get("note") || "",
          tags: data.get("tags") || "",
        };
        validateEntry(item, current.state);
        await db.save("entry", item, bookId);
        dialog.close();
        await refresh();
        toast(existing ? "Изменения сохранены" : "Сохранено на устройстве");
        backgroundSync();
      },
    );
    dialog.querySelectorAll('[data-action="entry-kind"]').forEach((button) =>
      button.addEventListener("click", () => {
        remember();
        draft.kind = button.dataset.kind;
        draft.categoryId = "";
        draw();
      }),
    );
    dialog.querySelectorAll('[data-action="quick-date"]').forEach((button) =>
      button.addEventListener("click", () => {
        dialog.querySelector("[name=date]").value = button.dataset.date;
        dialog
          .querySelectorAll(".quick-dates button")
          .forEach((el) => el.classList.toggle("active", el === button));
      }),
    );
    dialog
      .querySelectorAll('[data-action="choose-category"]')
      .forEach((button) =>
        button.addEventListener("click", () => {
          dialog.querySelector("[name=categoryId]").value = button.dataset.id;
          dialog.querySelectorAll(".category-choice").forEach((el) => {
            el.classList.toggle("selected", el === button);
            el.setAttribute("aria-pressed", String(el === button));
          });
        }),
      );
    dialog
      .querySelector('[data-action="entry-more-categories"]')
      ?.addEventListener("click", () => {
        remember();
        expanded = !expanded;
        draw();
      });
    dialog.querySelector("#entry-account").addEventListener("change", () => {
      if (draft.kind !== "transfer") return;
      remember();
      if (draft.toAccountId === draft.accountId) draft.toAccountId = "";
      draw();
    });
    dialog
      .querySelector('[data-action="entry-new-account"]')
      .addEventListener("click", () => {
        remember();
        catalogForm("account", null, {
          cancel: draw,
          saved: (account) => {
            if (draft.kind === "transfer") draft.toAccountId = account.id;
            else draft.accountId = account.id;
            draw();
          },
        });
      });
    dialog
      .querySelector('[data-action="entry-new-category"]')
      ?.addEventListener("click", () => {
        remember();
        catalogForm("category", null, {
          kind: draft.kind,
          cancel: draw,
          saved: (category) => {
            draft.categoryId = category.id;
            draw();
          },
        });
      });
    dialog
      .querySelector("#category-search")
      ?.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.target.blur();
        }
      });
    dialog
      .querySelector("#category-search")
      ?.addEventListener("input", (event) => {
        let count = 0;
        const query = event.target.value.trim().toLocaleLowerCase();
        dialog.querySelectorAll(".category-choice").forEach((button) => {
          button.hidden = !categoryInfo(button.dataset.id)
            .name.toLocaleLowerCase()
            .includes(query);
          if (!button.hidden) count++;
        });
        dialog.querySelector("#category-empty").hidden = count > 0;
      });
  };
  draw();
  if (!existing)
    setTimeout(() => dialog.querySelector("[name=amount]")?.focus(), 50);
}
const iconNames = {
  apple: "Фрукты",
  bread: "Хлеб",
  pizza: "Пицца",
  cake: "Торт",
  bottle: "Напитки",
  restaurant: "Ресторан",
  baby: "Дети",
  family: "Семья",
  gift: "Подарки",
  flowers: "Цветы",
  beauty: "Красота",
  scissors: "Парикмахерская",
  dumbbell: "Спорт",
  football: "Футбол",
  music: "Музыка",
  cinema: "Кино",
  camera: "Фотография",
  beach: "Путешествия",
  hotel: "Отель",
  world: "За границей",
  fuel: "Бензин",
  bike: "Велосипед",
  train: "Поезд",
  parking: "Парковка",
  ship: "Корабль",
  bank: "Банк",
  cash: "Наличные",
  coins: "Сбережения",
  card: "Карта",
  briefcase: "Работа",
  computer: "Компьютер",
  phone: "Телефон",
  wifi: "Интернет",
  bulb: "Электричество",
  water: "Вода",
  hammer: "Стройка",
  charity: "Благотворительность",
  doctor: "Врач",
  star: "Избранное",

  basket: "Продукты",
  cup: "Кафе",
  bus: "Транспорт",
  home: "Дом",
  heart: "Здоровье",
  bag: "Покупки",
  wallet: "Кошелек",
  dots: "Другое",
  plus: "Плюс",
  book: "Образование",
  tent: "Отдых",
  tag: "Жилье",
  parcel: "Посылка",
  shirt: "Одежда",
  paw: "Животные",
  receipt: "Чек",
  plane: "Самолет",
  devices: "Техника",
  pot: "Кухня",
  brush: "Ремонт",
  washer: "Бытовая техника",
  gamepad: "Игры",
  car: "Машина",
  medical: "Аптечка",
  shoe: "Обувь",
};
const palette = [
  "#9915ad",
  "#af18bc",
  "#c525d3",
  "#d348e2",
  "#df75e6",
  "#e9a1eb",
  "#a31a72",
  "#b33783",
  "#bf5292",
  "#cd75a7",
  "#d99abc",
  "#e4b5cd",
  "#ec358f",
  "#ec479c",
  "#ed5aab",
  "#ee70b8",
  "#ef8ac8",
  "#f2a3d7",
  "#c10b55",
  "#d50c69",
  "#ec0c85",
  "#f42b9e",
  "#f965b2",
  "#faa1ce",
  "#eb463e",
  "#ee5c56",
  "#ef736d",
  "#f28e87",
  "#f6aba4",
  "#fac6bc",
  "#ff8b36",
  "#ff9a48",
  "#ffaa65",
  "#ffba83",
  "#ffcca0",
  "#ffddbd",
  "#a97e00",
  "#c99700",
  "#e9b000",
  "#ffbd1c",
  "#ffce59",
  "#ffdf95",
  "#41742e",
  "#5e9237",
  "#7dad43",
  "#97c263",
  "#b4d48d",
  "#d0e4b5",
  "#257c69",
  "#379780",
  "#58b8a2",
  "#7acbb8",
  "#a2dccd",
  "#c6e9e0",
  "#376394",
  "#4b7fb0",
  "#6598c5",
  "#87b3d6",
  "#accbe3",
  "#cddfec",
  "#881111",
  "#b61616",
  "#e31c1c",
  "#ea5353",
  "#f08989",
  "#f7bfbf",
  "#883911",
  "#b64b16",
  "#e35e1c",
  "#ea8553",
  "#f0ab89",
  "#f7d2bf",
  "#886011",
  "#b68116",
  "#e3a11c",
  "#eab753",
  "#f0ce89",
  "#f7e5bf",
  "#888811",
  "#b6b616",
  "#e3e31c",
  "#eaea53",
  "#f0f089",
  "#f7f7bf",
  "#608811",
  "#81b616",
  "#a1e31c",
  "#b7ea53",
  "#cef089",
  "#e5f7bf",
  "#398811",
  "#4bb616",
  "#5ee31c",
  "#85ea53",
  "#abf089",
  "#d2f7bf",
  "#118811",
  "#16b616",
  "#1ce31c",
  "#53ea53",
  "#89f089",
  "#bff7bf",
  "#118839",
  "#16b64b",
  "#1ce35e",
  "#53ea85",
  "#89f0ab",
  "#bff7d2",
  "#118860",
  "#16b681",
  "#1ce3a1",
  "#53eab7",
  "#89f0ce",
  "#bff7e5",
  "#118888",
  "#16b6b6",
  "#1ce3e3",
  "#53eaea",
  "#89f0f0",
  "#bff7f7",
  "#116088",
  "#1681b6",
  "#1ca1e3",
  "#53b7ea",
  "#89cef0",
  "#bfe5f7",
  "#113988",
  "#164bb6",
  "#1c5ee3",
  "#5385ea",
  "#89abf0",
  "#bfd2f7",
  "#111188",
  "#1616b6",
  "#1c1ce3",
  "#5353ea",
  "#8989f0",
  "#bfbff7",
  "#391188",
  "#4b16b6",
  "#5e1ce3",
  "#8553ea",
  "#ab89f0",
  "#d2bff7",
  "#601188",
  "#8116b6",
  "#a11ce3",
  "#b753ea",
  "#ce89f0",
  "#e5bff7",
  "#881188",
  "#b616b6",
  "#e31ce3",
  "#ea53ea",
  "#f089f0",
  "#f7bff7",
  "#881160",
  "#b61681",
  "#e31ca1",
  "#ea53b7",
  "#f089ce",
  "#f7bfe5",
  "#881139",
  "#b6164b",
  "#e31c5e",
  "#ea5385",
  "#f089ab",
  "#f7bfd2",
  "#141414",
  "#232323",
  "#373737",
  "#4b4b4b",
  "#5f5f5f",
  "#737373",
  "#878787",
  "#9b9b9b",
  "#b4b4b4",
  "#c8c8c8",
  "#dcdcdc",
  "#f0f0f0",
  "#ff3e36",
  "#b08bc0",
  "#ec6db7",
  "#8e9782",
  "#514535",
  "#253747",
  "#e5a0e8",
  "#ff7380",
  "#46b7cf",
  "#435ac2",
  "#d59c68",
  "#dbe6bc",
  "#c5c8ce",
];
const favoriteColors = [
  "#ff3e36",
  "#ff8b36",
  "#ffbd1c",
  "#7dad43",
  "#58b8a2",
  "#6598c5",
  "#b08bc0",
  "#ec6db7",
  "#8e9782",
  "#514535",
  "#253747",
  "#e5a0e8",
  "#ff7380",
  "#46b7cf",
  "#435ac2",
  "#d59c68",
  "#dbe6bc",
  "#c5c8ce",
];
const colorChoice = (value, selected) =>
  `<button type="button" class="color-choice" data-swatch="${value}" aria-label="Цвет ${value}" aria-pressed="${value === selected}"></button>`;
function catalogForm(entity, id, context = {}) {
  const bookId = current.settings.bookId;
  const isAccount = entity === "account";
  const source = isAccount ? current.state.accounts : current.state.categories;
  const existing = source.find((x) => x.id === id);
  const item = existing
    ? { ...existing }
    : {
        id: crypto.randomUUID(),
        name: "",
        version: 0,
        deleted: false,
        ...(isAccount
          ? { opening: "0.00" }
          : {
              kind: context.kind || "expense",
              color: colors[0],
              icon: "dots",
            }),
      };
  modal(
    existing
      ? "Изменить " + (isAccount ? "счет" : "категорию")
      : isAccount
        ? "Новый счет"
        : "Новая категория",
    `<form><label for="catalog-name">Название</label><div class="row catalog-name">${isAccount ? "" : `<span id="catalog-preview" class="category-icon" data-color="${esc(item.color)}">${icon(item.icon)}</span>`}<input id="catalog-name" name="name" value="${esc(item.name)}" maxlength="80" required></div>${isAccount ? `<label>Начальный остаток</label><input name="opening" inputmode="decimal" value="${esc(item.opening)}" required>` : `<label>Тип</label><select name="kind" ${existing || context.kind ? "disabled" : ""}><option value="expense" ${item.kind === "expense" ? "selected" : ""}>Расходы</option><option value="income" ${item.kind === "income" ? "selected" : ""}>Доходы</option></select><input type="hidden" name="color" value="${esc(item.color)}"><input type="hidden" name="icon" value="${esc(item.icon)}"><label for="icon-search">Значок</label><input id="icon-search" type="search" placeholder="Например: кафе, транспорт, спорт" aria-label="Поиск значка"><div class="icon-picker" role="group" aria-label="Иконка категории">${[...new Set(icons)].map((x, index) => `<button type="button" class="icon-choice" data-icon="${x}" data-index="${index}" aria-label="${iconNames[x]}" title="${iconNames[x]}" aria-pressed="${x === item.icon}" ${index >= 16 && x !== item.icon ? "hidden" : ""}>${icon(x)}</button>`).join("")}</div><p class="small" id="icon-empty" hidden>Значок не найден. Попробуйте другое название.</p>${btn("more-icons", `Все значки (${new Set(icons).size})`, "secondary full", 'aria-expanded="false"')}<label>Цвет</label><div class="color-strip" role="group" aria-label="Цвет категории">${favoriteColors.map((x) => colorChoice(x, item.color)).join("")}</div><details class="color-details"><summary>Больше цветов</summary><p class="small">${palette.length} готовых оттенков</p><div class="color-palette" role="group" aria-label="Палитра цветов">${palette.map((x) => colorChoice(x, item.color)).join("")}</div><label>Свой цвет<input type="color" id="custom-color" value="${esc(item.color)}"></label></details>`}<p class="form-error" role="alert"></p><div class="form-actions">${existing ? btn("archive-catalog", "В архив", "danger", `data-id="${item.id}" data-entity="${entity}"`) : ""}${context.cancel ? btn("close", "Назад к операции", "secondary") : ""}<button class="primary" type="submit">Сохранить</button></div></form>`,
    async (data) => {
      const next = { ...item, name: data.get("name").trim() };
      if (!next.name) throw Error("Укажите название");
      if (
        source.some(
          (x) =>
            !x.deleted &&
            x.id !== item.id &&
            x.name.toLocaleLowerCase() === next.name.toLocaleLowerCase() &&
            (isAccount || x.kind === (data.get("kind") || item.kind)),
        )
      )
        throw Error("Такое название уже есть");
      if (isAccount) next.opening = decimal(cents(data.get("opening")));
      else {
        next.kind = data.get("kind") || item.kind;
        next.color = data.get("color");
        next.icon = data.get("icon");
      }
      await db.save(entity, next, bookId);
      await refresh();
      if (context.saved) context.saved(next);
      else dialog.close();
      backgroundSync();
    },
    context.cancel,
  );
  if (!isAccount) {
    let allIcons = false;
    const filterIcons = () => {
      const query = dialog
        .querySelector("#icon-search")
        .value.trim()
        .toLocaleLowerCase();
      let visible = 0;
      dialog.querySelectorAll("[data-icon]").forEach((button) => {
        const selected = button.getAttribute("aria-pressed") === "true";
        button.hidden = !(
          (query ||
            allIcons ||
            Number(button.dataset.index) < 16 ||
            selected) &&
          `${iconNames[button.dataset.icon]} ${button.dataset.icon}`
            .toLocaleLowerCase()
            .includes(query)
        );
        if (!button.hidden) visible++;
      });
      dialog.querySelector("#icon-empty").hidden = visible > 0;
    };
    dialog
      .querySelector("#icon-search")
      .addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.target.blur();
        }
      });
    dialog.querySelector("#icon-search").addEventListener("input", filterIcons);
    dialog
      .querySelector('[data-action="more-icons"]')
      .addEventListener("click", (event) => {
        allIcons = !allIcons;
        event.currentTarget.textContent = allIcons
          ? "Основные значки"
          : `Все значки (${new Set(icons).size})`;
        event.currentTarget.setAttribute("aria-expanded", String(allIcons));
        filterIcons();
      });
    dialog.querySelectorAll("[data-icon]").forEach((button) =>
      button.addEventListener("click", () => {
        dialog.querySelector("[name=icon]").value = button.dataset.icon;
        dialog.querySelector("#catalog-preview").innerHTML = icon(
          button.dataset.icon,
        );
        dialog
          .querySelectorAll("[data-icon]")
          .forEach((el) =>
            el.setAttribute("aria-pressed", String(el === button)),
          );
      }),
    );
    const chooseColor = (value) => {
      dialog.querySelector("[name=color]").value = value;
      dialog.querySelector("#catalog-preview").dataset.color = value;
      paintColors();
      dialog
        .querySelectorAll("[data-swatch]")
        .forEach((el) =>
          el.setAttribute("aria-pressed", String(el.dataset.swatch === value)),
        );
    };
    dialog.querySelectorAll("[data-swatch]").forEach((button) => {
      button.style.backgroundColor = button.dataset.swatch;
      button.addEventListener("click", () =>
        chooseColor(button.dataset.swatch),
      );
    });
    dialog
      .querySelector("#custom-color")
      .addEventListener("input", (event) => chooseColor(event.target.value));
  }
}
function promptForm(title, fields, submit) {
  modal(
    title,
    `<form>${fields}<p class="form-error" role="alert"></p><div class="form-actions"><button class="primary" type="submit">Продолжить</button></div></form>`,
    submit,
  );
}
async function showKey(key) {
  modal(
    "Ключ восстановления",
    `<p class="small">Сохраните ключ или QR в надежном месте. Они открывают вашу личность на другом устройстве. Восстановление требует сети.</p><div class="key-box mono">${esc(key)}</div><img class="qr" id="recovery-qr" alt="QR с личным ключом восстановления"><div class="stack">${btn("copy-key", "Скопировать ключ", "primary")}${btn("download-key", "Скачать ключ")}${btn("close", "Я сохранил ключ")}</div>`,
  );
  const closed = new Promise((resolve) =>
    dialog.addEventListener("close", resolve, { once: true }),
  );
  dialog.querySelector("[data-action=copy-key]").addEventListener("click", () =>
    navigator.clipboard
      .writeText(key)
      .then(() => toast("Ключ скопирован"))
      .catch(fail),
  );
  dialog
    .querySelector("[data-action=download-key]")
    .addEventListener("click", () =>
      download(
        new Blob(["finance-key:v1:" + key], { type: "text/plain" }),
        "finance-recovery.txt",
      ),
    );
  try {
    const res = await fetch("/api/qr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    if (!res.ok) throw Error("Не удалось создать QR");
    const blob = await res.blob(),
      url = URL.createObjectURL(blob);
    const img = dialog.querySelector("#recovery-qr");
    if (img) img.src = url;
    dialog.addEventListener("close", () => URL.revokeObjectURL(url), {
      once: true,
    });
  } catch (e) {
    fail(e);
  }
  return closed;
}
async function ensureUser() {
  try {
    me = await api("/api/me");
    return me;
  } catch (e) {
    if (e.status !== 401) throw e;
  }
  return new Promise((resolve, reject) => {
    let finished = false;
    promptForm(
      "Ваше имя",
      '<label for="nickname">Как вас называть?</label><input id="nickname" name="nickname" maxlength="80" placeholder="Например, Саша" required>',
      async (data) => {
        const result = await api("/api/register", {
          nickname: data.get("nickname"),
        });
        me = await api("/api/me");
        finished = true;
        await showKey(result.recoveryKey);
        resolve(me);
      },
    );
    dialog.addEventListener(
      "close",
      () => {
        if (!finished) reject(Error("Подключение отменено"));
      },
      { once: true },
    );
  });
}
async function connect() {
  await ensureUser();
  await api("/api/books", {
    id: current.settings.bookId,
    name: current.settings.bookName,
  });
  await db.setMeta("settings", {
    ...current.settings,
    connected: true,
    userId: me.user.id,
    nickname: me.user.nickname,
  });
  await refresh();
  await sync();
  toast("Синхронизация подключена");
}
async function loadMe() {
  try {
    me = await api("/api/me");
    if (current.settings.connected && me.user.id !== current.settings.userId)
      return;
    const members = current.settings.connected
      ? await api(`/api/books/${current.settings.bookId}/members`)
      : [];
    await db.setMeta("settings", {
      ...(await db.meta("settings")),
      members,
      nickname: me.user.nickname,
    });
    await refresh();
  } catch (e) {
    if (e.status !== 401 && e.status !== 403 && navigator.onLine)
      console.info("Account data unavailable");
  }
}
async function backgroundSync() {
  if (
    !current?.settings.connected ||
    current.settings.revoked ||
    !navigator.onLine
  )
    return;
  try {
    await sync();
    await refresh();
    await processAI();
  } catch {}
}
function download(blob, name) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function chooseFile(accept, callback) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  input.addEventListener(
    "change",
    () =>
      input.files?.[0] && Promise.resolve(callback(input.files[0])).catch(fail),
  );
  input.click();
}
async function offlineReady() {
  const target = document.querySelector("#offline-ready");
  if (!target) return;
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    target.textContent = registration?.active
      ? "Готово без сети · версия 0.1.0"
      : "Первичная загрузка: оставьте приложение открытым с сетью.";
  } catch {
    target.textContent = "Офлайн-кеш недоступен: нужен HTTPS или localhost.";
  }
}
async function members() {
  if (!current.settings.connected) throw Error("Сначала подключите общий учет");
  const items = await api(`/api/books/${current.settings.bookId}/members`);
  const owner = items.find((x) => x.owner)?.id;
  modal(
    "Участники",
    `<p class="small">${esc(current.settings.bookName)}</p>${items.map((x) => `<div class="setting-row"><span class="grow">${esc(x.nickname)}</span><span class="badge">${x.owner ? "Владелец" : "Участник"}</span>${me?.user.id === owner && !x.owner ? btn("remove-member", icon("close"), "icon-button", `data-id="${x.id}" aria-label="Удалить участника"`) : ""}</div>`).join("")}${me?.user.id === owner ? btn("invite", "Пригласить участника", "primary full spaced") : ""}`,
  );
}
async function integrations() {
  if (!current.settings.connected) throw Error("Подключите общий учет");
  const list = await api(`/api/books/${current.settings.bookId}/integrations`);
  modal(
    "MCP-подключения",
    `<p class="small mono">${esc(location.origin)}/mcp</p>${list.map((x) => `<div class="setting-row"><span class="grow">${esc(x.name)}<p class="small">${x.write ? "Чтение и добавление" : "Только чтение"}</p></span>${btn("revoke-integration", "Отозвать", "text-button", `data-id="${x.id}"`)}</div>`).join("")}<form><label>Название подключения</label><input name="name" placeholder="Hermes" maxlength="80" required><label><input name="write" type="checkbox"> Разрешить добавление операций</label><p class="form-error"></p><button class="primary full spaced" type="submit">Создать токен</button></form>`,
    async (data) => {
      const result = await api(
        `/api/books/${current.settings.bookId}/integrations`,
        { name: data.get("name"), write: data.get("write") === "on" },
      );
      modal(
        "Токен MCP",
        `<p class="small">Показывается один раз. Передавайте как заголовок Authorization: Bearer TOKEN.</p><p class="key-box mono">${esc(result.token)}</p>`,
      );
    },
  );
}
async function conflicts() {
  const problems = current.pending.filter((x) => x.status !== "pending");
  modal(
    "Изменения требуют внимания",
    problems
      .map(
        (c) =>
          `<section class="spaced"><h3>${esc(c.data.note || c.data.name || "Операция " + (c.data.amount || ""))}</h3><p class="small spaced">${esc(c.error || "Запись изменена другим участником. Ваша версия сохранена на устройстве.")}</p><div class="row spaced">${btn("keep-local", "Отправить мою версию", "primary", `data-id="${c.data.id}" data-entity="${c.entity}"`)}${btn("keep-server", "Принять серверную", "secondary", `data-id="${c.data.id}" data-entity="${c.entity}"`)}</div></section>`,
      )
      .join("") || "<p>Конфликтов нет</p>",
  );
}
const fileJSON = (value) =>
  JSON.stringify(value, (key, item) =>
    ["_pending", "_issue"].includes(key) ? undefined : item,
  );
async function fileRequest(path, options) {
  if (!navigator.onLine)
    throw Error(
      "Для XLSX нужен доступ к серверу. Локальная резервная копия JSON работает без сети.",
    );
  let response;
  try {
    response = await fetch(path, {
      ...options,
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw Error(
      "Сервер обработки XLSX недоступен. Повторите после подключения к сети.",
    );
  }
  if (!response.ok) {
    let message = "Не удалось обработать XLSX";
    try {
      message = (await response.json()).error || message;
    } catch {}
    throw Error(message);
  }
  return response;
}
async function exportFile() {
  const local = await db.load();
  toast("Готовим XLSX…");
  const response = await fileRequest("/api/local-files/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: fileJSON(local.state),
  });
  download(await response.blob(), "finance-" + today() + ".xlsx");
}
async function importFile(file) {
  if (importFile.busy) throw Error("Другой файл еще обрабатывается");
  if (file.size > 10 * 1024 * 1024) throw Error("Файл больше 10 MiB");
  importFile.busy = true;
  try {
    if (current.settings.connected) await sync();
    const local = await db.load(),
      bookId = local.settings.bookId,
      connected = local.settings.connected;
    const expectedState = JSON.stringify(local.state);
    toast("Читаем XLSX…");
    let response;
    if (connected) {
      if (local.pending.length)
        throw Error(
          "Перед импортом отправьте изменения и разрешите конфликты синхронизации.",
        );
      response = await fileRequest(`/api/books/${bookId}/import`, {
        method: "POST",
        body: file,
      });
    } else {
      const form = new FormData();
      form.set("file", file);
      form.set(
        "state",
        fileJSON({
          accounts: local.state.accounts,
          categories: local.state.categories,
        }),
      );
      response = await fileRequest("/api/local-files/preview", {
        method: "POST",
        body: form,
      });
    }
    const proposal = await response.json();
    if (
      proposal.applied ||
      (!connected &&
        (await db.meta(`local-import:${bookId}:${proposal.fileHash}`)))
    ) {
      toast("Этот файл уже импортирован");
      return;
    }
    if (!connected) {
      if (!/^[a-f0-9]{64}$/.test(proposal.fileHash))
        throw Error("Некорректный ответ сервера импорта");
      const counts = new Map();
      for (const entry of local.state.entries.filter((x) => !x.deleted)) {
        const key = entrySignature(entry);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      proposal.duplicates = [];
      for (const entry of proposal.entries) {
        const key = entrySignature(entry),
          count = counts.get(key) || 0;
        if (count) {
          proposal.duplicates.push(entry.id);
          counts.set(key, count - 1);
        }
      }
    }
    if ((await db.meta("settings")).bookId !== bookId)
      throw Error("Книга переключена. Откройте файл заново.");
    const catalogs = {
      accounts: [...local.state.accounts],
      categories: [...local.state.categories],
    };
    for (const command of proposal.commands)
      if (command.entity !== "entry")
        catalogs[command.entity === "account" ? "accounts" : "categories"].push(
          command.data,
        );
    const label = (entry) =>
      entry.kind === "transfer"
        ? catalogs.accounts.find((x) => x.id === entry.accountId)?.name +
          " → " +
          catalogs.accounts.find((x) => x.id === entry.toAccountId)?.name
        : catalogs.categories.find((x) => x.id === entry.categoryId)?.name ||
          "Категория";
    modal(
      "Проверка импорта",
      `<p class="small">${esc(file.name)} · ${proposal.entries.length} операций. Новых счетов: ${proposal.newAccounts}, категорий: ${proposal.newCategories}. Возможных повторов: ${proposal.duplicates.length}.</p>${proposal.errors.length ? `<div class="error-banner spaced">${proposal.errors.map(esc).join("<br>")}</div>` : ""}<form><div class="receipt-lines spaced">${proposal.entries.map((entry) => `<div><div class="row between"><span>${esc(entry.date)}${entry.time ? " · " + esc(entry.time) : ""}</span><strong>${rub(cents(entry.amount))}</strong></div><p>${esc(label(entry))}</p>${entry.note ? `<p class="small">${esc(entry.note)}</p>` : ""}${proposal.duplicates.includes(entry.id) ? `<label><input name="duplicates" type="checkbox" value="${entry.id}">Возможный повтор — добавить еще раз</label>` : ""}</div>`).join("")}</div><p class="form-error" role="alert"></p><button class="primary full spaced" type="submit" ${proposal.errors.length ? "disabled" : ""}>Импортировать</button></form>`,
      async (data) => {
        if (proposal.errors.length)
          throw Error("Сначала исправьте ошибки файла");
        const settings = await db.meta("settings");
        if (settings.bookId !== bookId || settings.connected !== connected)
          throw Error(
            "Книга или режим синхронизации изменились. Откройте файл заново.",
          );
        let result;
        if (connected) {
          result = await api(`/api/books/${bookId}/import/${proposal.id}`, {
            includeDuplicates: data.getAll("duplicates"),
          });
          await sync();
        } else {
          const included = new Set(data.getAll("duplicates"));
          const commands = proposal.commands.filter(
            (command) =>
              command.entity !== "entry" ||
              !proposal.duplicates.includes(command.data.id) ||
              included.has(command.data.id),
          );
          const entries = commands.filter((x) => x.entity === "entry");
          const targetState = {
            ...catalogs,
            entries: [...local.state.entries, ...entries.map((x) => x.data)],
          };
          if (
            targetState.accounts.length > 100 ||
            targetState.categories.length > 500 ||
            targetState.entries.length > 50000
          )
            throw Error(
              "Лимит книги: 100 счетов, 500 категорий, 50 000 операций",
            );
          for (const entry of entries) validateEntry(entry.data, targetState);
          result = await db.saveMany(
            commands.map((x) => ({ entity: x.entity, data: x.data })),
            bookId,
            { hash: proposal.fileHash, expectedState, count: entries.length },
          );
        }
        dialog.close();
        await refresh();
        backgroundSync();
        toast(
          result.alreadyApplied
            ? "Файл уже импортирован"
            : `Добавлено: ${result.imported}`,
        );
      },
    );
  } finally {
    importFile.busy = false;
  }
}
async function processAI() {
  if (
    processAI.busy ||
    !navigator.onLine ||
    !current.settings.connected ||
    current.settings.revoked
  )
    return;
  processAI.busy = true;
  try {
    const queue = (await db.meta("ai-queue")) || [];
    for (const item of queue) {
      if (item.bookId !== current.settings.bookId) continue;
      const target = document.querySelector("#ai-status");
      if (target)
        target.innerHTML =
          '<span class="checking"></span> Помощник обрабатывает запрос…';
      const response = await api(
        `/api/books/${item.bookId}/assistant`,
        item.input,
      );
      const results = (await db.meta("ai-results")) || [];
      if (!results.some((x) => x.id === item.input.id))
        results.push({
          id: item.input.id,
          bookId: item.bookId,
          result: response,
          prompt: item.input.text,
          saved: false,
        });
      await db.setMeta("ai-results", results.slice(-20));
      const latest = (await db.meta("ai-queue")) || [];
      await db.setMeta(
        "ai-queue",
        latest.filter((x) => x.input.id !== item.input.id),
      );
      aiResults = results;
      await refresh();
    }
  } catch (e) {
    const target = document.querySelector("#ai-status");
    if (target) target.textContent = e.message + " Запрос остался в очереди.";
  } finally {
    processAI.busy = false;
  }
}
async function aiReview(id, asOne = false) {
  const bookId = current.settings.bookId;
  const saved = aiResults.find((x) => x.id === id);
  if (!saved || saved.bookId !== current.settings.bookId) return;
  if (saved.saved) {
    location.hash = "entries";
    return;
  }
  const draft = asOne
    ? [
        {
          ...saved.result.entries[0],
          amount:
            saved.result.total ||
            decimal(
              saved.result.entries.reduce((sum, e) => sum + cents(e.amount), 0),
            ),
          note: "Чек одной суммой",
        },
      ]
    : saved.result.entries.map((x) => ({ ...x }));
  modal(
    saved.result.receipt ? "Проверка чека" : "Подготовленные операции",
    `<form>${saved.result.receipt && draft.length > 1 ? btn("receipt-one", "Сохранить одной суммой", "secondary full") : ""}<div class="receipt-lines">${draft
      .map(
        (e, i) =>
          `<div><p>${esc(e.note || "Операция " + (i + 1))}</p><label>Сумма</label><input name="amount${i}" inputmode="decimal" value="${esc(e.amount)}" required><div class="form-grid"><div><label>Дата</label><input name="date${i}" type="date" value="${esc(e.date)}" required></div><div><label>Время</label><input name="time${i}" type="time" value="${esc(e.time || "")}" step="60"></div></div><label>${e.kind === "transfer" ? "Откуда" : "Счет"}</label><select name="account${i}">${opts(
            current.state.accounts.filter((x) => !x.deleted),
            e.accountId,
          )}</select>${
            e.kind === "transfer"
              ? `<label>Куда</label><select name="toAccount${i}">${opts(
                  current.state.accounts.filter((x) => !x.deleted),
                  e.toAccountId,
                )}</select>`
              : `<label>Категория</label><select name="category${i}"><option value="">Выберите категорию</option>${opts(
                  current.state.categories.filter(
                    (x) => !x.deleted && x.kind === e.kind,
                  ),
                  e.categoryId,
                )}</select>`
          }</div>`,
      )
      .join(
        "",
      )}</div><p class="form-error"></p><div class="form-actions"><button class="primary" type="submit">Сохранить (${draft.length})</button></div></form>`,
    async (data) => {
      let total = 0;
      for (let i = 0; i < draft.length; i++) {
        const e = draft[i];
        e.amount = decimal(cents(data.get("amount" + i)));
        total += cents(e.amount);
        e.date = data.get("date" + i);
        e.time = data.get("time" + i) || "";
        e.accountId = data.get("account" + i);
        e.categoryId = e.kind === "transfer" ? "" : data.get("category" + i);
        e.toAccountId = e.kind === "transfer" ? data.get("toAccount" + i) : "";
        e.note ||= "";
        e.tags ||= "";
        validateEntry(e, current.state);
      }
      if (saved.result.total && cents(saved.result.total) !== total)
        throw Error(
          "Сумма строк не совпадает с итогом чека: " +
            saved.result.total +
            " ₽",
        );
      await db.saveMany(
        draft.map((data) => ({ entity: "entry", data })),
        bookId,
      );
      saved.saved = true;
      await db.setMeta("ai-results", aiResults);
      dialog.close();
      await refresh();
      toast("Операции сохранены на устройстве");
      backgroundSync();
    },
  );
  dialog
    .querySelector("[data-action=receipt-one]")
    ?.addEventListener("click", () => aiReview(id, true));
}
async function imageAttachment(file) {
  if (file.size > 15 << 20) throw Error("Фото слишком большое");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  aiAttachment = {
    image: canvas.toDataURL("image/jpeg", 0.82),
    label: "Фото чека · " + file.name,
  };
  const target = document.querySelector("#ai-attachment");
  if (target) target.textContent = aiAttachment.label;
}
async function recordAudio() {
  if (recording) {
    recording.stop();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
    throw Error("Запись недоступна. Используйте диктовку клавиатуры или текст");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const recorder = new MediaRecorder(stream),
    chunks = [];
  recording = recorder;
  const started = Date.now();
  document.querySelector("#ai-attachment").textContent =
    "Идет запись… Нажмите микрофон, чтобы закончить";
  const timeout = setTimeout(
    () => recorder.state === "recording" && recorder.stop(),
    55000,
  );
  recorder.ondataavailable = (event) => chunks.push(event.data);
  recorder.onstop = async () => {
    clearTimeout(timeout);
    stream.getTracks().forEach((t) => t.stop());
    recording = null;
    try {
      const context = new AudioContext(),
        decoded = await context.decodeAudioData(
          await new Blob(chunks, { type: recorder.mimeType }).arrayBuffer(),
        );
      const offline = new OfflineAudioContext(
        1,
        Math.ceil(decoded.duration * 16000),
        16000,
      );
      const source = offline.createBufferSource();
      source.buffer = decoded;
      source.connect(offline.destination);
      source.start();
      const mono = await offline.startRendering();
      await context.close();
      const samples = mono.getChannelData(0),
        buffer = new ArrayBuffer(44 + samples.length * 2),
        data = new DataView(buffer);
      const text = (offset, string) =>
        [...string].forEach((c, i) =>
          data.setUint8(offset + i, c.charCodeAt(0)),
        );
      text(0, "RIFF");
      data.setUint32(4, buffer.byteLength - 8, true);
      text(8, "WAVEfmt ");
      data.setUint32(16, 16, true);
      data.setUint16(20, 1, true);
      data.setUint16(22, 1, true);
      data.setUint32(24, 16000, true);
      data.setUint32(28, 32000, true);
      data.setUint16(32, 2, true);
      data.setUint16(34, 16, true);
      text(36, "data");
      data.setUint32(40, samples.length * 2, true);
      samples.forEach((s, i) =>
        data.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true),
      );
      let binary = "";
      const bytes = new Uint8Array(buffer);
      for (let offset = 0; offset < bytes.length; offset += 8192)
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
      aiAttachment = {
        audio: btoa(binary),
        label: `Голос · ${Math.round((Date.now() - started) / 1000)} сек.`,
      };
      const el = document.querySelector("#ai-attachment");
      if (el) el.textContent = aiAttachment.label;
    } catch (e) {
      fail(e);
    }
  };
  recorder.start();
}

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  Promise.resolve(
    (async () => {
      if (
        dialog.contains(target) &&
        dialog.dataset.bookId !== (await db.meta("settings")).bookId &&
        action !== "close"
      )
        throw Error(
          "Книга переключена в другой вкладке. Закройте окно и обновите экран",
        );
      switch (action) {
        case "close":
          dialog.close();
          break;
        case "new-entry":
          entryForm();
          break;
        case "edit-entry":
          entryForm(
            current.state.entries.find((x) => x.id === target.dataset.id),
          );
          break;
        case "delete-entry":
          if (
            confirm(
              current.settings.connected
                ? "Удалить операцию? Изменение будет отправлено участникам книги."
                : "Удалить операцию из локального учета?",
            )
          ) {
            const item = current.state.entries.find(
              (x) => x.id === target.dataset.id,
            );
            await db.save(
              "entry",
              { ...item, deleted: true },
              dialog.dataset.bookId,
            );
            dialog.close();
            await refresh();
            backgroundSync();
          }
          break;
        case "prev":
        case "next": {
          const d = new Date(month + "-15T12:00:00");
          d.setMonth(d.getMonth() + (action === "prev" ? -1 : 1));
          month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
          render();
          break;
        }
        case "account-filter":
          account = target.dataset.id;
          render();
          break;
        case "category-filter":
          category = target.dataset.id;
          location.hash = "entries";
          break;
        case "clear-category":
          category = "";
          render();
          break;
        case "all-entries":
          category = "";
          kind = "";
          location.hash = "entries";
          break;
        case "new-account":
          catalogForm("account");
          break;
        case "edit-account":
          catalogForm("account", target.dataset.id);
          break;
        case "new-category":
          catalogForm("category");
          break;
        case "edit-category":
          catalogForm("category", target.dataset.id);
          break;
        case "archive-catalog":
          if (
            confirm("Переместить в архив? Исторические операции сохранятся.")
          ) {
            const source =
              target.dataset.entity === "account"
                ? current.state.accounts
                : current.state.categories;
            await db.save(
              target.dataset.entity,
              {
                ...source.find((x) => x.id === target.dataset.id),
                deleted: true,
              },
              dialog.dataset.bookId,
            );
            dialog.close();
            await refresh();
            backgroundSync();
          }
          break;
        case "sync":
          target.disabled = true;
          try {
            await sync();
            await refresh();
            toast(
              current.settings.connected
                ? "Синхронизация выполнена"
                : "Записи хранятся на этом устройстве",
            );
          } finally {
            target.disabled = false;
          }
          break;
        case "connect":
          await connect();
          break;
        case "join":
          await ensureUser();
          promptForm(
            "Присоединиться к книге",
            '<p class="small">Текущая книга будет сохранена в локальном архиве резервной копии.</p><label>Одноразовый код</label><input name="code" maxlength="8" minlength="8" autocapitalize="characters" autocomplete="off" required>',
            async (data) => {
              if (
                !confirm(
                  "Переключиться на общую книгу? Текущие локальные данные сохранятся в архиве резервной копии.",
                )
              )
                return;
              const result = await api("/api/join", { code: data.get("code") });
              const snapshot = await api(`/api/books/${result.bookId}/sync`);
              await db.switchBook(
                {
                  ...current.settings,
                  bookId: result.bookId,
                  bookName: "Общая книга",
                  connected: true,
                  userId: me.user.id,
                  nickname: me.user.nickname,
                  revoked: false,
                },
                snapshot,
              );
              dialog.close();
              await refresh();
              await loadMe();
            },
          );
          break;
        case "recover":
          promptForm(
            "Восстановить вход",
            '<p class="small">Вставьте личный ключ или содержимое QR.</p><label>Ключ восстановления</label><textarea name="key" required autocomplete="off" spellcheck="false"></textarea>',
            async (data) => {
              await api("/api/recover", { key: data.get("key") });
              me = await api("/api/me");
              if (me.books.length) {
                const book = me.books[0];
                const snapshot = await api(`/api/books/${book.id}/sync`);
                await db.switchBook(
                  {
                    ...current.settings,
                    bookId: book.id,
                    bookName: book.name,
                    connected: true,
                    userId: me.user.id,
                    nickname: me.user.nickname,
                    revoked: false,
                  },
                  snapshot,
                );
              } else
                await db.setMeta("settings", {
                  ...current.settings,
                  connected: false,
                  userId: me.user.id,
                  nickname: me.user.nickname,
                });
              dialog.close();
              await refresh();
              await loadMe();
              toast("Вход восстановлен");
            },
          );
          break;
        case "members":
          await members();
          break;
        case "invite": {
          const invite = await api(
            `/api/books/${current.settings.bookId}/invite`,
            {},
          );
          modal(
            "Приглашение",
            `<p class="small">Код действует 15 минут и подключает одного участника.</p><p class="key-box mono">${esc(invite.code)}</p><p class="small">На втором устройстве: Настройки → Присоединиться по коду.</p>`,
          );
          break;
        }
        case "remove-member":
          if (confirm("Удалить участника из общей книги?")) {
            await api(
              `/api/books/${current.settings.bookId}/members/${target.dataset.id}`,
              null,
              "DELETE",
            );
            await members();
          }
          break;
        case "nickname":
          promptForm(
            "Ваше имя",
            `<label>Имя участника</label><input name="nickname" value="${esc(current.settings.nickname)}" maxlength="80" required>`,
            async (data) => {
              await api("/api/me", { nickname: data.get("nickname") }, "PATCH");
              dialog.close();
              await loadMe();
            },
          );
          break;
        case "recovery":
          if (
            confirm("Создать новый ключ? Старый ключ и QR перестанут работать.")
          ) {
            const result = await api("/api/recovery-key", {});
            await showKey(result.recoveryKey);
          }
          break;
        case "sessions": {
          const sessions = await api("/api/sessions");
          modal(
            "Устройства",
            sessions
              .map(
                (s) =>
                  `<div class="setting-row"><span class="grow">${s.current ? "Это устройство" : "Другая сессия"}<p class="small">${esc(new Date(s.createdAt).toLocaleDateString("ru-RU"))}</p></span>${!s.current ? btn("revoke-session", "Отозвать", "text-button", `data-id="${s.id}"`) : ""}</div>`,
              )
              .join(""),
          );
          break;
        }
        case "revoke-session":
          await api("/api/sessions/" + target.dataset.id, null, "DELETE");
          target.closest(".setting-row").remove();
          break;
        case "integrations":
          await integrations();
          break;
        case "revoke-integration":
          await api(
            `/api/books/${current.settings.bookId}/integrations/${target.dataset.id}`,
            null,
            "DELETE",
          );
          await integrations();
          break;
        case "logout":
          if (
            confirm(
              "Выйти и очистить текущую локальную книгу? Копия будет сохранена в локальном архиве. Сохраните личный ключ для возврата.",
            )
          ) {
            await api("/api/logout", {});
            await db.switchBook(
              {
                bookId: crypto.randomUUID(),
                bookName: "Личный учет",
                connected: false,
                nickname: "Я",
                revision: 0,
              },
              { state: initialState(), revision: 0 },
            );
            me = null;
            await refresh();
          }
          break;
        case "conflicts":
          await conflicts();
          break;
        case "keep-local":
        case "keep-server":
          await db.resolveConflict(
            target.dataset.entity,
            target.dataset.id,
            action === "keep-local",
            dialog.dataset.bookId,
          );
          dialog.close();
          await refresh();
          backgroundSync();
          break;
        case "archives": {
          const archives = (await db.backup()).meta.filter((x) =>
            x.id.startsWith("archive:"),
          );
          modal(
            "Локальные архивы",
            archives
              .map(
                (x) =>
                  `<div class="setting-row"><span class="grow">${esc(x.value.settings?.bookName || "Книга")}</span>${btn("download-archive", "Скачать копию", "text-button", `data-id="${esc(x.id)}"`)}</div>`,
              )
              .join("") ||
              '<p class="small">Архивов пока нет. Они создаются при переключении книги.</p>',
          );
          break;
        }
        case "download-archive": {
          const archive = await db.meta(target.dataset.id);
          download(
            new Blob(
              [
                JSON.stringify({
                  format: "finance-backup-v2",
                  base: archive.base,
                  outbox: archive.pending,
                  meta: [{ id: "settings", value: archive.settings }],
                }),
              ],
              { type: "application/json" },
            ),
            "finance-archive.json",
          );
          break;
        }
        case "backup":
          download(
            new Blob([JSON.stringify(await db.backup())], {
              type: "application/json",
            }),
            "finance-backup-" + today() + ".json",
          );
          break;
        case "restore":
          chooseFile(".json", async (file) => {
            if (file.size > 30 << 20) throw Error("Копия слишком большая");
            if (
              confirm(
                "Заменить локальные данные резервной копией? Сначала скачайте текущую копию.",
              )
            ) {
              await db.restore(JSON.parse(await file.text()));
              await refresh();
              toast("Локальная копия восстановлена");
            }
          });
          break;
        case "storage": {
          const granted = await navigator.storage?.persist?.();
          toast(
            granted
              ? "Постоянное хранение разрешено"
              : "Браузер не предоставил постоянное хранение. Регулярно синхронизируйте записи.",
          );
          break;
        }
        case "diagnostics": {
          const estimate = await navigator.storage?.estimate?.(),
            persistent = await navigator.storage?.persisted?.();
          modal(
            "Диагностика",
            `<div class="stack"><p>Первый локальный экран: <b>${Math.round(readyMs)} мс</b></p><p>Операций в книге: ${current.state.entries.filter((e) => !e.deleted).length}</p><p>Ожидают отправки: ${current.pending.length}</p><p>Постоянное хранение: ${persistent ? "да" : "не предоставлено"}</p><p>Занято: ${Math.round((estimate?.usage || 0) / 1024)} КиБ</p><p class="small">Время измерено от начала навигации до готовности локального экрана. Это один запуск, не p95.</p><a href="/benchmark.html">Отдельный тест на 10 000 операций</a></div>`,
          );
          break;
        }
        case "import":
          if (!navigator.onLine)
            throw Error(
              "Для разбора XLSX нужен сервер. Повторите после подключения к сети.",
            );
          chooseFile(".xlsx", importFile);
          break;
        case "export":
          target.disabled = true;
          try {
            await exportFile();
          } finally {
            target.disabled = false;
          }
          break;
        case "suggestion":
          aiText = target.dataset.text;
          document.querySelector("#ai-text").value = target.dataset.text;
          document.querySelector("#ai-text").focus();
          break;
        case "ai-photo":
          chooseFile("image/*", imageAttachment);
          break;
        case "ai-record":
          await recordAudio();
          break;
        case "ai-clear":
          aiAttachment = null;
          document.querySelector("#ai-attachment").textContent = "";
          break;
        case "ai-review":
          await aiReview(target.dataset.id);
          break;
      }
    })(),
  ).catch(fail);
});
document.addEventListener("input", (event) => {
  if (event.target.id === "ai-text") {
    aiText = event.target.value;
    clearTimeout(draftTimer);
    const book = draftBook,
      text = aiText;
    draftTimer = setTimeout(
      () => db.setMeta("ai-draft:" + book, text).catch(fail),
      300,
    );
  }
  if (event.target.id === "search") {
    query = event.target.value;
    document.querySelector("#entries-list").innerHTML = entryList();
    document.querySelector("#list-total").textContent =
      "Записей: " + selectedEntries().length;
  }
});
document.addEventListener("change", (event) => {
  if (event.target.id === "kind-filter") {
    kind = event.target.value;
    render();
  }
});
document.addEventListener("submit", async (event) => {
  if (event.target.id !== "ai-form") return;
  event.preventDefault();
  try {
    const text = document.querySelector("#ai-text").value.trim();
    if (!text && !aiAttachment)
      throw Error("Напишите сообщение или добавьте вложение");
    const bookId = current.settings.bookId;
    const previous = aiResults
      .filter(
        (x) =>
          x.bookId === bookId &&
          x.prompt &&
          x.prompt.length < 2000 &&
          x.result.text?.length < 2000,
      )
      .slice(-2)
      .flatMap((x) => [
        { role: "user", content: x.prompt },
        { role: "assistant", content: x.result.text },
      ]);
    const input = {
      id: crypto.randomUUID(),
      text,
      date: today(),
      accountId: account || current.state.accounts.find((x) => !x.deleted)?.id,
      previous,
      ...(aiAttachment?.image ? { image: aiAttachment.image } : {}),
      ...(aiAttachment?.audio ? { audio: aiAttachment.audio } : {}),
    };
    const queue = (await db.meta("ai-queue")) || [];
    queue.push({ bookId, input });
    await db.setMeta("ai-queue", queue);
    clearTimeout(draftTimer);
    await db.setMeta("ai-draft:" + bookId, "");
    if (draftBook === bookId) {
      aiText = "";
      aiAttachment = null;
    }
    await refresh();
    toast(
      navigator.onLine
        ? "Запрос отправляется"
        : "Запрос сохранен до подключения",
    );
    await sync();
    await processAI();
  } catch (e) {
    fail(e);
  }
});
window.addEventListener("hashchange", () => {
  view = ["overview", "entries", "assistant", "settings"].includes(
    location.hash.slice(1),
  )
    ? location.hash.slice(1)
    : "overview";
  render();
  window.scrollTo(0, 0);
});
window.addEventListener("finance-updated", () => refresh().catch(fail));
window.addEventListener("finance-error", (event) => {
  if (event.detail.status === 403 || event.detail.status === 401)
    fail(event.detail);
});
window.addEventListener("online", () => {
  refresh().catch(fail);
  backgroundSync();
});
window.addEventListener("offline", () => refresh().catch(fail));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) backgroundSync();
});
async function start() {
  if (!isSecureContext || !crypto.randomUUID || !indexedDB)
    throw Error(
      "Для офлайн-приложения нужен HTTPS или localhost. Откройте адрес HTTPS из инструкции запуска.",
    );
  await db.initialize();
  aiResults = (await db.meta("ai-results")) || [];
  await refresh();
  requestAnimationFrame(() => {
    readyMs = performance.now();
    window.__financeReady = {
      ms: readyMs,
      entries: current.state.entries.length,
    };
    performance.mark("finance-ready");
  });
  try {
    if ("serviceWorker" in navigator) {
      swRegistration = await navigator.serviceWorker.register("/sw.js");
      swRegistration.addEventListener("updatefound", () => {
        const worker = swRegistration.installing;
        worker?.addEventListener("statechange", () => {
          if (
            worker.state === "installed" &&
            navigator.serviceWorker.controller
          )
            toast(
              "Новая версия готова. Закройте приложение и откройте снова после сохранения.",
            );
        });
      });
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        offlineReady,
      );
    }
  } catch (error) {
    console.info("Offline cache unavailable", error);
    toast(
      "Офлайн-запуск пока недоступен. Проверьте соединение и настройки браузера.",
    );
  }
  setTimeout(() => {
    backgroundSync();
    loadMe();
  }, 100);
  setInterval(backgroundSync, 30000);
}
start().catch((error) => {
  root.innerHTML = `<main class="boot"><span class="brand-mark">₽</span><h2>Не удалось открыть учет</h2><p class="small">${esc(error.message)}</p><button class="primary" id="retry">Повторить</button></main>`;
  document.querySelector("#retry").onclick = () => location.reload();
});
