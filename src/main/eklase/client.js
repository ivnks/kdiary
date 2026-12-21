'use strict';
// Получение и кэширование данных e-klase. Использует только эндпоинты, которые
// вызывает сам официальный сайт.
const { EventEmitter } = require('events');
const P = require('./parsers');
const { ORIGIN } = require('./session');
const { dayKey, parseKey, addDays, mondayOf } = require('../util/dates');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const CACHE_VERSION = 3;
const MAIL_PAGE = 20;          // столько же писем за запрос запрашивает официальный сайт
const MAIL_MAX = 60;

const CLICK = text => `(() => { const els = [...document.querySelectorAll('button,[role=button],a,[tabindex]')];
  const e = els.find(x => x.innerText && x.innerText.trim() === ${JSON.stringify(text)}); if (!e) return false; e.click(); return true; })()`;
const DIALOG_TEXT = `(() => { const d = document.querySelector('[role=dialog],dialog,[aria-modal=true]'); const t = (d || document.body).innerText.slice(0, 8000);
  const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }); document.dispatchEvent(esc); return t; })()`;

function emptyRaw() {
  return { v: CACHE_VERSION, user: null, byYear: null, periods: null, journals: null, news: null, tests: null,
    attendance: null, excuses: null, weeks: {}, bells: null, bellsAt: 0, mail: null, changes: {}, fetchedAt: null, errors: {} };
}

class EKlaseClient extends EventEmitter {
  constructor(session, store) {
    super();
    this.s = session;
    this.store = store;
    this.raw = emptyRaw();
    this._gen = 0;          // растёт при выходе: начатые раньше загрузки не должны ничего записать
    this._sync = null;
    this._gradesSync = null;
    this._mailSync = null;
    this.status = { state: 'idle', at: null, message: '' };
  }

  loadCache() {
    const c = this.store.loadCache();
    if (c && c.v === CACHE_VERSION && !c.demo) { this.raw = { ...emptyRaw(), ...c }; return true; }
    return false;
  }
  hasData() { return !!this.raw.fetchedAt; }
  clear() { this._gen++; this._sync = this._gradesSync = this._mailSync = null; this.raw = emptyRaw(); this.store.clearCache(); }
  _alive(gen) { if (gen !== this._gen) { const e = new Error('Нет входа'); e.code = 'CANCELLED'; throw e; } }
  // Одна загрузка каждого вида за раз
  _once(slot, run) {
    if (this[slot]) return this[slot];
    const p = this[slot] = run().finally(() => { if (this[slot] === p) this[slot] = null; });
    return p;
  }
  _save() { this.store.saveCache(this.raw); }

  _setStatus(state, message = '', extra = {}) {
    this.status = { state, message, at: new Date().toISOString(), ...extra };
    this.emit('status', this.status);
  }

  // Запрос к API с автоматическим обновлением токена через официальную страницу
  async _api(path) {
    try { return await this.s.fetchJson(ORIGIN + path); }
    catch (e) {
      if (e.code !== 'AUTH_REFRESH') throw e;
      await this.s.capture('/home', { idle: 1200 });     // сайт сам обновит токен; при неудаче - SESSION_EXPIRED
      try { return await this.s.fetchJson(ORIGIN + path); }
      catch (e2) { if (e2.code === 'AUTH_REFRESH') { const x = new Error('Сессия e-klase истекла'); x.code = 'SESSION_EXPIRED'; throw x; } throw e2; }
    }
  }

  _weekPath(monday) {
    return `/api/diary?from=${dayKey(monday)}&to=${dayKey(addDays(monday, 6))}`;
  }

  _storeWeek(monday, data) {
    const key = dayKey(monday);
    const prev = this.raw.weeks[key];
    // отслеживаем изменения расписания на сегодня и будущие дни
    if (prev && prev.data) {
      const before = P.parseDiary(prev.data, null), after = P.parseDiary(data, null);
      const today = dayKey(new Date());
      for (const date of Object.keys(after)) {
        if (date < today) continue;
        const diff = P.diffDay(before[date], after[date]);
        if (diff.length) this.raw.changes[date] = { at: new Date().toISOString(), items: diff };
      }
    }
    this.raw.weeks[key] = { at: Date.now(), data };
  }

  _pruneChanges() {
    const keep = dayKey(addDays(new Date(), -1));
    for (const d of Object.keys(this.raw.changes)) if (d < keep) delete this.raw.changes[d];
  }

  // ---------- Основная синхронизация ----------
  sync({ full = false } = {}) {
    return this._once('_sync', () => this._doSync(full));
  }

  async _doSync(full) {
    const gen = this._gen, api = async p => { const r = await this._api(p); this._alive(gen); return r; };
    const stop = e => ['SESSION_EXPIRED', 'OFFLINE', 'CANCELLED'].includes(e.code);
    this._setStatus('syncing', 'Загрузка дневника');
    const errors = {};
    try {
      // 1. Официальная страница дневника: профиль, периоды и текущая неделя
      const cap = await this.s.capture('/diary', { idle: 1500, minWait: 1200 });
      this._alive(gen);
      const find = re => { const r = cap.responses.filter(x => re.test(x.url)); return r.length ? r[r.length - 1].json : undefined; };
      const user = find(/\/api\/user(\?|$)/), byYear = find(/\/api\/user\/profiles\/by-year/), periods = find(/\/api\/study-year-periods/);
      if (user) this.raw.user = user;
      if (byYear) this.raw.byYear = byYear;
      if (periods) this.raw.periods = periods;
      for (const r of cap.responses) {
        const m = r.url.match(/\/api\/diary\?from=(\d{4}-\d{2}-\d{2})/);
        if (m && Array.isArray(r.json)) this._storeWeek(mondayOf(parseKey(m[1])), r.json);
      }
      if (!this.raw.user) this.raw.user = await api('/api/user');

      // 2. Время уроков (окно «Stundu laiki» на странице дневника), раз в неделю
      if (!this.raw.bells || Date.now() - this.raw.bellsAt > 7 * 86400e3 || full) {
        try {
          const b = await this.s.capture(null, { action: CLICK('Stundu laiki'), idle: 1200, afterLoad: DIALOG_TEXT });
          this._alive(gen);
          let bells = null;
          for (const r of b.responses) { bells = P.parseBellTimes(r.json); if (bells) break; }
          if (!bells && typeof b.extra === 'string') bells = P.parseBellTimes(b.extra);
          if (bells) { this.raw.bells = bells; this.raw.bellsAt = Date.now(); }
        } catch { this._alive(gen); /* время уроков не обязательно */ }
      }

      // 3. Соседние недели дневника
      const monday = mondayOf(new Date());
      for (const m of [monday, addDays(monday, 7), addDays(monday, -7)]) {
        const w = this.raw.weeks[dayKey(m)];
        if (w && Date.now() - w.at < 60e3) continue;
        try { this._storeWeek(m, await api(this._weekPath(m))); }
        catch (e) { if (stop(e)) throw e; errors.diary = e.message; }
      }

      // 4. Предметы и учителя, контрольные, новости, посещаемость
      this._setStatus('syncing', 'Загрузка предметов и контрольных');
      const range = this._yearRange();
      const jobs = [
        ['journals', '/api/journals'],
        ['tests', '/api/test-schedules'],
        ['news', '/api/news'],
      ];
      if (range) {
        jobs.push(['attendance', `/api/non-attendances/statistics?datePeriodModel.from=${range.from}&datePeriodModel.to=${range.to}`]);
        jobs.push(['excuses', `/api/absence-excuses?datePeriodModel.from=${range.from}&datePeriodModel.to=${range.to}`]);
      }
      for (const [key, path] of jobs) {
        try { this.raw[key] = await api(path); }
        catch (e) { if (stop(e)) throw e; errors[key] = e.message; }
      }

      this._pruneChanges();
      this.raw.fetchedAt = new Date().toISOString();
      this.raw.errors = errors;
      this._save();
      await this._persistLogin(gen);
      this._setStatus('ok', 'Данные обновлены');
      this.emit('data');
      // История оценок и почта догружаются в фоне
      this.syncGrades().catch(() => {});
      this.syncMail().catch(() => {});
      return true;
    } catch (e) {
      const code = e.code || 'ERROR';
      if (gen !== this._gen) throw e;           // уже вышли из аккаунта: состояние не трогаем
      this._setStatus(code === 'SESSION_EXPIRED' ? 'expired' : code === 'OFFLINE' ? 'offline' : 'error', e.message, { code });
      throw e;
    }
  }

  async _persistLogin(gen) {
    const st = await this.s.readTabState();
    this._alive(gen);
    if (st) this.store.saveTabState(st);
  }

  _yearRange() {
    const u = this.raw.user && this.raw.user.studyYear && this.raw.user.studyYear.datePeriod;
    if (u) return { from: P.dateOnly(u.from), to: P.dateOnly(u.to) };
    const y = P.parsePeriods(this.raw.periods).find(p => p.type === 'year');
    return y ? { from: y.from, to: y.to } : null;
  }

  // Когда закончится и фоновая часть обновления: история оценок и почта
  settled() { return Promise.allSettled([this._gradesSync, this._mailSync].filter(Boolean)); }

  // ---------- История оценок: все недели учебного года ----------
  syncGrades() {
    return this._once('_gradesSync', () => this._doGrades());
  }

  async _doGrades() {
    const gen = this._gen;
    const range = this._yearRange();
    if (!range) return;
    const start = mondayOf(parseKey(range.from));
    const now = mondayOf(new Date());
    const todo = [];
    for (let m = start; m <= now; m = addDays(m, 7)) {
      const w = this.raw.weeks[dayKey(m)];
      const age = w ? Date.now() - w.at : Infinity;
      const recent = (now - m) / 86400e3 <= 14;           // последние недели обновляем чаще
      if (!w || (recent && age > 30 * 60e3) || age > 7 * 86400e3) todo.push(m);
    }
    if (!todo.length) return;
    this.emit('grades-progress', { done: 0, total: todo.length });
    let done = 0;
    for (const m of todo.reverse()) {             // от новых недель к старым
      try { const w = await this._api(this._weekPath(m)); if (gen !== this._gen) return; this._storeWeek(m, w); }
      catch (e) { if (e.code === 'SESSION_EXPIRED' || e.code === 'OFFLINE') break; }
      if (gen !== this._gen) return;
      done++;
      if (done % 4 === 0 || done === todo.length) { this._save(); this.emit('data'); this.emit('grades-progress', { done, total: todo.length }); }
      await sleep(350);                           // бережная нагрузка на сервер e-klase
      if (gen !== this._gen) return;
    }
    if (gen !== this._gen) return;
    this._save();
    this.emit('data');
    if (done < todo.length) this.emit('grades-progress', { done: todo.length, total: todo.length });   // прервались: убрать индикатор
  }

  // ---------- Неделя дневника по запросу (переключение дат) ----------
  async week(dateKey) {
    const m = mondayOf(parseKey(dateKey));
    const w = this.raw.weeks[dayKey(m)];
    const isCurrentish = Math.abs((m - mondayOf(new Date())) / 86400e3) <= 7;
    if (w && Date.now() - w.at < (isCurrentish ? 5 * 60e3 : 6 * 3600e3)) return false;
    const gen = this._gen, data = await this._api(this._weekPath(m));
    this._alive(gen);
    this._storeWeek(m, data);
    this._save();
    this.emit('data');
    return true;
  }

  // ---------- Почта ----------
  syncMail() {
    return this._once('_mailSync', () => this._doMail());
  }

  async _doMail() {
    const gen = this._gen, api = async p => { const r = await this._api(p); this._alive(gen); return r; };
    try {
      const folders = await api('/api/mail/folders');
      const ids = await api('/api/mail/message-ids?request.folderType=standardType_fmft_inbox');
      const list = Array.isArray(ids) ? ids.slice(0, MAIL_MAX) : [];
      const prev = (this.raw.mail && this.raw.mail.messages) || {};
      const messages = {};
      const need = [];
      for (const id of list) { if (prev[id]) messages[id] = prev[id]; else need.push(id); }
      // статусы «прочитано» могут меняться, поэтому первую страницу запрашиваем всегда
      const firstPage = list.slice(0, MAIL_PAGE).filter(id => !need.includes(id));
      for (const batch of chunk([...need, ...firstPage], MAIL_PAGE)) {
        const got = await api('/api/mail/messages?commaSeparatedIds=' + batch.join(','));
        for (const m of Array.isArray(got) ? got : []) messages[m.id] = m;
      }
      this.raw.mail = { folders, ids: list, total: Array.isArray(ids) ? ids.length : 0, messages, at: Date.now() };
      delete this.raw.errors.mail;
    } catch (e) {
      if (gen !== this._gen || e.code === 'SESSION_EXPIRED' || e.code === 'OFFLINE') throw e;
      this.raw.errors.mail = e.message;
    }
    this._save();
    this.emit('data');
  }

  // ---------- Модель для интерфейса ----------
  snapshot() {
    const r = this.raw;
    const journals = P.parseJournals(r.journals);
    const allDiary = [];
    for (const k of Object.keys(r.weeks).sort()) allDiary.push(...(r.weeks[k].data || []));
    const days = P.parseDiary(allDiary, journals);
    // изменения, найденные при обновлениях, прикрепляем к урокам
    for (const [date, ch] of Object.entries(r.changes || {})) {
      const day = days[date];
      if (!day) continue;
      day.changes = ch.items;
      for (const it of ch.items) {
        const l = day.lessons.find(x => x.number === it.number);
        if (l && !l.change) l.change = { type: 'updated', kind: it.kind, from: it.from, to: it.to, at: ch.at };
      }
    }
    const today = dayKey(new Date());
    const scheduled = P.parseTestSchedules(r.tests);
    const mailMsgs = r.mail ? P.parseMessages((r.mail.ids || []).map(id => r.mail.messages[id]).filter(Boolean)) : [];
    const weekKeys = Object.keys(r.weeks).sort();
    const range = this._yearRange();
    return {
      demo: false,
      fetchedAt: r.fetchedAt,
      user: P.parseUser(r.user, r.byYear),
      periods: P.parsePeriods(r.periods),
      days,
      bells: r.bells || null,
      tests: P.collectTests(days, scheduled, today),
      grades: P.collectGrades(days),
      gradesCoverage: { from: weekKeys[0] || null, to: weekKeys.length ? dayKey(addDays(parseKey(weekKeys[weekKeys.length - 1]), 6)) : null, yearFrom: range ? range.from : null },
      attendance: P.parseAttendance(r.attendance, r.excuses),
      journals,
      news: P.parseNews(r.news),
      mail: r.mail ? { available: true, folders: P.parseMailFolders(r.mail.folders), messages: mailMsgs, total: r.mail.total, unread: mailMsgs.filter(m => m.unread).length } : { available: false, messages: [] },
      errors: r.errors || {},
    };
  }
}

function chunk(a, n) { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; }

module.exports = { EKlaseClient };
