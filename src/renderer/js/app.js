// kDiary: оболочка интерфейса, состояние и навигация
import { html, raw, mount, $, on, offAll } from './lib/dom.js';
import { icon, brandMark } from './lib/icons.js';
import { fmtAgo, firstName } from './lib/format.js';
import { t as tr, lang, setLang } from './lib/i18n.js';
import { toast, attachSpotlight } from './lib/ui.js';
import './lib/sounds.js';
import { away } from './lib/away.js';
import { applySky } from './lib/sky.js';
import { showSync, stepSync, hideSync, syncShown } from './lib/syncscreen.js';
import { applyPet, petCheer } from './lib/pet.js';
import { applyWinter } from './lib/winter.js';
import { modalOpen, closeModal } from './lib/modal.js';
import { showUpdate, showServer, showWhatsNew } from './views/updates.js';
import * as Home from './views/home.js';
import * as Diary from './views/diary.js';
import * as Grades from './views/grades.js';
import * as Mail from './views/mail.js';
import * as Settings from './views/settings.js';
import * as Login from './views/login.js';
import * as Subject from './views/subject.js';
import * as Lock from './views/lock.js';

const VIEWS = { home: Home, diary: Diary, grades: Grades, mail: Mail, settings: Settings, subject: Subject };
const NAV = [
  ['home', 'Главная', 'home', '1'],
  ['diary', 'Дневник', 'diary', '2'],
  ['grades', 'Оценки', 'grades', '3'],
  ['mail', 'Письма', 'mail', '4'],
];

const NO_LOCK = { on: false, locked: false, length: 0, wait: 0 };

// ---------------- Состояние ----------------
export const state = {
  route: 'boot', view: 'home',
  snapshot: null, settings: {}, status: { state: 'idle' }, online: navigator.onLine,
  homeworkDone: {}, platform: 'win32', version: '', versions: {}, reportOnline: false, serverDown: false, encryption: true,
  login: { saved: false, paused: false, username: '', available: false },   // автовход, без пароля
  lock: NO_LOCK,                                          // PIN-код
  subject: null, subjectBack: 'diary', subjectScroll: 0,   // страница предмета и откуда её открыли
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
  applySky(s);
  applyPet(s);
}
export async function updateSettings(patch) {
  const s = await window.kd.setSettings(patch);
  setState({ settings: s });
  applySettings(s);
  if ('lang' in patch) {
    showUpdate(); showServer(state.serverDown);
    // весь текст рисуется заново, прокрутка остаётся на месте
    if (state.route === 'login') Login.redraw();
    else if (state.route === 'lock') Lock.redraw();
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
  const demo = state.snapshot && state.snapshot.demo;
  await (demo ? window.kd.exitDemo() : window.kd.logout());
  signedOut(demo);
}
function signedOut(demo) {
  if (!demo) setState({ login: { ...state.login, saved: false, paused: false, username: '' }, lock: NO_LOCK });
  setState({ route: 'login', loginReason: null, snapshot: null, homeworkDone: {}, status: { state: 'idle' } });
  render();
}

export async function enterApp(snapshot, lock) {
  if (lock) setState({ lock });
  if (state.lock.locked) { showLock(); return; }
  setState({ route: 'app', snapshot, view: 'home' });
  render();
  syncOnOpen();
}

// PIN-код: снимок из памяти интерфейса убираем, вернётся он только после верного кода
let afterUnlock = null;
function showLock() {
  closeModal(); hideSync(true);
  setState({ route: 'lock', snapshot: null, gradesProgress: null, refreshing: false });
  render();
}
function unlocked(r) {
  setState({ route: 'app', snapshot: r.snapshot, status: r.status, lock: { ...state.lock, locked: false, wait: 0 } });
  render();
  if (afterUnlock) { afterUnlock(); afterUnlock = null; }
}
async function forgotPin() { await window.kd.forgotPin(); signedOut(); }

export function go(view) {
  if (!VIEWS[view]) return;
  if (state.route !== 'app') { if (state.route === 'lock') setState({ view }); return; }   // откроется после PIN
  if (state.view === view && currentView) return;
  navigate({ view });
}
export function openSubject(subject, from) {
  if (!subject || state.route !== 'app' || state.view === 'subject') return;
  navigate({ view: 'subject', subject, subjectBack: state.view, subjectScroll: $('#view').scrollTop }, { from });
}
export function closeSubject() {
  if (state.view !== 'subject') return;
  const { subject, subjectScroll: top } = state;
  navigate({ view: state.subjectBack }, { top, to: () => {
    const e = [...document.querySelectorAll('#view [data-subject], #view [data-open]')].find(x => (x.dataset.subject || x.dataset.open) === subject);
    return e && (e.closest('.lesson, .g-head') || e);
  } });
}

// Смена раздела. from/to: карточка, которая раскрывается в страницу предмета или сворачивается обратно.
let moving = 0;
function navigate(patch, { from, to, top = 0 } = {}) {
  setState(patch);
  const show = () => {
    if (state.route !== 'app') return;
    renderView();
    if (top) $('#view').scrollTo({ top, behavior: 'instant' });
    const on = state.view === 'subject' ? state.subjectBack : state.view;
    for (const b of document.querySelectorAll('.nav-item')) b.classList.toggle('on', b.dataset.view === on);
  };
  if (!motionOn() || away() || !document.startViewTransition) { show(); return; }
  const id = ++moving, c = document.documentElement.classList;
  c.add('vt'); c.toggle('morph', !!(from || to));
  if (from) from.style.viewTransitionName = 'subject';
  let end = null;
  const vt = document.startViewTransition(() => {
    if (from) from.style.viewTransitionName = '';
    show();
    end = to && to();
    if (end) end.style.viewTransitionName = 'subject';
  });
  vt.ready.catch(() => {});
  vt.finished.catch(() => {}).then(() => { if (end) end.style.viewTransitionName = ''; if (id === moving) c.remove('vt', 'morph'); });
}

export async function toggleHomework(id, done, cheer = tr('Молодец!')) {
  const map = await window.kd.setHomeworkDone(id, done);
  setState({ homeworkDone: map });
  if (done && cheer) petCheer(cheer);
}

// ---------------- Отрисовка ----------------
function render() {
  if (currentView && currentView.destroy) currentView.destroy();
  currentView = null;
  Lock.destroy();
  if (state.route === 'login') { mount(root, ''); Login.render(root, { state, setState, enterApp, updateSettings }); return; }
  Login.destroy && Login.destroy();
  if (state.route === 'lock') { mount(root, ''); Lock.render(root, { state, unlocked, forgot: forgotPin }); return; }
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
          ${state.lock.on ? html`<button class="btn icon sm quiet" id="lockBtn" title="Заблокировать (Ctrl+L)">${icon('lock', 'sm')}</button>` : ''}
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
  if (state.lock.on) $('#lockBtn').onclick = () => window.kd.lockNow();
  $('#refreshBtn').onclick = () => refresh();
  $('#sync').onclick = () => refresh();
  updateChrome();
}

function renderView() {
  const el = $('#view');
  if (!el) return;
  dispatchEvent(new Event('kd:view'));   // кот спрыгивает с того, на чём сидел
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
  return { state, setState, refresh, go, openSubject, closeSubject, redrawAll: render, toggleHomework, updateSettings, logout, banners };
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
  const crumb = { home: tr('Главная'), diary: tr('Дневник'), grades: tr('Оценки'), mail: tr('Письма'), settings: tr('Настройки'), subject: state.subject }[state.view];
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
window.kd.onServer(down => {
  setState({ serverDown: down });
  showServer(down);
  for (const b of document.querySelectorAll('[data-report], #report')) b.disabled = down;
  for (const n of document.querySelectorAll('[data-report-down]')) n.hidden = !down;
});
window.kd.onLock(lock => { setState({ lock }); if (state.route === 'app') showLock(); });
window.kd.onNavigate(view => go(view));   // клик по уведомлению
window.kd.onExpired(p => { if (state.route === 'lock' || (state.route === 'app' && !(state.snapshot && state.snapshot.demo))) onExpired((p && p.reason) || 'expired'); });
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
  else if (mod && e.key.toLowerCase() === 'l' && state.lock.on) { e.preventDefault(); window.kd.lockNow(); }
  else if (mod && e.key === '\\') { e.preventDefault(); updateSettings({ sidebarCollapsed: !state.settings.sidebarCollapsed }); }
  else if (currentView && currentView.key) currentView.key(e, ctx());
});

// «Обновлено N мин назад» и смена дня
setInterval(() => {
  applySky(state.settings);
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
    settings: init.settings, platform: init.platform, version: init.version, versions: init.versions, reportOnline: init.reportOnline, serverDown: init.serverDown, encryption: init.encryption,
    snapshot: init.snapshot, status: init.status || { state: 'idle' }, homeworkDone: init.homeworkDone || {},
    route: init.lock.locked ? 'lock' : init.route === 'app' && init.snapshot ? 'app' : 'login',
    loginReason: init.reason, login: init.login, lock: init.lock, autostart: init.autostart || { available: false, on: false },
  });
  if (init.view && VIEWS[init.view]) setState({ view: init.view });   // окно открыли щелчком по уведомлению
  render();
  const synced = init.first && state.route === 'app' && !init.offline ? syncOnOpen() : null;
  showUpdate(init.update); showServer(init.serverDown);
  const news = () => { window.kd.whatsNewSeen(); showWhatsNew(init.whatsNew); };
  if (init.whatsNew) { if (state.route === 'lock') afterUnlock = news; else Promise.resolve(synced).then(news); }
  if (init.route === 'app' && init.offline) toast(tr('Нет связи с e-klase. Показаны сохранённые данные.'), 'err', 4000);
  if (new URLSearchParams(location.search).has('shots')) import('./test-hooks.js').then(m => m.install({ state, setState, render, go, renderView }));
}
start();
