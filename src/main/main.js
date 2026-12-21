'use strict';
const { app, BrowserWindow, ipcMain, protocol, net, shell, Menu, powerMonitor, session, screen, Notification, Tray, nativeImage, clipboard, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { pathToFileURL } = require('url');

app.setName('kDiary');
const store = require('./store');
const { EKlaseSession } = require('./eklase/session');
const { EKlaseClient } = require('./eklase/client');
const { AutoLogin } = require('./eklase/autologin');
const demo = require('./demo');
const notify = require('./notify');
const updater = require('./updater');
const report = require('./report');
const server = require('./server');
const { Lock } = require('./lock');
const { t, setLang } = require('./i18n');

const ROOT = path.join(__dirname, '..', '..');
const RENDERER = path.join(ROOT, 'src', 'renderer');
const ASSETS = path.join(ROOT, 'assets');
const ORIGIN = 'app://kdiary';
const IS_MAC = process.platform === 'darwin';
const SHOTS = process.argv.includes('--shots');
const AUTOSTART = process.argv.includes('--autostart');   // запущен вместе с Windows

// Без этого идентификатора Windows не показывает уведомления
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'lv.kdiary.app' : process.execPath);

// Звук заставки без клика пользователя
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

if (!SHOTS && !app.requestSingleInstanceLock()) { app.quit(); }

// ---------------- Состояние ----------------
const eSession = new EKlaseSession();
const client = new EKlaseClient(eSession, store);
eSession.autoLogin = new AutoLogin({ get: () => store.getLogin(), pause: () => { const c = store.getLogin(); if (c) store.setLogin({ ...c, paused: true }); } });
eSession.on('auto-login', () => client._setStatus('syncing', 'Входим в e-klase'));
// Что можно знать интерфейсу: включён ли автовход и для какого логина (без пароля)
const loginInfo = () => { const c = store.getLogin(); return { saved: !!c, paused: !!(c && c.paused), username: c ? c.username : '', available: store.canEncrypt() }; };
const validLogin = (u, p) => typeof u === 'string' && typeof p === 'string' && u.trim() && p && u.length <= 200 && p.length <= 200;
let splashWin = null, mainWin = null, tray = null;
let quitting = false;
let mode = 'none';                // 'none' | 'eklase' | 'demo'
let demoSnapshot = null;
let bootPromise = null;
let refreshTimer = null;
let lastStatus = { state: 'idle' };

// ---------------- Протокол app:// ----------------
// Страницы интерфейса отдаются только из src/renderer и assets, с жёсткой CSP.
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
  "media-src 'self'", "font-src 'self'", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

function registerProtocol() {
  protocol.handle('app', async req => {
    const u = new URL(req.url);
    if (u.host !== 'kdiary') return new Response('Not found', { status: 404 });
    let rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
    const base = rel.startsWith('assets/') ? ASSETS : RENDERER;
    if (rel.startsWith('assets/')) rel = rel.slice(7);
    const file = path.normalize(path.join(base, rel));
    if (!file.startsWith(base + path.sep)) return new Response('Forbidden', { status: 403 });
    try {
      const res = await net.fetch(pathToFileURL(file).toString());
      const headers = new Headers(res.headers);
      if (file.endsWith('.html')) headers.set('Content-Security-Policy', CSP);
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(res.body, { status: res.status, headers });
    } catch { return new Response('Not found', { status: 404 }); }
  });
}

// ---------------- Безопасность ----------------
const isAppUrl = u => typeof u === 'string' && u.startsWith(ORIGIN + '/');
const SAFE_EXTERNAL = /^https:\/\/[^/]+/i;

process.on('uncaughtExceptionMonitor', e => report.add('main', e && e.stack && e.stack.split('\n').slice(0, 2).join(' ')));
app.on('web-contents-created', (_e, wc) => {
  wc.on('console-message', e => { if (e.level === 'error' && String(e.sourceId || '').startsWith('app://')) report.add('ui', `${e.message} (${String(e.sourceId).split('/').pop()}:${e.lineNumber})`); });
  // Окна интерфейса (app://) никуда не переходят и не открывают новых окон.
  // Окна e-klase настраиваются отдельно в eklase/session.js.
  wc.on('will-attach-webview', e => e.preventDefault());
  if (SHOTS || process.env.KDIARY_DEBUG) wc.on('console-message', e => String(e.sourceId || '').startsWith('app://') && console.log('[renderer]', e.level, e.message, e.sourceId ? String(e.sourceId).split('/').pop() + ':' + e.lineNumber : ''));
  if (SHOTS || process.env.KDIARY_DEBUG) wc.on('preload-error', (_e, p, err) => console.log('[preload-error]', p, err && err.message));
  if (wc.session !== session.defaultSession) return;
  wc.setWindowOpenHandler(({ url }) => {
    if (SAFE_EXTERNAL.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => { if (!isAppUrl(url)) e.preventDefault(); });
});

function validSender(e) {
  const url = e.senderFrame && e.senderFrame.url;
  return isAppUrl(url);
}
function handle(channel, fn) {
  ipcMain.handle(channel, async (e, ...args) => {
    if (!validSender(e)) throw new Error('Forbidden');
    if (isLocked() && !WHEN_LOCKED.has(channel)) return { ok: false, locked: true, error: 'Введите PIN-код' };
    return fn(e, ...args);
  });
}

// Что показать в «О программе»
const versions = () => ({
  kDiary: app.getVersion(), Electron: process.versions.electron, Chromium: process.versions.chrome, 'Node.js': process.versions.node, V8: process.versions.v8.split('-')[0],
  [IS_MAC ? 'macOS' : process.platform === 'win32' ? 'Windows' : 'Linux']: IS_MAC ? process.getSystemVersion() : `${os.version().replace(/^Windows /, '')} (${os.release()})`,
});
let shownReport = '';

// Сервер kDiary: плашка, если он недоступен, и безымянная статистика. Запуск из исходников не считается.
let link = null;
function startLink() {
  const url = server.address();
  if (!url || SHOTS) return;
  const names = { win32: () => 'Windows ' + (Number(os.release().split('.')[2]) >= 22000 ? 11 : 10), darwin: () => 'macOS ' + process.getSystemVersion().split('.')[0] };
  link = new server.Server({
    url, fetch: (u, o) => net.fetch(u, o), online: () => net.isOnline(), load: store.getCounted, save: store.setCounted,
    stats: () => store.getSettings().stats && (app.isPackaged || !!process.env.KDIARY_SERVER_URL),
    info: () => ({ v: app.getVersion(), os: (names[process.platform] || (() => 'Linux'))(), lang: store.getSettings().lang, open: !!mainWin && !mainWin.isDestroyed() && mainWin.isVisible() }),
    onChange: down => send('server:down', down),
  });
  link.start((!app.isPackaged && Number(process.env.KDIARY_SERVER_SPEED)) || 1);
}

// ---------------- PIN-код ----------------
// Пока программа заблокирована, главный процесс не отдаёт интерфейсу данные дневника.
const pin = new Lock({ load: store.loadPin, save: store.savePin });
const WHEN_LOCKED = new Set(['app:init', 'lock:unlock', 'lock:forgot', 'settings:set', 'whatsnew:seen', 'update:install', 'report:info', 'report:send', 'text:copy', 'external:open']);
let pinLocked = false;
const isLocked = () => pinLocked && mode === 'eklase';
const lockInfo = () => ({ on: pin.has(), locked: isLocked(), length: pin.length(), wait: pin.wait() });
function lockNow() {
  if (!pin.has() || pinLocked) return;
  pinLocked = true;
  if (isLocked()) send('lock', lockInfo());
}

// ---------------- Окна ----------------
// Цвет окна до загрузки страницы и цвет системных кнопок (должны совпадать с css/themes.css)
const CHROME = {
  graphite: { bg: '#09090b', symbol: '#a1a1aa' },
  warm: { bg: '#f6f0e6', symbol: '#5f5143' },
  ocean: { bg: '#070b12', symbol: '#a3b3c7' },
  forest: { bg: '#080c0a', symbol: '#a5b5ab' },
  cherry: { bg: '#0e080b', symbol: '#c0a8b1' },
};
const chrome = () => CHROME[store.getSettings().theme] || CHROME.graphite;
function applyChrome() {
  if (!mainWin || mainWin.isDestroyed()) return;
  mainWin.setBackgroundColor(chrome().bg);
  if (!IS_MAC) mainWin.setTitleBarOverlay({ color: '#00000000', symbolColor: chrome().symbol, height: Math.round(48 * zoom()) });
}

// Размер текста: масштаб всего интерфейса, чтобы кнопки и карточки росли вместе с буквами
const ZOOM = { small: 0.9, normal: 1, large: 1.15, xlarge: 1.3 };
const zoom = () => ZOOM[store.getSettings().textSize] || 1;
function minSize() {
  const a = screen.getPrimaryDisplay().workAreaSize, z = Math.max(1, zoom());
  return [Math.min(a.width, Math.round(940 * z)), Math.min(a.height, Math.round(620 * z))];
}
function applyZoom() {
  if (!mainWin || mainWin.isDestroyed()) return;
  mainWin.webContents.setZoomFactor(zoom());
  mainWin.setMinimumSize(...minSize());
  const [w, h] = mainWin.getSize(), [mw, mh] = minSize();
  if (!mainWin.isMaximized() && (w < mw || h < mh)) mainWin.setSize(Math.max(w, mw), Math.max(h, mh));
}

// ---------------- Запуск вместе с Windows ----------------
// Запись «kDiary» в HKCU\...\Run: её же создаёт загрузчик, если при установке поставить галочку
const RUN = { name: 'kDiary', path: process.execPath, args: ['--autostart'] };
const canAutostart = () => process.platform === 'win32' && app.isPackaged;
const autostartOn = () => canAutostart() && app.getLoginItemSettings(RUN).launchItems.some(i => i.name === RUN.name && i.enabled);

function baseWebPreferences(preload) {
  return { preload: path.join(__dirname, '..', 'preload', preload), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false, devTools: !app.isPackaged };
}

function createSplash() {
  splashWin = new BrowserWindow({
    width: 620, height: 400, frame: false, resizable: false, center: true, show: false, transparent: false,
    backgroundColor: chrome().bg, skipTaskbar: false, title: 'kDiary',
    webPreferences: { ...baseWebPreferences('splash.js'), zoomFactor: 1 },
  });
  splashWin.loadURL(ORIGIN + '/splash.html?theme=' + store.getSettings().theme + '&lang=' + store.getSettings().lang);
  splashWin.once('ready-to-show', () => splashWin.show());
  splashWin.on('closed', () => { splashWin = null; });
}

// Спрятанное в трей окно через несколько минут выгружается, чтобы не занимать память.
// Проверка дневника и уведомления работают в главном процессе и продолжаются без него.
const UNLOAD_MS = (!app.isPackaged && Number(process.env.KDIARY_UNLOAD_MS)) || 3 * 60e3;
let unloadTimer = null, unloaded = false, startView = null, inits = 0;
function unloadMain() {
  if (!mainWin || mainWin.isDestroyed() || mainWin.isVisible() || !tray || mode !== 'eklase') return;
  unloaded = true;
  mainWin.destroy();
}

function createMain() {
  unloaded = false;
  const saved = store.getWindowState();
  const opts = {
    width: 1280, height: 820, minWidth: minSize()[0], minHeight: minSize()[1], show: false, title: 'kDiary', icon: path.join(ASSETS, 'icon.png'),
    backgroundColor: chrome().bg,
    webPreferences: { ...baseWebPreferences('preload.js'), zoomFactor: zoom() },
  };
  if (saved && saved.width && validBounds(saved)) Object.assign(opts, { x: saved.x, y: saved.y, width: saved.width, height: saved.height });
  if (IS_MAC) Object.assign(opts, { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 } });
  else Object.assign(opts, { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: chrome().symbol, height: Math.round(48 * zoom()) } });
  mainWin = new BrowserWindow(opts);
  if (saved && saved.maximized) mainWin.maximize();
  mainWin.loadURL(ORIGIN + '/index.html?theme=' + store.getSettings().theme + '&lang=' + store.getSettings().lang + (SHOTS ? '&shots=1' : ''));
  mainWin.webContents.on('did-finish-load', applyZoom);
  mainWin.once('ready-to-show', () => {
    mainWin.show();
    if (splashWin) setTimeout(() => splashWin && splashWin.close(), 150);
  });
  const saveBounds = () => {
    if (!mainWin || mainWin.isDestroyed() || mainWin.isMinimized()) return;
    store.setWindowState({ ...mainWin.getNormalBounds(), maximized: mainWin.isMaximized() });
  };
  mainWin.on('resize', debounce(saveBounds, 500));
  mainWin.on('move', debounce(saveBounds, 500));
  mainWin.on('close', e => {
    saveBounds();
    // Крестик прячет окно в трей, если это включено и выполнен вход
    if (quitting || !tray || mode !== 'eklase') return;
    e.preventDefault();
    mainWin.hide();
    if (!store.getSettings().trayHintShown) {
      store.setSettings({ trayHintShown: true });
      showNotification({ title: t('kDiary работает в трее'), body: t('Так приходят уведомления. Чтобы выйти, нажмите на значок правой кнопкой. Отключить можно в настройках.'), view: 'settings' });
    }
  });
  mainWin.on('closed', () => {
    mainWin = null;
    clearTimeout(unloadTimer);
    if (unloaded) return;
    // Скрытое окно e-klase тоже считается окном, поэтому выходим явно
    if (!IS_MAC) app.quit();
  });
  mainWin.on('focus', () => maybeRefresh('focus'));
  mainWin.on('hide', () => {
    lockNow();
    clearTimeout(unloadTimer); unloadTimer = setTimeout(unloadMain, UNLOAD_MS);
  });
  mainWin.on('show', () => clearTimeout(unloadTimer));
}

function showMain(view) {
  if (!mainWin) { if (!splashWin) { startView = view || null; createMain(); } return; }
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show(); mainWin.focus();
  if (view) send('nav:go', view);
}

// ---------------- Трей и уведомления ----------------
function updateTray() {
  const want = store.getSettings().tray && !SHOTS;
  if (!want) { if (tray) { tray.destroy(); tray = null; } return; }
  if (tray) return;
  const img = nativeImage.createFromPath(path.join(ASSETS, IS_MAC ? 'trayTemplate.png' : 'tray.png'));
  tray = new Tray(img);
  tray.setToolTip('kDiary');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: t('Открыть kDiary'), click: () => showMain() },
    { label: t('Обновить сейчас'), click: () => { if (mode === 'eklase') client.sync().catch(() => {}); else showMain(); } },
    { type: 'separator' },
    { label: t('Выйти'), click: () => app.quit() },
  ]));
  if (!IS_MAC) tray.on('click', () => showMain());
}

const liveNotifications = new Set();   // иначе сборщик мусора удалит их раньше клика
function showNotification({ title, body, view }) {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title, body, icon: path.join(ASSETS, 'icon.png') });
  liveNotifications.add(n);
  const drop = () => liveNotifications.delete(n);
  n.on('click', () => { drop(); showMain(view); });
  n.on('close', drop); n.on('failed', (_e, err) => { drop(); console.warn('[notify]', err); });
  n.show();
  return true;
}

const NOTIFY_KEYS = { grades: 'notifyGrades', mail: 'notifyMail', changes: 'notifyChanges', tests: 'notifyTests' };
function checkNews(snap) {
  if (mode !== 'eklase' || !snap || !snap.fetchedAt) return;
  const r = notify.diff(snap, store.getNotified());
  if (r.changed) store.setNotified(r.state);
  const s = store.getSettings();
  // выключенные виды отмечаем как известные, чтобы после включения не пришло всё сразу
  if (s.notify) for (const i of (pin.has() ? notify.plain : notify.group)(r.items.filter(x => s[NOTIFY_KEYS[x.type]]))) showNotification(i);
}

function validBounds(b) {
  return screen.getAllDisplays().some(d => {
    const a = d.workArea;
    return b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 20 && b.y < a.y + a.height - 100;
  });
}

function send(channel, payload) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(channel, payload);
}
function sendSplash(channel, payload) {
  if (splashWin && !splashWin.isDestroyed()) splashWin.webContents.send(channel, payload);
}

// ---------------- Данные ----------------
const currentSnapshot = () => (isLocked() ? null : snapshotNow());   // для интерфейса
function snapshotNow() {
  if (mode === 'demo') return demoSnapshot;
  if (mode === 'eklase' && client.hasData()) return client.snapshot();
  return null;
}
function pushData() { const snap = snapshotNow(); if (!isLocked()) send('data:update', snap); checkNews(snap); }

client.on('status', st => { lastStatus = st; if (st.state === 'error') report.add('sync', st.message); send('sync:status', st); sendSplash('boot:status', st.message); if (st.state === 'expired') onExpired(); if (st.state === 'ok') expiredNotified = false; });
client.on('data', () => { if (mode === 'eklase') pushData(); });
client.on('grades-progress', p => send('grades:progress', p));

let expiredNotified = false, endReason = null;
function onExpired() {
  // Без входа обращаться к e-klase незачем: автообновление ждёт, пока пользователь войдёт снова
  if (mode === 'eklase') { mode = 'none'; endReason = loginInfo().paused ? 'autofail' : 'expired'; }
  if (!expiredNotified && (mainWin ? !mainWin.isVisible() : !splashWin) && store.getSettings().notify) {
    expiredNotified = true;
    showNotification({ title: t('Нужно войти в e-klase'), body: t('Сессия истекла, новые данные не загружаются.') });
  }
  store.clearTabState();
  send('auth:expired', { reason: loginInfo().paused ? 'autofail' : 'expired' });
}

// Запуск: тихая проверка сохранённого входа, пока играет заставка
function boot() {
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    const hasCache = client.loadCache();
    const state = store.loadTabState();
    const auto = eSession.autoLogin.available();
    if (!state && !auto) return { route: 'login', reason: loginInfo().paused ? 'autofail' : hasCache ? 'expired' : 'new' };
    if (state) eSession.setRestoreState(state);
    mode = 'eklase';
    sendSplash('boot:status', 'Проверка сессии e-klase');
    try {
      await client.sync();
      return { route: 'app' };
    } catch (e) {
      if (e.code === 'SESSION_EXPIRED') { mode = 'none'; store.clearTabState(); return { route: 'login', reason: loginInfo().paused ? 'autofail' : 'expired' }; }
      // нет сети или ошибка сайта: открываем сохранённые данные
      if (client.hasData()) return { route: 'app', offline: e.code === 'OFFLINE', error: e.message };
      mode = 'none';
      return { route: 'login', reason: e.code === 'OFFLINE' ? 'offline' : 'error', error: e.message };
    }
  })();
  return bootPromise;
}

function scheduleRefresh() {
  clearInterval(refreshTimer);
  const min = store.getSettings().refreshMinutes;
  if (!min) return;
  refreshTimer = setInterval(() => maybeRefresh('timer'), min * 60e3);
}

let lastRefresh = 0;
function maybeRefresh(reason) {
  if (mode !== 'eklase' || !net.isOnline()) return;
  const min = store.getSettings().refreshMinutes;
  if (!min) return;
  if (mainWin && mainWin.isMinimized() && reason === 'timer' && !store.getSettings().notify) return;
  const since = Date.now() - Math.max(lastRefresh, Date.parse(client.raw.fetchedAt || 0) || 0);
  if (since < min * 60e3 * (reason === 'focus' ? 0.5 : 0.95)) return;
  lastRefresh = Date.now();
  client.sync().catch(() => {});
}

// ---------------- IPC ----------------
function registerIpc() {
  // Заставка закончила анимацию; ждём результат тихой проверки и открываем главное окно
  ipcMain.handle('splash:finished', async e => {
    if (!splashWin || e.sender !== splashWin.webContents) return;
    if (SHOTS) { mode = 'demo'; demoSnapshot = demo.buildSnapshot(); }
    else await boot();
    if (!mainWin) createMain();
  });
  ipcMain.handle('splash:settings', e => {
    if (!splashWin || e.sender !== splashWin.webContents) return {};
    const s = store.getSettings();
    return { sound: s.sound, fx: s.fx, startupSound: s.startupSound };
  });

  handle('app:init', async () => {
    const boots = SHOTS ? { route: 'app' } : await boot();
    // Итог запуска важен только первому окну. Созданное заново берёт текущее состояние.
    const first = inits++ === 0, r = first ? boots : {}, view = startView;
    startView = null;
    return {
      first, view, route: mode === 'none' ? 'login' : 'app',
      reason: r.reason || endReason, offline: !!r.offline, error: r.error || null,
      snapshot: currentSnapshot(), status: lastStatus, settings: store.getSettings(),
      homeworkDone: store.getHomeworkDone(),
      platform: process.platform, version: app.getVersion(), versions: versions(), reportOnline: report.online(), serverDown: !!link && link.down, encryption: store.canEncrypt(), login: loginInfo(), lock: lockInfo(),
      update: updater.available(), whatsNew, autostart: { available: canAutostart(), on: autostartOn() },
    };
  });
  handle('lock:unlock', (_e, code) => {
    const r = pin.check(code);
    if (r.ok) pinLocked = false;
    return r.ok ? { ok: true, snapshot: currentSnapshot(), status: lastStatus } : r;
  });
  handle('lock:now', () => { lockNow(); return { ok: true }; });
  handle('lock:set', (_e, code, current) => {
    if (pin.has()) { const r = pin.check(current); if (!r.ok) return r; }
    return { ok: pin.set(code), lock: lockInfo() };
  });
  handle('lock:clear', (_e, current) => {
    const r = pin.check(current);
    if (r.ok) { pin.clear(); pinLocked = false; }
    return { ...r, lock: lockInfo() };
  });
  handle('lock:forgot', async () => { await logout(); return { ok: true }; });

  handle('report:info', () => shownReport = report.build({
    version: app.getVersion(), os: `${process.platform} ${os.release()}`, electron: process.versions.electron,
    window: mainWin ? `${mainWin.getSize().join('x')}, scale ${screen.getDisplayMatching(mainWin.getBounds()).scaleFactor}` : '-',
    settings: store.getSettings(), status: lastStatus.state, fetchedAt: mode === 'eklase' ? client.raw.fetchedAt : null,
  }));
  handle('report:send', (_e, text) => report.send(text, shownReport));   // уходит именно то, что показали
  handle('text:copy', (_e, text) => { clipboard.writeText(String(text).slice(0, 20000)); return { ok: true }; });
  handle('whatsnew:seen', () => { whatsNew = null; store.setSeenVersion(app.getVersion()); });
  handle('update:install', async () => {
    const started = await updater.install(store.getSettings().lang);
    if (started) setTimeout(() => app.quit(), 300);
    return { ok: started };
  });
  handle('autostart:set', (_e, on) => {
    if (!canAutostart()) return false;
    app.setLoginItemSettings({ ...RUN, openAtLogin: !!on, enabled: !!on });
    return autostartOn();
  });

  // Картинки «Поделиться»: рисует интерфейс, сюда приходит готовый PNG
  const png = bytes => {
    const b = Buffer.from(bytes);
    if (b.length > 30e6 || b.readUInt32BE(0) !== 0x89504e47) throw new Error('bad image');
    return b;
  };
  handle('image:copy', (_e, bytes) => { clipboard.writeImage(nativeImage.createFromBuffer(png(bytes))); return { ok: true }; });
  handle('image:save', async (_e, bytes, name) => {
    const b = png(bytes), file = String(name).replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 80) || 'kDiary';
    const r = await dialog.showSaveDialog(mainWin, { defaultPath: path.join(app.getPath('pictures'), file + '.png'), filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return { ok: false };
    await fs.promises.writeFile(r.filePath, b);
    return { ok: true };
  });

  handle('settings:set', (_e, patch) => {
    const s = store.setSettings(patch);
    scheduleRefresh();
    if (patch && ('theme' in patch || 'textSize' in patch)) applyChrome();
    if (patch && 'textSize' in patch) applyZoom();
    if (patch && 'lang' in patch) { setLang(s.lang); setupMenu(); if (tray) { tray.destroy(); tray = null; } }
    if (patch && ('tray' in patch || 'lang' in patch)) updateTray();
    return s;
  });

  handle('auth:login', async () => {
    if (!net.isOnline()) return { ok: false, offline: true, error: 'Нет подключения к интернету' };
    const r = await eSession.interactiveLogin(mainWin);
    if (!r.ok) return r;
    mode = 'eklase'; demoSnapshot = null;
    const before = client.raw;   // если загрузка сорвётся, сохранённый дневник не пропадёт
    client.clear();
    try {
      await client.sync();
      scheduleRefresh();
      return { ok: true, snapshot: currentSnapshot(), lock: lockInfo() };
    } catch (e) {
      if (client.hasData()) return { ok: true, snapshot: currentSnapshot(), lock: lockInfo(), warning: e.message };
      mode = 'none';
      if (before.fetchedAt) { client.raw = before; client._save(); }
      return { ok: false, error: e.message, code: e.code };
    }
  });

  // Автовход: сохранить данные и сразу войти (экран входа)
  handle('auth:auto', async (_e, u, p) => {
    if (!validLogin(u, p)) return { ok: false, error: 'Введите логин и пароль' };
    if (!net.isOnline()) return { ok: false, error: 'Нет подключения к интернету' };
    if (!store.setLogin({ username: u.trim(), password: p })) return { ok: false, error: 'Шифрование системы недоступно, поэтому пароль не сохранён' };
    eSession.autoLogin.reset();
    mode = 'eklase'; demoSnapshot = null;
    const before = client.raw;   // при неудаче вернём сохранённые данные
    client.clear();
    try {
      await client.sync();
      scheduleRefresh();
      return { ok: true, snapshot: currentSnapshot(), lock: lockInfo(), login: loginInfo() };
    } catch (e) {
      if (client.hasData()) return { ok: true, snapshot: currentSnapshot(), lock: lockInfo(), warning: e.message, login: loginInfo() };
      mode = 'none';
      const rejected = loginInfo().paused || e.code === 'SESSION_EXPIRED';
      store.clearLogin();          // непроверенный пароль не храним
      if (before.fetchedAt) { client.raw = before; client._save(); }
      return { ok: false, error: rejected ? 'e-klase не принял вход. Проверьте логин и пароль.' : e.code === 'AUTO_LATER' ? 'e-klase не ответил вовремя' : e.message, login: loginInfo() };
    }
  });
  // Сохранить из настроек: проверится, когда e-klase в следующий раз попросит войти
  handle('login:save', (_e, u, p) => {
    if (!validLogin(u, p)) return { ok: false, error: 'Введите логин и пароль' };
    if (!store.setLogin({ username: u.trim(), password: p })) return { ok: false, error: 'Шифрование системы недоступно, поэтому пароль не сохранён' };
    eSession.autoLogin.reset();
    return { ok: true, login: loginInfo() };
  });
  handle('login:forget', () => { store.clearLogin(); return { ok: true, login: loginInfo() }; });

  // «Выйти» и «Забыли PIN»: данные этого аккаунта и PIN-код удаляются
  const logout = async () => {
    pin.clear(); pinLocked = false;
    store.clearLogin();
    mode = 'none'; demoSnapshot = null;
    clearInterval(refreshTimer);
    client.clear();
    store.clearTabState();
    store.setHomeworkDone({});
    store.setNotified(null);
    await eSession.logout();
    return { ok: true };
  };
  handle('auth:logout', logout);

  handle('demo:enter', () => {
    mode = 'demo';
    demoSnapshot = demo.buildSnapshot();
    return { ok: true, snapshot: demoSnapshot };
  });
  handle('demo:exit', () => { mode = 'none'; demoSnapshot = null; return { ok: true }; });

  handle('data:refresh', async (_e, opts) => {
    if (mode === 'demo') { demoSnapshot = demo.buildSnapshot(); await sleep(600); return { ok: true, snapshot: demoSnapshot }; }
    if (mode !== 'eklase') return { ok: false, error: 'Нет входа' };
    try { lastRefresh = Date.now(); await client.sync({ full: !!(opts && opts.full) }); return { ok: true, snapshot: currentSnapshot() }; }
    catch (e) { return { ok: false, error: e.message, code: e.code, snapshot: currentSnapshot() }; }
  });

  handle('data:settled', async () => { if (mode === 'eklase') await client.settled(); return { ok: true, snapshot: currentSnapshot() }; });

  handle('data:week', async (_e, date) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('bad date');
    if (mode !== 'eklase') return { ok: true, snapshot: currentSnapshot() };
    try { const changed = await client.week(date); return { ok: true, changed, snapshot: changed ? currentSnapshot() : null }; }
    catch (e) { return { ok: false, error: e.message, code: e.code }; }
  });

  handle('mail:refresh', async () => {
    if (mode !== 'eklase') return { ok: true, snapshot: currentSnapshot() };
    try { await client.syncMail(); return { ok: true, snapshot: currentSnapshot() }; }
    catch (e) { return { ok: false, error: e.message, code: e.code }; }
  });

  handle('homework:set', (_e, id, done) => {
    const map = store.getHomeworkDone();
    const key = String(id).slice(0, 80);
    if (done) map[key] = Date.now(); else delete map[key];
    // старые отметки (старше 120 дней) удаляем
    for (const [k, t] of Object.entries(map)) if (Date.now() - t > 120 * 86400e3) delete map[k];
    store.setHomeworkDone(map);
    return map;
  });

  // Официальная страница e-klase в отдельном окне (только разрешённые разделы)
  handle('eklase:open', async (_e, where) => {
    const paths = { mail: '/mail', diary: '/diary', overview: '/overview', home: '/home' };
    if (mode !== 'eklase') return { ok: false };
    await eSession.openOfficial(paths[where] || '/home', mainWin);
    return { ok: true };
  });

  handle('external:open', (_e, url) => {
    if (typeof url === 'string' && SAFE_EXTERNAL.test(url) && !/^https:\/\/(auth|family)\.e-klase\.lv/i.test(url)) shell.openExternal(url);
    return { ok: true };
  });

  handle('notify:test', () => ({ ok: showNotification({ title: t('Уведомления работают'), body: t('Так kDiary сообщит о новой оценке, письме или замене урока.'), view: 'home' }) }));

  handle('diag:export', () => {
    const dir = store.diagnosticsDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'kdiary-data-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json');
    const payload = { version: app.getVersion(), platform: process.platform, mode, status: lastStatus, raw: mode === 'eklase' ? client.raw : null };
    fs.writeFileSync(file, JSON.stringify(payload, null, 1));
    shell.showItemInFolder(file);
    return { ok: true, file };
  });
}

// ---------------- Меню ----------------
function setupMenu() {
  if (!IS_MAC) { Menu.setApplicationMenu(null); return; }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { label: t('Вид'), submenu: [{ role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'reload' }, { role: 'toggleDevTools' }])] },
    { role: 'windowMenu' },
  ]));
}

// ---------------- Скриншоты для самопроверки (npm run shots) ----------------
async function runShots() {
  const out = process.env.KDIARY_SHOTS_DIR || path.join(app.getPath('temp'), 'kdiary-shots');
  fs.mkdirSync(out, { recursive: true });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  console.log('[shots] waiting for main window');
  while (!mainWin) await wait(200);
  console.log('[shots] main window created');
  if (mainWin.webContents.isLoading()) await new Promise(r => mainWin.webContents.once('did-finish-load', r));
  await wait(2500);
  const errors = [];
  mainWin.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) errors.push(e.message); });
  const shot = async name => { const img = await mainWin.webContents.capturePage(); fs.writeFileSync(path.join(out, name + '.png'), img.toPNG()); };
  const go = async (route, ms = 1400) => { await mainWin.webContents.executeJavaScript(`window.__kdTest && window.__kdTest.go(${JSON.stringify(route)})`); await wait(ms); };
  for (const [w, h, tag] of [[1280, 820, 'l'], [960, 640, 's'], [1680, 1000, 'xl']]) {
    mainWin.setSize(w, h); await wait(700);
    for (const r of ['home', 'diary', 'grades', 'mail', 'settings']) { await go(r); await shot(`${tag}-${r}`); }
  }
  mainWin.setSize(1280, 820); await wait(500);
  for (const st of ['login', 'login-expired', 'state-offline', 'state-empty', 'state-error']) { await go(st, 1200); await shot('x-' + st); }
  fs.writeFileSync(path.join(out, 'console-errors.json'), JSON.stringify(errors, null, 1));
  console.log('[shots] saved to ' + out + ', console errors: ' + errors.length);
  app.quit();
}

// ---------------- Жизненный цикл ----------------
let whatsNew = null;   // с какой версии обновились: интерфейс покажет список изменений
app.whenReady().then(() => {
  const seen = store.getSeenVersion();
  if (!seen) store.setSeenVersion(app.getVersion());
  else if (updater.newer(app.getVersion(), seen)) whatsNew = seen;
  setLang(store.getSettings().lang);
  registerProtocol();
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(false));
  eSession.init();
  registerIpc();
  setupMenu();
  updateTray();
  pinLocked = pin.has();
  for (const ev of ['lock-screen', 'suspend']) powerMonitor.on(ev, lockNow);
  // С автозапуском заставка не нужна: программа тихо ждёт в трее
  if (AUTOSTART && tray) boot(); else createSplash();
  if (!SHOTS) updater.start(() => store.getSettings().updates, v => send('update:available', v));
  startLink();
  // напоминание о контрольной зависит от времени, а не только от новых данных
  setInterval(() => { if (mode === 'eklase') checkNews(snapshotNow()); }, 10 * 60e3);
  if (!SHOTS) boot().then(() => scheduleRefresh());
  else runShots().catch(e => { console.error('[shots]', e); app.quit(); });

  powerMonitor.on('resume', () => setTimeout(() => maybeRefresh('resume'), 5000));
  app.on('activate', () => { showMain(); });
});

app.on('second-instance', () => {
  if (splashWin && !mainWin) splashWin.focus(); else showMain();
});

app.on('window-all-closed', () => {
  // На macOS приложение остаётся в доке, как принято на этой платформе
  if (!IS_MAC && !unloaded) app.quit();
});

// Перед выходом сохраняем актуальное состояние входа (сайт мог обновить токены)
app.on('before-quit', e => {
  if (quitting) return;
  quitting = true;
  clearInterval(refreshTimer);
  if (mode !== 'eklase') { eSession.destroy(); return; }
  e.preventDefault();
  const done = () => { eSession.destroy(); app.quit(); };
  Promise.race([eSession.readTabState(), sleep(1500).then(() => null)])
    .then(st => { if (st) store.saveTabState(st); })
    .catch(() => {})
    .finally(done);
});

function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
