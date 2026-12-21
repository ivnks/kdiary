// Дневник: неделя, дни, уроки с темами, ДЗ, оценками и изменениями
import { html, raw, mount, $, on } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { empty, hydrate, grade, seg, placeSegThumbs, skeletonRows, toast, toggleRow } from '../lib/ui.js';
import { dm, withYear, lang } from '../lib/i18n.js';
import { todayKey, parseKey, dayKey, addDays, mondayOf, tr, WEEKDAYS, WEEKDAYS_SHORT, cap, relDay, daysBetween, fmtSize } from '../lib/format.js';
import { hasLessons, nextSchoolDay, lessonTime, dayProgress, schoolLessons, weekKeys, bagDay } from './common.js';
import { changeText } from './home.js';
import { shareSchedule } from '../lib/share.js';
import { subjectIcon, subjectStyle } from '../lib/subjects.js';

let el = null, ctx = null;
let selected = null;        // выбранный день
let mode = 'day';           // 'day' | 'week' | 'bag'
let loadingWeek = null;
const expanded = new Set();

export function render(root, c) {
  el = root; ctx = c;
  if (!selected) {
    const days = (c.state.snapshot && c.state.snapshot.days) || {};
    const t = todayKey();
    selected = hasLessons(days[t]) ? t : (nextSchoolDay(days, t) || t);
  }
  draw();
  ensureWeek();
}
export function destroy() { el = null; }
export function update(c, why) { ctx = c; if (why === 'data' || why === 'status') draw(); }

export function key(e) {
  if (mode === 'bag' || e.target.closest('input,textarea')) return;
  const step = mode === 'week' || e.shiftKey ? 7 : 1;
  if (e.key === 'ArrowLeft') { e.preventDefault(); select(dayKey(addDays(parseKey(selected), -step))); }
  if (e.key === 'ArrowRight') { e.preventDefault(); select(dayKey(addDays(parseKey(selected), step))); }
  if (e.key.toLowerCase() === 't' && !e.ctrlKey && !e.metaKey) select(todayKey());
}

function select(k) {
  const weekChanged = dayKey(mondayOf(parseKey(k))) !== dayKey(mondayOf(parseKey(selected))), changed = k !== selected;
  selected = k;
  draw();
  if (changed) toTop();
  if (weekChanged) ensureWeek();
}

// Новый день начинается с первого урока, а не с места, где остановились в прошлом
const toTop = () => { if (el) el.scrollTo({ top: 0, behavior: 'instant' }); };

// Подгрузка недели из e-klase, если её нет в данных или она устарела
async function ensureWeek() {
  const monday = dayKey(mondayOf(parseKey(selected)));
  const snap = ctx.state.snapshot;
  if (!snap || snap.demo) return;
  const have = weekKeys(monday).some(k => snap.days[k]);
  if (!have) { loadingWeek = monday; draw(); }
  const r = await window.kd.loadWeek(monday);
  if (loadingWeek === monday) loadingWeek = null;
  if (r && r.snapshot) ctx.setState({ snapshot: r.snapshot });
  if (r && !r.ok && !have) toast(r.code === 'OFFLINE' ? tr('Нет сети: эта неделя ещё не загружена') : (r.error || tr('Не удалось загрузить неделю')), 'err');
  if (el) draw();
}

function draw() {
  if (!el) return;
  const snap = ctx.state.snapshot || {};
  const days = snap.days || {};
  const monday = dayKey(mondayOf(parseKey(selected)));
  const keys = weekKeys(monday);
  const m0 = parseKey(keys[0]), m6 = parseKey(keys[6]);
  const range = m0.getMonth() === m6.getMonth() ? `${m0.getDate()}${lang === 'lv' ? '.' : ''}–${dm(m6)}` : `${dm(m0)} – ${dm(m6)}`;
  const isLoading = loadingWeek === monday || !snap.fetchedAt;
  const scrollY = el.scrollTop;

  mount(el, html`
    <div class="banners">${ctx.banners()}</div>
    <div class="page-head">
      <div><h1>Дневник</h1><div class="sub">${withYear(range, m6.getFullYear())}${monday === dayKey(mondayOf(new Date())) ? tr(' · текущая неделя') : ''}</div></div>
      <div class="grow"></div>
      ${mode !== 'bag' && !isLoading && keys.some(k => hasLessons(days[k])) ? html`<button class="btn ghost sm" data-share title="Расписание картинкой">${icon('external', 'sm')}Поделиться</button>` : ''}
      ${seg('mode', [['day', tr('День')], ['week', tr('Неделя')], ['bag', tr('Рюкзак')]], mode)}
    </div>
    ${mode === 'bag' ? bagView(snap) : html`<div class="weekbar card">
      <button class="btn icon quiet" data-nav="-7" title="Предыдущая неделя (Shift+←)">${icon('left')}</button>
      <div class="week-days">${keys.map(k => dayPill(k, days[k]))}</div>
      <button class="btn icon quiet" data-nav="7" title="Следующая неделя (Shift+→)">${icon('right')}</button>
      <div class="wb-sep"></div>
      <button class="btn ghost sm" data-today ${selected === todayKey() ? 'disabled' : ''}>Сегодня</button>
    </div>
    <div id="diaryBody">${isLoading ? html`<div class="card" style="padding:20px">${skeletonRows(6, 64)}</div>` : mode === 'day' ? dayView(days[selected], snap) : weekView(keys, days, snap)}</div>`}`);

  hydrate(el);
  placeSegThumbs(el);
  el.scrollTop = scrollY;

  on(el, 'click', '[data-day]', (_e, b) => { select(b.dataset.day); if (mode === 'week' && b.classList.contains('wk-col-head')) { mode = 'day'; draw(); toTop(); } });
  on(el, 'click', '[data-share]', () => shareSchedule({ keys: weekShown(keys, days), days, bells: snap.bells, range: withYear(range, m6.getFullYear()), className: snap.user && snap.user.className }));
  on(el, 'click', '[data-nav]', (_e, b) => select(dayKey(addDays(parseKey(selected), Number(b.dataset.nav)))));
  on(el, 'click', '[data-today]', () => select(todayKey()));
  on(el, 'click', '.seg[data-seg=mode] button', (_e, b) => { mode = b.dataset.v; draw(); toTop(); });
  on(el, 'click', '[data-expand]', (_e, b) => { const id = b.dataset.expand; expanded.has(id) ? expanded.delete(id) : expanded.add(id); draw(); });
  on(el, 'click', '[data-hw]', (e, row) => {
    if (e.target.closest('a')) return;
    const done = toggleRow(row);
    if (done !== null) ctx.toggleHomework(row.dataset.hw, done);
  });
  on(el, 'click', '[data-subject]', (_e, b) => ctx.openSubject(b.dataset.subject, b.closest('.lesson')));
  on(el, 'click', '[data-bag]', (_e, row) => {
    const done = toggleRow(row), rows = [...el.querySelectorAll('[data-bag]')], n = rows.filter(r => r.classList.contains('done')).length;
    if (done === null) return;
    bagCount(n, rows.length);
    ctx.toggleHomework(row.dataset.bag, done, n === rows.length ? tr('Рюкзак собран!') : '');
  });
  on(el, 'click', '[data-official]', () => window.kd.openOfficial('diary'));
}

// ---------- Рюкзак ----------
// Отметки хранятся вместе с галочками заданий, ключ: дата и предмет
const bagId = (k, subject) => `bag:${k}:${subject}`.slice(0, 80);
const bagText = (n, total) => (n === total ? tr('Рюкзак собран!') : `${n} / ${total}`);
function bagCount(n, total) {
  const c = $('#bagCount', el);
  c.textContent = bagText(n, total);
  c.classList.toggle('green', n === total);
  $('.bag-bar i', el).style.width = (n / total) * 100 + '%';
}
function bagView(snap) {
  if (!snap.fetchedAt) return html`<div class="card" style="padding:20px">${skeletonRows(6, 52)}</div>`;
  const k = bagDay(snap);
  if (!k) return html`<div class="card">${empty({ picto: 'moon', title: 'Собирать нечего', text: 'Учебных дней впереди нет' })}</div>`;
  const done = ctx.state.homeworkDone || {}, items = new Map();
  for (const l of schoolLessons(snap.days[k])) {
    const it = items.get(l.subject) || { subject: l.subject, hw: [], test: false };
    it.hw.push(...l.homework.map(h => h.text)); it.test = it.test || l.isTest;
    items.set(l.subject, it);
  }
  const list = [...items.values()], n = list.filter(x => done[bagId(k, x.subject)]).length;
  return html`<section class="card bag rise">
    <div class="bag-head"><h2>${cap(WEEKDAYS[parseKey(k).getDay()])}, ${dm(parseKey(k))}</h2><span class="chip accent">${relDay(k)}</span><span class="grow"></span><span class="chip ${n === list.length ? 'green' : ''}" id="bagCount">${bagText(n, list.length)}</span></div>
    <div class="bag-bar"><i style="width:${(n / list.length) * 100}%"></i></div>
    ${list.map(x => { const id = bagId(k, x.subject), on = !!done[id]; return html`<div class="bag-item ${on ? 'done' : ''}" data-bag="${id}" role="checkbox" aria-checked="${String(on)}" tabindex="0">
      <span class="check"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>${subjectIcon(x.subject)}
      <div class="bag-main"><b class="truncate">${x.subject}</b>${x.hw.length ? html`<span class="truncate">${x.hw.join('; ')}</span>` : ''}</div>
      ${x.test ? html`<span class="chip amber">${icon('test', 'sm')}к/р</span>` : ''}</div>`; })}
  </section>`;
}

function dayPill(k, day) {
  const d = parseKey(k);
  const lessons = schoolLessons(day);
  const hw = lessons.some(l => l.homework.length), test = lessons.some(l => l.isTest), change = lessons.some(l => l.change) || (day && day.changes && day.changes.length);
  const weekend = d.getDay() === 0 || d.getDay() === 6;
  return html`<button class="day-pill ${k === selected ? 'on' : ''} ${k === todayKey() ? 'today' : ''} ${weekend ? 'weekend' : ''} ${day && !hasLessons(day) ? 'off' : ''}" data-day="${k}" title="${cap(WEEKDAYS[d.getDay()])}, ${dm(d)}">
    <span class="dp-wd">${WEEKDAYS_SHORT[d.getDay()]}</span>
    <span class="dp-n num">${d.getDate()}</span>
    <span class="dp-dots">${hw ? raw('<i class="d-hw"></i>') : ''}${test ? raw('<i class="d-test"></i>') : ''}${change ? raw('<i class="d-change"></i>') : ''}</span>
  </button>`;
}

// ---------- День ----------
function dayView(day, snap) {
  const d = parseKey(selected);
  const head = html`<div class="day-head"><h2>${cap(WEEKDAYS[d.getDay()])}, ${dm(d)}</h2><span class="chip ${selected === todayKey() ? 'accent' : ''}">${relDay(selected)}</span><span class="grow"></span>${!snap.demo ? html`<button class="btn quiet sm" data-official>${icon('external', 'sm')}Открыть в e-klase</button>` : ''}</div>`;
  if (!day) return html`${head}<div class="card">${empty({ picto: 'cloud', title: tr('Нет данных за этот день'), text: ctx.state.online ? tr('Неделя ещё не загружена из e-klase.') : tr('Нет подключения, а сохранённых данных за эту неделю нет.') })}</div>`;
  if (!day.lessons.length) return html`${head}<div class="card">${empty({ picto: 'moon', title: tr('Уроков нет'), text: d.getDay() === 0 || d.getDay() === 6 ? tr('Выходной день.') : tr('В дневнике на этот день нет уроков.') })}</div>${notes(day)}`;
  const p = selected === todayKey() ? dayProgress(day, snap.bells) : null;
  return html`${head}${notes(day)}
    ${day.changes && day.changes.length ? html`<div class="banner red" style="margin-bottom:12px">${icon('swap')}<div class="grow"><b>Расписание изменилось</b> после прошлого обновления: ${day.changes.map(c => `${c.number}. ${c.kind === 'room' ? tr('каб. {0} → {1}', c.from || '—', c.to || '—') : c.kind === 'subject' ? `${c.from} → ${c.to}` : c.kind === 'added' ? tr('добавлен {0}', c.subject) : tr('убран {0}', c.subject)}`).join('; ')}</div></div>` : ''}
    <div class="lessons">${day.lessons.map((l, i) => lessonCard(l, i, snap, p))}</div>`;
}

function notes(day) {
  const n = [...(day.notes || []), ...(day.behaviour || []).map(b => ({ teacher: b.teacher, text: b.text }))];
  if (!n.length) return '';
  return html`<div class="day-notes">${n.map(x => html`<div class="banner">${icon('info')}<div class="grow selectable">${x.text}${x.teacher ? html` <span class="faint">— ${x.teacher}</span>` : ''}</div></div>`)}</div>`;
}

function lessonCard(l, i, snap, p) {
  if (l.isBreak) return html`<div class="ls-break rise" style="--i:${i}">${icon('clock', 'sm')}<span>${l.subject.toLowerCase()}</span>${timeOf(snap, l)}</div>`;
  const t = lessonTime(snap.bells, l);
  const cur = p && p.current && p.current.lesson === l;
  const open = expanded.has(l.id);
  const done = ctx.state.homeworkDone || {};
  const longTopic = l.topic && l.topic.length > 180;
  return html`<article class="lesson card rise ${cur ? 'cur' : ''} ${l.change ? 'changed' : ''}" style="--i:${i}">
    <div class="ls-side"><div class="ls-num num">${l.number != null ? l.number : '·'}</div>${t ? html`<div class="ls-time mono">${t.start}<br><span>${t.end}</span></div>` : ''}</div>
    <div class="ls-main">
      <div class="ls-top">
        <button class="ls-open" data-subject="${l.subject}" title="Открыть страницу предмета">${subjectIcon(l.subject)}<h3 class="ls-subj">${l.subject}</h3>${icon('right', 'sm')}</button>
        ${cur ? html`<span class="chip red live"><span class="dot"></span>идёт сейчас</span>` : ''}
        ${l.isTest ? html`<span class="chip amber">${icon('test', 'sm')}проверочная работа</span>` : ''}
        ${l.change ? html`<span class="chip red">${icon('swap', 'sm')}${changeText(l.change)}</span>` : ''}
        <span class="grow"></span>
        ${l.evaluations.length ? html`<div class="ls-grades">${l.evaluations.map(e => grade(e))}</div>` : ''}
      </div>
      <div class="ls-meta">
        ${l.room ? html`<span>${icon('door', 'sm')}каб. ${l.room}</span>` : ''}
        ${l.teachers.length ? html`<span>${icon('user', 'sm')}${l.teachers.join(', ')}</span>` : ''}
      </div>
      ${l.topic ? html`<div class="ls-topic selectable ${longTopic && !open ? 'clamp' : ''}"><span class="eyebrow">Тема</span><p>${l.topic}</p></div>${longTopic ? html`<button class="btn quiet sm ls-more" data-expand="${l.id}">${open ? tr('Свернуть') : tr('Показать полностью')}</button>` : ''}` : ''}
      ${l.topicAttachments && l.topicAttachments.length ? attachments(l.topicAttachments) : ''}
      ${l.homework.map(h => html`<div class="ls-hw ${done[h.id] ? 'done' : ''}" data-hw="${h.id}" role="checkbox" aria-checked="${String(!!done[h.id])}" tabindex="0">
        <span class="check"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
        <div class="grow"><span class="eyebrow">Домашнее задание</span><p class="selectable">${h.text}</p>${h.attachments.length ? attachments(h.attachments) : ''}${h.author ? html`<span class="faint ls-author">${h.author}</span>` : ''}</div>
      </div>`)}
      ${l.links && l.links.length ? html`<div class="ls-links">${l.links.map(x => html`<span class="chip outline">${icon('external', 'sm')}${x.app ? x.app + ': ' : ''}${x.name}</span>`)}</div>` : ''}
    </div>
  </article>`;
}

function timeOf(snap, l) {
  const t = lessonTime(snap.bells, l);
  return t ? html`<span class="mono faint">${t.start}–${t.end}</span>` : '';
}

function attachments(list) {
  return html`<div class="att-list">${list.map(a => html`<span class="att" title="Файл доступен в e-klase">${icon('clip', 'sm')}<span class="truncate">${a.name}</span>${a.size ? html`<span class="faint">${fmtSize(a.size)}</span>` : ''}</span>`)}</div>`;
}

// ---------- Неделя ----------
const weekShown = (keys, days) => keys.filter((k, i) => i < 5 || hasLessons(days[k]));   // выходные только с уроками
function weekView(keys, days, snap) {
  const shown = weekShown(keys, days);
  return html`<div class="week-grid" style="--cols:${shown.length}">${shown.map((k, ci) => {
    const d = parseKey(k), day = days[k];
    return html`<section class="wk-col card rise ${k === todayKey() ? 'today' : ''}" style="--i:${ci}">
      <button class="wk-col-head" data-day="${k}"><span class="eyebrow">${WEEKDAYS_SHORT[d.getDay()]}</span><b class="num">${dm(d, true)}</b></button>
      <div class="wk-list">${!day ? html`<div class="faint wk-empty">нет данных</div>` : !day.lessons.length ? html`<div class="faint wk-empty">уроков нет</div>` : day.lessons.map(l => l.isBreak ? html`<div class="wk-break"></div>` : html`
        <button class="wk-item ${l.change ? 'changed' : ''}" style="--sc:var(--c${subjectStyle(l.subject).color})" data-day="${k}" title="${l.subject}${l.room ? tr(' · каб. ') + l.room : ''}">
          <span class="wk-n mono">${l.number != null ? l.number : '·'}</span>
          <span class="wk-s truncate">${l.subject}</span>
          <span class="wk-flags">${l.homework.length ? raw('<i class="d-hw"></i>') : ''}${l.isTest ? raw('<i class="d-test"></i>') : ''}${l.change ? raw('<i class="d-change"></i>') : ''}</span>
          ${l.evaluations.length ? grade(l.evaluations[0], 'sm') : l.room ? html`<span class="wk-r mono">${l.room}</span>` : ''}
        </button>`)}</div>
    </section>`;
  })}</div>
  <div class="legend faint"><span><i class="d-hw"></i>задание</span><span><i class="d-test"></i>проверочная</span><span><i class="d-change"></i>изменение</span></div>`;
}
