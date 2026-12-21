// Экран входа через официальный auth.e-klase.lv
import { html, mount, $, $$ } from '../lib/dom.js';
import { icon, brandMark } from '../lib/icons.js';
import { DotMatrix } from '../lib/dotmatrix.js';
import { toast, seg, placeSegThumbs } from '../lib/ui.js';
import { t as tr, LANGS, lang } from '../lib/i18n.js';
import { startParticles } from '../lib/particles.js';
import { openReport } from './report.js';

let root = null, ctx = null, logo = null, stopParticles = null, phase = 'idle', err = null;
let autoOpen = false, draft = { u: '', p: '' };   // введённое, пока экран перерисовывается

export function render(r, c) {
  root = r; ctx = c;
  phase = 'idle'; err = null; draft = { u: '', p: '' };
  autoOpen = ctx.state.loginReason === 'autofail';
  draw();
}
export function destroy() {
  draft = { u: '', p: '' };
  if (logo) logo.destroy(); logo = null;
  if (stopParticles) stopParticles(); stopParticles = null;
  root = null;
}

function reasonBanner() {
  const r = ctx.state.loginReason;
  if (err) return html`<div class="banner red">${icon('alert')}<div class="grow">${tr(err)}</div></div>`;
  if (!ctx.state.online) return html`<div class="banner amber">${icon('offline')}<div class="grow"><b>Нет подключения к интернету.</b> Для входа нужна связь с e-klase.lv.</div></div>`;
  if (r === 'expired') return html`<div class="banner amber">${icon('lock')}<div class="grow"><b>Сессия e-klase истекла.</b> Войдите снова, данные обновятся автоматически.</div></div>`;
  if (r === 'autofail') return html`<div class="banner amber">${icon('lock')}<div class="grow"><b>Автовход остановлен.</b> e-klase не принял сохранённый вход. Введите пароль заново или войдите через окно e-klase.</div></div>`;
  if (r === 'offline') return html`<div class="banner amber">${icon('offline')}<div class="grow">Не удалось связаться с e-klase при запуске.</div></div>`;
  return '';
}

export function redraw() { draw(); }

function draw() {
  if (!root) return;
  const waiting = phase === 'waiting', syncing = phase === 'syncing';
  mount(root, html`
    <div class="titlebar"></div>
    <div class="login">
      <section class="login-art">
        <canvas id="particles"></canvas>
        <div class="la-inner">
          <div class="la-top">${brandMark()}<span class="eyebrow">неофициальный клиент e-klase</span></div>
          <div class="la-logo"><canvas id="logo"></canvas></div>
          <p class="la-tag">Дневник, оценки и письма e-klase в одном быстром и красивом приложении.</p>
          <ul class="la-feats">
            <li>${icon('diary')}<div><b>Дневник по дням</b><span>Уроки, кабинеты, учителя, задания и изменения расписания</span></div></li>
            <li>${icon('grades')}<div><b>Оценки и статистика</b><span>История по предметам, средние, посещаемость</span></div></li>
            <li>${icon('mail')}<div><b>Письма</b><span>Входящие e-klase с поиском</span></div></li>
          </ul>
        </div>
      </section>
      <section class="login-side">
        <div class="lc-lang">${seg('lang', LANGS, lang)}</div>
        <div class="login-card">
          <span class="eyebrow">Вход</span>
          <h2>Войдите через e-klase</h2>
          <p class="lc-text">Откроется официальная страница входа e-klase. Логин и пароль вводятся только там. После входа окно закроется само.</p>
          <div class="lc-banners">${reasonBanner()}</div>
          <button class="btn accent lg lc-go" id="go" ${waiting || syncing || !ctx.state.online ? 'disabled' : ''}>
            ${waiting ? html`<span class="spinner light"></span>Завершите вход в окне e-klase…` : syncing ? html`<span class="spinner light"></span>Загружаем дневник…` : html`${icon('lock', 'sm')}Войти через e-klase`}
          </button>
          ${waiting ? html`<p class="lc-hint faint">Окно входа открыто отдельно. Закройте его, чтобы отменить.</p>` : ''}
          ${ctx.state.login.available ? html`<details class="lc-auto" ${autoOpen ? 'open' : ''}>
            <summary>${icon('refresh', 'sm')}<span>Входить автоматически</span></summary>
            <p class="lc-text">e-klase завершает сессию примерно через час. С автовходом kDiary сам входит снова на официальной странице. Логин и пароль хранятся только на этом компьютере, в зашифрованном виде.</p>
            <input class="field" id="autoUser" type="text" placeholder="Логин e-klase" value="${draft.u || ctx.state.login.username}" autocomplete="off" spellcheck="false" ${waiting || syncing ? 'disabled' : ''}>
            <input class="field" id="autoPass" type="password" placeholder="Пароль" value="${draft.p}" autocomplete="off" ${waiting || syncing ? 'disabled' : ''}>
            <button class="btn ghost lg" id="autoGo" ${waiting || syncing || !ctx.state.online ? 'disabled' : ''}>Войти и запомнить</button>
          </details>` : ''}
          <div class="lc-or"><span>или</span></div>
          <button class="btn ghost lg lc-demo" id="demo" ${waiting || syncing ? 'disabled' : ''}>${icon('eye', 'sm')}Посмотреть демо</button>
          <p class="lc-demo-note faint">В демо-режиме все данные вымышлены.</p>
          <div class="lc-foot">${icon('shield', 'sm')}<span>При входе через окно e-klase kDiary не видит пароль. Данные загружаются напрямую с e-klase.lv.</span></div>
          <button class="btn quiet sm lc-report" id="report" ${ctx.state.serverDown ? 'disabled' : ''}>${icon('flag', 'sm')}Сообщить о проблеме</button>
        </div>
      </section>
    </div>`);

  const c = $('#logo', root);
  if (logo) logo.destroy();
  logo = new DotMatrix(c, { text: 'kDiary', height: logoHeight(), color: (i) => (i === 0 ? '--text' : '--accent-2'), gap: 1 });
  if (!stopParticles) stopParticles = startParticles($('#particles', root), { count: 60, enabled: () => ctx.state.settings.fx });
  else stopParticles.retarget && stopParticles.retarget($('#particles', root));
  placeSegThumbs(root);
  for (const b of $$('.lc-lang button', root)) b.onclick = () => ctx.updateSettings({ lang: b.dataset.v });
  const au = $('.lc-auto', root);
  if (au) {
    au.ontoggle = () => { autoOpen = au.open; };
    $('#autoUser', root).oninput = e => { draft.u = e.target.value; };
    $('#autoPass', root).oninput = e => { draft.p = e.target.value; };
    $('#autoPass', root).onkeydown = e => { if (e.key === 'Enter') doAuto(); };
    $('#autoGo', root).onclick = doAuto;
  }
  $('#go', root).onclick = doLogin;
  $('#demo', root).onclick = doDemo;
  $('#report', root).onclick = openReport;
}

function logoHeight() { return Math.max(48, Math.min(96, Math.round(innerWidth * 0.055))); }
addEventListener('resize', () => { if (logo && root) logo.setHeight(logoHeight()); });

async function doLogin() {
  err = null; phase = 'waiting'; draw();
  const r = await window.kd.login();
  if (!root) return;
  if (r.ok) {
    phase = 'syncing'; draw();
    if (r.warning) toast(r.warning, 'err');
    ctx.enterApp(r.snapshot, r.lock);
    return;
  }
  phase = 'idle';
  err = r.cancelled ? null : (r.error || tr('Не удалось войти'));
  if (r.cancelled) toast(tr('Вход отменён'), 'info', 2000);
  draw();
}

async function doAuto() {
  if (phase !== 'idle') return;
  const u = $('#autoUser', root).value, p = $('#autoPass', root).value;
  err = null; phase = 'syncing'; draw();
  const r = await window.kd.autoLogin(u, p);
  if (r.login) ctx.setState({ login: r.login });
  if (!root) return;
  if (r.ok) { if (r.warning) toast(r.warning, 'err'); ctx.enterApp(r.snapshot, r.lock); return; }
  phase = 'idle'; draft = { u, p: '' }; err = r.error;
  draw();
}

async function doDemo() {
  const r = await window.kd.enterDemo();
  if (r.ok) ctx.enterApp(r.snapshot);
}
