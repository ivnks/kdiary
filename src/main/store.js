'use strict';
// Хранилище на диске в папке профиля пользователя (userData), а не в папке программы.
// settings.json  - настройки (открытый JSON, секретов нет)
// cache.bin      - последний снимок данных e-klase. Шифруется через safeStorage
//                  (DPAPI на Windows, Keychain на macOS), если система это позволяет.
const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const { fromLocale } = require('./i18n');

const DEFAULT_SETTINGS = Object.freeze({
  fx: true,            // главный переключатель анимаций
  glow: true,          // фоновое свечение
  tilt: true,          // наклон и подсветка карточек
  clockfx: true,       // волна на точечных часах
  sound: true,         // звук заставки
  startupSound: 'dawn', // мелодия заставки: assets/startup-<имя>.wav
  clicks: true,        // тихие звуки нажатий
  refreshMinutes: 15,  // автообновление: 0 = выключено
  sidebarCollapsed: false,
  lang: 'ru',          // язык интерфейса; при первом запуске берётся язык системы
  theme: 'graphite',   // расцветка, см. css/themes.css
  winter: false,       // главный переключатель раздела «Зима»
  snow: true, snowAmount: 'normal', drifts: true, icicles: true, garland: true, frost: true, hat: true,
  notify: true,        // уведомления системы
  notifyGrades: true, notifyMail: true, notifyChanges: true, notifyTests: true,
  tray: true,          // после закрытия окна работать в трее
  trayHintShown: false,
  pet: true,           // кот внизу окна
  sky: false,          // небо на фоне меняется по времени суток
  homeCards: 'sched,hw,tests,grades,news', // порядок карточек главной, минус перед именем скрывает
  textSize: 'normal',  // размер текста, см. ZOOM в main.js
  updates: true,       // проверять новую версию на GitHub
  stats: true,         // безымянная статистика, см. server.js
  diagnostics: false,  // сохранять сырые ответы e-klase для отладки (только локально)
});

// Допустимые значения текстовых настроек
const ENUMS = {
  lang: ['ru', 'lv', 'en'],
  theme: ['graphite', 'warm', 'ocean', 'forest', 'cherry'],
  startupSound: ['dawn', 'pulse', 'neon'],
  textSize: ['small', 'normal', 'large', 'xlarge'],
  snowAmount: ['light', 'normal', 'blizzard'],
};

// Порядок карточек главной: каждая ровно один раз, неизвестное отбрасывается
function homeCards(v) {
  const all = DEFAULT_SETTINGS.homeCards.split(','), seen = new Set(), out = [];
  for (const c of String(v).split(',')) { const k = c.replace('-', ''); if (all.includes(k) && !seen.has(k)) { seen.add(k); out.push(c); } }
  return [...out, ...all.filter(k => !seen.has(k))].join(',');
}

const dir = () => app.getPath('userData');
const file = name => path.join(dir(), name);

function writeAtomic(target, data) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = target + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, target);
}

// ---------- Настройки ----------
let settings = null;

function sanitizeSettings(raw) {
  const out = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return out;
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (!(k in raw)) continue;
    const def = DEFAULT_SETTINGS[k];
    if (k === 'homeCards') out[k] = homeCards(raw[k]);
    else if (typeof def === 'boolean') out[k] = !!raw[k];
    else if (typeof def === 'string') { if (ENUMS[k].includes(raw[k])) out[k] = raw[k]; }
    else if (typeof def === 'number') {
      const n = Number(raw[k]);
      if (Number.isFinite(n)) out[k] = n;
    }
  }
  if (![0, 5, 10, 15, 30, 60].includes(out.refreshMinutes)) out.refreshMinutes = DEFAULT_SETTINGS.refreshMinutes;
  return out;
}

function getSettings() {
  if (settings) return settings;
  try { settings = sanitizeSettings(JSON.parse(fs.readFileSync(file('settings.json'), 'utf8'))); }
  catch { settings = { ...DEFAULT_SETTINGS, lang: fromLocale(app.getLocale()) }; }
  return settings;
}

function setSettings(patch) {
  settings = sanitizeSettings({ ...getSettings(), ...(patch || {}) });
  try { writeAtomic(file('settings.json'), JSON.stringify(settings, null, 2)); } catch (e) { console.error('[store] settings write failed:', e.message); }
  return settings;
}

// ---------- Состояние окна ----------
function getWindowState() {
  try { return JSON.parse(fs.readFileSync(file('window.json'), 'utf8')); } catch { return null; }
}
function setWindowState(s) {
  try { writeAtomic(file('window.json'), JSON.stringify(s)); } catch {}
}

// ---------- Кэш данных ----------
function canEncrypt() {
  try { return safeStorage.isEncryptionAvailable(); } catch { return false; }
}

function saveCache(obj) {
  try {
    const json = JSON.stringify(obj);
    const payload = canEncrypt()
      ? Buffer.concat([Buffer.from('KDE1'), safeStorage.encryptString(json)])
      : Buffer.concat([Buffer.from('KDP1'), Buffer.from(json, 'utf8')]);
    writeAtomic(file('cache.bin'), payload);
  } catch (e) { console.error('[store] cache write failed:', e.message); }
}

function loadCache() {
  try {
    const buf = fs.readFileSync(file('cache.bin'));
    const tag = buf.subarray(0, 4).toString();
    const body = buf.subarray(4);
    if (tag === 'KDE1') return JSON.parse(safeStorage.decryptString(body));
    if (tag === 'KDP1') return JSON.parse(body.toString('utf8'));
  } catch {}
  return null;
}

function clearCache() {
  try { fs.rmSync(file('cache.bin'), { force: true }); } catch {}
}

// Состояние входа официальной вкладки e-klase (oidc-client: токены, выбранный профиль).
// Хранится ТОЛЬКО в зашифрованном виде (DPAPI / Keychain). Если шифрование системы
// недоступно, не сохраняется вообще, и вход нужно будет выполнить заново.
function saveTabState(state) {
  if (!state || !canEncrypt()) { clearTabState(); return false; }
  try { writeAtomic(file('session.bin'), safeStorage.encryptString(JSON.stringify(state))); return true; }
  catch { return false; }
}
function loadTabState() {
  if (!canEncrypt()) return null;
  try { return JSON.parse(safeStorage.decryptString(fs.readFileSync(file('session.bin')))); } catch { return null; }
}
function clearTabState() {
  try { fs.rmSync(file('session.bin'), { force: true }); } catch {}
}

// Логин и пароль для автовхода. Только если пользователь сам их ввёл, только в зашифрованном виде.
// Без шифрования системы не сохраняются. В интерфейс пароль обратно не отдаётся.
function getLogin() {
  if (!canEncrypt()) return null;
  try { const c = JSON.parse(safeStorage.decryptString(fs.readFileSync(file('login.bin')))); return c.username && c.password ? c : null; } catch { return null; }
}
function setLogin(c) {
  if (!canEncrypt()) return false;
  try { writeAtomic(file('login.bin'), safeStorage.encryptString(JSON.stringify(c))); return true; } catch { return false; }
}
function clearLogin() { try { fs.rmSync(file('login.bin'), { force: true }); } catch {} }

// PIN-код: соль и хеш, см. lock.js. Если файл есть, но не читается, вход не открываем: нужен «Забыли PIN».
function loadPin() {
  if (!fs.existsSync(file('pin.bin'))) return null;
  try {
    const b = fs.readFileSync(file('pin.bin')), s = JSON.parse(b[0] === 0x7b ? b.toString('utf8') : safeStorage.decryptString(b));
    if (s && s.salt && s.hash) return s;
  } catch {}
  return { salt: '00', hash: '00'.repeat(32), len: 4, fails: 0, until: 0 };
}
function savePin(s) {
  try {
    if (!s) fs.rmSync(file('pin.bin'), { force: true });
    else writeAtomic(file('pin.bin'), canEncrypt() ? safeStorage.encryptString(JSON.stringify(s)) : JSON.stringify(s));
    return true;
  } catch { return false; }
}

// Локальные отметки «ДЗ сделано» (это данные пользователя kDiary, в e-klase их нет)
function getHomeworkDone() {
  try { return JSON.parse(fs.readFileSync(file('homework-done.json'), 'utf8')) || {}; } catch { return {}; }
}
function setHomeworkDone(map) {
  try { writeAtomic(file('homework-done.json'), JSON.stringify(map)); } catch {}
}

// О чём уже сообщали: только идентификаторы записей и время, без содержимого
function getNotified() {
  try { return JSON.parse(fs.readFileSync(file('notified.json'), 'utf8')); } catch { return null; }
}
function setNotified(state) {
  try { if (state) writeAtomic(file('notified.json'), JSON.stringify(state)); else fs.rmSync(file('notified.json'), { force: true }); } catch {}
}

// Последняя версия, которую запускали. До 0.3.0 она не записывалась: такую установку узнаём по файлу окна.
function getSeenVersion() {
  try { return JSON.parse(fs.readFileSync(file('version.json'), 'utf8')).seen || null; }
  catch { return fs.existsSync(file('window.json')) ? '0.2.0' : null; }
}
function setSeenVersion(seen) { try { writeAtomic(file('version.json'), JSON.stringify({ seen })); } catch {} }

// Посчитан ли этот компьютер в статистике и за какой день (server.js)
function getCounted() { try { return JSON.parse(fs.readFileSync(file('counted.json'), 'utf8')); } catch { return null; } }
function setCounted(c) { try { writeAtomic(file('counted.json'), JSON.stringify(c)); } catch {} }

const diagnosticsDir = () => path.join(dir(), 'diagnostics');

module.exports = {
  getCounted, setCounted, getSeenVersion, setSeenVersion, loadPin, savePin,
  getNotified, setNotified, getLogin, setLogin, clearLogin,
  DEFAULT_SETTINGS, getSettings, setSettings,
  getWindowState, setWindowState,
  saveCache, loadCache, clearCache,
  saveTabState, loadTabState, clearTabState, canEncrypt,
  getHomeworkDone, setHomeworkDone,
  diagnosticsDir,
};
