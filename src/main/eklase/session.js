'use strict';
// Работа с сессией e-klase.
//
// Принцип: kDiary не знает и не хранит пароль. Вход происходит на официальной
// странице auth.e-klase.lv в отдельном изолированном окне (sandbox, без preload).
// Куки и данные сайта лежат в постоянном разделе persist:eklase (папка профиля Electron).
//
// Данные получаются так же, как их получает браузер: официальная страница
// family.e-klase.lv загружается в скрытом окне этого же раздела, и kDiary читает
// JSON-ответы, которые сайт сам запросил у своего API. Повторные запросы к API
// (например, другая неделя дневника) делаются только по образцу уже увиденных
// запросов сайта, с теми же заголовками.
const { t } = require('../i18n');
const { BrowserWindow, session, net } = require('electron');
const { EventEmitter } = require('events');

const PART = 'persist:eklase';
const HOST = 'family.e-klase.lv';
const ORIGIN = 'https://' + HOST;
const AUTH_HOST = 'auth.e-klase.lv';

class SessionExpiredError extends Error { constructor(m = 'Сессия e-klase истекла') { super(m); this.code = 'SESSION_EXPIRED'; } }
class OfflineError extends Error { constructor(m = 'Нет подключения к интернету') { super(m); this.code = 'OFFLINE'; } }
class TimeoutError extends Error { constructor(m = 'e-klase не ответил вовремя') { super(m); this.code = 'TIMEOUT'; } }
class AuthRefreshError extends Error { constructor(m = 'Токен e-klase нужно обновить') { super(m); this.code = 'AUTH_REFRESH'; } }

// Ключи sessionStorage официальной вкладки, которые нужны, чтобы вкладка осталась
// авторизованной: состояние входа oidc-client и выбранный профиль ученика.
const TAB_KEYS = /^(oidc\.user:|eklase:)/;

// Скрипт, который выполняется в новой вкладке ДО скриптов сайта и возвращает ей состояние
function injectScript(state) {
  return `(() => { try { if (location.hostname !== ${JSON.stringify(HOST)}) return;
    const s = ${JSON.stringify(state)};
    for (const k of Object.keys(s)) if (sessionStorage.getItem(k) === null) sessionStorage.setItem(k, s[k]);
  } catch (e) {} })();`;
}

// Сетевые ошибки Chromium, которые означают отсутствие связи
const OFFLINE_CODES = new Set([-106, -105, -109, -118, -130, -137, -21, -100, -101, -102, -104]);

const isEklaseHost = h => h === 'e-klase.lv' || h.endsWith('.e-klase.lv');
const hostOf = u => { try { return new URL(u).hostname; } catch { return ''; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// Без Page.enable Chromium принимает скрипт, но молча его не выполняет
async function injectState(dbg, state) {
  await withTimeout(dbg.sendCommand('Page.enable'), 5000);
  await withTimeout(dbg.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: injectScript(state) }), 5000);
}

// Заголовки, которые нельзя переносить при повторе запроса (их ставит Chromium)
const SKIP_REPLAY = new Set(['host', 'content-length', 'connection', 'cookie', 'accept-encoding', 'origin', 'referer', 'user-agent', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']);

class EKlaseSession extends EventEmitter {
  constructor() {
    super();
    this.auth = null;          // значение Authorization, только в памяти
    this.replayHeaders = {};   // прочие заголовки запросов сайта к API (без cookie), только в памяти
    this._hooked = false;
    this._captureWin = null;
    this._queue = Promise.resolve();
    this.autoLogin = null;       // AutoLogin, если подключён (main.js)
    this._pendingState = null;   // состояние вкладки для восстановления при первой загрузке
  }

  // Состояние вкладки, сохранённое с прошлого запуска (расшифровывает вызывающая сторона)
  setRestoreState(state) {
    this._pendingState = state && typeof state === 'object' && Object.keys(state).length ? state : null;
  }

  // Прочитать состояние авторизованной вкладки (для сохранения между запусками)
  async readTabState() {
    const w = this._captureWin;
    if (!w || w.isDestroyed() || hostOf(w.webContents.getURL()) !== HOST) return null;
    try {
      const st = await w.webContents.executeJavaScript(`(() => { const o = {}; for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (${TAB_KEYS}.test(k)) o[k] = sessionStorage.getItem(k); } return o; })()`, true);
      return st && Object.keys(st).some(k => k.startsWith('oidc.user:')) ? st : null;
    } catch { return null; }
  }

  ses() { return session.fromPartition(PART); }

  // Один раз на сессию: запрет разрешений и перехват заголовка авторизации
  init() {
    if (this._hooked) return;
    this._hooked = true;
    const ses = this.ses();
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    ses.webRequest.onBeforeSendHeaders({ urls: ['https://*.e-klase.lv/*'] }, (d, cb) => {
      try {
        const host = hostOf(d.url);
        if (host === HOST && /\/api\//.test(d.url)) {
          const headers = d.requestHeaders || {};
          for (const [k, v] of Object.entries(headers)) {
            const lk = k.toLowerCase();
            if (lk === 'authorization') {
              if (this.auth !== v) { this.auth = v; this.emit('token'); }
            } else if (!SKIP_REPLAY.has(lk)) this.replayHeaders[k] = v;
          }
        }
      } catch {}
      cb({ requestHeaders: d.requestHeaders });
    });
  }

  hasToken() { return !!this.auth; }

  // ---------- Окно e-klase ----------
  // Одно постоянное окно официального сайта. SPA e-klase держит токен в хранилище
  // конкретной вкладки, поэтому вход и чтение данных выполняются в одном и том же окне:
  // оно показывается, когда нужен вход, и скрыто, когда читаются данные.
  async _getWin() {
    if (this._captureWin && !this._captureWin.isDestroyed()) return this._captureWin;
    const w = new BrowserWindow({
      show: false, width: 1000, height: 800, minWidth: 420, minHeight: 520,
      title: t('Вход в e-klase'), autoHideMenuBar: true, backgroundColor: '#ffffff',
      webPreferences: { partition: PART, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false },
    });
    w.webContents.setAudioMuted(true);
    // Внешние провайдеры входа (Smart-ID, банки, latvija.lv) могут открывать всплывающие окна:
    // разрешаем только https, в том же изолированном разделе.
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (!/^https:\/\//i.test(url) || !w.isVisible()) return { action: 'deny' };
      return { action: 'allow', overrideBrowserWindowOptions: { parent: w, autoHideMenuBar: true, webPreferences: { partition: PART, sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    });
    w.webContents.on('will-navigate', (e, url) => { if (!/^https:\/\//i.test(url)) e.preventDefault(); });
    // Закрытие пользователем = отмена входа; окно не уничтожаем, чтобы не потерять вкладку
    w.on('close', e => {
      if (this._destroying) return;
      e.preventDefault();
      w.hide();
      this.emit('login-window-closed');
    });
    w.on('closed', () => { if (this._captureWin === w) this._captureWin = null; });
    this._captureWin = w;
    // Без загруженной страницы отладчик Chromium не отвечает на команды
    await w.loadURL('about:blank').catch(() => {});
    return w;
  }

  // ---------- Видимый вход ----------
  async interactiveLogin(parent) {
    this.init();
    const w = await this._getWin();
    if (parent && !parent.isDestroyed()) w.setParentWindow(parent);
    return new Promise(resolve => {
      let done = false, loggedSince = 0;
      const finish = r => {
        if (done) return; done = true;
        clearInterval(poll);
        this.off('login-window-closed', onClosed);
        w.webContents.removeListener('did-fail-load', onFail);
        if (!w.isDestroyed()) { w.hide(); w.setParentWindow(null); }
        resolve(r);
      };
      const onClosed = () => finish({ ok: false, cancelled: true, error: 'Окно входа закрыто' });
      const onFail = (_e, code, _desc, _url, isMain) => {
        if (isMain && OFFLINE_CODES.has(code)) finish({ ok: false, offline: true, error: 'Нет подключения к интернету' });
      };
      this.on('login-window-closed', onClosed);
      w.webContents.on('did-fail-load', onFail);

      // Вход засчитывается, когда сайт на family.e-klase.lv начал обращаться к своему API
      // с токеном, либо страница держится 5 секунд без возврата на вход.
      const startedAt = Date.now();
      const poll = setInterval(() => {
        if (done || w.isDestroyed()) return;
        const host = hostOf(w.webContents.getURL());
        if (host === HOST) {
          if (this.auth && Date.now() - startedAt > 800) return finish({ ok: true });
          if (!loggedSince) loggedSince = Date.now();
          if (Date.now() - loggedSince > 5000) finish({ ok: true });
        } else {
          loggedSince = 0;
          if (host && host !== 'about:blank' && !w.isVisible()) { w.center(); w.show(); }
        }
      }, 400);

      this.auth = null;   // токен должен прийти заново, после входа
      w.loadURL(ORIGIN + '/home').catch(() => {});
    });
  }

  // Запросы к скрытому окну выполняются строго по очереди
  // pathname: загрузить страницу; либо opts.action: выполнить JS на уже открытой странице
  // (например, нажать вкладку SPA) и собрать запросы, которые сайт сделает в ответ.
  capture(pathname, opts) {
    const run = () => this._capture(pathname, opts || {});
    const p = this._queue.then(run, run);
    this._queue = p.catch(() => {});
    return p;
  }

  async _capture(pathname, { maxWait = 25000, idle = 1500, afterLoad = null, action = null, minWait = 0 } = {}) {
    this.init();
    if (!net.isOnline()) throw new OfflineError();
    const w = await this._getWin();
    const wc = w.webContents, dbg = wc.debugger;
    const reqs = new Map();
    const responses = [];
    const log = [];       // все запросы сайта к e-klase (адрес, метод, статус) - для диагностики
    const authStatus = { last: 0 };   // код ответа страницы входа на отправку формы
    const authPosts = new Set();
    let triedLogin = false;
    let inflight = 0, lastActivity = Date.now(), failure = null, onAuthSince = 0;

    const onMessage = async (_e, method, p) => {
      try {
        // У страницы входа смотрим только код ответа, содержимое не читаем
        if (method === 'Network.requestWillBeSent' && p.request.method === 'POST' && hostOf(p.request.url) === AUTH_HOST) { authPosts.add(p.requestId); return; }
        if (method === 'Network.responseReceived' && authPosts.has(p.requestId)) { authStatus.last = p.response.status; return; }
        if (method === 'Network.requestWillBeSent') {
          if (p.type !== 'XHR' && p.type !== 'Fetch') return;
          const host = hostOf(p.request.url);
          if (host === AUTH_HOST) return;
          if (!isEklaseHost(host)) return;
          inflight++; lastActivity = Date.now();
          reqs.set(p.requestId, { url: p.request.url, method: p.request.method, postData: p.request.postData });
        } else if (method === 'Network.responseReceived') {
          const r = reqs.get(p.requestId);
          if (r) { r.status = p.response.status; r.mime = p.response.mimeType; }
        } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
          const r = reqs.get(p.requestId);
          if (!r) return;
          reqs.delete(p.requestId);
          inflight = Math.max(0, inflight - 1); lastActivity = Date.now();
          log.push({ url: r.url, method: r.method, status: r.status || 0, mime: r.mime || '', body: r.postData ? String(r.postData).slice(0, 2000) : undefined, failed: method === 'Network.loadingFailed' || undefined });
          if (method === 'Network.loadingFailed') return;
          if (!/json/i.test(r.mime || '')) return;
          if (/token|oauth|connect\/|auth-config/i.test(r.url)) return;   // служебные ответы входа не читаем
          const b = await withTimeout(dbg.sendCommand('Network.getResponseBody', { requestId: p.requestId }), 5000);
          const text = b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body;
          let json; try { json = JSON.parse(text); } catch { return; }
          responses.push({ url: r.url, method: r.method, status: r.status, body: r.postData || null, json });
        }
      } catch { /* ответ мог исчезнуть из буфера, не критично */ }
    };
    // SPA при загрузке может кратко пройти через auth.e-klase.lv (тихое обновление OAuth)
    // и вернуться. Сессия истекла, только если страница осталась на странице входа.
    const onNav = () => {};
    const onFail = (_e, code, _d, _u, isMain) => { if (isMain && code !== -3) failure = code; };

    try { dbg.attach('1.3'); } catch { /* уже подключён */ }
    dbg.on('message', onMessage);
    wc.on('did-navigate', onNav); wc.on('did-redirect-navigation', onNav); wc.on('did-navigate-in-page', onNav);
    wc.on('did-fail-load', onFail);
    try {
      await withTimeout(dbg.sendCommand('Network.enable', { maxTotalBufferSize: 50 * 1024 * 1024, maxResourceBufferSize: 20 * 1024 * 1024 }), 5000);
      if (this._pendingState && !action) {
        try { await injectState(dbg, this._pendingState); } catch (e) { console.warn('[eklase] не удалось восстановить вход:', e.message); }
        this._pendingState = null;
      }
      let started = Date.now();
      if (action) {
        let ok = false;
        try { ok = await wc.executeJavaScript(action, true); } catch { ok = false; }
        if (!ok) throw new Error('Элемент страницы e-klase не найден');
      } else {
        // loadURL не ждём: у SPA загрузка может «висеть» долго, готовность определяем по сети
        wc.loadURL(ORIGIN + pathname).catch(() => { /* SPA и редиректы дают ложные ошибки */ });
      }
      // Ждём, пока сайт закончит свои запросы
      while (true) {
        await sleep(200);
        if (hostOf(wc.getURL()) === AUTH_HOST) {
          if (!onAuthSince) onAuthSince = Date.now();
          if (!action && !triedLogin && Date.now() - onAuthSince > 1500 && this.autoLogin && this.autoLogin.available()) {
            triedLogin = true;
            this.emit('auto-login');
            const r = await this.autoLogin.run(wc, { hostOf, authHost: AUTH_HOST, host: HOST, authStatus });
            if (r === 'later') throw Object.assign(new Error('Автовход не удался, попробуем позже'), { code: 'AUTO_LATER' });
            if (r !== 'ok') throw new SessionExpiredError();
            // сайт завершает вход, затем открываем нужную страницу заново
            for (let i = 0; i < 25 && !(this.auth && hostOf(wc.getURL()) === HOST && !/[?&]code=/.test(wc.getURL())); i++) await sleep(200);
            responses.length = 0; reqs.clear(); inflight = 0; failure = null; onAuthSince = 0;
            started = lastActivity = Date.now();
            wc.loadURL(ORIGIN + pathname).catch(() => {});
            continue;
          }
          if (Date.now() - onAuthSince > 6000) throw new SessionExpiredError();
          continue;
        } else onAuthSince = 0;
        if (failure !== null) throw OFFLINE_CODES.has(failure) ? new OfflineError() : new Error('Страница e-klase не загрузилась (код ' + failure + ')');
        const quiet = inflight === 0 && Date.now() - lastActivity > idle && Date.now() - started > minWait;
        if (quiet && responses.length > 0) break;
        if (quiet && Date.now() - started > (action ? 2500 : 8000)) break;     // без запросов к API
        if (Date.now() - started > maxWait) { if (responses.length) break; throw new TimeoutError(); }
      }
      if (hostOf(wc.getURL()) === AUTH_HOST) throw new SessionExpiredError();
      let extra = null;
      if (afterLoad) { try { extra = await wc.executeJavaScript(afterLoad, true); } catch { extra = null; } }
      return { finalUrl: wc.getURL(), responses, log, extra };
    } finally {
      dbg.removeListener('message', onMessage);
      wc.removeListener('did-navigate', onNav); wc.removeListener('did-redirect-navigation', onNav);
      wc.removeListener('did-navigate-in-page', onNav); wc.removeListener('did-fail-load', onFail);
      try { dbg.detach(); } catch {}
    }
  }

  // Повтор запроса сайта к его API (URL уже был запрошен самим сайтом или задан пользователем проекта).
  async fetchJson(url, { method = 'GET', body = null } = {}) {
    this.init();
    if (!net.isOnline()) throw new OfflineError();
    if (hostOf(url) !== HOST) throw new Error('Запрещённый адрес');
    const headers = { Accept: 'application/json', ...this.replayHeaders };
    if (this.auth) headers.Authorization = this.auth;
    if (body && !Object.keys(headers).some(k => k.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await this.ses().fetch(url, { method, headers, body: body || undefined, credentials: 'include', redirect: 'manual' });
    } catch (e) {
      throw net.isOnline() ? new Error('Ошибка сети: ' + e.message) : new OfflineError();
    }
    // 401: токен доступа истёк. Обновить его может только сам сайт (через refresh-токен
    // во вкладке), поэтому вызывающая сторона перезагружает официальную страницу и повторяет запрос.
    if (res.status === 401 || (res.status >= 300 && res.status < 400)) throw new AuthRefreshError();
    if (res.status === 403) throw new Error('e-klase отказал в доступе к этим данным (403)');
    if (!res.ok) throw new Error('e-klase вернул ошибку ' + res.status);
    const text = await res.text();
    try { return JSON.parse(text); } catch { throw new Error('e-klase вернул не JSON'); }
  }

  // Скрытая проверка сохранённого входа: true / false. Ошибки связи пробрасываются.
  async probe() {
    try {
      const r = await this.capture('/home', { maxWait: 20000, idle: 1200 });
      return { ok: true, capture: r };
    } catch (e) {
      if (e.code === 'SESSION_EXPIRED') return { ok: false };
      throw e;
    }
  }

  async logout() {
    this.auth = null;
    this.replayHeaders = {};
    this._pendingState = null;
    if (this._captureWin && !this._captureWin.isDestroyed()) { this._destroying = true; this._captureWin.destroy(); this._destroying = false; }
    this._captureWin = null;
    try { await this.ses().clearStorageData(); } catch {}
    try { await this.ses().clearCache(); } catch {}
    try { await this.ses().clearAuthCache(); } catch {}
  }

  // Открыть официальную страницу e-klase в отдельном видимом окне (например, чтобы
  // написать письмо). Новая вкладка получает состояние входа текущей вкладки, иначе
  // официальный сайт попросил бы войти заново.
  async openOfficial(pathname, parent) {
    this.init();
    const state = await this.readTabState();
    const w = new BrowserWindow({
      width: 1100, height: 820, parent, autoHideMenuBar: true, title: 'e-klase', backgroundColor: '#ffffff', show: false,
      webPreferences: { partition: PART, contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (isEklaseHost(hostOf(url))) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { partition: PART, sandbox: true, contextIsolation: true } } };
      return { action: 'deny' };
    });
    w.webContents.on('will-navigate', (e, url) => { if (!/^https:\/\//i.test(url)) e.preventDefault(); });
    w.once('ready-to-show', () => w.show());
    await w.loadURL('about:blank').catch(() => {});
    if (state) {
      const dbg = w.webContents.debugger;
      try {
        dbg.attach('1.3');
        await injectState(dbg, state);
        w.webContents.once('did-finish-load', () => { try { dbg.detach(); } catch {} });
      } catch { try { dbg.detach(); } catch {} }
    }
    w.loadURL(ORIGIN + (pathname || '/home')).catch(() => {});
    if (!state) w.show();
    return w;
  }

  destroy() {
    this._destroying = true;
    if (this._captureWin && !this._captureWin.isDestroyed()) this._captureWin.destroy();
  }
}

module.exports = { EKlaseSession, SessionExpiredError, OfflineError, TimeoutError, AuthRefreshError, ORIGIN, HOST, PART };
