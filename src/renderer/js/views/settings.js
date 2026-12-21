// Настройки kDiary (сохраняются в userData/settings.json и переживают перезапуск)
import { html, mount, $, $$, on } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { seg, pickSeg, placeSegThumbs, toast, hydrate } from '../lib/ui.js';
import { t as tr, LANGS, lang } from '../lib/i18n.js';
import { fmtAgo, firstName } from '../lib/format.js';
import { showWhatsNew } from './updates.js';
import { openReport } from './report.js';
import { openPinSetup, openPinRemove } from './pin.js';

let el = null, ctx = null, audio = null;

export function render(root, c) { el = root; ctx = c; draw(); }
export function destroy() { el = null; if (audio) { audio.pause(); audio = null; } }
// Страница не перерисовывается целиком: меняются только баннеры и время обновления.
// Полная перерисовка нужна, лишь если сменился сам аккаунт.
export function update(c) {
  ctx = c;
  if (!el) return;
  if (accountKey() !== drawnFor) { draw(); return; }
  mount($('.banners', el), ctx.banners());
  $('#setFetched', el).textContent = fetchedText();
}

let drawnFor = '';
function accountKey() {
  const snap = ctx.state.snapshot || {}, u = snap.user || {};
  return JSON.stringify([!!snap.demo, u.name, u.className, u.school, u.studyYear]);
}
function fetchedText() {
  const snap = ctx.state.snapshot || {};
  return snap.fetchedAt ? fmtAgo(snap.fetchedAt) : tr('ещё не было');
}

// Образцы: фон, карточка, акцент, текст (те же цвета, что в css/themes.css)
const THEMES = [
  ['graphite', 'Графит', '#09090b', '#17171b', '#a78bfa', '#f5f5f7'],
  ['warm', 'Тёплый белый', '#f6f0e6', '#fffbf4', '#be5c2a', '#2b2118'],
  ['ocean', 'Океан', '#070b12', '#131d2d', '#5cc8ff', '#f2f7fc'],
  ['forest', 'Лес', '#080c0a', '#151e19', '#6fd6a0', '#f2f7f4'],
  ['cherry', 'Вишня', '#0e080b', '#21151b', '#ff8fb5', '#fcf4f7'],
];

const SIZES = [['small', 'Мелкий'], ['normal', 'Стандартный'], ['large', 'Крупный'], ['xlarge', 'Огромный']];

// Пункт: ключ, название, описание, от каких переключателей зависит, [варианты для сегментов]
const GROUPS = [
  ['winter', 'Зима', [
    ['winter', 'Зимнее оформление', 'Главный переключатель раздела. Ниже можно выбрать, что показывать.', []],
    ['snow', 'Снег в окне', 'Снежинки падают поверх интерфейса и не мешают нажимать. Нужны включённые анимации.', ['winter', 'fx']],
    ['snowAmount', 'Сила снегопада', 'Метель летит быстрее и по ветру.', ['winter', 'fx', 'snow'], [['light', 'Лёгкий'], ['normal', 'Обычный'], ['blizzard', 'Метель']]],
    ['drifts', 'Сугробы', 'Снег лежит на карточках, кнопках и внизу окна.', ['winter']],
    ['icicles', 'Сосульки', 'Свисают с нижнего края карточек.', ['winter']],
    ['garland', 'Гирлянда', 'Огоньки вдоль верхнего края окна. Без анимаций горят ровно.', ['winter']],
    ['frost', 'Иней', 'Морозные узоры по углам окна.', ['winter']],
    ['hat', 'Новогодняя шапка', 'На логотипе и на вашем аватаре.', ['winter']],
  ]],
  ['pet', 'Питомец', [
    ['pet', 'Кот', 'Гуляет внизу окна, лазает по стенам, сидит на кнопках и карточках, ночью спит. Его можно погладить, а ещё он радуется сделанным заданиям.', []],
  ]],
  ['notify', 'Уведомления', [
    ['notify', 'Системные уведомления', 'Приходят после автообновления, поэтому оно должно быть включено.', []],
    ['notifyGrades', 'Новые оценки', 'Предмет и оценка видны прямо в уведомлении.', ['notify']],
    ['notifyMail', 'Новые письма', 'Отправитель и тема непрочитанного письма.', ['notify']],
    ['notifyChanges', 'Изменения в расписании', 'Замены предметов и кабинетов, добавленные и убранные уроки.', ['notify']],
    ['notifyTests', 'Контрольная завтра', 'Напоминание накануне, после 15:00.', ['notify']],
    ['tray', 'Работать в трее после закрытия', 'Крестик прячет окно, а kDiary продолжает проверять дневник. Чтобы выйти совсем, нажмите на значок в трее правой кнопкой.', []],
  ]],
  ['motion', 'Анимации', [
    ['fx', 'Анимации и эффекты', 'Главный переключатель. Выключает все анимации, свечение и наклон карточек.', []],
    ['glow', 'Фоновое свечение', 'Мягкие фиолетовые блики за интерфейсом.', ['fx']],
    ['tilt', 'Наклон и подсветка карточек', 'Карточки слегка следуют за курсором.', ['fx']],
    ['clockfx', 'Волна на часах', 'Точки часов вспыхивают при смене цифры.', ['fx']],
  ]],
  ['sound', 'Звук', [
    ['sound', 'Мелодия при запуске', 'Короткая мелодия на заставке, анимация синхронизирована с ней.', []],
    ['startupSound', 'Какая мелодия', 'Рассвет: широкий аккорд. Пульс: мягкий бит с басом. Неон: разгон и вспышка. При выборе сразу звучит.', ['sound'], [['dawn', 'Рассвет'], ['pulse', 'Пульс'], ['neon', 'Неон']]],
    ['clicks', 'Звуки нажатий', 'Тихий щелчок при нажатии на кнопки, вкладки и переключатели.', []],
  ]],
];

function loginCard() {
  const l = ctx.state.login;
  if (!l.available) return html`<div class="set-row"><div class="grow"><b>Входить автоматически</b><span>Шифрование системы недоступно, поэтому пароль сохранить нельзя.</span></div></div>`;
  if (l.saved && !l.paused) return html`<div class="set-row"><div class="grow"><b>Автовход включён</b><span>Логин: ${l.username}. Когда e-klase завершит сессию, kDiary сам войдёт снова.</span></div><button class="btn ghost" data-login-forget>Удалить пароль</button></div>`;
  return html`<div class="set-row login-form"><div class="grow"><b>Входить автоматически</b><span>e-klase завершает сессию примерно через час. С автовходом kDiary сам входит снова на официальной странице. Логин и пароль хранятся только на этом компьютере, в зашифрованном виде.</span>
    ${l.paused ? html`<span class="lf-warn">Автовход остановлен: e-klase не принял сохранённый вход.</span>` : ''}
    <div class="lf-fields"><input class="field" id="setUser" type="text" placeholder="Логин e-klase" value="${l.username}" autocomplete="off" spellcheck="false"><input class="field" id="setPass" type="password" placeholder="Пароль" autocomplete="off"><button class="btn accent" data-login-save>Включить</button></div></div></div>`;
}

function pinCard() {
  return ctx.state.lock.on
    ? html`<div class="set-row"><div class="grow"><b>PIN-код включён</b><span>kDiary спросит его при запуске, после закрытия окна в трей, после сна и блокировки компьютера. В уведомлениях видно только, что пришло новое, без подробностей.</span></div><button class="btn ghost" data-pin-lock>${icon('lock', 'sm')}Заблокировать</button><button class="btn ghost" data-pin-off>Удалить PIN-код</button></div>`
    : html`<div class="set-row"><div class="grow"><b>Вход по PIN-коду</b><span>Чтобы на общем компьютере никто не открыл ваш дневник. Если забудете PIN, можно выйти из аккаунта и войти через e-klase заново.</span></div><button class="btn accent" data-pin-on>Настроить</button></div>`;
}

const NAV = [['account', 'Аккаунт', 'user'], ['login', 'Автовход', 'refresh'], ['pin', 'PIN-код', 'lock'], ['lang', 'Язык', 'globe'], ['size', 'Размер текста', 'text'], ['theme', 'Расцветка', 'palette'], ['winter', 'Зима', 'snow'], ['pet', 'Питомец', 'paw'], ['notify', 'Уведомления', 'bell'], ['motion', 'Анимации', 'motion'], ['sound', 'Звук', 'sound'], ['system', 'Программа', 'download'], ['data', 'Данные', 'refresh'], ['privacy', 'Конфиденциальность', 'shield'], ['about', 'О программе', 'info']];

function draw() {
  if (!el) return;
  const s0 = ctx.state, s = s0.settings, snap = ctx.state.snapshot || {}, user = snap.user || {};
  const demo = !!snap.demo;
  const scroll = el.scrollTop;
  drawnFor = accountKey();
  let i = 0;
  mount(el, html`
    <div class="banners">${ctx.banners()}</div>
    <div class="page-head"><div><h1>Настройки</h1><div class="sub">Внешний вид, данные и аккаунт</div></div></div>
    <div class="settings">
      <nav class="set-nav">
        ${NAV.filter(n => !(demo && ['login', 'pin'].includes(n[0]))).map(([id, label, ic]) => html`<a class="set-link" data-jump="${id}">${icon(ic, 'sm')}${tr(label)}</a>`)}
      </nav>
      <div class="set-main">
        <section class="set-group" id="g-account">
          <h3 class="eyebrow">Аккаунт</h3>
          <div class="card set-account rise" style="--i:${i++}">
            <div class="avatar lg">${(firstName(user) || 'k').charAt(0).toUpperCase()}</div>
            <div class="grow"><b>${user.name || '—'}</b><span class="faint">${[user.className, user.school].filter(Boolean).join(' · ')}</span>
              <div class="set-badges">${demo ? '' : html`<span class="chip green"><span class="dot"></span>вход через e-klase</span>`}${user.studyYear ? html`<span class="chip">${user.studyYear}</span>` : ''}</div></div>
            <button class="btn ghost" data-logout>${icon('logout', 'sm')}Выйти</button>
          </div>
        </section>

        ${demo ? '' : html`<section class="set-group" id="g-login">
          <h3 class="eyebrow">Автовход</h3>
          <div class="card set-card rise" style="--i:${i++}" id="loginCard">${loginCard()}</div>
        </section>
        <section class="set-group" id="g-pin">
          <h3 class="eyebrow">PIN-код</h3>
          <div class="card set-card rise" style="--i:${i++}">${pinCard()}</div>
        </section>`}

        <section class="set-group" id="g-lang">
          <h3 class="eyebrow">Язык</h3>
          <div class="card set-card rise" style="--i:${i++}">
            <div class="set-row"><div class="grow"><b>Язык программы</b><span>Уроки, задания, оценки и письма остаются такими, как в e-klase.</span></div>${seg('lang', LANGS, lang)}</div>
          </div>
        </section>

        <section class="set-group" id="g-size">
          <h3 class="eyebrow">Размер текста</h3>
          <div class="card set-card rise" style="--i:${i++}">
            <div class="set-row"><div class="grow"><b>Размер текста</b><span>Вместе с буквами меняются кнопки и карточки.</span></div>${seg('textSize', SIZES, s.textSize)}</div>
          </div>
        </section>

        <section class="set-group" id="g-theme">
          <h3 class="eyebrow">Расцветка</h3>
          <div class="card themes rise" role="radiogroup" aria-label="Расцветка" style="--i:${i++}">${THEMES.map(([id, name, bg, card, accent, text]) => html`
            <button class="theme ${s.theme === id ? 'on' : ''}" role="radio" aria-checked="${String(s.theme === id)}" data-theme-id="${id}">
              <span class="th-prev" style="background:${bg}"><i class="th-side" style="background:${card}"></i><i class="th-line" style="background:${text}"></i><i class="th-card" style="background:${card}"></i><i class="th-dot" style="background:${accent}"></i></span>
              <span class="th-name">${tr(name)}</span>
            </button>`)}</div>
          <div class="card set-card set-sky rise" style="--i:${i++}"><div class="set-row"><div class="grow"><b>Живой фон</b><span>Небо за карточками: рассвет утром, закат вечером, звёзды ночью. Оттенки подстраиваются под расцветку. Картинка неподвижна и не нагружает компьютер.</span></div><button class="switch" role="switch" aria-checked="${String(s.sky)}" aria-label="Живой фон" data-key="sky"></button></div></div>
        </section>

        ${GROUPS.map(([id, title, items]) => html`
        <section class="set-group" id="g-${id}">
          <h3 class="eyebrow">${tr(title)}</h3>
          <div class="card set-card rise" style="--i:${i++}">${items.map(([k, name, desc, deps, options]) => {
            const off = deps.some(d => !s[d]);
            return html`
            <div class="set-row ${off ? 'off' : ''}" data-dep="${deps.join(' ')}">
              <div class="grow"><b>${tr(name)}</b><span>${tr(desc)}</span></div>
              ${k === 'sound' ? html`<button class="btn quiet sm" data-preview title="Прослушать">${icon('play', 'sm')}Прослушать</button>` : ''}
              ${k === 'notify' ? html`<button class="btn quiet sm" data-notify-test>${icon('bell', 'sm')}Проверить</button>` : ''}
              ${options ? seg(k, options, s[k]) : html`<button class="switch" role="switch" aria-checked="${String(!!s[k])}" aria-label="${tr(name)}" data-key="${k}" ${off ? 'disabled' : ''}></button>`}
            </div>`; })}</div>
        </section>`)}

        <section class="set-group" id="g-system">
          <h3 class="eyebrow">Программа</h3>
          <div class="card set-card rise" style="--i:${i++}">
            ${ctx.state.autostart.available ? html`<div class="set-row"><div class="grow"><b>Запускать вместе с Windows</b><span>kDiary тихо откроется в трее и будет присылать уведомления. Если работа в трее выключена, откроется окно.</span></div><button class="switch" role="switch" aria-checked="${String(ctx.state.autostart.on)}" aria-label="Запускать вместе с Windows" data-autostart></button></div>` : ''}
            <div class="set-row"><div class="grow"><b>Проверять обновления</b><span>Раз в несколько часов kDiary узнаёт на GitHub номер последней версии. Ваши данные при этом не отправляются.</span></div><button class="switch" role="switch" aria-checked="${String(s.updates)}" aria-label="Проверять обновления" data-key="updates"></button></div>
            <div class="set-row"><div class="grow"><b>Безымянная статистика</b><span>Помогает понять, сколько людей пользуется kDiary. Отправляются только версия программы, система, язык и открыто ли окно. Имя, школа и данные дневника не отправляются.</span></div><button class="switch" role="switch" aria-checked="${String(s.stats)}" aria-label="Безымянная статистика" data-key="stats"></button></div>
          </div>
        </section>

        <section class="set-group" id="g-data">
          <h3 class="eyebrow">Данные</h3>
          <div class="card set-card rise" style="--i:${i++}">
            <div class="set-row"><div class="grow"><b>Автообновление</b><span>Как часто kDiary проверяет e-klase, пока приложение открыто. Также обновляется при возврате в окно и после сна.</span></div>
              ${seg('refresh', [['0', tr('Выкл')], ['10', tr('10 мин')], ['15', tr('15 мин')], ['30', tr('30 мин')], ['60', tr('1 час')]], String(s.refreshMinutes))}</div>
            <div class="set-row"><div class="grow"><b>Последнее обновление</b><span id="setFetched">${fetchedText()}</span></div>
              <button class="btn ghost" data-full>${icon('refresh', 'sm')}Обновить всё</button></div>
            <div class="set-row"><div class="grow"><b>Сообщить о проблеме</b><span>Напишите, что случилось. К сообщению добавится короткий отчёт без личных данных, вы увидите его целиком.</span><span class="set-warn" data-report-down ${s0.serverDown ? '' : 'hidden'}>Сервер kDiary временно недоступен. Попробуйте позже.</span></div>
              <button class="btn ghost" data-report ${s0.serverDown ? 'disabled' : ''}>${icon('flag', 'sm')}Сообщить</button></div>
            ${demo ? '' : html`<div class="set-row"><div class="grow"><b>Диагностический отчёт</b><span>Сохраняет данные, полученные из e-klase, в локальный файл, чтобы разобраться с ошибкой. Файл никуда не отправляется. Токены входа в него не попадают.</span></div>
              <button class="btn ghost" data-diag>${icon('download', 'sm')}Сохранить</button></div>`}
          </div>
        </section>

        <section class="set-group" id="g-privacy">
          <h3 class="eyebrow">Конфиденциальность</h3>
          <div class="card set-card set-info rise" style="--i:${i++}">
            <div class="info-row">${icon('lock')}<div><b>Пароль под вашим контролем</b><span>Вход выполняется на официальной странице auth.e-klase.lv в изолированном окне, и kDiary пароль не видит. Он сохраняется, только если вы сами включите автовход: в зашифрованном виде, на этом компьютере. «Выйти» удаляет его.</span></div></div>
            <div class="info-row">${icon('shield')}<div><b>Сессия зашифрована</b><span>${ctx.state.encryption ? tr('Чтобы не входить при каждом запуске, состояние входа официального сайта хранится на этом компьютере в зашифрованном виде ({0}). Выход удаляет его.', ctx.state.platform === 'darwin' ? tr('Связка ключей macOS') : tr('защита данных Windows')) : tr('Шифрование системы недоступно, поэтому вход не сохраняется между запусками.')}</span></div></div>
            <div class="info-row">${icon('eye')}<div><b>Данные остаются у вас</b><span>Дневник, оценки и письма загружаются напрямую с e-klase.lv и хранятся только в профиле этого компьютера. Другим серверам они не передаются.</span></div></div>
            <div class="info-row">${icon('flag')}<div><b>Сообщения о проблемах</b><span>Уходят только по вашей кнопке и только тем текстом, который вы видите перед отправкой.</span></div></div>
          </div>
        </section>

        <section class="set-group" id="g-about">
          <h3 class="eyebrow">О программе</h3>
          <div class="card set-card set-about rise" style="--i:${i++}">
            <div class="about-brand"><canvas data-dots="kDiary" data-h="30" data-color="--accent-2"></canvas><span class="grow"></span><button class="btn quiet sm" data-news-open>Что нового</button></div>
            <p class="about-by">Программу сделал <a data-author>ivnks (Max)</a></p>
            <dl class="about-vers selectable">${Object.entries(ctx.state.versions).map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>
            <p class="faint">Неофициальный клиент дневника e-klase. Не связан с SIA «Izglītības sistēmas». Данные принадлежат e-klase и вашей школе.</p>
            <div class="kbd-list faint"><span><span class="kbd">Ctrl</span> <span class="kbd">1–5</span> разделы</span><span><span class="kbd">Ctrl</span> <span class="kbd">R</span> обновить</span><span><span class="kbd">←</span> <span class="kbd">→</span> дни в дневнике</span><span><span class="kbd">Ctrl</span> <span class="kbd">\\</span> боковая панель</span></div>
          </div>
        </section>
      </div>
    </div>`);
  hydrate(el);
  placeSegThumbs(el);
  el.scrollTop = scroll;

  on(el, 'click', '.switch[data-key]', async (_e, b) => {
    const k = b.dataset.key, v = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', String(v));
    // зависимые пункты включаются и выключаются на месте
    refreshDeps();
    await ctx.updateSettings({ [k]: v });
  });
  refreshDeps();
  on(el, 'click', '[data-theme-id]', async (_e, b) => {
    for (const x of $$('[data-theme-id]', el)) { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', String(x === b)); }
    await ctx.updateSettings({ theme: b.dataset.themeId });
  });
  on(el, 'click', '.seg[data-seg=lang] button', (_e, b) => ctx.updateSettings({ lang: b.dataset.v }));
  on(el, 'click', '.seg[data-seg=snowAmount] button', async (_e, b) => { pickSeg(b); await ctx.updateSettings({ snowAmount: b.dataset.v }); });
  on(el, 'click', '.seg[data-seg=textSize] button', async (_e, b) => { pickSeg(b); await ctx.updateSettings({ textSize: b.dataset.v }); requestAnimationFrame(() => el && placeSegThumbs(el)); });
  on(el, 'click', '[data-author]', () => window.kd.openExternal('https://github.com/ivnks'));
  on(el, 'click', '[data-news-open]', () => showWhatsNew());
  on(el, 'click', '[data-autostart]', async (_e, b) => {
    const v = await window.kd.setAutostart(b.getAttribute('aria-checked') !== 'true');
    b.setAttribute('aria-checked', String(v)); ctx.setState({ autostart: { available: true, on: v } });
  });
  on(el, 'click', '.seg[data-seg=refresh] button', async (_e, b) => {
    pickSeg(b);
    await ctx.updateSettings({ refreshMinutes: Number(b.dataset.v) });
    toast(Number(b.dataset.v) ? tr('Автообновление каждые {0} мин', b.dataset.v) : tr('Автообновление выключено'), 'ok', 1800);
  });
  const saveLogin = async () => {
    const r = await window.kd.saveLogin($('#setUser', el).value, $('#setPass', el).value);
    if (!r.ok) { toast(r.error, 'err'); return; }
    ctx.setState({ login: r.login }); mount($('#loginCard', el), loginCard());
    toast('Автовход включён', 'ok');
  };
  on(el, 'click', '[data-login-save]', saveLogin);
  on(el, 'keydown', '#setPass', e => { if (e.key === 'Enter') saveLogin(); });
  on(el, 'click', '[data-login-forget]', async () => {
    const r = await window.kd.forgetLogin();
    ctx.setState({ login: r.login }); mount($('#loginCard', el), loginCard());
    toast('Пароль удалён с этого компьютера', 'ok');
  });
  const pinChanged = lock => {
    ctx.setState({ lock });
    const top = el.scrollTop;
    ctx.redrawAll();        // кнопка блокировки в боковой панели
    $('#view').scrollTo({ top, behavior: 'instant' });
  };
  on(el, 'click', '[data-pin-on]', () => openPinSetup(pinChanged));
  on(el, 'click', '[data-pin-off]', () => openPinRemove(pinChanged));
  on(el, 'click', '[data-pin-lock]', () => window.kd.lockNow());
  on(el, 'click', '[data-report]', openReport);
  on(el, 'click', '[data-full]', () => ctx.refresh({ full: true }));
  on(el, 'click', '[data-logout]', () => ctx.logout());
  on(el, 'click', '[data-diag]', async () => { const r = await window.kd.exportDiagnostics(); if (r.ok) toast(tr('Отчёт сохранён'), 'ok'); });
  on(el, 'click', '[data-notify-test]', async () => {
    const r = await window.kd.testNotification();
    if (!r.ok) toast(tr('Система не поддерживает уведомления'), 'err');
  });
  on(el, 'click', '[data-preview]', () => { if (audio) stopPreview(); else playPreview(ctx.state.settings.startupSound); });
  on(el, 'click', '.seg[data-seg=startupSound] button', async (_e, b) => { pickSeg(b); playPreview(b.dataset.v); await ctx.updateSettings({ startupSound: b.dataset.v }); });
  on(el, 'click', '[data-jump]', (_e, a) => { const g = $('#g-' + a.dataset.jump, el); if (g) el.scrollTo({ top: g.offsetTop - 12, behavior: 'smooth' }); });
}

function stopPreview() { if (audio) { audio.pause(); audio = null; } }
function playPreview(name) {
  stopPreview();
  const a = audio = new Audio(`assets/startup-${name}.wav`);
  a.play().catch(() => {}); a.onended = () => { if (audio === a) audio = null; };
}

// Пункт доступен, только если включены все переключатели, от которых он зависит
function refreshDeps() {
  const isOn = k => $(`.switch[data-key="${k}"]`, el).getAttribute('aria-checked') === 'true';
  for (const row of $$('.set-row[data-dep]', el)) {
    const off = row.dataset.dep.split(' ').filter(Boolean).some(k => !isOn(k));
    row.classList.toggle('off', off);
    for (const b of $$('.switch, .seg button', row)) b.disabled = off;
  }
}
