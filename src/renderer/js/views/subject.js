// Страница предмета: задания, контрольные, оценки и темы за учебный год. Берёт уже загруженный дневник.
import { html, mount, $, on } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { empty, hydrate, grade, toggleRow } from '../lib/ui.js';
import { subjectIcon } from '../lib/subjects.js';
import { dm } from '../lib/i18n.js';
import { tr, todayKey, parseKey, relDay, daysBetween, fmtAvg, plural, WEEKDAYS_SHORT, MONTHS_SHORT } from '../lib/format.js';
import { lessonTime, subjectData } from './common.js';
import { trendCard, mountTrend, destroyTrend } from './trend.js';

const FEW = 12;
let el = null, ctx = null, all = new Set();

export function render(root, c) { el = root; ctx = c; all = new Set(); draw(); }
export function destroy() { destroyTrend(); el = null; }
export function update(c, why) { ctx = c; if (el && why === 'data') draw(); else if (el && why === 'status') mount($('.banners', el), ctx.banners()); }
export function key(e) { if (e.key === 'Escape') { e.preventDefault(); ctx.closeSubject(); } }

const day = k => `${WEEKDAYS_SHORT[parseKey(k).getDay()]}, ${dm(parseKey(k), true)}`;
const card = (i, title, count, body, foot = '') => html`<section class="card rise" style="--i:${i}"><div class="card-head"><span class="eyebrow">${tr(title)}</span><span class="grow"></span>${count ? html`<span class="chip">${count}</span>` : ''}</div><div class="card-body">${body}${foot}</div></section>`;
const more = (id, list) => (list.length > FEW && !all.has(id) ? html`<button class="btn quiet sm s-more" data-more="${id}">${tr('Показать все ({0})', list.length)}</button>` : '');
const cut = (id, list) => (all.has(id) ? list : list.slice(0, FEW));

function draw() {
  const { snapshot: snap, subject: name, subjectBack, homeworkDone: done } = ctx.state, top = el.scrollTop;
  const d = subjectData(snap, name, todayKey()), n = d.next, t = n && lessonTime(snap.bells, n.lesson);
  const back = { home: 'Главная', diary: 'Дневник', grades: 'Оценки' }[subjectBack];
  const hw = [...d.homework.ahead, ...d.homework.past];

  mount(el, html`
    <div class="banners">${ctx.banners()}</div>
    <button class="btn quiet sm s-back" data-back>${icon('left', 'sm')}${tr(back)}</button>
    <section class="card s-head">
      ${subjectIcon(name, 'lg')}
      <div class="s-title"><span class="eyebrow">Предмет</span><h1>${name}</h1>
        <div class="s-meta">${d.teachers.length ? html`<span>${icon('user', 'sm')}${d.teachers.join(', ')}</span>` : ''}${n ? html`<span>${icon('calendar', 'sm')}${tr('Следующий урок: {0}', [relDay(n.date), t && t.start, n.lesson.room && tr('каб. {0}', n.lesson.room)].filter(Boolean).join(', '))}</span>` : ''}</div></div>
      ${d.avg != null ? html`<div class="gh-avg"><canvas data-dots="${fmtAvg(d.avg)}" data-h="48" data-color="--accent-2"></canvas><span class="faint">средний балл</span></div>` : ''}
    </section>
    <div class="s-grid"><div class="s-col">
      ${card(1, 'Домашние задания', hw.length, hw.length ? html`<div class="hw-list">${cut('hw', hw).map(h => html`
        <div class="hw-item ${done[h.id] ? 'done' : ''}" data-hw="${h.id}" role="checkbox" aria-checked="${String(!!done[h.id])}" tabindex="0">
          <span class="check"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
          <div class="hw-body"><div class="hw-subj ${h.date < todayKey() ? 'old' : ''}">${h.date < todayKey() ? day(h.date) : `${day(h.date)} · ${relDay(h.date)}`}</div><div class="hw-text">${h.text}</div>${h.attachments.length ? html`<div class="hw-att">${icon('clip', 'sm')}${h.attachments.map(a => a.name).join(', ')}</div>` : ''}</div>
        </div>`)}</div>` : empty({ picto: 'check', title: 'Заданий нет' }), more('hw', hw))}
      ${card(3, 'Темы уроков', d.topics.length, d.topics.length ? html`<ol class="s-topics">${cut('topics', d.topics).map(x => html`<li><span class="mono faint">${day(x.date)}</span><p class="selectable">${x.topic}</p></li>`)}</ol>` : empty({ picto: 'cloud', title: 'Тем пока нет', text: 'Учитель ещё ничего не записал в дневник.' }), more('topics', d.topics))}
    </div><div class="s-col">
      ${card(2, 'Контрольные', d.tests.ahead.length, d.tests.ahead.length || d.tests.past.length ? html`<div class="test-list">${[...d.tests.ahead, ...cut('tests', d.tests.past)].map(x => { const k = daysBetween(todayKey(), x.date), p = parseKey(x.date); return html`
        <div class="test-item ${k < 0 ? 'past' : ''}"><div class="date-tile ${k >= 0 && k <= 2 ? 'soon' : ''}"><b class="num">${p.getDate()}</b><span>${MONTHS_SHORT[p.getMonth()]}</span></div>
          <div class="test-body"><div class="s-test">${x.title || tr('Проверочная работа')}</div></div>${x.grades && x.grades.length ? x.grades.map(g => grade(g)) : html`<span class="chip ${k >= 0 && k <= 2 ? 'amber' : ''}">${relDay(x.date)}</span>`}</div>`; })}</div>` : empty({ picto: 'star', title: 'Контрольных нет' }), more('tests', d.tests.past))}
      ${card(4, 'Оценки', d.grades.length, d.grades.length ? html`<div class="s-grades">${cut('grades', d.grades).map(g => html`<div title="${[g.typeName, g.topic].filter(Boolean).join(' · ')}">${grade(g)}<span class="faint">${dm(parseKey(g.date), true)}</span></div>`)}</div>` : empty({ picto: 'star', title: 'Оценок пока нет' }), more('grades', d.grades))}
      ${trendCard(snap, name)}
    </div></div>`);
  hydrate(el);
  mountTrend(el, snap, name);
  el.scrollTo({ top, behavior: 'instant' });

  on(el, 'click', '[data-back]', () => ctx.closeSubject());
  on(el, 'click', '[data-more]', (_e, b) => { all.add(b.dataset.more); draw(); });
  on(el, 'click', '[data-hw]', (_e, row) => { const v = toggleRow(row); if (v !== null) ctx.toggleHomework(row.dataset.hw, v); });
}
