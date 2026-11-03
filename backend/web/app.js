import { APP_VERSION } from "./release.js";
import { paths, iconNames, iconGroups } from "./icons.js";
import * as db from "./db.js";
import * as chat from "./chat-db.js";
import { api, sync, syncChat, loadChatAudio } from "./sync.js";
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
  periodRange, shiftPeriod, periodEntries,
  derivedID,
} from "./model.js";

const root = document.querySelector("#app"),
  dialog = document.querySelector("#modal");
let current,
  me,
  view = location.hash.slice(1) || "overview",
  selection = periodRange("month"),
  ringKind = "expense",
  pageIndex = 0,
  highlighted = new Set(),
  account = "",
  kind = "",
  query = "",
  category = "",
  toastTimer,
  aiAttachment = null,
  aiResults = [],
  aiQueue = [],
  aiInFlight = "",
  aiText = "",
  draftBook = "",
  draftTimer,
  recording = null,
  attachmentBusy = false,
  recordingStarted = 0,
  recordingTimer,
  cancelRecording = false,
  readyMs = 0,
  swRegistration,
  entryReturn = null,
  updateReady = false,
  applyingUpdate = false;
let chatMessages=[],chatMore=false,chatLimit=50,chatScope="",selectedMessages=new Set(),selectingMessages=false,editingCategory="",
  quotedMessages=[],chatContext=null,legacyView=false,legacyRows=[],submittingAI=false,recordingDone,resolveRecording;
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
      node.style.color = "#F2F5F3";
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
  (dialog.open ? dialog : document.body).append(el);
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 5000);
}
function fail(error) {
  toast(error?.message || String(error));
}
let refreshing, refreshAgain=false;
function refresh() {
  refreshAgain=true;
  if(!refreshing)refreshing=(async()=>{
    do {refreshAgain=false;await refreshView();} while(refreshAgain);
  })().finally(()=>{refreshing=null;});
  return refreshing;
}
async function refreshView() {
  current = await db.load();
  if (draftBook !== current.settings.bookId) {
    draftBook = current.settings.bookId;
    aiText = (await db.meta("ai-draft:" + draftBook)) || "";
    aiAttachment = null;
    entryReturn = (await db.meta("entry-draft:" + draftBook)) || null;
  }
  aiQueue = ((await db.meta("ai-queue")) || []).filter(x => x.bookId === current.settings.bookId);
  aiQueue=aiQueue.filter(x=>!x.ownerId || x.ownerId===current.settings.userId);
  current.settings.aiPending = aiQueue.length;
  aiResults = (await db.meta("ai-results")) || [];
  const scope=chat.scopeOf(current.settings);
  if(chatScope!==scope){chatScope=scope;chatLimit=50;selectedMessages.clear();selectingMessages=false;editingCategory="";quotedMessages=[];legacyView=false;categoryDrafts.clear();}
  if(view==="assistant"){
    const page=await chat.messages(current.settings,chatLimit);chatMessages=page.messages;chatMore=page.more;
    const context=await db.meta("ai-context:"+current.settings.bookId);
    chatContext=context?.pending&&context.userId===current.settings.userId?context:null;
    if(legacyView)legacyRows=await legacyMessages();
    const quotes=await Promise.all(quotedMessages.map(m=>chat.message(current.settings,m.id)));
    quotedMessages=quotes.filter(m=>m&&!m.deleted);
  }
  render();
}
function selectedEntries(history = view === "entries") {
  return periodEntries(current.state.entries, selection, account)
    .filter(e => !history || ((!kind || e.kind === kind) && (!category || e.categoryId === category) &&
      (!query || `${e.note} ${e.tags} ${categoryInfo(e.categoryId)?.name || ""}`.toLocaleLowerCase().includes(query.toLocaleLowerCase()))))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.time || "").localeCompare(a.time || "") || b.id.localeCompare(a.id));
}
function periodLabel(value = selection) {
  if (value.mode === "all") return "Всё время";
  if (value.mode === "month") return new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" }).format(new Date(value.from + "T12:00:00"));
  if (value.mode === "year") return value.from.slice(0, 4);
  if (value.from === value.to) return dayLabel(value.from);
  return `${value.from.split("-").reverse().join(".")} — ${value.to.split("-").reverse().join(".")}`;
}
function period() {
  return `<div class="period">${selection.mode !== "all" ? btn("prev", icon("left"), "icon-button", 'aria-label="Предыдущий период"') : ""}${btn("period", esc(periodLabel()), "period-label", 'aria-label="Выбрать период"')}${selection.mode !== "all" ? btn("next", icon("right"), "icon-button", 'aria-label="Следующий период"') : ""}</div>`;
}
function periodForm(mode = selection.mode) {
  const value = { ...selection, mode };
  modal("Выбор периода", `<form><label for="period-mode">Период</label><select id="period-mode" name="mode">${[["day","День"],["week","Неделя"],["month","Месяц"],["year","Год"],["range","Период"],["all","Всё время"]].map(([id,label]) => `<option value="${id}" ${id === value.mode ? "selected" : ""}>${label}</option>`).join("")}</select><div id="period-anchor"><label for="period-date">Дата</label><input id="period-date" name="anchor" type="date" value="${esc(value.anchor)}"></div><div id="period-range" class="form-grid"><div><label for="period-from">С</label><input id="period-from" name="from" type="date" value="${value.from || today()}"></div><div><label for="period-to">По</label><input id="period-to" name="to" type="date" value="${value.to || today()}"></div></div><p class="small spaced" id="period-preview"></p><p class="small spaced">Экспорт: все типы операций · ${account ? esc(accountName(account)) : "все счета"}</p><p class="form-error"></p><div class="form-actions"><button class="primary" type="submit">Применить</button>${btn("period-export", "Выгрузить XLSX", "secondary")}</div></form>`, async data => {
    selection = periodRange(data.get("mode"), data.get("anchor") || today(), data.get("from"), data.get("to"));
    pageIndex = 0; dialog.close(); render();
  });
  const form = dialog.querySelector("form");
  const read = () => { const data = new FormData(form); return periodRange(data.get("mode"), data.get("anchor") || today(), data.get("from"), data.get("to")); };
  const update = () => {
    const mode = form.elements.mode.value;
    dialog.querySelector("#period-anchor").hidden = ["range", "all"].includes(mode);
    dialog.querySelector("#period-range").hidden = mode !== "range";
    try { dialog.querySelector("#period-preview").textContent = periodLabel(read()); } catch { dialog.querySelector("#period-preview").textContent = "Проверьте даты"; }
  };
  form.addEventListener("change", update); update();
  dialog.querySelector('[data-action="period-export"]').addEventListener("click", async event => {
    event.stopPropagation(); const button = event.currentTarget; button.disabled = true;
    try { const chosen = read(); await exportFile(chosen); selection = chosen; pageIndex = 0; dialog.close(); render(); }
    catch (error) { form.querySelector(".form-error").textContent = error.message; }
    finally { button.disabled = false; }
  });
}
async function revealEntries(ids, bookId, background = false) {
  await refresh();
  if (current.settings.bookId !== bookId) return;
  const added = current.state.entries.filter(e => ids.includes(e.id) && !e.deleted);
  if (!added.length) return;
  if (typeof background === "function" ? background() : background) { notifyEntries(ids, bookId); return; }
  const dates = added.map(e => e.date).sort();
  if (!periodEntries(added, selection).length || added.some(e => !periodEntries([e], selection).length))
    selection = periodRange("range", dates[0], dates[0], dates.at(-1));
  account = kind = category = query = ""; view = "entries"; location.hash = "entries";
  highlighted = new Set(ids);
  const sorted = selectedEntries(); pageIndex = Math.floor(Math.max(0, sorted.findIndex(e => highlighted.has(e.id))) / 100);
  render(); requestAnimationFrame(() => document.querySelector(".entry.just-added")?.scrollIntoView({ block: "center", behavior: "smooth" }));
  setTimeout(() => { highlighted.clear(); document.querySelectorAll(".just-added").forEach(el => el.classList.remove("just-added")); }, 6000);
}
function notifyEntries(ids, bookId) {
  toast("Добавлено операций: " + ids.length);
  const link = document.createElement("button"); link.textContent = "Показать"; link.className = "text-button";
  link.onclick = () => revealEntries(ids, bookId).catch(fail); document.querySelector("#toast").append(" ", link);
}
function empty(
  title = "Пока нет операций",
  text = "Добавьте первый расход или доход.<br>Запись сохранится, даже если нет сети.",
) {
  return `<div class="empty"><div class="category-icon">${icon("wallet")}</div><h3>${title}</h3><p>${text}</p></div>`;
}
function entryHTML(e) {
  const cat = categoryInfo(e.categoryId);
  return `<button class="entry ${highlighted.has(e.id) ? "just-added" : ""}" data-action="edit-entry" data-id="${e.id}">${coloredIcon(cat, e.kind === "transfer" ? "transfer" : undefined)}<span class="grow"><span class="entry-name">${esc(e.kind === "transfer" ? accountName(e.accountId) + " → " + accountName(e.toAccountId) : cat?.name || "Без категории")}</span><span class="entry-sub">${e.time ? `<time datetime="${esc(e.date)}T${esc(e.time)}">${esc(e.time)}</time> · ` : ""}${esc(e.note || accountName(e.accountId))}${e.author && e.author !== "local" ? " · " + esc(current.settings.members?.find((m) => m.id === e.author)?.nickname || "Участник") : ""}</span></span><span><span class="entry-sum ${e.kind}">${e.kind === "income" ? "+" : e.kind === "expense" ? "−" : ""}${rub(cents(e.amount))}</span>${e._pending ? `<span class="pending">${e._issue ? "Требует внимания" : "Ожидает отправки"}</span>` : ""}</span></button>`;
}
function expenseChart(groups, total, label = "Расходы") {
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
  return `<div class="expense-chart" role="img" aria-label="${label} по категориям: ${esc(rub(total))}"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="chart-track" cx="60" cy="60" r="48"/><circle class="chart-guide" cx="60" cy="60" r="35" stroke-dasharray="3 2"/>${arcs}</svg><div class="chart-total"><span class="small">${label}</span><strong>${rub(total)}</strong></div></div>`;
}
function overview() {
  const entries = selectedEntries(false), totals = summarize(current.state, entries), groups = new Map();
  for (const entry of entries) if (entry.kind === ringKind) groups.set(entry.categoryId, (groups.get(entry.categoryId) || 0) + cents(entry.amount));
  const sorted = [...groups].sort((a,b) => b[1] - a[1]), total = totals[ringKind], label = ringKind === "expense" ? "Расходы" : "Доходы";
  const ranges = [["day","День"],["week","Неделя"],["month","Месяц"],["year","Год"],["range","Период"]];
  return `<div class="overview"><h1 class="visually-hidden">Ваши финансы</h1><div class="overview-kind">${btn("ring-expense", "Расходы", ringKind === "expense" ? "active" : "")}${btn("ring-income", "Доходы", ringKind === "income" ? "active" : "")}</div><section class="overview-chart-panel"><div class="period-shortcuts" aria-label="Быстрый выбор периода">${ranges.map(([mode,text])=>btn("period-mode",text,selection.mode === mode || (mode === "range" && selection.mode === "all") ? "active" : "",`data-mode="${mode}" aria-pressed="${selection.mode === mode || (mode === "range" && selection.mode === "all")}"`)).join("")}</div>${period()}<div class="overview-ring">${expenseChart(sorted, total, label)}${btn("new-entry",icon("plus"),"chart-add",'aria-label="Добавить"')}</div><div class="period-totals"><span>Доходы <strong>${rub(totals.income)}</strong></span><span>Расходы <strong>${rub(totals.expense)}</strong></span></div></section><section class="overview-categories" aria-label="${label} по категориям">${sorted.length ? sorted.map(([id,sum]) => { const c = categoryInfo(id); return `<button class="category-row" data-action="category-filter" data-id="${esc(id)}">${coloredIcon(c)}<span class="category-label">${esc(c?.name || "Категория")}</span><span class="category-percent">${Math.round(sum / total * 100)}%</span><span class="cat-sum">${rub(sum)}</span></button>`; }).join("") : `<p class="small chart-empty">${label === "Расходы" ? "Расходов" : "Доходов"} за этот период нет</p>`}</section></div>`;
}
function entryList() {
  const entries = selectedEntries();
  pageIndex = Math.min(pageIndex, Math.max(0, Math.ceil(entries.length / 100) - 1));
  let day = "";
  return `${
    entries
      .slice(pageIndex * 100, (pageIndex + 1) * 100)
      .map((e) => {
        let header = "";
        if (e.date !== day) {
          day = e.date;
          header = `<p class="day-heading">${esc(dayLabel(day))}</p>`;
        }
        return header + entryHTML(e);
      })
      .join("") || (current.state.entries.some(e => !e.deleted) || query || account || kind || category ? empty("Операций не найдено", "Измените период или условия поиска.") : empty())
  }${entries.length > 100 ? `<div class="pagination">${btn("page-prev", "Назад", "secondary", pageIndex === 0 ? "disabled" : "")}<span>${pageIndex + 1} / ${Math.ceil(entries.length / 100)}</span>${btn("page-next", "Дальше", "secondary", (pageIndex + 1) * 100 >= entries.length ? "disabled" : "")}</div>` : ""}`;
}
const entryKinds = {expense:"Расходы", income:"Доходы", transfer:"Переводы"};
function entriesTotal() {
  const entries = selectedEntries();
  const sum = entries.reduce((total, entry) => total + (entry.kind === "transfer" ? 0 : cents(entry.amount)), 0);
  return `Записей: ${entries.length} · ${rub(sum)}`;
}
function entriesView() {
  const count = [account,kind,category].filter(Boolean).length;
  return `<div class="entries-view">${period()}<div class="entries-tools"><div class="entries-search">${icon("search")}<input id="search" type="search" placeholder="Поиск" value="${esc(query)}" aria-label="Поиск операций"></div>${btn("entry-filters",icon("filter") + "Фильтры" + (count ? `<span class="filter-count">${count}</span>` : ""),"secondary entries-filter-button",'aria-label="Фильтры" aria-haspopup="dialog"')}</div>${count ? `<div class="entries-active-filters" role="group" aria-label="Активные фильтры">${account ? btn("account-filter",`<span>${esc(accountName(account))}</span>${icon("close")}`,"pill",'data-id="" aria-label="Сбросить счет"') : ""}${kind ? btn("clear-kind",`<span>${entryKinds[kind]}</span>${icon("close")}`,"pill",'aria-label="Сбросить тип операции"') : ""}${category ? btn("clear-category",`<span>${esc(categoryInfo(category)?.name || "Категория")}</span>${icon("close")}`,"pill",'aria-label="Сбросить категорию"') : ""}</div>` : ""}<p class="list-total" id="list-total">${entriesTotal()}</p><section id="entries-list">${entryList()}</section></div>`;
}
function entryFilterForm() {
  const categoryOptions = (type, selected) => opts(current.state.categories.filter(c => (!c.deleted || c.id === category) && (!type || c.kind === type)), selected);
  modal("Фильтры", `<form><label for="filter-account">Счет</label><select id="filter-account" name="accountId"><option value="">Все счета</option>${opts(current.state.accounts.filter(a => !a.deleted || a.id === account),account)}</select><label for="filter-kind">Тип операции</label><select id="filter-kind" name="kind"><option value="">Все операции</option>${Object.entries(entryKinds).map(([value,name]) => `<option value="${value}" ${kind === value ? "selected" : ""}>${name}</option>`).join("")}</select><label for="filter-category">Категория</label><select id="filter-category" name="categoryId"><option value="">Все категории</option>${categoryOptions(kind,category)}</select><div class="form-actions"><button class="primary" type="submit">Применить</button>${btn("clear-entry-filters","Сбросить фильтры","secondary")}</div></form>`, data => {
    account = data.get("accountId") || "";
    kind = data.get("kind") || "";
    category = data.get("categoryId") || "";
    pageIndex = 0; dialog.close(); render();
  });
  const form = dialog.querySelector("form");
  const update = () => {
    const selected = form.elements.categoryId.value;
    form.elements.categoryId.innerHTML = `<option value="">Все категории</option>${categoryOptions(form.elements.kind.value,selected)}`;
    form.elements.categoryId.disabled = form.elements.kind.value === "transfer";
  };
  form.elements.kind.addEventListener("change", update);
  update();
}
function settingsView() {
  const connected = current.settings.connected;
  const categories = current.state.categories.filter(x => !x.deleted);
  const accounts = current.state.accounts.filter(x => !x.deleted);
  return `<div class="heading"><h1>Настройки</h1></div><div class="settings-grid">
    <section class="panel"><h3>Учет</h3>
      <div class="settings-shortcut">${btn("manage-categories", `${icon("list")}<span class="grow"><strong>Категории</strong><span class="small">${categories.length} · расходы и доходы</span></span>${icon("right")}`, "settings-link", 'aria-label="Категории"')}${btn("new-category", icon("plus"), "icon-button", 'aria-label="Добавить категорию"')}</div>
      <div class="settings-shortcut">${btn("manage-accounts", `${icon("wallet")}<span class="grow"><strong>Счета</strong><span class="small">${accounts.length} · наличные и карты</span></span>${icon("right")}`, "settings-link", 'aria-label="Счета"')}${btn("new-account", icon("plus"), "icon-button", 'aria-label="Добавить счет"')}</div>
    </section>
    <section class="panel"><h3>Данные</h3><div class="stack spaced">${btn("import", "Импортировать XLSX")}${btn("export", "Выгрузить XLSX")}${btn("backup", "Скачать локальную резервную копию")}${btn("restore", "Восстановить локальную копию")}${btn("archives", "Локальные архивы книг")}</div><p class="small spaced">Для XLSX нужна сеть. Резервная копия JSON доступна без интернета.</p></section>
    <section class="panel"><div class="panel-head"><h3>${icon("cloud")} Синхронизация</h3><span class="badge">${connected ? "Подключена" : "Локальный учет"}</span></div><p class="small">${connected ? esc(current.settings.bookName || "Общая книга") + ". Изменения отправляются при работе приложения с сетью." : "Подключите общую книгу для совместного учета и помощника. Ручной учет работает и без подключения."}</p><div class="stack spaced">${connected ? btn("members", "Участники и приглашение") + btn("nickname", "Изменить имя") : btn("connect", "Подключить синхронизацию", "primary")}${btn("join", "Присоединиться по коду")}${btn("recover", "Войти по личному ключу", "text-button")}</div></section>
    <section class="panel"><div class="panel-head"><h3>Приложение</h3><span class="badge">${APP_VERSION}</span></div><div class="stack spaced">${btn("check-update", "Проверить обновления")}</div><p class="small spaced" id="offline-ready">Проверяем офлайн-запуск…</p><details class="settings-details"><summary>Диагностика и хранение</summary><div class="stack spaced">${btn("storage", "Проверить постоянное хранение")}${btn("diagnostics", "Скорость и диагностика")}</div></details><details class="settings-details"><summary>Как установить приложение</summary><p class="small spaced">iPhone: Safari → Поделиться → На экран «Домой».<br>Android: меню Chrome → Установить приложение.<br>Дождитесь отметки «Готово без сети», затем приложение можно открывать в авиарежиме.</p></details></section>
    ${connected ? `<section class="panel"><h3>Доступ и интеграции</h3><div class="stack spaced">${btn("sessions", "Устройства")}${btn("recovery", "Новый ключ восстановления")}${btn("integrations", "MCP и внешние агенты")}</div><div class="settings-signout">${btn("logout", "Выйти на этом устройстве", "text-button")}</div></section>` : ""}
  </div>`;
}
function catalogList(entity) {
  const isAccount = entity === "account";
  const bookId = current.settings.bookId;
  let query = "", kind = "";
  const draw = () => {
    if (current.settings.bookId !== bookId) return;
    const items = (isAccount ? current.state.accounts : current.state.categories).filter(x => !x.deleted);
    modal(isAccount ? "Счета" : "Категории", `<div class="catalog-toolbar">${btn(isAccount ? "new-account" : "new-category", icon("plus") + (isAccount ? "Новый счет" : "Новая категория"), "secondary")}</div><label for="catalog-search">Поиск</label><input id="catalog-search" type="search" placeholder="По названию" value="${esc(query)}">${isAccount ? "" : `<label for="catalog-kind">Тип категории</label><select id="catalog-kind"><option value="">Все категории</option><option value="expense" ${kind === "expense" ? "selected" : ""}>Расходы</option><option value="income" ${kind === "income" ? "selected" : ""}>Доходы</option></select>`}<div class="catalog-list">${items.map(x => `<div class="setting-row" data-catalog-id="${x.id}">${isAccount ? `<span class="category-icon">${icon("wallet")}</span>` : coloredIcon(x)}<span class="grow">${esc(x.name)}${isAccount ? "" : `<span class="small"> · ${x.kind === "expense" ? "расход" : "доход"}</span>`}</span>${btn(isAccount ? "edit-account" : "edit-category", icon("edit"), "icon-button", `data-id="${x.id}" aria-label="Изменить ${isAccount ? "счет" : "категорию"} ${esc(x.name)}"`)}</div>`).join("")}</div><p class="small spaced" id="catalog-empty" hidden>Ничего не найдено</p>`);
    const filter = () => {
      for (const row of dialog.querySelectorAll("[data-catalog-id]")) {
        const item = items.find(x => x.id === row.dataset.catalogId);
        row.hidden = !item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) || !!kind && item.kind !== kind;
      }
      dialog.querySelector("#catalog-empty").hidden = !!dialog.querySelector("[data-catalog-id]:not([hidden])");
    };
    dialog.querySelector("#catalog-search").addEventListener("input", e => { query = e.target.value; filter(); });
    dialog.querySelector("#catalog-kind")?.addEventListener("change", e => { kind = e.target.value; filter(); });
    dialog.querySelectorAll("[data-action]").forEach(button => {
      if (!/^(new|edit)-(category|account)$/.test(button.dataset.action)) return;
      button.addEventListener("click", async e => {
        e.stopPropagation();
        try {
          if (current.settings.bookId !== bookId || (await db.meta("settings")).bookId !== bookId) throw Error("Книга изменилась. Откройте список заново");
          catalogForm(entity, button.dataset.id, {cancel:draw, saved:draw});
        } catch (error) { fail(error); }
      });
    });
    filter();
  };
  draw();
}
const audioURLs = new Map();
let usedAudio;
function voicePlayer(audio, key) {
  if (!audio || (!(audio instanceof Blob) && (typeof audio !== "string" || audio.length > 2600000 || (audio.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(audio))))) return "";
  usedAudio?.add(key);
  let cached = audioURLs.get(key);
  if (cached?.audio !== audio) {
    if (cached) URL.revokeObjectURL(cached.url);
    cached = { audio, url:URL.createObjectURL(audio instanceof Blob?audio:chat.base64Blob(audio)) };
    audioURLs.set(key,cached);
  }
  return `<audio controls preload="none" src="${cached.url}" data-audio-key="${esc(key)}" aria-label="Прослушать голосовое сообщение"></audio>`;
}
function attachmentHTML() {
  if (recording) return `<div class="recording" role="status"><span class="record-dot"></span><strong>Идёт запись</strong> <time id="record-time">${Math.floor((Date.now()-recordingStarted)/1000)} с</time>${btn("ai-abort", icon("close"), "icon-button", 'aria-label="Отменить запись"')}</div>`;
  if (attachmentBusy) return '<p role="status">Обрабатываем вложение…</p>';
  if (!aiAttachment) return "";
  return `<div class="audio-preview"><span>${esc(aiAttachment.label)}</span>${voicePlayer(aiAttachment.original || aiAttachment.audio,"draft")}${aiAttachment.error?`<p class="small">${esc(aiAttachment.error)}</p>${btn("ai-prepare","Повторить подготовку","text-button")}`:""}${btn("ai-clear", "Удалить", "text-button")}${aiAttachment.original || aiAttachment.audio ? btn("ai-record", "Перезаписать", "text-button") : ""}</div>`;
}
async function legacyMessages() {
  const results=aiResults.filter(x=>x.bookId===current.settings.bookId&&x.contextMode!=="explicit");
  const rows=[];
  for(const x of results){
    const createdAt=new Date(x.createdAt || Date.now()).toISOString(),taskId=x.taskId || x.id;
    if(!x.deletedUser)rows.push({id:x.id,key:x.legacyMediaKey,taskId,role:"user",text:x.prompt || "",audio:!!x.audio || !!x.legacyMediaKey,legacyAudio:x.audio,legacyMediaKey:x.legacyMediaKey,cachedAudio:!!x.legacyMediaKey,transcript:x.result.transcript || "",createdAt,legacy:true,source:x});
    if(!x.deletedReply)rows.push({id:await derivedID(x.id,100),taskId,role:"assistant",text:x.saved?"Операции добавлены":x.result.text,result:x.result,replyTo:x.id,createdAt,legacy:true,source:x,status:x.saved?"applied":x.cancelled||x.importedScope?"cancelled":"legacy"});
  }
  for(const x of aiQueue.filter(x=>x.input.contextMode!=="explicit"))rows.push({id:x.input.id,taskId:x.input.taskId || x.input.id,role:"user",text:x.input.text,audio:!!x.input.audio,legacyAudio:x.input.audio,createdAt:new Date(x.createdAt || Date.now()).toISOString(),legacy:true,queued:true});
  return rows.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)|| (a.taskId===b.taskId?(a.role==="user"?-1:1):a.id.localeCompare(b.id)));
}
function messageTime(m) {
  const date=new Date(m.createdAt);
  return `<time datetime="${esc(m.createdAt)}" title="${esc(date.toLocaleString("ru-RU"))}">${m.legacy&&m.role==="assistant"?"Архив":date.toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}</time>`;
}
function messageAudio(m) {
  if(!m.audio)return "";
  if(m.legacyAudio)return voicePlayer(m.legacyAudio,m.id);
  if(m.media?.available===false)return '<p class="small audio-expired">Срок хранения аудио истёк</p>';
  const cached=audioURLs.get(m.key);
  if(cached){usedAudio.add(m.key);return `<audio controls preload="none" src="${cached.url}" data-audio-key="${esc(m.key)}" aria-label="Прослушать голосовое сообщение"></audio>`;}
  if(!navigator.onLine&&!m.cachedAudio)return '<p class="small">Аудио не скачано · нужен интернет</p>';
  return btn(m.legacyMediaKey?"chat-play-legacy":"chat-play",icon("play")+"Прослушать","secondary chat-play",`data-id="${m.id}" aria-label="Прослушать голосовое сообщение"`);
}
function messageActions(m) {
  const result=m.result;if(!result)return "";
  const saved=aiResults.find(x=>x.id===m.replyTo&&x.scope===chatScope);
  const cancelled=m.status==="cancelled"||saved?.cancelled;
  const applied=m.status==="applied"||m.localSaved||saved?.saved;
  const id=m.replyTo || m.source?.id;
  if(cancelled)return m.legacy?'<p class="small spaced">Прежний результат · без повторного выполнения</p>':'<p class="small spaced">Задача отменена</p>';
  if(applied)return result.entries?.length?btn("ai-review","Посмотреть операции","secondary spaced",`data-id="${esc(id)}"`):"";
  if(chatMessages.some(other=>other.role==="assistant"&&other.taskId===m.taskId&&other.replyTo!==m.replyTo&&Date.parse(other.createdAt)>Date.parse(m.createdAt)))return '<p class="small spaced">Уточнение продолжено в следующем сообщении</p>';
  if(result.category)return categoryProposalHTML(m);
  const choices=result.question?.choices || [];
  let html=choices.length?`<div class="clarification-choices">${choices.map(c=>btn("ai-choice",esc(c.label),"secondary",`data-id="${esc(id)}" data-category="${esc(c.categoryId)}"`)).join("")}</div>`:"";
  if(result.action==="clarify"&&chatContext?.taskId!==m.taskId)html+=btn("chat-continue","Ответить на уточнение","text-button spaced",`data-id="${m.id}"`);
  if(result.entries?.length&&result.action!=="clarify")html+=`<p class="small spaced">${result.entries.length} операций${result.total?" · итог чека "+esc(result.total)+" ₽":""}</p>${btn("ai-review","Проверить и сохранить","secondary spaced",`data-id="${esc(id)}"`)}`;
  return html;
}
function chatMessageHTML(m) {
  const queued=aiQueue.find(x=>x.input.id===m.id),selected=selectedMessages.has(m.id);
  const local=aiResults.find(x=>x.id===m.replyTo&&x.scope===chatScope),completed=m.status!=="cancelled"&&!local?.cancelled&&(m.status==="applied"||m.localSaved||local?.saved);
  const answer=completed&&m.result?.category?"Категория подтверждена":completed&&m.result?.entries?.length?"Операции добавлены":m.text;
  const queueHTML=queued?`<div class="ai-queued"><p class="small" role="status">${esc(queued.error || (aiInFlight===m.id?(m.audio?"Отправляется голос · обрабатывается":"Обрабатывается"):queued.paused?"Отправка приостановлена":"В очереди"))}</p>${queued.error||queued.paused?btn("ai-retry","Повторить","text-button",`data-id="${m.id}"`):""}</div>`:"";
  const body=m.role==="user"?`${m.text?`<p>${esc(m.text)}</p>`:""}${m.audio?`<span class="small">Голосовое сообщение</span>${messageAudio(m)}`:""}${m.transcript?`<p class="voice-transcript">${esc(m.transcript)}</p>`:""}${queueHTML}`:`<p>${esc(answer)}</p>${messageActions(m)}`;
  return `<article class="chat-message ${m.role==="user"?"chat-user":"assistant-result"} ${selected?"message-selected":""}" data-message-id="${m.id}" aria-label="${m.role==="user"?"Ваше сообщение":"Ответ помощника"}">${selectingMessages?btn("chat-select",selected?"✓":"○","message-select",`data-id="${m.id}" aria-label="Выбрать сообщение" aria-pressed="${selected}"`):""}<div class="message-body">${body}</div><div class="message-meta">${messageTime(m)}${btn(selectingMessages?"chat-select":"chat-message-menu",icon("dots"),"icon-button",`data-id="${m.id}" aria-label="${selectingMessages?"Выбрать сообщение":"Действия с сообщением"}"`)}</div></article>`;
}
function assistantView() {
  const rows=legacyView?legacyRows:chatMessages;
  let lastDay="";
  const history=rows.map(m=>{
    const date=new Date(m.createdAt),key=date.toLocaleDateString("ru-RU");
    const divider=key!==lastDay?`<div class="chat-date">${esc(date.toLocaleDateString("ru-RU",{day:"numeric",month:"long",year:"numeric"}))}</div>`:"";lastDay=key;
    return divider+chatMessageHTML(m);
  }).join("");
  const legacyCount=aiResults.filter(x=>x.bookId===current.settings.bookId&&x.contextMode!=="explicit").length+aiQueue.filter(x=>x.input.contextMode!=="explicit").length;
  const selection=selectingMessages?`<div class="chat-selection" role="toolbar" aria-label="Действия с выбранными сообщениями"><span>Выбрано: ${selectedMessages.size}</span>${btn("chat-quote","Цитировать","text-button",selectedMessages.size?"":"disabled")}${btn("chat-copy","Копировать","text-button",selectedMessages.size?"":"disabled")}${btn("chat-delete","Удалить","text-button",selectedMessages.size?"":"disabled")}${btn("chat-selection-close",icon("close"),"icon-button",'aria-label="Закончить выбор"')}</div>`:"";
  const quotes=quotedMessages.length?`<div class="composer-quotes">${quotedMessages.map(m=>`<div class="composer-quote"><div><strong>${m.role==="user"?"Вы":"Помощник"}</strong><p>${esc(chat.quoteText(m))}</p></div>${btn("chat-unquote",icon("close"),"icon-button",`data-id="${m.id}" aria-label="Убрать цитату"`)}</div>`).join("")}</div>`:"";
  return `<div class="assistant"><div class="chat-heading"><h1>${legacyView?"Прежняя переписка":"Помощник"}</h1>${btn("chat-menu",icon("dots"),"icon-button",'aria-label="Меню переписки"')}</div>${selection}${legacyView?`<aside class="draft-banner"><span>Сохранена на этом устройстве</span>${btn("chat-current","Вернуться","text-button")}${current.settings.connected?btn("chat-import","Перенести в личную историю","text-button"):""}</aside>`:legacyCount?btn("chat-legacy",`Прежняя переписка · ${legacyCount}`,"text-button legacy-link"):""}${entryReturn&&!selectingMessages?`<aside class="draft-banner"><span>Черновик операции сохранён</span>${btn("entry-return","Назад к операции","text-button")}</aside>`:""}<div class="chat-messages" role="log" aria-label="Сообщения помощника">${!legacyView&&chatMore?btn("chat-older","Предыдущие сообщения","text-button chat-older"):""}${rows.length?history:`<div class="assistant-intro"><span class="brand-mark">✧</span><h2>Расскажите, что потратили</h2><p class="small">Текст или голос — помощник добавит понятную операцию или уточнит детали. Чек проверите перед сохранением.</p><div class="suggestions">${["Вчера продукты 850 рублей","Сколько потратили на кафе в этом месяце?"].map(x=>btn("suggestion",esc(x),"pill",`data-text="${esc(x)}"`)).join("")}</div></div>`}</div>${!current.settings.connected?'<p class="small">Подключите синхронизацию в настройках для работы помощника. Без сети запрос останется в очереди.</p>':""}<form id="ai-form" class="ai-input">${!legacyView&&chatContext?`<div class="pending-context"><span>Ответ на уточнение</span>${btn("chat-detach",icon("close"),"icon-button",'aria-label="Начать независимый запрос"')}</div>`:""}${quotes}<div id="ai-attachment" class="attachment">${attachmentHTML()}</div><label hidden for="ai-text">Сообщение помощнику</label><div class="ai-compose-row ai-tools">${btn("ai-photo",icon("photo"),"icon-button",'aria-label="Приложить фото чека"')}<textarea rows="1" id="ai-text" placeholder="Сообщение…" maxlength="4096">${esc(aiText)}</textarea>${btn(recording?"ai-stop":"ai-record",icon(recording?"stop":"mic"),`icon-button ${recording?"record-stop":""}`,`aria-label="${recording?"Остановить запись":"Записать голос"}" aria-pressed="${!!recording}"`)}<button class="primary icon-button" type="submit" aria-label="Отправить" ${submittingAI?"disabled":""}>${icon("arrowUp")}</button></div><p class="small" id="ai-status">${submittingAI&&attachmentBusy?"Подготовка голоса…":aiQueue.length?`Запросов в очереди: ${aiQueue.length}`:""}</p></form></div>`;
}

const displayedMessage=id=>(legacyView?legacyRows:chatMessages).find(m=>m.id===id);
async function selectedChatMessages(id) {
  const ids=id?[id]:[...selectedMessages];
  const rows=await Promise.all(ids.map(async key=>displayedMessage(key)||await chat.message(current.settings,key)));
  return rows.filter(m=>m&&!m.deleted);
}
function chatMenu() {
  modal("Переписка",`<div class="stack">${btn("chat-select-mode","Выбрать сообщения")}${btn("chat-clear-history","Очистить переписку","danger")}${legacyView?btn("chat-current","Вернуться к помощнику"):btn("chat-legacy","Прежняя локальная переписка")}</div><p class="small spaced">История личная. Другие участники книги её не видят. В контекст идут только ваши цитаты и текущее уточнение.</p>`);
}
function chatMessageMenu(id) {
  const m=displayedMessage(id);if(!m)return;
  modal("Сообщение",`<div class="stack">${btn("chat-quote","Цитировать","secondary",`data-id="${id}" ${m.legacy||!chat.quoteText(m)?"disabled":""}`)}${btn("chat-copy","Скопировать","secondary",`data-id="${id}" ${!chat.quoteText(m)?"disabled":""}`)}${btn("chat-select","Выбрать","secondary",`data-id="${id}"`)}${btn("chat-delete","Удалить","danger",`data-id="${id}"`)}</div>${m.legacy?'<p class="small spaced">Для цитирования перенесите прежнюю переписку в личную историю.</p>':m.audio&&!chat.quoteText(m)?'<p class="small spaced">Голос без расшифровки можно прослушать или удалить.</p>':""}`);
}
async function quoteMessages(id) {
  const chosen=await selectedChatMessages(id);
  if(chosen.some(m=>m.legacy))throw Error("Сначала перенесите прежнюю переписку в личную историю");
  const next=[...new Map([...quotedMessages,...chosen].map(m=>[m.id,m])).values()];chat.checkQuotes(next);
  quotedMessages=next;selectedMessages.clear();selectingMessages=false;dialog.close();render();document.querySelector("#ai-text")?.focus();
}
async function copyMessages(id) {
  const rows=(await selectedChatMessages(id)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  const text=rows.filter(m=>chat.quoteText(m)).map(m=>`${m.role==="user"?"Вы":"Помощник"} · ${new Date(m.createdAt).toLocaleString("ru-RU")}\n${chat.quoteText(m)}`).join("\n\n");
  if(!text)throw Error("В выбранных сообщениях нет текста");
  await navigator.clipboard.writeText(text);dialog.close();toast("Текст скопирован");
}
async function deleteMessages(ids,clear=false) {
  const settings={...current.settings},legacy=legacyView;
  modal(clear?"Очистить переписку?":"Удалить сообщения?",`<form><p>${clear?"Будут удалены сообщения этой книги":"Выбрано сообщений: "+ids.length}${legacy?" на этом устройстве":" на всех ваших устройствах"}. Незавершённые запросы отменятся.</p><p class="small spaced">Уже сохранённые операции и категории останутся в книге.</p><p class="form-error"></p><div class="form-actions">${btn("close","Отмена")}<button type="submit" class="danger">Удалить</button></div></form>`,async()=>{
    if(legacy){
      const selected=new Set(ids),rows=legacyRows.filter(m=>clear||selected.has(m.id));
      await db.transaction(["meta","media"],async tx=>{
        const s=tx.objectStore("meta"),results=(await db.request(s.get("ai-results")))?.value || [];
        const next=results.map(x=>{
          if(x.bookId!==settings.bookId || x.contextMode==="explicit")return x;
          const user=rows.some(m=>m.id===x.id),reply=rows.some(m=>m.replyTo===x.id);
          if(!user&&!reply)return x;
          if(user&&x.legacyMediaKey)tx.objectStore("media").delete(x.legacyMediaKey);
          return {...x,...(user?{deletedUser:true,prompt:"",audio:undefined,legacyMediaKey:undefined}:{}),...(reply?{deletedReply:true}:{}),manual:true,cancelled:!x.saved,result:!x.saved?{...x.result,action:"answer"}:x.result};
        }).filter(x=>!x.deletedUser||!x.deletedReply);
        s.put({id:"ai-results",value:next});
        const queue=(await db.request(s.get("ai-queue")))?.value || [];
        s.put({id:"ai-queue",value:queue.filter(x=>x.bookId!==settings.bookId || x.input.contextMode==="explicit" || (!clear&&!selected.has(x.input.id)))});
      });
    }else await chat.remove(settings,ids,clear);
    selectedMessages.clear();selectingMessages=false;quotedMessages=quotedMessages.filter(m=>!clear&&!ids.includes(m.id));
    dialog.close();await refresh();backgroundSync();toast("Переписка обновлена");
  });
}
async function ensureAssistant(id) {
  const scope=chat.scopeOf(current.settings);
  let saved=aiResults.find(x=>x.id===id&&x.bookId===current.settings.bookId&&(!x.ownerId||x.ownerId===current.settings.userId));
  if(saved)return saved;
  const m=await chat.message(current.settings,await derivedID(id,100));
  if(!m?.result||m.deleted||m.status==="cancelled")throw Error("Задача больше не доступна");
  saved={id,taskId:m.taskId,bookId:current.settings.bookId,ownerId:current.settings.userId,scope,contextMode:"explicit",manual:true,result:m.result,saved:m.status==="applied",savedIDs:m.appliedIDs || []};
  await db.transaction(["meta"],async tx=>{const s=tx.objectStore("meta"),all=(await db.request(s.get("ai-results")))?.value || [];if(!all.some(x=>x.id===id&&x.scope===scope))s.put({id:"ai-results",value:[...all,saved]});});
  aiResults=(await db.meta("ai-results")) || [];return saved;
}
async function continueTask(id) {
  const m=displayedMessage(id);
  if(!m?.result||m.deleted||m.status==="cancelled"||m.status==="applied")throw Error("Эта задача уже завершена");
  const saved=await ensureAssistant(m.replyTo),original=await chat.message(current.settings,m.replyTo),date=new Date(original?.createdAt || m.createdAt);
  const first=m.result.entries?.[0];
  await db.transaction(["meta"],tx=>{
    const s=tx.objectStore("meta");s.put({id:"ai-context:"+current.settings.bookId,value:{taskId:m.taskId,requestId:saved.id,userId:current.settings.userId,pending:true,updatedAt:Date.now(),previous:[],date:first?.date || `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`,time:first?.time || `${String(date.getHours()).padStart(2,"0")}:${String(date.getMinutes()).padStart(2,"0")}`,accountId:first?.accountId,receipt:!!m.result.receipt}});
    s.put({id:"ai-active:"+chatScope,value:m.taskId});
  });
  await refresh();document.querySelector("#ai-text")?.focus();
}
async function olderMessages() {
  if(olderMessages.busy)return;olderMessages.busy=true;
  const log=document.querySelector(".chat-messages"),height=log?.scrollHeight || 0,top=log?.scrollTop || 0;
  try {chatLimit+=50;await refresh();const next=document.querySelector(".chat-messages");if(next)next.scrollTop=top+next.scrollHeight-height;}
  finally {olderMessages.busy=false;}
}
async function importLegacyHistory() {
  const settings={...current.settings},scope=chat.scopeOf(settings),rows=await legacyMessages();
  if(!settings.connected||!navigator.onLine)throw Error("Для переноса переписки подключитесь к серверу");
  modal("Перенести прежнюю переписку?",`<form><p>Сохранившиеся на этом устройстве сообщения за последние 90 дней попадут в вашу личную историю этой книги. Старые задачи не выполнятся повторно.</p><p class="small spaced">Проверьте, что это ваша переписка: прежний архив не содержит ID владельца.</p><p class="form-error"></p><div class="form-actions">${btn("close","Отмена")}<button type="submit" class="primary">Перенести</button></div></form>`,async()=>{
    const head=await chat.state(settings),recent=rows.filter(m=>Date.now()-Date.parse(m.createdAt)<90*86400000&&!m.queued);
    const wire=recent.map(m=>({id:m.id,taskId:m.taskId,role:m.role,text:m.text,transcript:m.transcript || "",createdAt:m.createdAt,audio:m.audio || false,...(m.result?{result:{...m.result,transcript:undefined},replyTo:m.replyTo}:{} )}));
    for(let i=0;i<wire.length;i+=50)await api(`/api/books/${settings.bookId}/chat/import`,{epoch:head.epoch,messages:wire.slice(i,i+50)},undefined,settings.userId);
    await chat.accept(settings,await api(`/api/books/${settings.bookId}/chat`,undefined,undefined,settings.userId));
    const uploaded=new Set();
    for(const m of recent)if((m.legacyAudio||m.legacyMediaKey)&&Date.now()-Date.parse(m.createdAt)<30*86400000){
      const blob=m.legacyAudio?chat.base64Blob(m.legacyAudio):(await chat.media({userId:"legacy",bookId:settings.bookId},m.id))?.blob;
      if(!blob)continue;
      const response=await fetch(`/api/books/${settings.bookId}/chat/media/${m.id}`,{method:"PUT",headers:{"Content-Type":"audio/wav","X-Finance-User":settings.userId},body:blob,credentials:"same-origin",signal:AbortSignal.timeout(20000)});
      if(response.status===410)continue;
      if(!response.ok)throw Error("Текст перенесён, но аудио пока не удалось загрузить. Повторите перенос позже");
      await chat.cacheMedia(settings,m.id,blob,true);
      uploaded.add(m.id);
    }
    await db.transaction(["meta","media"],async tx=>{
      const s=tx.objectStore("meta"),all=(await db.request(s.get("ai-results")))?.value || [];
      const next=all.map(x=>{
        if(x.bookId!==settings.bookId||x.contextMode==="explicit")return x;
        if(uploaded.has(x.id)&&x.legacyMediaKey)tx.objectStore("media").delete(x.legacyMediaKey);
        return {...x,manual:true,importedScope:scope,...(uploaded.has(x.id)?{audio:undefined,legacyMediaKey:undefined}:{})};
      });
      s.put({id:"ai-results",value:next});
    });
    dialog.close();legacyView=false;await refresh();syncChat().catch(fail);toast("Переписка перенесена");
  });
}

const categoryDrafts=new Map();
function categoryDraft(message) {
  const id=message.replyTo,key=chatScope+":"+id;
  let draft=categoryDrafts.get(key);
  if(!draft){
    const saved=aiResults.find(x=>x.id===id&&x.scope===chatScope),proposed=message.result.category;
    draft={key,id,bookId:current.settings.bookId,ownerId:current.settings.userId,taskId:message.taskId,
      name:proposed.name,kind:proposed.kind,icon:"dots",color:favoriteColors[0],styles:[],selected:0,generation:0,busy:false,creating:false,styleChosen:!!saved?.categoryDraft};
    const cached=message.categoryStyle || saved?.categoryDraft;
    if(cached){const {name,kind,icon,color,styles}=cached;Object.assign(draft,{name,kind,icon,color,styles:styles || [],styleChosen:true});}
    categoryDrafts.set(key,draft);
    if(!proposed.existingId&&!cached&&saved?.categoryStylePending)queueMicrotask(async()=>{
      try {
        await db.transaction(["meta"],async tx=>{const s=tx.objectStore("meta"),all=(await db.request(s.get("ai-results")))?.value || [];s.put({id:"ai-results",value:all.map(x=>x.id===id&&x.scope===chatScope?{...x,categoryStylePending:false}:x)});});
        await suggestCategoryStyles(draft);
      }catch(error){fail(error);}
    });
  }
  return draft;
}
const matchingCategory=draft=>current.state.categories.find(c=>!c.deleted&&c.kind===draft.kind&&c.name.trim().toLocaleLowerCase()===draft.name.trim().toLocaleLowerCase());
function categoryProposalHTML(message) {
  const draft=categoryDraft(message),existing=matchingCategory(draft);
  const style=existing || draft;
  return `<div class="chat-category" data-category-card="${draft.id}"><h3>${existing?"Категория уже есть":"Новая категория"}</h3><label for="chat-category-name-${draft.id}">Название</label><input id="chat-category-name-${draft.id}" data-category-field="name" data-id="${draft.id}" value="${esc(draft.name)}" maxlength="80" enterkeyhint="done"><label for="chat-category-kind-${draft.id}">Тип</label><select id="chat-category-kind-${draft.id}" data-category-field="kind" data-id="${draft.id}"><option value="expense" ${draft.kind==="expense"?"selected":""}>Расходы</option><option value="income" ${draft.kind==="income"?"selected":""}>Доходы</option></select><div class="category-proposal-preview">${coloredIcon(style)}<span>${esc(existing?"Будет использована существующая категория":draft.name || "Категория")}</span></div>${existing?"":`<div class="category-style-options" role="group" aria-label="Оформление категории">${draft.styles.map((v,i)=>btn("chat-category-style",`${coloredIcon(v)}<span>${esc(iconNames[v.icon] || v.icon)}</span>`,"category-style-choice",`data-id="${draft.id}" data-index="${i}" aria-pressed="${draft.icon===v.icon&&draft.color===v.color}"`)).join("")}</div><p class="small" role="status">${draft.busy?"Подбираем три варианта…":draft.error?esc(draft.error):"Значок и цвет можно выбрать вручную"}</p><div class="category-proposal-tools">${btn("chat-category-suggest",icon("spark")+(draft.styles.length?"Другие варианты":"Подобрать с ИИ"),"text-button",`data-id="${draft.id}" ${draft.creating||draft.busy||!draft.name.trim()?"disabled":""}`)}${btn("chat-category-manual","Выбрать вручную","text-button",`data-id="${draft.id}"`)}</div>`}${btn("chat-category-create",existing?"Использовать":message.result.receipt&&message.result.entries.length?"Проверить чек и создать":"Создать","primary full",`data-id="${draft.id}" ${draft.creating||(!existing&&!draft.styleChosen)||!draft.name.trim()?"disabled":""}`)}</div>`;
}
function categoryStyleInput(id,name,kind,exclude=[],categoryId="") {
  return {id,name,kind,
    icons:[...new Set(icons)].map(id=>({id,label:iconNames[id] || id})),colors:favoriteColors,
    categories:current.state.categories.filter(c=>!c.deleted&&c.id!==categoryId).map(({name,kind,icon,color})=>({name,kind,icon,color})),exclude};
}
async function requestCategoryStyles(bookId,ownerId,input) {
  if(current.settings.bookId!==bookId||current.settings.userId!==ownerId)throw Error("Книга или пользователь изменились");
  const result=await api(`/api/books/${bookId}/category-style`,input,undefined,ownerId);
  if(!Array.isArray(result.suggestions)||result.suggestions.length!==3||result.suggestions.some(v=>!icons.includes(v?.icon)||!favoriteColors.includes(v?.color)))throw Error("ИИ вернул недоступное оформление. Выберите вручную или повторите подбор");
  return result.suggestions;
}
async function suggestCategoryStyles(draft) {
  if(draft.busy||!draft.name.trim())return;
  if(draft.bookId!==current.settings.bookId||draft.ownerId!==current.settings.userId)return;
  if(!navigator.onLine){draft.error="Для подбора нужен интернет. Ручной выбор доступен";render();return;}
  const generation=draft.generation,key=draft.key,name=draft.name.trim(),kind=draft.kind;
  draft.busy=true;draft.error="";if(view==="assistant")render();
  try {
    draft.styleInput ||= categoryStyleInput(crypto.randomUUID(),name,kind,draft.styles);
    const styles=await requestCategoryStyles(draft.bookId,draft.ownerId,draft.styleInput);
    if(categoryDrafts.get(key)!==draft||draft.generation!==generation||chatScope+":"+draft.id!==key||!document.querySelector(`[data-category-card="${draft.id}"]`))return;
    draft.styles=styles;draft.icon=styles[0].icon;draft.color=styles[0].color;draft.selected=0;draft.styleInput=null;draft.styleChosen=true;
    await saveCategoryStyleDraft(draft);
  }catch(error){if(draft.generation===generation){draft.error=error.message;fail(error);}}
  finally {draft.busy=false;if(view==="assistant"&&categoryDrafts.get(key)===draft&&chatScope+":"+draft.id===key)render();}
}
function currentCategoryDraft(id) {return categoryDrafts.get(chatScope+":"+id);}
async function saveCategoryStyleDraft(draft) {
  const scope=chat.scopeOf({userId:draft.ownerId,bookId:draft.bookId}),key=chat.messageKey(scope,await derivedID(draft.id,100));
  const {name,kind,icon,color,styles,styleChosen}=draft;
  if(!styleChosen)return;
  await db.transaction(["messages"],async tx=>{const s=tx.objectStore("messages"),m=await db.request(s.get(key));if(m&&!m.deleted&&m.status!=="cancelled")s.put({...m,categoryStyle:{name,kind,icon,color,styles}});});
}
async function manualCategoryStyle(id) {
  const draft=currentCategoryDraft(id);if(!draft)return;
  draft.generation++;
  const saved=await ensureAssistant(id);
  catalogForm("category",undefined,{draft:{id:saved.result.category.id,name:draft.name,kind:draft.kind,icon:draft.icon,color:draft.color,version:0,deleted:false},
    prepare:async next=>{if(chatScope+":"+id!==draft.key)throw Error("Книга изменилась");const {name,kind,icon,color}=next;Object.assign(draft,{name,kind,icon,color,generation:draft.generation+1,error:"",styleChosen:true,styleInput:null});await saveCategoryStyleDraft(draft);dialog.close();render();}});
}
async function createAssistantCategory(id) {
  const draft=currentCategoryDraft(id);if(!draft||draft.creating)return;
  const saved=await ensureAssistant(id),settings={...current.settings};
  if(draft.key!==chat.scopeOf(settings)+":"+id)throw Error("Книга изменилась");
  const existing=matchingCategory(draft),proposed=saved.result.category;
  if(!existing&&!draft.styleChosen)throw Error("Выберите значок и цвет категории");
  const category=existing || {id:proposed.id,name:draft.name.trim(),kind:draft.kind,icon:draft.icon,color:draft.color,version:0,deleted:false};
  if(!category.name||[...category.name].length>80||(!existing&&(!icons.includes(category.icon)||!/^#[0-9a-f]{6}$/i.test(category.color))))throw Error("Проверьте название, значок и цвет категории");
  const entries=saved.result.entries.map(e=>e.categoryId===proposed.id?{...e,categoryId:category.id,kind:category.kind,note:e.note || "",tags:e.tags || ""}:{...e,note:e.note || "",tags:e.tags || ""});
  const categories=existing?[]:[category];
  const validation={...current.state,categories:[...current.state.categories,...categories]};
  for(const entry of entries)validateEntry(entry,validation);
  draft.creating=true;draft.generation++;render();
  try {
    if(saved.result.receipt&&entries.length){
      await db.transaction(["meta"],async tx=>{const s=tx.objectStore("meta"),all=(await db.request(s.get("ai-results")))?.value || [];s.put({id:"ai-results",value:all.map(x=>x.id===id&&x.scope===saved.scope?{...x,categoryDraft:category,pendingCategories:categories,result:{...x.result,entries}}:x)});});
      await refresh();await aiReview(id);return;
    }
    const result=await db.saveAssistant(id,settings.bookId,entries,categories);
    categoryDrafts.delete(draft.key);
    if(entries.length){await finishAssistantNavigation(saved,result.ids.filter(id=>entries.some(e=>e.id===id)));}
    else {await refresh();toast(existing?"Использована существующая категория":"Категория создана");backgroundSync();}
  } finally {draft.creating=false;if(view==="assistant")render();}
}

function headerHTML(status, offline) {
  if (view === "entries") return `<header class="topbar entries-header"><h1>Операции</h1><div class="row"><span class="status" aria-label="${esc(status)}" title="${esc(status)}"><i class="dot ${offline || current.pending.length ? "offline" : ""}"></i></span>${btn("sync",icon("sync"),"icon-button",'aria-label="Синхронизировать"')}${current.settings.revoked ? "" : btn("new-entry",icon("plus"),"icon-button entry-add",'aria-label="Добавить"')}</div></header>`;
  if (view !== "overview") return `<header class="topbar"><div class="brand"><img class="app-icon" src="/icon.svg" width="36" height="36" alt=""><span>Финансы</span></div><div class="row"><span class="status"><i class="dot ${offline || current.pending.length ? "offline" : ""}"></i>${status}</span>${btn("sync",icon("sync"),"icon-button",'aria-label="Синхронизировать"')}</div></header>`;
  return `<header class="topbar overview-header"><img class="app-icon" src="/icon.svg" width="32" height="32" alt="Финансы"><div class="overview-account">${icon("wallet")}<select id="overview-account" aria-label="Счет обзора"><option value="">Итого</option>${opts(current.state.accounts.filter(a=>!a.deleted),account)}</select></div><div class="row"><span class="status" aria-label="${esc(status)}" title="${esc(status)}"><i class="dot ${offline || current.pending.length ? "offline" : ""}"></i></span>${btn("sync",icon("sync"),"icon-button",'aria-label="Синхронизировать"')}</div></header>`;
}
function render() {
  if (!current) return;
  usedAudio = new Set();
  const playback = [...document.querySelectorAll("audio[data-audio-key]")].map(el => ({ key:el.dataset.audioKey, time:el.currentTime, playing:!el.paused }));
  const oldLog = document.querySelector(".chat-messages"), scroll = oldLog ? { top:oldLog.scrollTop, bottom:oldLog.scrollHeight-oldLog.scrollTop-oldLog.clientHeight<80 } : null;
  const focused = document.activeElement;
  const focusState = focused?.matches("#ai-text,#search,.chat-category input,.chat-category select")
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
    : current.settings.authRequired
      ? "Нужен вход"
      : !current.settings.connected
      ? "Локальный учет"
      : offline
        ? "Без сети"
        : current.pending.length
          ? `${current.pending.length} в очереди`
          : "Сохранено";
  root.innerHTML = `<div class="shell">${headerHTML(status,offline)}<aside id="app-update" class="update-banner" ${updateReady ? "" : "hidden"}><span>Новая версия готова</span>${btn("apply-update", "Обновить", "secondary")}</aside>${current.settings.revoked ? '<div class="error-banner">Доступ к общей книге отозван. Локальная копия закрыта. Скачайте свою резервную копию и выйдите в настройках.</div>' : ""}${current.settings.authRequired ? `<div class="error-banner">Сессия завершена. Записи на устройстве сохранены. ${btn("recover", "Войти по ключу", "text-button")}</div>` : ""}${issues.length ? `<div class="error-banner">${issues.length} изменений требуют внимания. ${btn("conflicts", "Разобрать", "text-button")}</div>` : ""}${current.settings.revoked && view !== "settings" ? "" : view === "entries" ? entriesView() : view === "assistant" ? assistantView() : view === "settings" ? settingsView() : overview()}</div><nav class="nav" aria-label="Основная навигация">${[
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
      if(focusState.start!=null&&next.setSelectionRange)next.setSelectionRange(focusState.start, focusState.end);
    }
  }
  paintColors();
  for (const [key,cached] of audioURLs) if (!usedAudio.has(key)) { URL.revokeObjectURL(cached.url); audioURLs.delete(key); }
  for (const audio of document.querySelectorAll("audio[data-audio-key]")) {
    const prior = playback.find(x=>x.key===audio.dataset.audioKey);
    if (prior) { audio.currentTime = prior.time; if (prior.playing) audio.play().catch(()=>{}); }
  }
  const log = document.querySelector(".chat-messages");
  if (log) log.scrollTop = !scroll || scroll.bottom ? log.scrollHeight : scroll.top;
  resizeComposer();
  if (view === "settings") offlineReady();
}
dialog.addEventListener("close", () => {
  if (!dialog.open) { const toast = document.querySelector("#toast"); if (toast) document.body.append(toast); }
});
function modal(title, content, submit, cancel) {
  document.body.append(document.querySelector("#toast"));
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
  dialog.querySelector('.dialog-head [data-action="close"]').focus({preventScroll:true});
  dialog.scrollTop = 0;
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
function entryForm(entry, restored) {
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
  let draft = restored
    ? { ...restored.draft }
    : entry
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
  let expanded = restored?.expanded || false;
  let accountExpanded = false;
  const remember = () => {
    accountExpanded = dialog.querySelector("#entry-account-details")?.open || false;
    draft = {
      ...draft,
      ...Object.fromEntries(new FormData(dialog.querySelector("form"))),
    };
  };
  const draw = () => {
    const cats = current.state.categories.filter(
      (c) => !c.deleted && c.kind === draft.kind,
    );
    const shown = expanded ? cats : cats.slice(0, 9);
    const selected = cats.find((c) => c.id === draft.categoryId);
    if (!expanded && selected && !shown.includes(selected)) shown[8] = selected;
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
    const accountFields = `<div class="row between field-heading"><label for="entry-account">${draft.kind === "transfer" ? "Откуда" : "Счет"}</label>${btn("entry-new-account", icon("plus") + "Новый счет", "text-button")}</div><select id="entry-account" name="accountId">${opts(
        current.state.accounts.filter((x) => !x.deleted),
        draft.accountId,
      )}</select>`;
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
      <label for="entry-amount" class="entry-amount-label">Сумма, ₽</label><div class="amount-entry"><input id="entry-amount" class="amount-input" name="amount" inputmode="decimal" enterkeyhint="done" placeholder="0" value="${esc(draft.amount)}" aria-label="Сумма" required autocomplete="off">${existing ? "" : btn("entry-assistant", icon("spark"), "amount-assistant", 'aria-label="Добавить через помощника" title="Добавить через помощника: текст, голос или чек"')}</div>
      ${
        draft.kind === "transfer"
          ? `${accountFields}<label for="entry-to">Куда</label><select id="entry-to" name="toAccountId"><option value="">Выберите счет</option>${opts(
              current.state.accounts.filter(
                (x) => !x.deleted && x.id !== draft.accountId,
              ),
              draft.toAccountId,
            )}</select>`
          : `
        <div class="row between field-heading"><label>Категория</label>${btn("entry-new-category", icon("plus") + "Новая категория", "text-button")}</div>
        <input type="hidden" name="categoryId" value="${esc(draft.categoryId || "")}">
        ${expanded && cats.length > 9 ? '<input id="category-search" type="search" placeholder="Найти категорию" aria-label="Поиск категории">' : ""}
        <div class="categories-grid">${shown.map((c) => btn("choose-category", `${coloredIcon(c)}${esc(c.name)}`, `category-choice ${draft.categoryId === c.id ? "selected" : ""}`, `data-id="${c.id}" aria-pressed="${draft.categoryId === c.id}"`)).join("")}</div>
        <p class="small" id="category-empty" hidden>Категория не найдена. Можно создать новую.</p>
        ${cats.length > 9 ? btn("entry-more-categories", expanded ? "Свернуть категории" : `Все категории (${cats.length})`, "secondary full", `aria-expanded="${expanded}"`) : ""}
      `
      }
      <div class="form-grid"><div><label for="entry-date">Дата</label><input id="entry-date" name="date" type="date" value="${esc(draft.date)}" required></div><div><label for="entry-time">Время</label><input id="entry-time" name="time" type="time" step="60" value="${esc(draft.time || "")}"></div></div>
      <div class="quick-dates">${quickDates}</div>
      ${draft.kind === "transfer" ? "" : `<details id="entry-account-details" ${accountExpanded ? "open" : ""}><summary>Счет: <span id="entry-account-name">${esc(current.state.accounts.find(x => x.id === draft.accountId)?.name || "Выберите счет")}</span></summary>${accountFields}</details>`}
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
        if (entryReturn?.draft.id === draft.id) {
          await db.setMeta("entry-draft:" + bookId, null);
          entryReturn = null;
        }
        dialog.close();
        if (existing) await refresh(); else await revealEntries([item.id], bookId);
        toast(existing ? "Изменения сохранены" : "Сохранено на устройстве");
        backgroundSync();
      },
      restored ? () => {
        remember();
        entryReturn = { draft, expanded };
        db.setMeta("entry-draft:" + bookId, entryReturn)
          .then(() => dialog.close()).catch(fail);
      } : undefined,
    );
    dialog.querySelector("[name=amount]").addEventListener("keydown", event => {
      if (event.key === "Enter") { event.preventDefault(); event.target.blur(); }
    });
    dialog.querySelector('[data-action="entry-assistant"]')?.addEventListener("click", async () => {
      try {
        if (current.settings.bookId !== bookId) throw Error("Книга изменилась. Откройте операцию заново");
        remember();
        entryReturn = { draft, expanded };
        await chat.detach(current.settings);
        await db.setMeta("entry-draft:" + bookId, entryReturn);
        if (!aiText.trim() && (draft.amount || draft.note)) {
          aiText = `${draft.kind === "income" ? "Доход" : draft.kind === "transfer" ? "Перевод" : "Расход"} ${draft.amount ? draft.amount + " ₽" : ""} ${draft.note}`.trim().slice(0, 4096);
          await db.setMeta("ai-draft:" + bookId, aiText);
        }
        dialog.close();
        location.hash = "assistant";
        view = "assistant";
        render();
        document.querySelector("#ai-text").focus();
      } catch (error) { fail(error); }
    });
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
        const scrollTop = dialog.scrollTop;
        draw();
        dialog.scrollTop = scrollTop;
        dialog.querySelector('[data-action="entry-more-categories"]').focus({preventScroll:true});
      });
    dialog.querySelector("#entry-account").addEventListener("change", () => {
      const name = dialog.querySelector("#entry-account-name");
      if (name) name.textContent = dialog.querySelector("#entry-account").selectedOptions[0]?.textContent || "Выберите счет";
      if (draft.kind !== "transfer") return;
      remember();
      if (draft.toAccountId === draft.accountId) draft.toAccountId = "";
      const scrollTop = dialog.scrollTop;
      draw();
      dialog.scrollTop = scrollTop;
      dialog.querySelector("#entry-account").focus({preventScroll:true});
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
    dialog.querySelector("[name=amount]")?.focus();
}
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
  const ownerId=current.settings.userId;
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
        ...context.draft,
      };
  modal(
    context.prepare?"Оформление категории":existing
      ? "Изменить " + (isAccount ? "счет" : "категорию")
      : isAccount
        ? "Новый счет"
        : "Новая категория",
    `<form><label for="catalog-name">Название</label><div class="row catalog-name">${isAccount ? "" : `<span id="catalog-preview" class="category-icon" data-color="${esc(item.color)}">${icon(item.icon)}</span>`}<input id="catalog-name" name="name" value="${esc(item.name)}" maxlength="80" required></div>${isAccount ? `<label>Начальный остаток</label><input name="opening" inputmode="decimal" value="${esc(item.opening)}" required>` : `<label>Тип</label><select name="kind" ${existing || context.kind ? "disabled" : ""}><option value="expense" ${item.kind === "expense" ? "selected" : ""}>Расходы</option><option value="income" ${item.kind === "income" ? "selected" : ""}>Доходы</option></select><input type="hidden" name="color" value="${esc(item.color)}"><input type="hidden" name="icon" value="${esc(item.icon)}"><label for="icon-search">Значок</label><input id="icon-search" type="search" placeholder="Например: кафе, транспорт, спорт" aria-label="Поиск значка"><label for="icon-group">Раздел значков</label><select id="icon-group"><option value="popular">Популярные</option><option value="all">Все значки</option>${iconGroups.map((group) => `<option value="${group.id}">${group.name}</option>`).join("")}</select><div class="icon-picker" role="group" aria-label="Иконка категории">${[...new Set(icons)].map((x, index) => `<button type="button" class="icon-choice" data-icon="${x}" data-index="${index}" aria-label="${iconNames[x]}" title="${iconNames[x]}" aria-pressed="${x === item.icon}" ${index >= 16 && x !== item.icon ? "hidden" : ""}>${icon(x)}</button>`).join("")}</div><p class="small" id="icon-empty" hidden>Значок не найден. Попробуйте другое название.</p>${btn("more-icons", `Все значки (${new Set(icons).size})`, "secondary full", 'aria-expanded="false"')}<label>Цвет</label><div class="color-strip" role="group" aria-label="Цвет категории">${favoriteColors.map((x) => colorChoice(x, item.color)).join("")}</div><details class="color-details"><summary>Больше цветов</summary><p class="small">${palette.length} готовых оттенков</p><div class="color-palette" role="group" aria-label="Палитра цветов">${palette.map((x) => colorChoice(x, item.color)).join("")}</div><label>Свой цвет<input type="color" id="custom-color" value="${esc(item.color)}"></label></details>`}<p class="form-error" role="alert"></p><div class="form-actions">${existing ? btn("archive-catalog", "В архив", "danger", `data-id="${item.id}" data-entity="${entity}"`) : ""}${context.cancel ? btn("close", "Назад", "secondary") : ""}<button class="primary" type="submit">Сохранить</button></div></form>`,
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
      if(context.prepare){await context.prepare(next);return;}
      await db.save(entity, next, bookId);
      await refresh();
      if (context.saved) context.saved(next);
      else dialog.close();
      backgroundSync();
    },
    context.cancel,
  );
  if(context.prepare)dialog.querySelector('button[type="submit"]').textContent="Выбрать";
  if (!isAccount) {
    const filterIcons = () => {
      const query = dialog
        .querySelector("#icon-search")
        .value.trim()
        .toLocaleLowerCase();
      const section = dialog.querySelector("#icon-group").value;
      const group = iconGroups.find((group) => group.id === section);
      let visible = 0;
      dialog.querySelectorAll("[data-icon]").forEach((button) => {
        const selected = button.getAttribute("aria-pressed") === "true";
        button.hidden = !(
          (query ||
            section !== "popular" ||
            Number(button.dataset.index) < 16 ||
            selected) &&
          (!group || group.icons.includes(button.dataset.icon)) &&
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
    dialog.querySelector("#icon-group").addEventListener("change", filterIcons);
    dialog
      .querySelector('[data-action="more-icons"]')
      .addEventListener("click", (event) => {
        const select = dialog.querySelector("#icon-group");
        select.value = select.value === "all" ? "popular" : "all";
        event.currentTarget.textContent = select.value === "all"
          ? "Основные значки"
          : `Все значки (${new Set(icons).size})`;
        event.currentTarget.setAttribute("aria-expanded", String(select.value === "all"));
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
    const form = dialog.querySelector("form"), name = form.elements.name;
    const aiButton = document.createElement("button");
    aiButton.type = "button"; aiButton.className = "icon-button category-ai";
    aiButton.innerHTML = icon("spark"); aiButton.setAttribute("aria-label", "Подобрать значок и цвет с ИИ");
    name.after(aiButton);
    let variants = [], previous = [], requestKey = "", pending = false, requestId = "", generation = 0,requestInput=null;
    const key = () => JSON.stringify([name.value.trim(), form.elements.kind.value]);
    const update = () => { aiButton.disabled = pending || !name.value.trim(); };
    name.addEventListener("input", () => { generation++; update(); });
    form.elements.kind.addEventListener("change", () => { generation++; }); update();
    aiButton.addEventListener("click", async () => {
      if (pending || !name.value.trim()) return;
      if (!navigator.onLine) { toast("Для подбора через ИИ нужен интернет. Значок и цвет можно выбрать вручную."); return; }
      if (!current.settings.connected) { toast("Сначала подключите синхронизацию в настройках"); return; }
      const started = key(), revision = generation;
      if (started !== requestKey) { variants = []; previous = []; requestId = ""; requestInput=null;requestKey = started; }
      pending = true; update(); aiButton.setAttribute("aria-busy", "true");
      aiButton.innerHTML = '<span class="checking" aria-hidden="true"></span>';
      form.querySelector(".form-error").textContent = "";
      try {
        if (!variants.length) {
          requestId ||= crypto.randomUUID();
          requestInput ||= categoryStyleInput(requestId,name.value.trim(),form.elements.kind.value,previous,item.id);
          const suggestions=await requestCategoryStyles(bookId,ownerId,requestInput);
          variants=suggestions.slice();previous=suggestions;requestId="";requestInput=null;
        }
        if (!dialog.open || !form.isConnected || current.settings.bookId !== bookId || key() !== started || revision !== generation) { variants = []; return; }
        const variant = variants.shift();
        form.elements.icon.value = variant.icon;
        dialog.querySelector("#catalog-preview").innerHTML = icon(variant.icon);
        dialog.querySelectorAll("[data-icon]").forEach(el => el.setAttribute("aria-pressed", String(el.dataset.icon === variant.icon)));
        chooseColor(variant.color); filterIcons();
      } catch (error) { if (form.isConnected && key() === started) fail(error); }
      finally { pending = false; update(); aiButton.removeAttribute("aria-busy"); aiButton.innerHTML = icon("spark"); }
    });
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
      "Подключение к серверу",
      '<p class="small">Для регистрации нужен пароль владельца сервера. После регистрации сохраните личный ключ для входа с других устройств.</p><label for="nickname">Как вас называть?</label><input id="nickname" name="nickname" maxlength="80" placeholder="Например, Саша" required><label for="registration-password">Пароль доступа</label><input id="registration-password" name="password" type="password" maxlength="1024" autocomplete="current-password" required>',
      async (data) => {
        const result = await api("/api/register", {
          nickname: data.get("nickname"),
          password: data.get("password"),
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
      authRequired: false,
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
function chooseFile(accept, callback, capture) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = accept;
  if (capture) input.setAttribute("capture", capture);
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
      ? `Готово без сети · версия ${APP_VERSION}`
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
async function exportFile(chosen = selection) {
  const local = await db.load();
  toast("Готовим XLSX…");
  const state = new Blob([fileJSON({ ...local.state, entries: periodEntries(local.state.entries, chosen, account) })], { type: "application/json" });
  const compressed = state.size > (1 << 20) && typeof CompressionStream !== "undefined";
  const body = compressed
    ? await new Response(state.stream().pipeThrough(new CompressionStream("gzip"))).blob()
    : state;
  const response = await fileRequest("/api/local-files/export", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(compressed ? { "Content-Encoding": "gzip" } : {}) },
    body,
  });
  download(await response.blob(), "finance-" + today() + ".xlsx");
}
async function showImported(bookId, connected) {
  if (connected) {
    // A background sync may still carry the snapshot from before this import.
    const snapshot = await api(`/api/books/${bookId}/sync`);
    await db.accept(snapshot, bookId);
  }
  if ((await db.meta("settings")).bookId !== bookId)
    throw Error("Книга переключена. Откройте нужную книгу");
  selection = periodRange("all"); pageIndex = 0;
  account = kind = category = query = "";
  view = "entries";
  location.hash = "entries";
  await refresh();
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
      await showImported(bookId, connected);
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
        await showImported(bookId, connected);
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
async function finishAssistant(saved, entries) {
  const result = await db.saveAssistant(saved.id, saved.bookId, entries.map(e => ({ ...e, note:e.note || "", tags:e.tags || "" })));
  await finishAssistantNavigation(saved,result.ids);
}
async function finishAssistantNavigation(saved,ids) {
  const draft = await db.meta("entry-draft:" + saved.bookId);
  if (saved.entryDraftId && draft?.draft.id === saved.entryDraftId) {
    await db.setMeta("entry-draft:" + saved.bookId, null);
    if (entryReturn?.draft.id === saved.entryDraftId) entryReturn = null;
  }
  const background = () => view !== "assistant" || dialog.open || selectingMessages || quotedMessages.length>0 || (editingCategory&&editingCategory!==saved.id) || !!aiText.trim() || !!aiAttachment || !!recording || (entryReturn && entryReturn.draft.id !== saved.entryDraftId);
  await revealEntries(ids, saved.bookId, background);
  backgroundSync();
}
async function processAI() {
  if (processAI.busy || !navigator.onLine || !current.settings.connected || current.settings.revoked) return;
  processAI.busy = true;
  try {
    if(await chat.pendingDeletion(current.settings))return;
    const unsaved = ((await db.meta("ai-results")) || []).filter(x => !x.manual && !x.cancelled && (!x.ownerId || x.ownerId===current.settings.userId) && x.bookId===current.settings.bookId && !x.saved && x.result.action==="add" && !x.result.receipt);
    for (const saved of unsaved) {
      try { await finishAssistant(saved,saved.result.entries); }
      catch(error) { await db.reviewAssistant(saved.id, saved.bookId, "Проверьте перед сохранением: " + error.message); fail(error); }
    }
    const queue = (await db.meta("ai-queue")) || [];
    for (const item of queue) {
      if ((item.ownerId && item.ownerId!==current.settings.userId) || item.bookId !== current.settings.bookId || item.paused || item.retryAt > Date.now()) continue;
      aiInFlight = item.input.id; await refresh();
      const progress=setTimeout(()=>syncChat().catch(()=>{}),500);
      try {
        const response = await api(`/api/books/${item.bookId}/assistant`, item.input.contextMode==="explicit"?await chat.inputFor(item):item.input,undefined,item.ownerId || current.settings.userId);
        if (item.input.image || item.receipt) { response.receipt = true; if(!response.category)response.action = "review"; }
        aiResults = item.input.contextMode==="explicit"?await chat.complete(item,response):await db.completeAI(item, response);
        if(item.input.contextMode!=="explicit")chat.migrateLegacyAudio().then(()=>refresh()).catch(fail);
        const saved = aiResults.find(x=>x.id===item.input.id && x.bookId===item.bookId);
        if (saved && !saved.saved && response.action === "add" && !response.receipt) {
          try { await finishAssistant(saved,response.entries); } catch (error) {
            await db.reviewAssistant(saved.id, saved.bookId, "Проверьте перед сохранением: " + error.message);
            fail(Error("Не удалось добавить: " + error.message + ". Проверьте подготовленные операции."));
          }
        }
      } catch (error) {
        if(error.status===410&&item.input.contextMode==="explicit") {await chat.cancelTask({userId:item.ownerId,bookId:item.bookId},item.input.taskId);await db.editAI(item.input.id,item.bookId,null);await refresh();continue;}
        const attempts = (item.attempts || 0) + 1;
        const permanent = [400, 401, 403, 413, 422].includes(error.status);
        await db.editAI(item.input.id, item.bookId, {
          attempts, paused: permanent || attempts >= 3 || error.retryAfter >= 3600,
          retryAt: Date.now() + Math.max(30000 * 2 ** (attempts - 1), (error.retryAfter || 0) * 1000), error: error.message || "Не удалось отправить запрос",
        });
        aiInFlight = ""; await refresh(); break;
      } finally { clearTimeout(progress);aiInFlight = ""; }
      await refresh();
    }
  } finally {
    processAI.busy = false;
    const pending=(await db.meta("ai-queue")) || [];
    if(navigator.onLine&&current.settings.connected&&!current.settings.revoked&&!await chat.pendingDeletion(current.settings)&&pending.some(x=>x.bookId===current.settings.bookId&&(!x.ownerId||x.ownerId===current.settings.userId)&&!x.paused&&!(x.retryAt>Date.now())))
      setTimeout(backgroundSync,0);
  }
}
async function aiReview(id, asOne = false) {
  const bookId = current.settings.bookId;
  const saved = await ensureAssistant(id);
  if (!saved || saved.bookId !== current.settings.bookId) return;
  if (saved.saved) {
    await revealEntries(saved.savedIDs || saved.result.entries.map(e=>e.id),bookId);
    return;
  }
  const reviewState={...current.state,categories:[...current.state.categories,...(saved.pendingCategories || [])]};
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
          `<div><p>${esc(e.note || "Операция " + (i + 1))}</p><label>Сумма</label><input name="amount${i}" inputmode="decimal" value="${esc(e.amount)}" required><div class="form-grid"><div><label>Дата</label><input name="date${i}" type="date" value="${esc(e.date)}" required></div><div><label>Время</label><input name="time${i}" type="time" value="${esc(e.time || "")}" step="60"></div></div><label>${e.kind === "transfer" ? "Откуда" : "Счет"}</label><select name="account${i}"><option value="">Выберите счет</option>${opts(
            current.state.accounts.filter((x) => !x.deleted),
            e.accountId,
          )}</select>${
            e.kind === "transfer"
              ? `<label>Куда</label><select name="toAccount${i}"><option value="">Выберите счет</option>${opts(
                  current.state.accounts.filter((x) => !x.deleted),
                  e.toAccountId,
                )}</select>`
              : `<label>Категория</label><select name="category${i}"><option value="">Выберите категорию</option>${opts(
                  reviewState.categories.filter(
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
        validateEntry(e, reviewState);
      }
      if (saved.result.total && cents(saved.result.total) !== total)
        throw Error(
          "Сумма строк не совпадает с итогом чека: " +
            saved.result.total +
            " ₽",
        );
      await db.saveAssistant(saved.id, bookId, draft,saved.pendingCategories || []);
      if (saved.entryDraftId && entryReturn?.draft.id === saved.entryDraftId) {
        await db.setMeta("entry-draft:" + bookId, null);
        entryReturn = null;
      }
      dialog.close();
      await refresh();
      await revealEntries(draft.map(e=>e.id), bookId);
      backgroundSync();
    },
  );
  if(saved.pendingCategories?.length)dialog.querySelector('button[type="submit"]').textContent=`Создать категорию и сохранить (${draft.length})`;
  dialog
    .querySelector("[data-action=receipt-one]")
    ?.addEventListener("click", () => aiReview(id, true));
}
async function imageAttachment(file) {
  if (attachmentBusy || recording) throw Error("Сначала закончите запись или обработку вложения");
  attachmentBusy = true;
  const bookId = current.settings.bookId;
  try {
    if (file.size > 15 << 20) throw Error("Фото слишком большое");
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    if (bookId !== current.settings.bookId) return;
    aiAttachment = {
      image: canvas.toDataURL("image/jpeg", 0.82),
      label: "Фото чека · " + file.name,
    };
    const target = document.querySelector("#ai-attachment");
    if (target) target.innerHTML = attachmentHTML();
  } catch (error) {
    throw Error(error.name === "InvalidStateError" ? "Не удалось прочитать фото. Выберите JPEG или PNG" : error.message);
  } finally { attachmentBusy = false; if (view === "assistant") render(); }
}
async function prepareVoice(original) {
  let context;
  try {
    context=new AudioContext();
    const decoded=await context.decodeAudioData(await original.arrayBuffer());
    if(decoded.duration<=0||decoded.duration>60)throw Error("Запись должна быть не длиннее минуты");
    const offline=new OfflineAudioContext(1,Math.ceil(decoded.duration*16000),16000),source=offline.createBufferSource();
    source.buffer=decoded;source.connect(offline.destination);source.start();
    const mono=await offline.startRendering(),samples=mono.getChannelData(0),buffer=new ArrayBuffer(44+samples.length*2),data=new DataView(buffer);
    const text=(offset,value)=>[...value].forEach((c,i)=>data.setUint8(offset+i,c.charCodeAt(0)));
    text(0,"RIFF");data.setUint32(4,buffer.byteLength-8,true);text(8,"WAVEfmt ");data.setUint32(16,16,true);
    data.setUint16(20,1,true);data.setUint16(22,1,true);data.setUint32(24,16000,true);data.setUint32(28,32000,true);
    data.setUint16(32,2,true);data.setUint16(34,16,true);text(36,"data");data.setUint32(40,samples.length*2,true);
    samples.forEach((s,i)=>data.setInt16(44+i*2,Math.max(-1,Math.min(1,s))*32767,true));
    return {audio:chat.bufferBase64(buffer),original,label:`Голос · ${Math.ceil(decoded.duration)} сек.`};
  } finally {if(context&&context.state!=="closed")await context.close().catch(()=>{});}
}
let recordingStream;
function stopVoice() {
  if(recording?.state==="recording")recording.stop();
  recordingStream?.getTracks().forEach(track=>track.stop());
}
async function recordAudio() {
  if(recording){stopVoice();return;}
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error("Запись недоступна. Используйте диктовку клавиатуры или текст");
  if(attachmentBusy||submittingAI)throw Error("Дождитесь обработки вложения");
  attachmentBusy=true;
  const bookId=current.settings.bookId;let stream,recorder;
  try {
    stream=await navigator.mediaDevices.getUserMedia({audio:true});
    if(bookId!==current.settings.bookId||document.hidden||view!=="assistant"){stream.getTracks().forEach(t=>t.stop());return;}
    recorder=new MediaRecorder(stream);
  } catch(error){stream?.getTracks().forEach(t=>t.stop());throw Error(error.name==="NotAllowedError"?"Разрешите доступ к микрофону в настройках браузера или используйте диктовку клавиатуры":"Не удалось включить микрофон");}
  finally {attachmentBusy=false;}
  const chunks=[];
  recording=recorder;recordingStream=stream;recordingStarted=Date.now();cancelRecording=false;aiAttachment=null;
  recordingDone=new Promise(resolve=>{resolveRecording=resolve;});
  const done=resolveRecording;
  recordingTimer=setInterval(()=>{const time=document.querySelector("#record-time");if(time)time.textContent=Math.floor((Date.now()-recordingStarted)/1000)+" с";},1000);
  const timeout=setTimeout(stopVoice,55000);
  const release=()=>{clearTimeout(timeout);clearInterval(recordingTimer);stream.getTracks().forEach(t=>t.stop());recording=null;recordingStream=null;};
  recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
  recorder.onstop=async()=>{
    release();attachmentBusy=true;
    try {
      if(cancelRecording||bookId!==current.settings.bookId){done(false);return;}
      const original=chunks.length===1?chunks[0]:new Blob(chunks,{type:recorder.mimeType || chunks[0]?.type || "audio/webm"});
      aiAttachment={original,label:"Голосовая запись"};
      render();
      const prepared=await prepareVoice(original);
      if(bookId===current.settings.bookId){aiAttachment=prepared;done(true);}else done(false);
    } catch(error){
      console.warn("Voice preparation failed",error);
      if(bookId===current.settings.bookId&&aiAttachment){aiAttachment.error="Не удалось подготовить WAV. Запись можно прослушать и повторить подготовку";fail(Error(aiAttachment.error));}
      done(false);
    } finally {attachmentBusy=false;recordingDone=undefined;resolveRecording=undefined;if(view==="assistant")render();}
  };
  recorder.onerror=()=>{cancelRecording=true;stopVoice();release();attachmentBusy=false;done(false);fail(Error("Запись прервалась. Попробуйте ещё раз"));if(view==="assistant")render();};
  try {recorder.start();render();}
  catch {release();done(false);throw Error("Не удалось начать запись. Используйте диктовку клавиатуры или текст");}
}

document.addEventListener("click", (event) => {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = target.dataset.action;
  if(action.startsWith("chat-category-"))editingCategory=target.dataset.id;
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
        case "period": periodForm(); break;
        case "period-mode":
          if (target.dataset.mode === "range") periodForm("range");
          else { selection = periodRange(target.dataset.mode); pageIndex = 0; render(); }
          break;
        case "prev": case "next":
          selection = shiftPeriod(selection, action === "prev" ? -1 : 1); pageIndex = 0; render(); break;
        case "ring-expense": case "ring-income": ringKind = action === "ring-expense" ? "expense" : "income"; render(); break;
        case "page-prev": case "page-next": pageIndex += action === "page-prev" ? -1 : 1; render(); break;
        case "account-filter":
          account = target.dataset.id; pageIndex = 0;
          render();
          break;
        case "category-filter":
          category = target.dataset.id; query = ""; kind = ringKind; pageIndex = 0;
          location.hash = "entries";
          break;
        case "entry-filters":
          entryFilterForm();
          break;
        case "clear-kind":
          kind = ""; pageIndex = 0; render();
          break;
        case "clear-entry-filters":
          account = kind = category = query = ""; pageIndex = 0;
          dialog.close(); render();
          break;
        case "clear-category":
          category = ""; pageIndex = 0;
          render();
          break;
        case "all-entries":
          category = "";
          kind = "";
          location.hash = "entries";
          break;
        case "manage-categories":
          catalogList("category");
          break;
        case "manage-accounts":
          catalogList("account");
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
            if (target.dataset.entity === "account" && account === target.dataset.id) account = "";
            if (target.dataset.entity === "category" && category === target.dataset.id) category = "";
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
              const previousBook = dialog.dataset.bookId, previousUser = current.settings.userId;
              await api("/api/recover", { key: data.get("key") });
              me = await api("/api/me");
              if (me.books.length) {
                const book = me.books.find(x => x.id === previousBook) || me.books[0];
                if (book.id === previousBook && me.user.id === previousUser) {
                  await db.reconnect(previousBook, previousUser, me.user.nickname);
                  await sync().catch(() => {}); // The restored session is valid; unsent edits stay queued if the server is temporarily unavailable.
                } else {
                  const snapshot = await api(`/api/books/${book.id}/sync`);
                  await db.switchBook({ ...current.settings, bookId: book.id, bookName: book.name,
                    connected: true, userId: me.user.id, nickname: me.user.nickname,
                    revoked: false, authRequired: false }, snapshot, previousBook);
                }
              } else {
                if ((await db.meta("settings")).bookId !== previousBook) throw Error("Книга изменилась. Повторите вход");
                await db.setMeta("settings", { ...current.settings, connected: false,
                  userId: me.user.id, nickname: me.user.nickname, authRequired: false });
              }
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
            db.backupFile({
              format: "finance-backup-v2",
              origin: location.origin,
              base: archive.base,
              outbox: archive.pending,
              meta: [{ id: "settings", value: archive.settings }],
            }),
            "finance-archive.json",
          );
          break;
        }
        case "backup":
          download(
            db.backupFile(await db.backup()),
            "finance-backup-" + today() + ".json",
          );
          break;
        case "restore":
          chooseFile(".json", async (file) => {
            if (
              confirm(
                "Заменить локальные данные резервной копией? Сначала скачайте текущую копию.",
              )
            ) {
              await db.restore(await db.readBackup(file));
              await refresh();
              toast("Локальная копия восстановлена");
            }
          });
          break;
        case "storage": {
          if(!navigator.storage?.persist){toast("Этот браузер не поддерживает запрос постоянного хранения. Пользуйтесь синхронизацией и резервными копиями");break;}
          const granted = await navigator.storage.persist();
          await db.setMeta("storage-permission",granted?"granted":"denied");
          toast(
            granted
              ? "Постоянное хранение разрешено"
              : "Браузер отказал в постоянном хранении. Он может принять решение без системного запроса. Синхронизируйте записи.",
          );
          break;
        }
        case "diagnostics": {
          const estimate = await navigator.storage?.estimate?.(),
            persistent = await navigator.storage?.persisted?.();
          const cacheSize=await chat.mediaStats(),size=bytes=>bytes==null?"нет оценки":`${(bytes/1024/1024).toLocaleString("ru-RU",{maximumFractionDigits:1})} MiB`;
          const storageState=persistent===undefined?"API не поддерживается":persistent?"предоставлено":await db.meta("storage-permission")==="denied"?"браузер отказал в запросе":"пока не предоставлено";
          modal(
            "Диагностика",
            `<div class="stack"><p>Первый локальный экран: <b>${Math.round(readyMs)} мс</b></p><p>Операций в книге: ${current.state.entries.filter((e) => !e.deleted).length}</p><p>Ожидают отправки: ${current.pending.length}</p><p>Постоянное хранение: ${storageState}</p><p>Занято: ${size(estimate?.usage)}</p><p>Оценочная квота браузера: ${size(estimate?.quota)}</p><p>Локальное аудио: ${size(cacheSize)}</p><p class="small">Браузер сам решает, предоставлять ли постоянное хранение; окно разрешения может не появляться. Пользователь всё равно может очистить данные сайта.</p><p class="small">Время — один локальный запуск, не p95.</p><a href="/benchmark.html">Отдельный тест на 10 000 операций</a></div>`,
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
        case "entry-return":
          entryForm(null, entryReturn);
          break;
        case "check-update":
          await checkUpdates(true);
          break;
        case "apply-update":
          await applyUpdate();
          break;
        case "suggestion":
          aiText = target.dataset.text;
          document.querySelector("#ai-text").value = target.dataset.text;
          document.querySelector("#ai-text").focus();
          break;
        case "ai-retry":
          await db.editAI(target.dataset.id, current.settings.bookId, { attempts: 0, paused: false, retryAt: 0, error: "" });
          await refresh();
          await processAI();
          break;
        case "ai-cancel":
          await deleteMessages([target.dataset.id]);
          break;
        case "ai-photo":
          modal("Фото чека", `<div class="stack">${btn("ai-file", icon("photo") + "Выбрать файл", "secondary")}${btn("ai-camera", icon("camera") + "Сделать фото", "secondary")}</div>`);
          break;
        case "ai-file":
          dialog.close(); chooseFile("image/*", imageAttachment);
          break;
        case "ai-camera":
          dialog.close(); chooseFile("image/*", imageAttachment, "environment");
          break;
        case "ai-record":
          await recordAudio();
          break;
        case "chat-menu": chatMenu();break;
        case "chat-message-menu": chatMessageMenu(target.dataset.id);break;
        case "chat-select-mode": selectingMessages=true;dialog.close();render();break;
        case "chat-select":
          selectingMessages=true;
          if(selectedMessages.has(target.dataset.id))selectedMessages.delete(target.dataset.id);
          else {if(selectedMessages.size>=100)throw Error("Выберите до 100 сообщений");selectedMessages.add(target.dataset.id);}
          dialog.close();render();break;
        case "chat-selection-close": selectingMessages=false;selectedMessages.clear();render();break;
        case "chat-quote": await quoteMessages(target.dataset.id);break;
        case "chat-copy": await copyMessages(target.dataset.id);break;
        case "chat-unquote": quotedMessages=quotedMessages.filter(m=>m.id!==target.dataset.id);render();break;
        case "chat-delete": await deleteMessages(target.dataset.id?[target.dataset.id]:[...selectedMessages]);break;
        case "chat-clear-history": await deleteMessages([],true);break;
        case "chat-detach": await chat.detach(current.settings);await refresh();break;
        case "chat-continue": await continueTask(target.dataset.id);break;
        case "chat-legacy": legacyView=true;selectingMessages=false;selectedMessages.clear();dialog.close();await refresh();break;
        case "chat-current": legacyView=false;selectingMessages=false;selectedMessages.clear();dialog.close();await refresh();break;
        case "chat-import": await importLegacyHistory();break;
        case "chat-older": await olderMessages();break;
        case "chat-play-legacy":
        case "chat-play": {
          const settings={...current.settings},m=displayedMessage(target.dataset.id);if(!m)return;
          target.disabled=true;
          try {
            const blob=m.legacyMediaKey?(await chat.media({userId:"legacy",bookId:settings.bookId},m.id))?.blob:await loadChatAudio(settings,m.id),latest=m.legacyMediaKey?displayedMessage(m.id):await chat.message(settings,m.id);
            if(!blob)throw Error("Эта запись больше не доступна на устройстве");
            if(!latest||latest.deleted||chat.scopeOf(current.settings)!==chat.scopeOf(settings))return;
            const cached=audioURLs.get(m.key);if(cached)URL.revokeObjectURL(cached.url);
            audioURLs.set(m.key,{audio:blob,url:URL.createObjectURL(blob)});render();
            document.querySelector(`audio[data-audio-key="${CSS.escape(m.key)}"]`)?.play().catch(()=>{});
          }finally{target.disabled=false;}break;
        }
        case "chat-category-suggest": {const draft=currentCategoryDraft(target.dataset.id);if(draft)await suggestCategoryStyles(draft);break;}
        case "chat-category-manual": await manualCategoryStyle(target.dataset.id);break;
        case "chat-category-style": {
          const draft=currentCategoryDraft(target.dataset.id),style=draft?.styles[Number(target.dataset.index)];
          if(draft&&style){draft.icon=style.icon;draft.color=style.color;draft.styleChosen=true;draft.generation++;await saveCategoryStyleDraft(draft);render();}break;
        }
        case "chat-category-create": await createAssistantCategory(target.dataset.id);break;
        case "ai-choice": {
          const saved = await ensureAssistant(target.dataset.id);
          if (!saved || saved.saved || saved.result.receipt || !saved.result.question?.choices?.some(c=>c.categoryId===target.dataset.category)) return;
          target.disabled = true;
          try { await finishAssistant(saved,saved.result.entries.map(e=>({...e,categoryId:target.dataset.category}))); }
          finally { target.disabled = false; } break;
        }
        case "ai-stop": stopVoice(); break;
        case "ai-abort": cancelRecording = true; stopVoice(); break;
        case "ai-prepare": {
          if(attachmentBusy||!aiAttachment?.original)return;
          attachmentBusy=true;render();
          try{aiAttachment=await prepareVoice(aiAttachment.original);}finally{attachmentBusy=false;render();}break;
        }
        case "ai-clear": aiAttachment = null; render(); break;
        case "ai-review":
          await aiReview(target.dataset.id);
          break;
      }
    })(),
  ).catch(fail);
});
document.addEventListener("input", (event) => {
  if(event.target.dataset.categoryField){
    const draft=currentCategoryDraft(event.target.dataset.id);if(draft){draft[event.target.dataset.categoryField]=event.target.value;draft.generation++;draft.styleInput=null;draft.error="";if(!event.isComposing)render();}return;
  }
  if (event.target.id === "ai-text") {
    aiText = event.target.value; resizeComposer();
    clearTimeout(draftTimer);
    const book = draftBook,
      text = aiText;
    draftTimer = setTimeout(
      () => db.setMeta("ai-draft:" + book, text).catch(fail),
      300,
    );
  }
  if (event.target.id === "search") {
    query = event.target.value; pageIndex = 0;
    document.querySelector("#entries-list").innerHTML = entryList();
    document.querySelector("#list-total").textContent = entriesTotal();
  }
});
document.addEventListener("compositionend",event=>{if(event.target.dataset.categoryField)render();});
document.addEventListener("keydown",event=>{if(event.target.matches('input[data-category-field]')&&event.key==="Enter"){event.preventDefault();event.target.blur();}});
document.addEventListener("focusin",event=>{const card=event.target.closest?.('[data-category-card]');if(card)editingCategory=card.dataset.categoryCard;});
document.addEventListener("change", (event) => {
  if (event.target.id === "overview-account") { account = event.target.value; pageIndex = 0; render(); }
});
document.addEventListener("submit",async event=>{
  if(event.target.id!=="ai-form")return;
  event.preventDefault();
  if(submittingAI)return;
  submittingAI=true;
  editingCategory="";
  const clickedAt=new Date(),text=document.querySelector("#ai-text").value.trim(),settings={...current.settings},bookId=settings.bookId;
  const date=today(),time=`${String(clickedAt.getHours()).padStart(2,"0")}:${String(clickedAt.getMinutes()).padStart(2,"0")}`;
  event.target.querySelector("[type=submit]").disabled=true;
  try {
    if(!settings.userId)throw Error("Подключите синхронизацию в настройках, чтобы пользоваться помощником");
    const context=await db.meta("ai-context:"+bookId),active=context?.pending&&context.userId===settings.userId?context:null;
    const head=await chat.state(settings);
    const input={id:crypto.randomUUID(),text,taskId:active?.taskId || crypto.randomUUID(),mode:"auto",contextMode:"explicit",sentAt:clickedAt.toISOString(),chatEpoch:head.epoch,
      date:active?.date || entryReturn?.draft.date || date,time:active?.time ?? entryReturn?.draft.time ?? time,
      accountId:active?.accountId || entryReturn?.draft.accountId || account || current.state.accounts.find(x=>!x.deleted)?.id,
      ...(active?{pendingTaskId:active.taskId}:{}),...(quotedMessages.length?{quoteIds:quotedMessages.map(m=>m.id)}:{})};
    if(recording){stopVoice();if(!await recordingDone)throw Error("Запись не отправлена. Прослушайте её и повторите подготовку");}
    else if(attachmentBusy){
      if(recordingDone){if(!await recordingDone)throw Error("Не удалось подготовить запись");}
      else throw Error("Дождитесь обработки вложения");
    }
    if(aiAttachment?.original&&!aiAttachment.audio){attachmentBusy=true;render();try{aiAttachment=await prepareVoice(aiAttachment.original);}finally{attachmentBusy=false;}}
    if(!text&&!aiAttachment)throw Error("Напишите сообщение или запишите голос");
    if(aiAttachment?.image)input.image=aiAttachment.image;
    if(aiAttachment?.audio)input.audio=aiAttachment.audio;
    await chat.enqueue({bookId,ownerId:settings.userId,input,receipt:active?.receipt,createdAt:clickedAt.getTime(),entryDraftId:entryReturn?.draft.id},aiAttachment);
    clearTimeout(draftTimer);
    if(draftBook===bookId){if(aiText.trim()===text)aiText="";aiAttachment=null;quotedMessages=quotedMessages.filter(m=>!input.quoteIds?.includes(m.id));legacyView=false;await db.setMeta("ai-draft:"+bookId,aiText);}
    await refresh();toast(navigator.onLine?"Запрос отправляется":"Запрос сохранён до подключения");
    backgroundSync();
  } catch(error){if(recording)stopVoice();fail(error);}
  finally {submittingAI=false;if(view==="assistant")render();}
});

window.addEventListener("hashchange", () => {
  if (location.hash !== "#assistant" && recording?.state === "recording") stopVoice();
  view = ["overview", "entries", "assistant", "settings"].includes(
    location.hash.slice(1),
  )
    ? location.hash.slice(1)
    : "overview";
  render();
  if(view==="assistant")refresh().catch(fail);
  window.scrollTo(0, 0);
});
window.addEventListener("finance-updated", () => refresh().catch(fail));
window.addEventListener("finance-chat-updated",()=>{if(view==="assistant")refresh().catch(fail);});
document.addEventListener("scroll",event=>{if(event.target.matches?.(".chat-messages")&&event.target.scrollTop<24&&chatMore)olderMessages().catch(fail);},true);
window.addEventListener("finance-error", (event) => {
  if (event.detail.show || [401,403,410].includes(event.detail.status))
    fail(event.detail);
});
window.addEventListener("online", () => {
  refresh().catch(fail);
  backgroundSync();
});
window.addEventListener("offline", () => refresh().catch(fail));
document.addEventListener("visibilitychange", () => {
  if (document.hidden && recording?.state === "recording") stopVoice();
  if (!document.hidden) {
    backgroundSync();
    checkUpdates().catch(() => {});
  }
});
function showUpdate() {
  updateReady = true;
  const banner = document.querySelector("#app-update");
  if (banner) banner.hidden = false;
}
async function checkUpdates(manual = false) {
  if (!navigator.onLine) {
    if (manual) toast("Для проверки обновлений подключитесь к сети");
    return;
  }
  if (!swRegistration) {
    if (manual) toast("Офлайн-кеш ещё не готов. Повторите после загрузки приложения");
    return;
  }
  if (!manual && Date.now() - (checkUpdates.last || 0) < 60000) return;
  checkUpdates.last = Date.now();
  await swRegistration.update();
  if (swRegistration.waiting) showUpdate();
  if (manual) toast(updateReady ? "Новая версия готова: нажмите «Обновить»" : "Проверка выполнена. Если есть новая версия, кнопка появится после её загрузки");
}
async function applyUpdate() {
  if (dialog.open || recording || aiAttachment) {
    toast("Сначала сохраните или закройте форму и закончите работу с вложением");
    return;
  }
  const worker = swRegistration?.waiting;
  if (!worker) {
    updateReady = false;
    render();
    await checkUpdates(true);
    return;
  }
  clearTimeout(draftTimer);
  await db.setMeta("ai-draft:" + current.settings.bookId, aiText);
  applyingUpdate = true;
  worker.postMessage("ACTIVATE_UPDATE");
  setTimeout(() => {
    if (applyingUpdate) {
      applyingUpdate = false;
      toast("Обновление не завершилось. Сохраните данные и откройте приложение заново");
    }
  }, 15000);
}
async function start() {
  if (!isSecureContext || !crypto.randomUUID || !indexedDB)
    throw Error(
      "Для офлайн-приложения нужен HTTPS или localhost. Откройте адрес HTTPS из инструкции запуска.",
    );
  await db.initialize();
  aiResults = (await db.meta("ai-results")) || [];
  const legacyAudio=aiResults.some(x=>x.contextMode!=="explicit"&&x.audio);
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
      swRegistration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      const watchUpdate = () => {
        const worker = swRegistration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) showUpdate();
        });
      };
      swRegistration.addEventListener("updatefound", watchUpdate);
      watchUpdate();
      if (swRegistration.waiting) showUpdate();
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (applyingUpdate) location.reload();
        else offlineReady();
      });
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
  if(legacyAudio)setTimeout(()=>chat.migrateLegacyAudio().then(()=>refresh()).catch(fail),1500);
  setTimeout(()=>chat.prune().catch(()=>{}),30000);
  setInterval(()=>chat.prune().catch(()=>{}),3600000);
}
start().catch((error) => {
  root.innerHTML = `<main class="boot"><span class="brand-mark">₽</span><h2>Не удалось открыть учет</h2><p class="small">${esc(error.message)}</p><button class="primary" id="retry">Повторить</button></main>`;
  document.querySelector("#retry").onclick = () => location.reload();
});

function resizeComposer() {
  const input = document.querySelector("#ai-text");
  if (input) { input.style.height="auto"; input.style.height=Math.min(input.scrollHeight,120)+"px"; }
  viewportHeight();
}
function viewportHeight() {
  const viewport = window.visualViewport;
  const height = viewport?.height || innerHeight, offset = viewport?.offsetTop || 0;
  document.documentElement.dataset.keyboard = String(height < 550 && !!document.querySelector(".assistant"));
  document.documentElement.style.setProperty("--keyboard-offset",Math.max(0,innerHeight-height-offset)+"px");
  const chat = document.querySelector(".assistant"), nav = document.querySelector(".nav");
  if (chat) chat.style.setProperty("--chat-height",Math.max(100,height+offset-chat.getBoundingClientRect().top-(nav?.offsetHeight || 70)-16)+"px");
}
window.visualViewport?.addEventListener("resize", viewportHeight); viewportHeight();
window.visualViewport?.addEventListener("scroll", viewportHeight);
window.addEventListener("pagehide", () => {
  if (recording?.state === "recording") { cancelRecording = true; stopVoice(); }
  for (const cached of audioURLs.values()) URL.revokeObjectURL(cached.url);
  audioURLs.clear();
});
