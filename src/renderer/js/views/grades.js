// Оценки: сводка, предметы, распределение, история, посещаемость
import { html, raw, mount, $, on } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { empty, hydrate, grade, seg, placeSegThumbs, skeletonRows } from '../lib/ui.js';
import { todayKey, parseKey, dayKey, addDays, tr, fmtDate, average, fmtAvg, plural, gradeClass, daysBetween } from '../lib/format.js';
import { dm } from '../lib/i18n.js';
import { subjectIcon } from '../lib/subjects.js';
import { openRecap } from './recap.js';
import { trendCard, mountTrend, destroyTrend } from './trend.js';

let el = null, ctx = null;
let period = 'year';
let subject = null;           // null = все предметы
let showAbsences = false;

export function render(root, c) { el = root; ctx = c; draw(); }
export function destroy() { destroyTrend(); el = null; }
export function update(c, why) { ctx = c; if (why === 'data' || why === 'progress' || why === 'status') draw(); }

function periodRange(snap) {
  const t = todayKey();
  const ps = snap.periods || [];
  const sem = ps.filter(p => p.type === 'semester');
  const curSem = sem.find(p => p.from <= t && t <= p.to);
  const year = ps.find(p => p.type === 'year');
  if (period === 'month') return { from: dayKey(addDays(new Date(), -30)), to: t, label: tr('последние 30 дней') };
  if (period === 'semester' && curSem) return { from: curSem.from, to: curSem.to, label: curSem.name };
  if (year) return { from: year.from, to: year.to, label: tr('учебный год') };
  const cov = snap.gradesCoverage || {};
  return { from: cov.yearFrom || cov.from || '0000', to: '9999', label: tr('учебный год') };
}

function draw() {
  if (!el) return;
  const snap = ctx.state.snapshot || {};
  const all = snap.grades || [];
  const range = periodRange(snap);
  const inRange = all.filter(g => g.date >= range.from && g.date <= range.to);
  const real = inRange.filter(g => !g.isNonAttendance);
  const subjects = groupBySubject(inRange);
  if (subject && !subjects.some(s => s.name === subject)) subject = null;
  const prog = ctx.state.gradesProgress;
  const scroll = el.scrollTop;

  mount(el, html`
    <div class="banners">${ctx.banners()}</div>
    <div class="page-head">
      <div><h1>Оценки</h1><div class="sub">${snap.user && snap.user.studyYear ? snap.user.studyYear + ' · ' : ''}${tr(range.label)}${prog ? html` · <span class="loading-note"><span class="spinner"></span>загружаем историю: ${prog.done} из ${prog.total} недель</span>` : ''}</div></div>
      <div class="grow"></div>
      ${snap.fetchedAt && all.length && !prog ? html`<button class="btn ghost sm" data-recap>${icon('spark', 'sm')}Итоги года</button>` : ''}
      ${seg('period', [['month', tr('30 дней')], ['semester', tr('Семестр')], ['year', tr('Год')]], period)}
    </div>
    ${!snap.fetchedAt ? html`<div class="card" style="padding:20px">${skeletonRows(5, 56)}</div>` : html`
    <div class="g-stats">
      ${stat(tr('Средний балл'), fmtAvg(average(real)), tr('{0} в баллах', `${real.filter(g => g.numeric != null).length} ${plural(real.filter(g => g.numeric != null).length, 'оценка', 'оценки', 'оценок')}`), '--accent-2', 0)}
      ${stat(tr('Всего оценок'), String(real.length), `${subjects.filter(s => s.real.length).length} ${plural(subjects.filter(s => s.real.length).length, 'предмет', 'предмета', 'предметов')}`, '--text', 1)}
      ${stat(tr('Проверочные'), String(real.filter(g => g.isTest).length), real.filter(g => g.isTest).length ? tr('средний {0}', fmtAvg(average(real.filter(g => g.isTest)))) : tr('не было'), '--amber', 2)}
      ${attendanceStat(snap.attendance, 3)}
    </div>
    ${!all.length ? html`<div class="card">${empty({ picto: 'star', title: tr('Оценок пока нет'), text: prog ? tr('История оценок ещё загружается из e-klase.') : tr('В дневнике за учебный год нет оценок.') })}</div>` : html`
    <div class="g-layout">
      <section class="card g-subjects rise" style="--i:2">
        <div class="card-head"><span class="eyebrow">Предметы</span><span class="grow"></span><span class="faint" style="font-size:var(--fs-11)">средний</span></div>
        <div class="g-subj-list">
          <button class="g-subj ${subject === null ? 'on' : ''}" data-subj=""><span class="gs-name">Все предметы</span><span class="gs-spark"></span><b class="gs-avg num">${fmtAvg(average(real))}</b></button>
          ${subjects.map(s => html`<button class="g-subj ${subject === s.name ? 'on' : ''}" data-subj="${s.name}">
            ${subjectIcon(s.name, 'sm')}<span class="gs-name truncate">${s.name}</span>
            <span class="gs-spark">${spark(s.real)}</span>
            <b class="gs-avg num ${gradeClass({ numeric: s.avg != null ? Math.round(s.avg) : null, value: '' })}">${fmtAvg(s.avg)}</b>
          </button>`)}
        </div>
      </section>
      <section class="g-detail">${detail(subject ? subjects.find(s => s.name === subject) : { name: null, all: inRange, real, avg: average(real) }, snap)}</section>
    </div>`}`}`);

  hydrate(el);
  mountTrend(el, snap, subject);
  placeSegThumbs(el);
  el.scrollTop = scroll;
  on(el, 'click', '.seg[data-seg=period] button', (_e, b) => { period = b.dataset.v; draw(); });
  on(el, 'click', '[data-subj]', (_e, b) => { subject = b.dataset.subj || null; draw(); });
  on(el, 'click', '[data-open]', (_e, b) => ctx.openSubject(b.dataset.open, b.closest('.g-head')));
  on(el, 'click', '[data-recap]', () => openRecap(ctx.state.snapshot));
  on(el, 'click', '[data-abs]', () => { showAbsences = !showAbsences; draw(); });
}

function stat(label, value, sub, color, i) {
  return html`<div class="card g-stat hoverable rise" style="--i:${i}"><div class="spot"></div><span class="eyebrow">${label}</span><canvas data-dots="${value}" data-h="40" data-color="${color}"></canvas><span class="faint">${sub}</span></div>`;
}

function attendanceStat(a, i) {
  if (!a || a.percent == null) return html`<div class="card g-stat rise" style="--i:${i}"><span class="eyebrow">Посещаемость</span><canvas data-dots="—" data-h="40"></canvas><span class="faint">нет данных</span></div>`;
  return html`<div class="card g-stat hoverable rise" style="--i:${i}"><div class="spot"></div><span class="eyebrow">Посещаемость</span><canvas data-dots="${a.percent}%" data-h="40" data-color="${a.percent >= 90 ? '--green' : '--amber'}"></canvas>
    <span class="faint">пропущено ${a.missed} из ${a.lessons}${a.unjustified ? html` · <span style="color:var(--red-2)">${a.unjustified} без причины</span>` : ''}</span></div>`;
}

function groupBySubject(list) {
  const m = new Map();
  for (const g of list) {
    if (!m.has(g.subject)) m.set(g.subject, { name: g.subject, all: [], real: [], teachers: g.teachers || [] });
    const s = m.get(g.subject);
    s.all.push(g);
    if (!g.isNonAttendance) s.real.push(g);
  }
  const out = [...m.values()];
  for (const s of out) s.avg = average(s.real);
  return out.filter(s => s.real.length || s.all.length).sort((a, b) => a.name.localeCompare(b.name, 'lv'));
}

// Мини-график: последние оценки в баллах
function spark(list) {
  const nums = list.filter(g => g.numeric != null).slice(0, 10).reverse();
  if (!nums.length) return '';
  return raw(nums.map(g => `<i class="${gradeClass(g)}" style="height:${Math.max(3, g.numeric * 2)}px" title="${g.value}"></i>`).join(''));
}

function detail(s, snap) {
  if (!s) return '';
  const list = (showAbsences ? s.all : s.real);
  const dist = Array.from({ length: 10 }, (_, i) => s.real.filter(g => g.numeric === i + 1).length);
  const maxD = Math.max(1, ...dist);
  const absences = s.all.length - s.real.length;
  const teachers = s.teachers && s.teachers.length ? s.teachers : (s.name && snap.journals ? ((snap.journals.find(j => j.name === s.name) || {}).teachers || []) : []);
  return html`
    <div class="card g-head rise" style="--i:3">
      <div class="gh-title">
        <span class="eyebrow">${s.name ? tr('Предмет') : tr('Обзор')}</span>
        <h2>${s.name || tr('Все предметы')}</h2>
        ${teachers.length ? html`<div class="faint gh-teach">${icon('user', 'sm')}${teachers.join(', ')}</div>` : ''}
        ${s.name ? html`<button class="btn ghost sm gh-open" data-open="${s.name}">${icon('book', 'sm')}Темы и задания</button>` : ''}
      </div>
      <div class="gh-avg"><canvas data-dots="${fmtAvg(s.avg)}" data-h="54" data-color="--accent-2"></canvas><span class="faint">средний балл</span></div>
      <div class="dist">${dist.map((n, i) => html`<div class="dist-col" title="${i + 1}: ${n}"><i class="${n ? gradeClass({ numeric: i + 1 }) : 'zero'}" style="height:${Math.round((n / maxD) * 100)}%"></i><span class="mono">${i + 1}</span></div>`)}</div>
    </div>
    ${trendCard(snap, s.name)}
    <div class="card g-history rise" style="--i:5">
      <div class="card-head"><span class="eyebrow">История</span><span class="grow"></span>${absences ? html`<button class="btn quiet sm" data-abs>${showAbsences ? tr('Скрыть пропуски') : tr('Показать пропуски ({0})', absences)}</button>` : ''}</div>
      <div class="card-body">${list.length ? html`<div class="hist">${list.slice(0, 200).map((g, i) => html`
        <div class="hist-row rise" style="--i:${Math.min(i, 12)}">
          ${grade(g)}
          <div class="hist-main">
            <div class="hist-top">${!s.name ? html`<b class="truncate">${g.subject}</b>` : ''}<span class="faint">${g.typeName || (g.isNonAttendance ? tr('Пропуск') : tr('Оценка'))}</span>${g.isTest ? html`<span class="chip amber">п/р</span>` : ''}</div>
            ${g.topic ? html`<div class="hist-topic truncate" title="${g.topic}">${g.topic}</div>` : ''}
          </div>
          <span class="hist-date mono faint">${shortDate(g.date)}</span>
        </div>`)}</div>` : empty({ picto: 'star', title: tr('Оценок за этот период нет') })}</div>
    </div>`;
}

const shortDate = k => { const d = parseKey(k); return dm(d, true); };
