/* Oktell Pulse · data: слой серверных данных (этап 3, A3).
   Загружается ПОСЛЕ io.js и переопределяет ввод/вывод на API.
   Аналитика и эпизоды детектора приходят с сервера;
   в localStorage хранятся только настройки интерфейса. */
"use strict";

const DATA_API = {
  bounds: '/api/v1/data/bounds',
  snapshot: ['/api/v1/data/snapshot', '/api/v1/snapshot', '/api/v1/data'],
  import: '/api/v1/reports/import',
  report: id => '/api/v1/reports/' + id,
  calls: '/api/v1/calls',
  call: id => '/api/v1/calls/' + id,
  bulk: '/api/v1/calls/bulk-delete',
  employee: id => '/api/v1/employees/' + id,
  episodes: '/api/v1/detector/episodes'
};

let SRV_DATA = { bounds: null, loaded: false, loading: false, url: null, truncated: false };
try { SRV_DATA.url = localStorage.getItem('oktell-snapshot-url'); } catch (e) { SRV_DATA.url = null; }
window.SRV_MASKED = true;
var UNMASK_LEFT = 0, UNMASK_TICK = null; // окно раскрытия номеров (сек); срок считает сервер
const PENDING_FILES = new Map();

/* ---------- эпизоды детектора (сервер) ---------- */
var SRV_EPISODES = [];
let EP_KEY = null, EP_SIG = '', EP_INFLIGHT = false;

function srvSetEpisodes(list) {
  SRV_EPISODES = Array.isArray(list) ? list : [];
  EP_KEY = S.ui.from + '|' + S.ui.to;
  EP_SIG = SRV_EPISODES.map(e => e.id).join(',');
}

function srvInvalidateEpisodes() { EP_KEY = null; }

async function loadEpisodes(force) {
  if (!SESS || EP_INFLIGHT) return false;
  const key = S.ui.from + '|' + S.ui.to;
  if (!force && key === EP_KEY) return false;
  EP_INFLIGHT = true;
  try {
    const res = await apiFetch(DATA_API.episodes + '?from=' + encodeURIComponent(S.ui.from) + '&to=' + encodeURIComponent(S.ui.to));
    const raw = (res && res.items) || res || [];
    SRV_EPISODES = Array.isArray(raw) ? raw.map(mapServerEpisode) : [];
  } catch (e) {
    SRV_EPISODES = [];
  }
  EP_INFLIGHT = false;
  const sig = SRV_EPISODES.map(e => e.id).join(',');
  const changed = key !== EP_KEY || sig !== EP_SIG;
  EP_KEY = key; EP_SIG = sig;
  return changed;
}

/* ---------- нормализация: принимаем и legacy-ключи, и snake_case ---------- */
const toMs = v => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  const t = new Date(String(v)).getTime();
  return isNaN(t) ? null : t;
};
const pick = (o, keys, def) => {
  for (let i = 0; i < keys.length; i++) {
    const v = o[keys[i]];
    if (v !== undefined && v !== null) return v;
  }
  return def;
};
const mapCall = r => ({
  id: r.id, rid: pick(r, ['rid', 'report_id'], null),
  t: toMs(pick(r, ['t', 'event_ts'], null)),
  phone: String(pick(r, ['phone'], '') || ''),
  emp: pick(r, ['emp', 'employee'], '—') || '—',
  proj: pick(r, ['proj', 'project'], '—') || '—',
  task: pick(r, ['task'], '—') || '—',
  res: pick(r, ['res', 'result'], RES.N),
  rea: +pick(r, ['rea', 'reaction_sec'], 0) || 0,
  src: pick(r, ['src', 'source'], 'out')
});
const mapHourly = r => ({
  id: r.id, rid: pick(r, ['rid', 'report_id'], null), day: r.day,
  range: pick(r, ['range', 'interval'], ''),
  total: +pick(r, ['total'], 0) || 0, served: +pick(r, ['served'], 0) || 0, lost: +pick(r, ['lost'], 0) || 0
});
const mapOps = r => ({
  id: r.id, rid: pick(r, ['rid', 'report_id'], null), day: r.day,
  name: pick(r, ['name', 'employee'], '—'),
  sys: +pick(r, ['sys', 'sys_sec'], 0) || 0, brk: +pick(r, ['brk', 'break_sec'], 0) || 0,
  inb: +pick(r, ['inb', 'inbound_sec'], 0) || 0, outb: +pick(r, ['outb', 'outbound_sec'], 0) || 0,
  talk: +pick(r, ['talk', 'talk_sec'], 0) || 0, util: +pick(r, ['util', 'utilization'], 0) || 0,
  out: +pick(r, ['out', 'out_sec'], 0) || 0
});
const mapStatus = r => ({
  id: r.id, rid: pick(r, ['rid', 'report_id'], null),
  t: toMs(pick(r, ['t', 'event_ts'], null)),
  name: pick(r, ['name', 'employee'], '—'),
  st: pick(r, ['st', 'status'], '—'), prev: +pick(r, ['prev', 'prev_status_min'], 0) || 0
});
const mapReport = r => ({
  id: r.id, name: pick(r, ['name', 'filename'], '—'), type: pick(r, ['type'], 'manual'),
  up: toMs(pick(r, ['up', 'uploaded_at'], null)) || Date.now(),
  from: pick(r, ['from', 'period_from'], null), to: pick(r, ['to', 'period_to'], null),
  rows: +pick(r, ['rows', 'row_count'], 0) || 0, seed: !!r.seed
});
const mapEmployee = r => ({
  id: r.id, name: pick(r, ['name', 'full_name'], '—'),
  role: pick(r, ['role'], 'operator') || 'operator',
  active: pick(r, ['active'], true) !== false, excluded: !!r.excluded,
  created: toMs(pick(r, ['created', 'created_at'], null)) || Date.now(),
  lastLogin: toMs(pick(r, ['lastLogin', 'last_login_at'], null)),
  login: pick(r, ['login'], null), userId: pick(r, ['user_id'], null)
});

/* ---------- загрузка снапшота ---------- */
async function fetchSnapshot() {
  const unmask = (UNMASK_LEFT > 0 && isStaff() && !S.ui.preview) ? 1 : 0;
  const f = encodeURIComponent(S.ui.from), t = encodeURIComponent(S.ui.to);
  const q = '?from=' + f + '&to=' + t + '&date_from=' + f + '&date_to=' + t + '&unmask=' + unmask;
  const urls = (SRV_DATA.url ? [SRV_DATA.url] : []).concat(DATA_API.snapshot.filter(u => u !== SRV_DATA.url));
  let last = null;
  for (let i = 0; i < urls.length; i++) {
    try { const d = await apiFetch(urls[i] + q); SRV_DATA.url = urls[i]; try { localStorage.setItem('oktell-snapshot-url', urls[i]); } catch (e2) {} return d; }
    catch (e) { if (e.status === 401) throw e; last = e; }
  }
  throw last || new Error('Сервер данных недоступен');
}

function applySnapshot(d) {
  const meta = d.meta || {};
  const b = d.bounds || { min: meta.from || d.from, max: meta.to || d.to };
  if (b && b.min && b.max) SRV_DATA.bounds = { min: b.min, max: b.max };
  SRV_DATA.truncated = !!(d.truncated || meta.truncated);
  const unmasked = d.unmasked !== undefined ? !!d.unmasked : (meta.masked === false);
  window.SRV_MASKED = !unmasked;
  const left = +pick(d, ['unmask_left'], 0) || 0;
  if (unmasked && left > 0) { UNMASK_LEFT = left; startUnmaskTick(); }
  else if (UNMASK_LEFT > 0 && !unmasked) {
    UNMASK_LEFT = 0; clearInterval(UNMASK_TICK); UNMASK_TICK = null;
    toast('Окно раскрытия истекло — номера снова скрыты', 'ok');
  }

  S.calls = (d.calls || []).map(mapCall).filter(c => c.t != null);
  S.hourly = (d.hourly || []).map(mapHourly);
  S.ops = (d.ops || []).map(mapOps);
  S.status = (d.status || []).map(mapStatus).filter(s => s.t != null);
  S.reports = (d.reports || []).map(mapReport);
  if (Array.isArray(d.employees) && d.employees.length) S.users = d.employees.map(mapEmployee);
  S.ui.reg.sel = [];
  save();
}

async function loadServerData(rerender) {
  if (SRV_DATA.loading) return;
  SRV_DATA.loading = true;
  try {
    if (!SRV_DATA.bounds) {
      try {
        const b = await apiFetch(DATA_API.bounds);
        if (b && b.min && b.max) SRV_DATA.bounds = { min: b.min, max: b.max };
      } catch (e) { /* границы придут из снапшота */ }
    }
    if (SRV_DATA.bounds && S.ui.preset === 'all') {
      S.ui.from = SRV_DATA.bounds.min; S.ui.to = SRV_DATA.bounds.max;
    }
    applySnapshot(await fetchSnapshot());
    SRV_DATA.loaded = true;
    if (rerender && SESS) render();
  } catch (e) {
    if (e.status === 401) { SRV_DATA.loading = false; doLogout('expired'); return; }
    toast('Не удалось загрузить данные с сервера: ' + (e.message || ''), 'bad');
  }
  SRV_DATA.loading = false;
}

/* ---------- multipart-загрузка (apiFetch ставит JSON, здесь нужен boundary) ---------- */
async function apiUpload(url, formData) {
  let res;
  try {
    res = await fetch(url, {
      method: 'POST', body: formData, credentials: 'include',
      headers: { 'x-requested-with': 'XMLHttpRequest' }
    });
  } catch (e) { const err = new Error('Сервер недоступен'); err.status = 0; throw err; }
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) {
    let msg = 'Ошибка ' + res.status;
    if (data && typeof data.detail === 'string') msg = data.detail;
    const err = new Error(msg); err.status = res.status; throw err;
  }
  return data;
}

/* ---------- переопределение точек ввода/вывода ---------- */
const _save = save;
save = function () {
  try {
    const slim = Object.assign({}, S, { calls: [], hourly: [], ops: [], status: [], reports: [], users: [], audit: [] });
    localStorage.setItem(LS, JSON.stringify(slim));
  } catch (e) { /* переполнение не критично: данные на сервере */ }
};

const _dataBounds = dataBounds;
dataBounds = function () {
  if (SRV_DATA.bounds) return SRV_DATA.bounds;
  return _dataBounds();
};

const _applyPreset = applyPreset;
applyPreset = function (p) {
  const b = dataBounds();
  if (p === 'all') { S.ui.from = b.min; S.ui.to = b.max; }
  else if (p === 'last7') {
    const d = new Date(b.max + 'T12:00:00'); d.setDate(d.getDate() - 6);
    S.ui.from = dayKey(d.getTime()); S.ui.to = b.max;
  }
  S.ui.preset = p; save();
  loadServerData(true);
};

const _enterApp = enterApp;
enterApp = async function () {
  await loadServerData(false);
  await loadEpisodes(true);
  _enterApp();
  // 8.4b: после перезагрузки страницы восстанавливаем окно раскрытия, если оно ещё активно на сервере
  if (isStaff() && !S.ui.preview) {
    try {
      const st = await apiFetch('/api/v1/unmask/status');
      if (st && st.active && +st.left > 0) {
        UNMASK_LEFT = +st.left; startUnmaskTick();
        toast('Окно раскрытия номеров ещё активно: ' + fmtSec(UNMASK_LEFT), 'warn');
        await loadServerData(true);
      }
    } catch (e) { /* нет соединения — работаем с маской */ }
  }
};

const _handleFiles = handleFiles;
handleFiles = function (files) {
  Array.from(files).forEach(f => PENDING_FILES.set(f.name, f));
  _handleFiles(files);
};

const _afterRender = afterRender;
afterRender = function () {
  _afterRender();
  // Кнопка «Пересчитать» на странице «Детектор»: эпизоды строятся сервером
  // только при импорте/удалении отчёта, правке записей и смене порогов.
  // Если episodes опустели иначе (например, миграция 0002 очистила их при
  // чистке дублей) — пересчёт запускается вручную, без правки порогов.
  if (S.ui.route === 'detector') {
    const rb = $('#main .row-btns');
    if (rb && !rb.querySelector('[data-action="det-recompute"]')) {
      const rc = document.createElement('button');
      rc.className = 'btn';
      rc.setAttribute('data-action', 'det-recompute');
      rc.setAttribute('data-tt', 'Пересчёт детектора|Заново построить эпизоды по всем данным базы — например, после импорта, чистки дублей или правки записей');
      rc.innerHTML = ico('refresh', 15) + 'Пересчитать';
      rb.insertBefore(rc, rb.firstChild);
    }
  }
  const tools = $('#topbar .tb-tools');
  if (tools && !tools.querySelector('[data-action="data-refresh"]')) {
    const b = document.createElement('button');
    b.className = 'btn-ic'; b.setAttribute('data-action', 'data-refresh');
    b.setAttribute('aria-label', 'Обновить данные');
    b.setAttribute('data-tt', 'Обновить|Перечитать данные с сервера');
    b.innerHTML = ico('refresh', 18);
    tools.insertBefore(b, tools.firstChild);
  }
};

/* ---------- шапка (8.5): не даём topbar разъезжаться на 2 строки ----------
   При активном окне раскрытия в заголовке появлялась плашка «номера открыты»
   (+~120px) рядом с красной кнопкой «Номера · ММ:СС» в инструментах — на
   страницах с длинным заголовком («Детектор аномалий», «Персонал и доступ»)
   шапка переносилась на 2 строки. Плашка скрыта (дублирует кнопку), её
   подсказка перенесена на кнопку, перенос строк внутри заголовка запрещён. */
(function () {
  const st = document.createElement('style');
  st.textContent = '.open-eyes{display:none}.tb-title{flex-wrap:nowrap}.tb-title h1{white-space:nowrap}';
  document.head.appendChild(st);
})();
const _renderShell = renderShell;
renderShell = function () {
  _renderShell();
  const badge = document.querySelector('#topbar .open-eyes');
  if (badge) badge.remove();
  const stop = document.querySelector('#topbar [data-action="unmask-stop"]');
  if (stop) stop.setAttribute('data-tt',
    'Маска номеров|Номера открыты: полные номера видны вам и попадают в экспорт. Клик — скрыть раньше срока');
};

/* ---------- импорт на сервер ---------- */
ACT['imp-confirm'] = async function () {
  const c = TQ.cur;
  if (!c || !c.type) return;
  const file = PENDING_FILES.get(c.name);
  if (!file) { toast('Файл не найден в очереди — выберите его заново', 'warn'); return; }
  const btn = $('#drawer [data-action="imp-confirm"]');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span>Импортируем…'; }
  try {
    const fd = new FormData();
    fd.append('file', file, file.name);
    if (c.type === 'hourly' || c.type === 'ops') fd.append('day', c.day);
    const r = await apiUpload(DATA_API.import, fd);
    const rep = r.report || r;
    const rows = pick(rep, ['row_count', 'rows'], 0);
    PENDING_FILES.delete(c.name);
    srvInvalidateEpisodes();
    closeDrawer();
    await loadServerData(true);
    snd('ok');
    toast('Импортировано на сервер: ' + rows + ' записей из «' + c.name + '»', 'ok');
    if (r.skipped) toast('Пропущено строк: ' + r.skipped + ' — смотрите журнал импорта', 'warn');
    if (r.duplicates) toast('Дубликаты пропущены: ' + r.duplicates + ' — такие события уже были в базе', 'info');
    if (r.warnings && r.warnings.length) toast('Предупреждений: ' + r.warnings.length, 'warn');
    if (r.employees && r.employees.new && r.employees.new.length)
      toast('Новых сотрудников в справочнике: ' + r.employees.new.length, 'info');
    const epCount = typeof r.episodes === 'number' ? r.episodes : 0;
    if (epCount > 0) { snd('alert'); toast('Детектор: эпизодов после пересчёта — ' + epCount, 'warn', { label: 'Открыть', fn: () => go('detector') }); }
  } catch (e) {
    if (btn) { btn.disabled = false; btn.innerHTML = ico('upload', 15) + 'Импортировать'; }
    if (e.status === 401) { doLogout('expired'); return; }
    toast(e.message || 'Импорт не удался', e.status === 409 ? 'warn' : 'bad');
    snd('warn');
    return;
  }
  if (TQ.queue.length) { const n = TQ.queue.shift(); setTimeout(() => previewFile(n), 350); }
};

/* ---------- CRUD событий на сервер ---------- */
async function srvMutate(url, method, body, okMsg) {
  try {
    await apiFetch(url, { method: method, body: body ? JSON.stringify(body) : undefined });
    closeDrawer();
    srvInvalidateEpisodes();
    await loadServerData(true);
    snd('ok'); if (okMsg) toast(okMsg, 'ok');
    return true;
  } catch (e) {
    if (e.status === 401) { doLogout('expired'); return false; }
    if (e.status === 404 || e.status === 405)
      toast('Серверный метод недоступен (' + e.status + '). Проверь роутер data.py.', 'bad');
    else toast(e.message || 'Операция не выполнена', 'warn');
    snd('warn');
    return false;
  }
}

ACT['rec-create'] = async function () {
  const o = readRecForm();
  const ph = $('#rf-phone') ? $('#rf-phone').value : '';
  await srvMutate(DATA_API.calls, 'POST', {
    event_ts: dtLocal(o.t), employee: o.emp, project: o.proj, task: o.task,
    result: o.res, reaction_sec: o.rea, phone: String(ph).replace(/\D/g, '')
  }, 'Запись создана на сервере');
};

ACT['rec-save'] = async function (el) {
  const id = +el.getAttribute('data-id');
  const o = readRecForm();
  await srvMutate(DATA_API.call(id), 'PATCH', {
    event_ts: dtLocal(o.t), employee: o.emp, project: o.proj,
    task: o.task, result: o.res, reaction_sec: o.rea
  }, 'Запись обновлена');
};

ACT['rec-del'] = async function (el) {
  const id = +el.getAttribute('data-id');
  await srvMutate(DATA_API.call(id), 'DELETE', null, 'Запись удалена');
};

ACT['reg-bulk-del'] = async function () {
  const ids = S.ui.reg.sel.slice();
  if (!ids.length) return;
  await srvMutate(DATA_API.bulk, 'POST', { ids: ids }, 'Удалено записей: ' + ids.length);
};

ACT['rep-del'] = async function (el) {
  const id = +el.getAttribute('data-id');
  const rep = S.reports.find(r => r.id === id);
  openDrawer('Удалить отчёт',
    '<p class="confirm-txt">Отчёт <b>' + esc(rep ? rep.name : id) + '</b> и все его записи будут удалены из общей базы на сервере. Действие затронет всех пользователей и не отменяется.</p>',
    '<button class="btn"' + A('drawer-close') + '>Отмена</button>' +
    '<button class="btn danger" data-action="rep-del-yes" data-id="' + id + '">' + ico('trash', 15) + 'Удалить</button>');
};
ACT['rep-del-yes'] = async function (el) {
  await srvMutate(DATA_API.report(+el.getAttribute('data-id')), 'DELETE', null, 'Отчёт удалён из базы');
};

/* ---------- маска и период ---------- */
/* ---------- окно раскрытия номеров (8.4b): срок считает сервер, фронт показывает отсчёт ---------- */
function startUnmaskTick() {
  clearInterval(UNMASK_TICK);
  UNMASK_TICK = setInterval(function () {
    UNMASK_LEFT--;
    const el = $('#unmask-left');
    if (el) el.textContent = fmtMMSS(Math.max(0, UNMASK_LEFT));
    if (UNMASK_LEFT <= 0) {
      clearInterval(UNMASK_TICK); UNMASK_TICK = null;
      loadServerData(true).then(function () { toast('5 минут истекли — номера снова скрыты', 'ok'); });
    }
  }, 1000);
}
ACT['unmask-start'] = async function () {
  if (!isStaff()) { toast('Полные номера доступны руководителю и администратору', 'warn'); return; }
  try {
    const d = await apiFetch('/api/v1/unmask/start', { method: 'POST' });
    UNMASK_LEFT = +pick(d, ['left'], 300) || 300;
    startUnmaskTick();
    await loadServerData(true);
    toast('Номера раскрыты на 5 минут · клик по номеру копирует его · просмотр записан в журнал', 'warn');
  } catch (e) {
    if (e.status === 401) { doLogout('expired'); return; }
    toast(e.message || 'Не удалось раскрыть номера', 'bad');
  }
};
ACT['unmask-stop'] = async function () {
  UNMASK_LEFT = 0; clearInterval(UNMASK_TICK); UNMASK_TICK = null;
  try { await apiFetch('/api/v1/unmask/stop', { method: 'POST' }); }
  catch (e) { if (e.status === 401) { doLogout('expired'); return; } }
  await loadServerData(true);
  toast('Маска включена — номера скрыты', 'ok');
};
CH['from'] = function (el) {
  if (!el.value) return;
  S.ui.from = el.value; if (S.ui.from > S.ui.to) S.ui.to = S.ui.from;
  S.ui.preset = 'custom'; save(); loadServerData(true);
};
CH['to'] = function (el) {
  if (!el.value) return;
  S.ui.to = el.value; if (S.ui.to < S.ui.from) S.ui.from = S.ui.to;
  S.ui.preset = 'custom'; save(); loadServerData(true);
};
CH['user-excl'] = async function (el) {
  if (!isStaff()) { toast('Недостаточно прав', 'warn'); render(); return; }
  const id = +el.getAttribute('data-id');
  const u = S.users.find(x => x.id === id);
  const excluded = !el.checked;
  try {
    await apiFetch(DATA_API.employee(id) + '?excluded=' + (excluded ? 'true' : 'false'), { method: 'PATCH' });
    if (u) u.excluded = excluded;
    snd('click');
    srvInvalidateEpisodes();
    await loadServerData(true);
    toast((u ? u.name : 'Сотрудник') + (excluded ? ' — исключён из статистики' : ' — снова в статистике'), 'info');
  } catch (e) {
    if (e.status === 401) { doLogout('expired'); return; }
    toast(e.message || 'Не удалось изменить флаг', 'warn'); render();
  }
};

/* ---------- обновление данных ---------- */
ACT['data-refresh'] = function () { snd('click'); loadServerData(true).then(() => toast('Данные перечитаны с сервера', 'ok')); };

/* ---------- пересчёт детектора (8.5): кнопка на странице «Детектор» ----------
   Эпизоды строятся только при импорте/удалении отчёта, правке записей
   и смене порогов. Если episodes опустели иначе (например, миграция 0002
   очистила их при чистке дублей) — пересчитываем по всем границам базы. */
ACT['det-recompute'] = async function () {
  const btn = $('#main [data-action="det-recompute"]');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin light"></span>Пересчёт…'; }
  try {
    const r = await apiFetch('/api/v1/detector/recompute', { method: 'POST', body: '{}' });
    srvInvalidateEpisodes(); EP_KEY = null; EP_SIG = '';
    snd('ok');
    const n = (r && r.episodes) || 0;
    toast('Детектор пересчитан: эпизодов — ' + n + ' (' + ((r && r.from) || '—') + ' — ' + ((r && r.to) || '—') + ')', n ? 'warn' : 'ok');
    if (S.ui.route === 'detector') await loadDetectorData();
    else if (SESS) render();
  } catch (e) {
    if (e.status === 401) { doLogout('expired'); return; }
    if (e.status === 403) toast('Пересчёт доступен руководителю и администратору', 'warn');
    else toast(e.message || 'Пересчёт не удался', 'bad');
    snd('warn');
  }
  if (btn) { btn.disabled = false; btn.innerHTML = ico('refresh', 15) + 'Пересчитать'; }
};

/* ---------- старт ---------- */
if (S) save();
if (SESS) loadServerData(true);
