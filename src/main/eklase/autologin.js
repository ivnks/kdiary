'use strict';
// Автовход: заполняет официальную форму auth.e-klase.lv сохранёнными логином и паролем.
// Работает, только если пользователь сам включил автовход. Пароль не попадает в логи и ошибки.
//
// Одна попытка на одно истечение сессии. Если e-klase вход не принял, автовход приостанавливается
// до действия пользователя: повторы с неверным паролем могли бы заблокировать аккаунт.
const sleep = ms => new Promise(r => setTimeout(r, ms));
const COOLDOWN = 5 * 60e3;

const FORM_READY = `!!(document.querySelector('input[type=password]') && document.querySelector('input[name=username], input[autocomplete=username]'))`;
// Значение ставится через системный setter и событие input, иначе React-форма его не заметит
const fillScript = (u, p) => `(async () => {
  if (location.protocol !== 'https:' || location.hostname !== 'auth.e-klase.lv') return false;
  const pass = document.querySelector('input[type=password]'), user = document.querySelector('input[name=username], input[autocomplete=username]');
  const form = pass && pass.form; if (!form || !user) return false;
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  for (const [el, v] of [[user, ${JSON.stringify(u)}], [pass, ${JSON.stringify(p)}]]) { el.focus(); set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
  await new Promise(r => setTimeout(r, 200));
  const b = form.querySelector('button[type=submit], input[type=submit]'); if (b) b.click(); else form.requestSubmit();
  return true; })()`;

class AutoLogin {
  // creds: { get() → {username, password, paused} | null, pause() }
  constructor(creds) { this.creds = creds; this.lastTry = 0; }
  available() { const c = this.creds.get(); return !!c && !c.paused; }
  reset() { this.lastTry = 0; }

  // wc стоит на странице входа. Возвращает 'ok' | 'none' | 'rejected' | 'later'
  async run(wc, { hostOf, authHost, host, authStatus, timing = {} }) {
    const { form = 8000, submit = 20000, settle = 8000 } = timing;
    const c = this.creds.get();
    if (!c || c.paused) return 'none';
    if (Date.now() - this.lastTry < COOLDOWN) return 'none';
    const until = async (ms, fn) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) { const r = await fn(); if (r) return r; } return null; };

    // Страница могла сама вернуться на сайт (обычное обновление токена): тогда вход не нужен
    const st = await until(form, async () => (hostOf(wc.getURL()) !== authHost ? 'left' : (await wc.executeJavaScript(FORM_READY).catch(() => false)) ? 'form' : null));
    if (st === 'left') return 'ok';
    if (!st) return 'later';

    this.lastTry = Date.now();
    authStatus.last = 0;
    const filled = await wc.executeJavaScript(fillScript(c.username, c.password), true).catch(() => null);
    if (filled === false) return 'later';
    let answered = 0;
    const r = await until(submit, () => {
      const h = hostOf(wc.getURL());
      if (h === host) return 'ok';
      const s = authStatus.last;
      if (s === 429 || s >= 500) return 'later';
      if (s >= 400) return 'rejected';
      if (s && !answered) answered = Date.now();
      // ответ пришёл, но страница осталась на входе: неверные данные или нужен второй шаг
      if (answered && Date.now() - answered > settle) return 'rejected';
      return null;
    });
    if (r === 'rejected') this.creds.pause();
    return r || 'later';
  }
}

module.exports = { AutoLogin, COOLDOWN };
