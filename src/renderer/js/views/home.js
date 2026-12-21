// Главная: «Сегодня» — приветствие, часы, уроки, ДЗ, контрольные, оценки, новости
import { html, raw, mount, $, on } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { DotMatrix } from '../lib/dotmatrix.js';
import { empty, hydrate, grade, seg, pickSeg, placeSegThumbs, skeletonRows, toggleRow } from '../lib/ui.js';
import { sanitize } from '../lib/sanitize.js';
import { subjectIcon } from '../lib/subjects.js';
import { parseCards, openHomeCards } from './homecards.js';
import { todayKey, parseKey, tr, WEEKDAYS, WEEKDAYS_SHORT, MONTHS_SHORT, cap, relDay, daysBetween, greeting, firstName, fmtAgo, average, fmtAvg, plural, pad, dayKey, addDays } from '../lib/format.js';
import { dm, withYear, low } from '../lib/i18n.js';
import { hasLessons, nextSchoolDay, lessonTime, dayProgress, homeworkFor, schoolLessons } from './common.js';

let el = null, ctx = null, clock = null, secs = null, timer = null, tab = null, lastDay = null, ro = null;
const openNews = new Set();   // раскрытые новости остаются открытыми после обновления данных
const newsKey = n => (n.date || '') + n.title;

export function render(root, c) {
  el = root; ctx = c;
  lastDay = todayKey();
  draw();
  timer = setInterval(tickClock, 1000);
  tickClock(true);
}

export function destroy() {
  clearInterval(timer);
  if (clock) clock.destroy(); if (secs) secs.destroy();
  if (ro) ro.disconnect();
  clock = secs = ro = null; el = null;
}

export function update(c, why) {
  ctx = c;
  if (why === 'tick') {
    if (todayKey() !== lastDay) { lastDay = todayKey(); tab = null; draw(); return; }   // наступил новый день
    drawNow();
    return;
  }
  if (why === 'data') draw();
  if (why === 'status' && el) { mount($('.banners', el), ctx.banners()); drawNow(); }
}

function data() {
  const snap = ctx.state.snapshot || {};
  const days = snap.days || {};
  const today = todayKey();
  const todayHas = hasLessons(days[today]);
  const next = nextSchoolDay(days, today);
  return { snap, days, today, todayHas, next };
}

function dayLabel(k) {
  const n = daysBetween(todayKey(), k);
  if (n === 0) return tr('Сегодня');
  if (n === 1) return tr('Завтра');
  const d = parseKey(k);
  return `${WEEKDAYS_SHORT[d.getDay()]}, ${dm(d, true)}`;
}

function draw() {
  if (!el) return;
  const { snap, days, today, todayHas, next } = data();
  const user = snap.user || {};
  const d = new Date();
  // Вкладка расписания: сегодня, если уроки есть и ещё не закончились; иначе ближайший учебный день
  const prog = dayProgress(days[today], snap.bells);
  if (!tab) tab = todayHas && !(prog && prog.after) ? today : (next || today);
  const tabs = [[today, tr('Сегодня')]];
  if (next) tabs.push([next, dayLabel(next)]);
  if (!tabs.some(t => t[0] === tab)) tab = tabs[0][0];

  const hwDay = next;   // ДЗ к ближайшему учебному дню после сегодняшнего
  const loading = !snap.fetchedAt;
  const shown = parseCards(ctx.state.settings.homeCards).filter(c => c.on).map(c => c.id);
  const cards = {
    sched: () => [html`<span class="eyebrow">Расписание</span><span class="grow"></span>${seg('day', tabs, tab)}`,
      html`<div class="card-body" id="sched">${loading ? skeletonRows(6, 46) : schedule(days[tab], snap.bells, tab)}</div>`],
    hw: () => [html`<span class="eyebrow">Домашнее задание${hwDay ? (daysBetween(today, hwDay) === 1 ? tr(' на завтра') : tr(' на {0}', low(dayLabel(hwDay)))) : ''}</span><span class="grow"></span><span class="chip" id="hwCount"></span>`,
      html`<div class="card-body" id="hw">${loading ? skeletonRows(3, 52) : homework(days[hwDay], hwDay)}</div>`],
    tests: () => [html`<span class="eyebrow">Контрольные</span><span class="grow"></span>${(snap.tests || []).length ? html`<span class="chip">${snap.tests.length}</span>` : ''}`,
      html`<div class="card-body">${loading ? skeletonRows(3, 48) : tests(snap.tests || [])}</div>`],
    grades: () => [html`<span class="eyebrow">Последние оценки</span><span class="grow"></span><button class="btn quiet sm" data-go="grades">Все ${icon('right', 'sm')}</button>`,
      html`<div class="card-body">${loading ? skeletonRows(2, 56) : recentGrades(snap.grades || [])}</div>`],
    news: () => [html`<span class="eyebrow">Новости школы</span>`,
      html`<div class="card-body news">${loading ? skeletonRows(2, 40) : news(snap.news || [])}</div>`],
  };

  mount(el, html`
    <div class="banners">${ctx.banners()}</div>
    <div class="bento" data-n="${shown.length}">
      <section class="card hero hoverable a-hero rise" style="--i:0">
        <div class="spot"></div>
        <div class="hero-main">
          <div class="eyebrow">${cap(WEEKDAYS[d.getDay()])} · ${withYear(dm(d), d.getFullYear())}</div>
          <h1 class="hero-title"><span class="hello">${greeting(d)},</span> <span class="name">${firstName(user) || tr('ученик')}</span></h1>
          <div class="hero-sub">${user.className ? html`<span class="chip outline">${icon('people', 'sm')}${user.className}</span>` : ''}${user.school ? html`<span class="school truncate">${user.school}</span>` : ''}</div>
          ${loading ? '' : heroStats(days, today, hwDay, snap.tests || [])}
          <div class="now" id="now"></div>
        </div>
        <div class="hero-clock">
          <div class="clock-wrap"><canvas id="clock"></canvas><canvas id="secs"></canvas></div>
          <div class="clock-meta"><button class="btn icon sm quiet" data-cards title="Настроить главную">${icon('settings', 'sm')}</button><span class="chip">${icon('calendar', 'sm')}<span id="weekNo"></span></span>${snap.fetchedAt ? html`<span class="faint">обновлено <span id="ago">${fmtAgo(snap.fetchedAt)}</span></span>` : ''}</div>
        </div>
      </section>

      ${shown.map((id, i) => { const [head, body] = cards[id](); return html`<section class="card hoverable s${i + 1} rise" style="--i:${i + 1}"><div class="spot"></div><div class="card-head">${head}</div>${body}</section>`; })}
    </div>`);

  hydrate(el);
  placeSegThumbs(el);
  setupClock();
  drawNow();
  updateHwCount();

  on(el, 'click', '.seg[data-seg=day] button', (_e, b) => {
    if (tab === b.dataset.v) return;
    tab = b.dataset.v;
    pickSeg(b);
    const box = $('#sched', el), s = data();   // меняется только список уроков
    mount(box, schedule(s.days[tab], s.snap.bells, tab)); hydrate(box);
    box.classList.remove('swap'); void box.offsetWidth; box.classList.add('swap');
  });
  on(el, 'click', '[data-hw]', (_e, row) => {
    const done = toggleRow(row);
    if (done === null) return;
    ctx.toggleHomework(row.dataset.hw, done).then(updateHwCount);
    updateHwCount();
  });
  on(el, 'click', '[data-cards]', () => openHomeCards(ctx.state.settings, async homeCards => { await ctx.updateSettings({ homeCards }); draw(); }));
  on(el, 'click', '[data-subject]', (_e, r) => ctx.openSubject(r.dataset.subject, r));
  on(el, 'click', '[data-go]', (_e, b) => ctx.go(b.dataset.go));
  on(el, 'click', '[data-news]', (e, b) => { if (b.classList.contains('open') && e.target.closest('.news-body')) return; const k = b.dataset.news; b.classList.toggle('open'); if (!openNews.delete(k)) openNews.add(k); });
  on(el, 'click', '.rich a[data-href]', (e, a) => { e.stopPropagation(); window.kd.openExternal(a.dataset.href); });
}

function heroStats(days, today, hwDay, tests) {
  const lessons = schoolLessons(days[today]).length;
  const hw = homeworkFor(days[hwDay]).length;
  const soon = tests.filter(t => daysBetween(today, t.date) <= 7).length;
  const item = (n, label) => html`<div class="hs"><b class="num">${n}</b><span>${label}</span></div>`;
  return html`<div class="hero-stats">
    ${item(lessons, plural(lessons, 'урок сегодня', 'урока сегодня', 'уроков сегодня'))}
    ${item(hw, plural(hw, 'задание', 'задания', 'заданий') + (hwDay ? (daysBetween(today, hwDay) === 1 ? tr(' на завтра') : tr(' к {0}', low(dayLabel(hwDay)))) : ''))}
    ${item(soon, plural(soon, 'контрольная', 'контрольные', 'контрольных') + tr(' за 7 дней'))}
  </div>`;
}

// ---------- Часы ----------
function setupClock() {
  const c = $('#clock', el), s = $('#secs', el);
  if (!c) return;
  if (clock) clock.destroy(); if (secs) secs.destroy();
  const h = clockHeight();
  clock = new DotMatrix(c, { text: timeText(), height: h, color: '--text', gap: 1 });
  secs = new DotMatrix(s, { text: pad(new Date().getSeconds()), height: Math.round(h * 0.42), color: '--accent', gap: 1 });
  if (ro) ro.disconnect();
  ro = new ResizeObserver(() => { const nh = clockHeight(); if (Math.abs(nh - clock.o.height) > 2) { clock.setHeight(nh); secs.setHeight(Math.round(nh * 0.42)); } });
  ro.observe($('.hero', el));
  const wk = $('#weekNo', el); if (wk) wk.textContent = tr('{0} неделя', weekNumber(new Date()));
}
function clockHeight() {
  const hero = el && $('.hero', el);
  const w = hero ? hero.clientWidth : 800;
  return Math.max(56, Math.min(104, Math.round(w * 0.085)));
}
const timeText = () => { const d = new Date(); return pad(d.getHours()) + (d.getSeconds() % 2 ? ';' : ':') + pad(d.getMinutes()); };
function tickClock(first) {
  if (!clock) return;
  const wave = ctx.state.settings.fx && ctx.state.settings.clockfx;
  clock.setText(timeText(), { wave: wave && !first });
  secs.setText(pad(new Date().getSeconds()), { wave: wave && !first });
  if (new Date().getSeconds() === 0) drawNow();
}
function weekNumber(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  return Math.ceil(((t - new Date(Date.UTC(t.getUTCFullYear(), 0, 1))) / 86400000 + 1) / 7);
}

// ---------- Строка «сейчас» ----------
function drawNow() {
  const box = el && $('#now', el);
  if (!box) return;
  const { snap, days, today, todayHas, next } = data();
  const ago = $('#ago', el); if (ago && snap.fetchedAt) ago.textContent = fmtAgo(snap.fetchedAt);
  if (!snap.fetchedAt) { mount(box, html`<div class="skel" style="height:54px;width:min(420px,100%)"></div>`); return; }
  const day = days[today];
  const p = dayProgress(day, snap.bells);
  const ls = schoolLessons(day);
  let main, sub = '', bar = null;
  if (!todayHas) {
    main = html`Сегодня уроков нет`;
    sub = next ? html`Следующий учебный день — ${relDay(next)}, ${schoolLessons(days[next]).length} ${plural(schoolLessons(days[next]).length, 'урок', 'урока', 'уроков')}` : '';
  } else if (!p) {
    main = tr('Сегодня {0}', `${ls.length} ${plural(ls.length, 'урок', 'урока', 'уроков')}`);
    sub = html`Первый — ${ls[0].subject}${ls[0].room ? tr(', каб. ') + ls[0].room : ''}`;
  } else if (p.current) {
    const l = p.current.lesson, left = Math.max(1, Math.ceil(p.current.end - (new Date().getHours() * 60 + new Date().getMinutes())));
    main = html`<span class="live-dot"></span>Сейчас ${l.isBreak ? tr('перерыв') : html`<b>${l.subject}</b>`}${l.room ? html`<span class="faint"> · каб. ${l.room}</span>` : ''}`;
    sub = html`${tr('Осталось {0} мин', left)}${p.next ? html` · дальше ${p.next.lesson.subject}` : tr(' · последний урок')}`;
    bar = p.current.progress;
  } else if (p.before) {
    main = html`Первый урок через ${fmtIn(p.next.inMin)}`;
    sub = html`${p.next.lesson.subject}${p.next.lesson.room ? tr(', каб. ') + p.next.lesson.room : ''}`;
  } else if (p.after) {
    main = html`Уроки на сегодня закончились`;
    sub = next ? html`${cap(relDay(next))}: ${schoolLessons(days[next]).length} ${plural(schoolLessons(days[next]).length, 'урок', 'урока', 'уроков')}` : '';
  } else if (p.next) {
    main = html`Перемена · следующий урок через ${fmtIn(p.next.inMin)}`;
    sub = html`${p.next.lesson.subject}${p.next.lesson.room ? tr(', каб. ') + p.next.lesson.room : ''}`;
  }
  const segs = p && todayHas ? day.lessons.filter(l => lessonTime(snap.bells, l)).map(l => {
    const t = lessonTime(snap.bells, l); const [a, b] = [t.start, t.end].map(x => Number(x.slice(0, 2)) * 60 + Number(x.slice(3)));
    const m = new Date().getHours() * 60 + new Date().getMinutes();
    return html`<i class="${m >= b ? 'past' : m >= a ? 'cur' : ''} ${l.isBreak ? 'brk' : ''}" title="${l.number}. ${l.subject}"></i>`;
  }) : null;
  mount(box, html`<div class="now-main">${main}</div>${sub ? html`<div class="now-sub">${sub}</div>` : ''}${segs ? html`<div class="day-track">${segs}</div>` : ''}${bar != null ? html`<div class="now-bar"><i style="width:${Math.round(bar * 100)}%"></i></div>` : ''}`);
}
const fmtIn = m => (m >= 60 ? tr('{0} ч {1} мин', Math.floor(m / 60), m % 60) : tr('{0} мин', m));

// ---------- Расписание ----------
function schedule(day, bells, k) {
  if (!day || !day.lessons.length) return empty({ picto: 'moon', title: tr('{0} уроков нет', dayLabel(k)), text: day ? tr('В дневнике на этот день нет записей.') : tr('Данных на этот день пока нет.') });
  const p = k === todayKey() ? dayProgress(day, bells) : null;
  return html`<ol class="timeline">${day.lessons.map((l, i) => {
    if (l.isBreak) return html`<li class="tl-break rise" style="--i:${i}"><span>${l.subject.toLowerCase()}</span></li>`;
    const t = lessonTime(bells, l);
    const cur = p && p.current && p.current.lesson === l;
    return html`<li class="tl-item rise ${cur ? 'cur' : ''} ${l.change ? 'changed' : ''}" style="--i:${i}" data-subject="${l.subject}">
      <div class="tl-num mono">${l.number != null ? l.number : '·'}</div>${subjectIcon(l.subject)}
      <div class="tl-main">
        <div class="tl-subj truncate">${l.subject}${l.isTest ? html` <span class="chip amber">${icon('test', 'sm')}к/р</span>` : ''}</div>
        <div class="tl-meta">${t ? html`<span class="mono">${t.start}–${t.end}</span>` : ''}${l.teachers.length ? html`<span class="truncate">${l.teachers[0]}</span>` : ''}</div>
      </div>
      ${l.change ? html`<span class="chip red" title="${changeText(l.change)}">${icon('swap', 'sm')}изм.</span>` : ''}
      ${l.room ? html`<span class="tl-room mono">${l.room}</span>` : ''}
    </li>`;
  })}</ol>${day.changes && day.changes.length ? html`<div class="note-line">${icon('swap', 'sm')}Расписание на этот день изменилось после прошлого обновления</div>` : ''}`;
}

export function changeText(c) {
  if (!c) return '';
  if (c.type === 'week-only') return tr('Изменение расписания только на эту неделю');
  if (c.kind === 'room') return tr('Кабинет изменён: {0} → {1}', c.from || '—', c.to || '—');
  if (c.kind === 'subject') return tr('Урок заменён: {0} → {1}', c.from, c.to);
  if (c.kind === 'added') return tr('Урок добавлен');
  return tr('Расписание изменено');
}

// ---------- ДЗ ----------
function homework(day, k) {
  if (!k) return empty({ picto: 'moon', title: tr('Учебных дней впереди нет'), text: tr('Похоже, каникулы. Отдыхайте!') });
  const list = homeworkFor(day);
  if (!list.length) return empty({ picto: 'check', title: tr('Заданий нет'), text: tr('На {0} в дневнике нет домашних заданий.', low(dayLabel(k))) });
  const done = ctx.state.homeworkDone || {};
  return html`<div class="hw-list">${list.map((h, i) => html`
    <div class="hw-item rise ${done[h.id] ? 'done' : ''}" data-hw="${h.id}" style="--i:${i}" role="checkbox" aria-checked="${String(!!done[h.id])}" tabindex="0">
      <span class="check"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
      <div class="hw-body">
        <div class="hw-subj">${h.subject}</div>
        <div class="hw-text">${h.text}</div>
        ${h.attachments.length ? html`<div class="hw-att">${icon('clip', 'sm')}${h.attachments.map(a => a.name).join(', ')}</div>` : ''}
      </div>
    </div>`)}</div>`;
}
function updateHwCount() {
  const c = el && $('#hwCount', el);
  if (!c) return;
  const all = el.querySelectorAll('[data-hw]').length, done = el.querySelectorAll('[data-hw].done').length;
  c.textContent = all ? `${done} / ${all}` : '';
  c.hidden = !all;
  c.className = 'chip ' + (all && done === all ? 'green' : '');
}

// ---------- Контрольные ----------
function tests(list) {
  const upcoming = list.slice(0, 6);
  if (!upcoming.length) return empty({ picto: 'star', title: tr('Контрольных не запланировано'), text: tr('В дневнике и графике e-klase нет предстоящих проверочных работ.') });
  return html`<div class="test-list">${upcoming.map((t, i) => {
    const d = parseKey(t.date), n = daysBetween(todayKey(), t.date);
    return html`<div class="test-item rise" style="--i:${i}" data-subject="${t.subject}">
      <div class="date-tile ${n <= 2 ? 'soon' : ''}"><b class="num">${d.getDate()}</b><span>${MONTHS_SHORT[d.getMonth()]}</span></div>
      <div class="test-body"><div class="test-subj truncate">${t.subject}</div>${t.title ? html`<div class="test-title truncate" title="${t.title}">${t.title}</div>` : ''}</div>
      <span class="chip ${n <= 2 ? 'amber' : ''}">${relDay(t.date)}</span>
    </div>`;
  })}</div>`;
}

// ---------- Оценки ----------
function recentGrades(list) {
  const real = list.filter(g => !g.isNonAttendance);
  if (!real.length) return empty({ picto: 'star', title: tr('Оценок пока нет'), text: tr('Новые оценки появятся здесь сразу после обновления.') });
  const last30 = real.filter(g => daysBetween(g.date, todayKey()) <= 30);
  const avg = average(last30);
  return html`<div class="recent">
    <div class="recent-avg"><canvas data-dots="${fmtAvg(avg)}" data-h="34" data-color="--accent-2"></canvas><span class="faint">средний за 30 дней · ${last30.length} ${plural(last30.length, 'оценка', 'оценки', 'оценок')}</span></div>
    <div class="recent-list">${real.slice(0, 8).map((g, i) => html`<div class="recent-item rise" style="--i:${i}" title="${g.typeName}${g.topic ? ' · ' + g.topic.slice(0, 120) : ''}">${grade(g)}<div class="ri-body"><div class="truncate">${g.subject}</div><span class="faint">${relDay(g.date)}${g.isTest ? tr(' · п/р') : ''}</span></div></div>`)}</div>
  </div>`;
}

// ---------- Новости ----------
function news(list) {
  if (!list.length) return empty({ picto: 'inbox', title: tr('Новостей нет'), text: tr('Школа пока ничего не опубликовала.') });
  return html`<div class="news-list">${list.slice(0, 5).map((n, i) => html`
    <div class="news-item rise ${openNews.has(newsKey(n)) ? 'open' : ''}" style="--i:${i}" data-news="${newsKey(n)}">
      <div class="news-head">${n.important ? html`<span class="chip red">важно</span>` : ''}<span class="news-title">${n.title}</span><span class="grow"></span><span class="faint mono">${n.date ? fmtShort(n.date) : ''}</span></div>
      <div class="news-body rich selectable">${raw(sanitize(n.html))}</div>
    </div>`)}</div>`;
}
const fmtShort = iso => { const d = new Date(iso); return isNaN(d) ? '' : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}`; };
