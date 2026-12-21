'use strict';
// Инструмент разработчика: изучение реальной структуры данных e-klase.
// Запуск:  npm run research
// Открывает официальный вход (если сохранённого нет), затем загружает страницы
// family.e-klase.lv в скрытом окне и записывает JSON-ответы сайта и структуру
// страниц в  <userData>/diagnostics/research-<время>.json  (только локально).
// Токены и заголовки не записываются.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.setName('kDiary');
const { EKlaseSession, ORIGIN } = require('../src/main/eklase/session');

const DOM_DUMP = `(() => {
  const clean = el => el.outerHTML
    .replace(/<script[\\s\\S]*?<\\/script>/gi, '')
    .replace(/<style[\\s\\S]*?<\\/style>/gi, '')
    .replace(/<svg[\\s\\S]*?<\\/svg>/gi, '<svg/>')
    .replace(/<path[^>]*>/gi, '');
  const links = [...document.querySelectorAll('a[href]')].map(a => ({ href: a.getAttribute('href'), text: a.innerText.trim().slice(0, 80) }));
  const buttons = [...document.querySelectorAll('button,[role=button]')].map(b => ({ text: b.innerText.trim().slice(0, 60), aria: b.getAttribute('aria-label'), cls: b.className && String(b.className).slice(0, 120) })).slice(0, 200);
  const keys = st => { try { return Object.keys(st).map(k => ({ k, len: (st.getItem(k) || '').length })); } catch (e) { return String(e); } };
  return { storage: { local: keys(localStorage), session: keys(sessionStorage) }, title: document.title, url: location.href, text: document.body.innerText.slice(0, 60000), html: clean(document.body).slice(0, 600000), links, buttons };
})()`;

app.whenReady().then(async () => {
  const s = new EKlaseSession();
  s.init();
  const out = { time: new Date().toISOString(), pages: [], direct: [] };
  const anchor = new BrowserWindow({ width: 360, height: 120, title: 'kDiary research', show: true });
  anchor.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="font:14px sans-serif;padding:16px;background:#111;color:#eee">kDiary: исследование e-klase идёт...</body>'));
  try {
    console.log('[research] проверка сохранённого входа...');
    let probe;
    try { probe = await s.probe(); } catch (e) { console.log('[research] probe error:', e.code || e.message); probe = { ok: false }; }
    console.log('[research] probe:', probe.ok ? 'вход есть ' + probe.capture.finalUrl + ' json=' + probe.capture.responses.length : 'входа нет');
    if (probe.ok && probe.capture.responses.length === 0) probe = { ok: false };
    if (!probe.ok) {
      console.log('[research] нужен вход, открываю окно e-klase');
      const r = await s.interactiveLogin(anchor);
      if (!r.ok) throw new Error(r.error || 'вход не выполнен');
    }
    for (const p of ['/home', '/diary', '/overview', '/mail']) {
      console.log('[research] страница', p);
      try {
        const r = await s.capture(p, { maxWait: 30000, idle: 2500, afterLoad: DOM_DUMP });
        out.pages.push({ path: p, finalUrl: r.finalUrl, log: r.log, responses: r.responses, dom: r.extra });
      } catch (e) { out.pages.push({ path: p, error: e.code || e.message }); }
    }
    for (const p of ['/api/user', '/api/user/profiles/by-year', '/api/study-year-periods']) {
      try { out.direct.push({ path: p, json: await s.fetchJson(ORIGIN + p) }); }
      catch (e) { out.direct.push({ path: p, error: e.code || e.message }); }
    }
  } catch (e) {
    out.fatal = e.message;
  }
  try {
    const cookies = await s.ses().cookies.get({});
    out.cookies = cookies.filter(c => /e-klase/.test(c.domain)).map(c => ({ name: c.name, domain: c.domain, path: c.path, session: c.session, expires: c.expirationDate ? new Date(c.expirationDate * 1000).toISOString() : null, httpOnly: c.httpOnly, secure: c.secure, sameSite: c.sameSite, len: (c.value || '').length }));
  } catch (e) { out.cookies = String(e); }
  const dir = path.join(app.getPath('userData'), 'diagnostics');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'research-' + Date.now() + '.json');
  fs.writeFileSync(file, JSON.stringify(out, null, 1));
  console.log('[research] FILE ' + file);
  console.log('[research] pages:', out.pages.map(p => p.path + ':' + (p.error || (p.responses.length + ' json'))).join(', '));
  s.destroy();
  app.quit();
});
