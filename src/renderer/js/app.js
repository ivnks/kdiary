// kDiary: оболочка интерфейса, состояние и навигация
import { html, raw, mount, $, on, offAll } from './lib/dom.js';
import { icon, brandMark } from './lib/icons.js';
import { fmtAgo, firstName } from './lib/format.js';
import { t as tr, lang, setLang } from './lib/i18n.js';
import { toast, attachSpotlight } from './lib/ui.js';
import './lib/sounds.js';
import { showSync, stepSync, hideSync, syncShown } from './lib/syncscreen.js';
import { applyPet, petCheer } from './lib/pet.js';
import { applyWinter } from './lib/winter.js';
import { modalOpen } from './lib/modal.js';
import { showUpdate, showWhatsNew } from './views/updates.js';
import * as Home from './views/home.js';
import * as Diary from './views/diary.js';
import * as Grades from './views/grades.js';
import * as Mail from './views/mail.js';
import * as Settings from './views/settings.js';
import * as Login from './views/login.js';

const VIEWS = { home: Home, diary: Diary, grades: Grades, mail: Mail, settings: Settings };
const NAV = [
  ['home', 'Главная', 'home', '1'],
  ['diary', 'Дневник', 'diary', '2'],
  ['grades', 'Оценки', 'grades', '3'],
  ['mail', 'Письма', 'mail', '4'],
];

// ---------------- Состояние ----------------
export const state = {
  route: 'boot', view: 'home',
  snapshot: null, settings: {}, status: { state: 'idle' }, online: navigator.onLine,
  homeworkDone: {}, platform: 'win32', version: '', encryption: true,
  login: { saved: false, paused: false, username: '', available: false },   // автовход, без пароля
  loginReason: null, gradesProgress: null, refreshing: false,
};
const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function setState(patch) {
  Object.assign(state, patch);
  for (const fn of listeners) fn(state, patch);
}

const root = document.getElementById('root');
let currentView = null;
attachSpotlight(root, () => state.settings.fx && state.settings.tilt);

// ---------------- Настройки → классы документа ----------------
function applySettings(s) {
  if (s.lang !== lang) setLang(s.lang);
  const c = document.documentElement.classList;
  c.toggle('no-fx', !s.fx);
  c.toggle('no-glow', !s.fx || !s.glow);
  c.toggle('no-tilt', !s.fx || !s.tilt);
  if (document.documentElement.dataset.theme !== s.theme) {
    document.documentElement.dataset.theme = s.theme;
    dispatchEvent(new Event('kd:theme'));
  }
  applyWinter(s);
  applyPet(s);
}
export async function updateSettings(patch) {
  const s = await window.kd.setSettings(patch);
  setState({ settings: s });
  applySettings(s);
  if ('lang' in patch) {
    showUpdate();
    // весь текст рисуется заново, прокрутка остаётся на месте
    if (state.route === 'login') Login.redraw();
    else { const top = $('#view') ? $('#view').scrollTop : 0; render(); if ($('#view')) $('#view').scrollTo({ top, behavior: 'instant' }); }
  }
  if ('sidebarCollapsed' in patch) $('#app') && $('#app').classList.toggle('mini', s.sidebarCollapsed);
  return s;
}

// ---------------- Действия ----------------
// screen: показать «Синхронизация» и не давать нажимать, пока не загрузится всё
export async function refresh(opts = {}, { screen = true } = {}) {
  if (state.refreshing || syncShown()) return;
  if (!state.online && !(state.snapshot && state.snapshot.demo)) { toast(tr('Нет подключения к интернету'), 'err'); return; }
  setState({ refreshing: true });
  if (screen) showSync(motionOn());
  let r;
  try { r = await window.kd.refresh(opts); } catch { r = { ok: false }; }
  setState({ refreshing: false, ...(r.snapshot ? { snapshot: r.snapshot } : {}) });
  if (r.ok && screen) await finishSync();
  else hideSync(true);
  if (state.route !== 'app') return;
  if (r.ok) toast(tr('Данные обновлены'), 'ok', 2200);
  else if (r.code === 'SESSION_EXPIRED') onExpired();
  else toast(r.error || tr('Не удалось обновить данные'), 'err');
}

const motionOn = () => state.settings.fx && !matchMedia('(prefers-reduced-motion: reduce)').matches;
// Дождаться истории оценок и писем, которые догружаются после основного обновления
async function finishSync() {
  stepSync(0.6, 'Загрузка оценок и писем');
  try { await window.kd.settled(); } catch { /* экран закроется в любом случае */ }
  await hideSync();
}
function syncOnOpen() {
  if (!state.online || !state.snapshot || state.snapshot.demo || (state.status || {}).state === 'error') return;
  showSync(motionOn());
  return finishSync();
}

function onExpired(reason = 'expired') {
  hideSync(true);
  setState({ route: 'login', loginReason: reason, snapshot: null, gradesProgress: null, ...(reason === 'autofail' ? { login: { ...state.login, paused: true } } : {}) });
  render();
}

export async function logout() {
  if (state.snapshot && state.snapshot.demo) await window.kd.exitDemo();
  else { await window.kd.logout(); setState({ login: { ...state.login, saved: false, paused: false, username: '' } }); }
  setState({ route: 'login', loginReason: null, snapshot: null, homeworkDone: {}, status: { state: 'idle' } });
  render();
}

export async function enterApp(snapshot) {
  setState({ route: 'app', snapshot, view: 'home' });
  render();
  syncOnOpen();
}

export function go(view) {
  if (!VIEWS[view] || state.route !== 'app') return;
  if (state.view === view && currentView) return;
  setState({ view });
  renderView();
  for (const b of document.querySelectorAll('.nav-item')) b.classList.toggle('on', b.dataset.view === view);
}

export async function toggleHomework(id, done) {
  const map = await window.kd.setHomeworkDone(id, done);
  setState({ homeworkDone: map });
  if (done) petCheer(tr('Молодец!'));
}

// ---------------- Отрисовка ----------------
function render() {
  if (currentView && currentView.destroy) currentView.destroy();
  currentView = null;
  if (state.route === 'login') { mount(root, ''); Login.render(root, { state, setState, enterApp, updateSettings }); return; }
  Login.destroy && Login.destroy();
  renderShell();
  renderView();
}

function renderShell() {
  const s = state.settings;
  mount(root, html`
    <div class="titlebar"></div>
    <div class="app ${s.sidebarCollapsed ? 'mini' : ''}" id="app">
      <aside class="sidebar">
        <div class="brand">${brandMark()}<div class="brand-name">k<span>Diary</span></div></div>
        <button class="collapse-btn" id="collapse" title="Свернуть панель">${icon('left', 'sm')}</button>
        <div class="nav-label eyebrow">Разделы</div>
        <nav class="nav" id="nav">
          ${NAV.map(([v, label, ic, key]) => html`<button class="nav-item ${state.view === v ? 'on' : ''}" data-view="${v}" title="${tr(label)} (Ctrl+${key})">${icon(ic)}<span class="label">${tr(label)}</span>${v === 'mail' ? html`<span class="count" id="mailCount" hidden></span>` : ''}</button>`)}
        </nav>
        <div class="spacer"></div>
        <nav class="nav"><button class="nav-item ${state.view === 'settings' ? 'on' : ''}" data-view="settings" title="Настройки">${icon('settings')}<span class="label">Настройки</span></button></nav>
        <div class="sync" id="sync" title="Обновить данные"><span class="led"></span><span class="txt"></span></div>
        <div class="me">
          <div class="avatar" id="ava"></div>
          <div class="who"><b class="truncate" id="meName"></b><span class="truncate" id="meSub"></span></div>
          <button class="btn icon sm quiet" id="logout" title="Выйти">${icon('logout', 'sm')}</button>
        </div>
      </aside>
      <main class="main">
        <div class="topbar">
          <div class="crumb" id="crumb"></div>
          <div class="grow"></div>
          <button class="btn quiet sm" id="refreshBtn" title="Обновить (Ctrl+R)">${icon('refresh', 'sm')}<span id="refreshTxt">Обновить</span></button>
        </div>
        <div class="view" id="view"></div>
      </main>
    </div>`);
  on(root, 'click', '.nav-item', (_e, b) => go(b.dataset.view));
  $('#collapse').onclick = () => updateSettings({ sidebarCollapsed: !state.settings.sidebarCollapsed });
  $('#logout').onclick = () => logout();
  $('#refreshBtn').onclick = () => refresh();
  $('#sync').onclick = () => refresh();
  updateChrome();
}

function renderView() {
  const el = $('#view');
  if (!el) return;
  if (currentView && currentView.destroy) currentView.destroy();
  el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
  el.scrollTop = 0;
  currentView = VIEWS[state.view];
  offAll(el);
  mount(el, '');
  currentView.render(el, ctx());
  updateChrome();
}

function ctx() {
  return { state, setState, refresh, go, toggleHomework, updateSettings, logout, banners };
}

// Обновление «хрома» (имя, статус, счётчики) без перерисовки страницы
function updateChrome() {
  if (state.route !== 'app' || !$('#app')) return;
  const snap = state.snapshot, user = snap && snap.user;
  const fn = firstName(user);
  $('#ava').textContent = (fn || 'k').charAt(0).toUpperCase();
  $('#meName').textContent = (user && user.name) || tr('Ученик');
  $('#meSub').textContent = user ? [user.className, user.school].filter(Boolean).join(' · ') : '';
  const unread = snap && snap.mail ? snap.mail.unread : 0;
  const mc = $('#mailCount'); if (mc) { mc.hidden = !unread; mc.textContent = unread > 99 ? '99+' : String(unread); }
  const crumb = { home: tr('Главная'), diary: tr('Дневник'), grades: tr('Оценки'), mail: tr('Письма'), settings: tr('Настройки') }[state.view];
  $('#crumb').textContent = crumb;

  const sync = $('#sync'), st = state.status || {};
  let cls = 'ok', txt = tr('Данные актуальны');
  if (snap && snap.demo) txt = tr('Обновлено') + ' ' + fmtAgo(snap.fetchedAt);
  else if (state.refreshing || st.state === 'syncing') { cls = 'syncing'; txt = tr(st.message || tr('Обновление…')); }
  else if (!state.online) { cls = 'offline'; txt = tr('Нет сети · сохранённые данные'); }
  else if (st.state === 'expired') { cls = 'expired'; txt = tr('Сессия истекла'); }
  else if (st.state === 'error') { cls = 'error'; txt = tr('Ошибка обновления'); }
  else if (snap && snap.fetchedAt) txt = tr('Обновлено') + ' ' + fmtAgo(snap.fetchedAt);
  sync.className = 'sync ' + cls;
  sync.querySelector('.txt').textContent = txt;
  const busy = state.refreshing || st.state === 'syncing';
  const rb = $('#refreshBtn');
  rb.disabled = busy;
  rb.querySelector('svg').classList.toggle('spin', busy);
  $('#refreshTxt').textContent = busy ? tr('Обновление') : tr('Обновить');
}

// Баннеры состояний наверху страниц
export function banners() {
  const out = [];
  const snap = state.snapshot, st = state.status || {};
  if (snap && snap.demo) return raw('');
  if (!state.online) out.push(html`<div class="banner amber">${icon('offline')}<div class="grow"><b>Нет подключения к интернету.</b> Показаны данные от ${snap && snap.fetchedAt ? fmtAgo(snap.fetchedAt) : '—'}. Обновим автоматически, когда связь вернётся.</div></div>`);
  else if (st.state === 'error' && !state.refreshing) out.push(html`<div class="banner red">${icon('alert')}<div class="grow"><b>Не удалось обновить данные.</b> ${tr(st.message || '')}</div><button class="btn ghost sm" data-act="retry">Повторить</button></div>`);
  return raw(out.map(String).join(''));
}

// ---------------- События главного процесса ----------------
window.kd.onData(snapshot => {
  if (state.route !== 'app' || !snapshot) return;
  setState({ snapshot });
  if (currentView && currentView.update) currentView.update(ctx(), 'data');
  updateChrome();
});
window.kd.onStatus(status => {
  setState({ status });
  if (state.refreshing && status.state === 'syncing') stepSync({ 'Загрузка дневника': 0.15, 'Загрузка предметов и контрольных': 0.4 }[status.message] || 0.1, status.message);
  updateChrome();
  if (currentView && currentView.update) currentView.update(ctx(), 'status');
});
window.kd.onUpdate(v => showUpdate(v));
window.kd.onNavigate(view => go(view));   // клик по уведомлению
window.kd.onExpired(p => { if (state.route === 'app' && !(state.snapshot && state.snapshot.demo)) onExpired((p && p.reason) || 'expired'); });
window.kd.onGradesProgress(p => {
  setState({ gradesProgress: p.done >= p.total ? null : p });
  stepSync(0.6 + 0.38 * p.done / Math.max(1, p.total), tr('Загрузка истории оценок: {0} из {1}', p.done, p.total));
  if (state.view === 'grades' && currentView && currentView.update) currentView.update(ctx(), 'progress');
});

const setOnline = v => {
  setState({ online: v });
  updateChrome();
  if (currentView && currentView.update) currentView.update(ctx(), 'status');
  if (v && state.route === 'app' && state.snapshot && !state.snapshot.demo) { toast(tr('Связь восстановлена'), 'ok', 2000); refresh({}, { screen: false }); }
};
addEventListener('online', () => setOnline(true));
addEventListener('offline', () => setOnline(false));

// Делегированные действия из баннеров
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  if (!a) return;
  if (a.dataset.act === 'retry') refresh();
});

// Горячие клавиши
document.addEventListener('keydown', e => {
  const mod = e.ctrlKey || e.metaKey;
  if (state.route !== 'app' || syncShown() || modalOpen()) return;
  // Пробел и Enter отмечают задание, как у обычной галочки
  if ((e.key === ' ' || e.key === 'Enter') && e.target.matches('[role=checkbox]')) { e.preventDefault(); e.target.click(); return; }
  if (mod && /^[1-5]$/.test(e.key)) { e.preventDefault(); go(['home', 'diary', 'grades', 'mail', 'settings'][Number(e.key) - 1]); }
  else if (mod && e.key.toLowerCase() === 'r') { e.preventDefault(); refresh(); }
  else if (mod && e.key === '\\') { e.preventDefault(); updateSettings({ sidebarCollapsed: !state.settings.sidebarCollapsed }); }
  else if (currentView && currentView.key) currentView.key(e, ctx());
});

// «Обновлено N мин назад» и смена дня
setInterval(() => {
  updateChrome();
  if (currentView && currentView.update) currentView.update(ctx(), 'tick');
}, 30000);

// ---------------- Запуск ----------------
async function start() {
  const init = await window.kd.init();
  document.documentElement.classList.add('platform-' + init.platform);
  if (init.platform === 'win32' || init.platform === 'linux') document.documentElement.style.setProperty('--win-controls', '138px');
  applySettings(init.settings);
  setState({
    settings: init.settings, platform: init.platform, version: init.version, encryption: init.encryption,
    snapshot: init.snapshot, status: init.status || { state: 'idle' }, homeworkDone: init.homeworkDone || {},
    route: init.route === 'app' && init.snapshot ? 'app' : 'login',
    loginReason: init.reason, login: init.login, autostart: init.autostart || { available: false, on: false },
  });
  if (init.view && VIEWS[init.view]) setState({ view: init.view });   // окно открыли щелчком по уведомлению
  render();
  const synced = init.first && state.route === 'app' && !init.offline ? syncOnOpen() : null;
  showUpdate(init.update);
  if (init.whatsNew) Promise.resolve(synced).then(() => { window.kd.whatsNewSeen(); showWhatsNew(init.whatsNew); });
  if (init.route === 'app' && init.offline) toast(tr('Нет связи с e-klase. Показаны сохранённые данные.'), 'err', 4000);
  if (new URLSearchParams(location.search).has('shots')) import('./test-hooks.js').then(m => m.install({ state, setState, render, go, renderView }));
}
start();
