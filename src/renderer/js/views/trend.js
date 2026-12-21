// График среднего балла по месяцам учебного года.
// Акцентная линия: выбранный предмет (или все предметы), серая пунктирная: среднее по всем для сравнения.
import { html, mount, $ } from '../lib/dom.js';
import { tr, MONTHS_GEN, MONTHS_NOM, MONTHS_SHORT, average, fmtAvg, plural, todayKey } from '../lib/format.js';
import { dec, low } from '../lib/i18n.js';

const H = 210, PAD = { l: 30, r: 40, t: 16, b: 26 };
const fmt2 = n => dec(n.toFixed(2));
const monthIdx = p => Number(p.m.slice(5)) - 1;
const monthName = p => low(MONTHS_NOM[monthIdx(p)]);

export function trendData(snap, subject) {
  const nums = (snap.grades || []).filter(g => g.numeric != null && !g.isNonAttendance);
  const year = (snap.periods || []).find(p => p.type === 'year');
  const list = year ? nums.filter(g => g.date >= year.from && g.date <= year.to) : nums;
  const own = subject ? list.filter(g => g.subject === subject) : list;
  if (!own.length) return [];
  // все месяцы подряд, чтобы пропуски были видны на оси
  const months = [], end = todayKey().slice(0, 7);
  let k = own.reduce((m, g) => (g.date < m ? g.date : m), '9999').slice(0, 7);
  while (k <= end && months.length < 12) {
    months.push(k);
    const [y, m] = k.split('-').map(Number);
    k = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  }
  const of = (src, m) => src.filter(g => g.date.startsWith(m));
  return months.map(m => { const a = of(own, m); return { m, avg: average(a), n: a.length, all: subject ? average(of(list, m)) : null }; });
}

export function trendCard(snap, subject) {
  const d = trendData(snap, subject), filled = d.filter(p => p.avg != null);
  if (!filled.length) return '';
  const a = filled[filled.length - 2], b = filled[filled.length - 1], delta = a ? b.avg - a.avg : 0;
  const change = !a ? '' : Math.abs(delta) < 0.05 ? tr('без изменений с {0}', MONTHS_GEN[monthIdx(a)]) : tr('{0} против {1}', (delta > 0 ? '▲ +' : '▼ −') + fmt2(Math.abs(delta)), MONTHS_GEN[monthIdx(a)]);
  return html`<div class="card g-trend rise" style="--i:4">
    <div class="card-head"><span class="eyebrow">Средний балл по месяцам</span><span class="grow"></span>
      ${a ? html`<span class="chip">${change}</span>` : ''}</div>
    <div class="card-body">
      ${filled.length < 2 ? html`<p class="faint tr-note">Пока есть оценки только за один месяц: ${monthName(b)}, ${fmt2(b.avg)}. Линия появится, когда будет второй.</p>`
        : html`${subject ? html`<div class="tr-legend"><span><i></i>${subject}</span><span><i class="all"></i>Все предметы</span></div>` : ''}
      <div class="trend" data-trend></div>
      <table class="sr-only"><caption>Средний балл по месяцам</caption><tr><th>Месяц</th><th>Средний</th><th>Оценок</th></tr>${d.map(p => html`<tr><td>${monthName(p)}</td><td>${fmtAvg(p.avg)}</td><td>${p.n}</td></tr>`)}</table>`}
    </div></div>`;
}

let ro = null;
export function destroyTrend() { if (ro) ro.disconnect(); ro = null; }

export function mountTrend(root, snap, subject) {
  destroyTrend();
  const box = $('[data-trend]', root);
  if (!box) return;
  const d = trendData(snap, subject);
  let w0 = 0;
  const run = () => { const w = Math.round(box.clientWidth); if (w && w !== w0) { w0 = w; plot(box, d, w); } };
  ro = new ResizeObserver(run); ro.observe(box); run();
}

function plot(box, d, W) {
  const vals = d.flatMap(p => [p.avg, p.all]).filter(v => v != null);
  let lo = Math.max(1, Math.floor(Math.min(...vals) - 0.5)), hi = Math.min(10, Math.ceil(Math.max(...vals) + 0.5));
  while (hi - lo < 3) { if (hi < 10) hi++; else lo--; }
  const x = i => PAD.l + 14 + (i * (W - PAD.l - PAD.r - 28)) / Math.max(1, d.length - 1);
  const y = v => PAD.t + ((hi - v) * (H - PAD.t - PAD.b)) / (hi - lo);
  // через месяц без оценок линия идёт напрямую, точки там нет
  const line = key => d.map((p, i) => (p[key] == null ? null : `${x(i).toFixed(1)} ${y(p[key]).toFixed(1)}`)).filter(Boolean).join('L');
  const ticks = [];
  for (let v = lo; v <= hi; v += hi - lo > 5 ? 2 : 1) ticks.push(v);
  const last = d.reduce((m, p, i) => (p.avg != null ? i : m), 0);
  mount(box, html`<svg width="${W}" height="${H}" role="img" aria-label="Средний балл по месяцам">
    ${ticks.map(v => html`<line class="grid" x1="${PAD.l}" x2="${W - PAD.r + 14}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${PAD.l - 10}" y="${y(v) + 4}" text-anchor="end">${v}</text>`)}
    ${d.map((p, i) => html`<text class="ax" x="${x(i)}" y="${H - 6}" text-anchor="middle">${monthIdx(p) === 4 ? tr('май') : MONTHS_SHORT[monthIdx(p)]}</text>`)}
    <line class="cross" y1="${PAD.t}" y2="${H - PAD.b}" visibility="hidden"/>
    ${d.some(p => p.all != null) ? html`<path class="ln all" d="M${line('all')}"/>` : ''}
    <path class="ln own" pathLength="1" d="M${line('avg')}"/>
    ${d.map((p, i) => (p.avg == null ? '' : html`<circle class="pt" data-i="${i}" cx="${x(i)}" cy="${y(p.avg)}" r="4.5"/>`))}
    <text class="val" x="${x(last) + 10}" y="${y(d[last].avg) + 4}">${fmtAvg(d[last].avg)}</text>
  </svg><div class="tr-tip" hidden></div>`);

  const tip = $('.tr-tip', box), cross = $('.cross', box);
  box.onpointermove = e => {
    const px = e.clientX - box.getBoundingClientRect().left;
    const i = d.reduce((m, _p, j) => (Math.abs(x(j) - px) < Math.abs(x(m) - px) ? j : m), 0), p = d[i];
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible');
    for (const c of box.querySelectorAll('.pt')) c.classList.toggle('on', Number(c.dataset.i) === i);
    mount(tip, html`<b>${p.avg == null ? tr('нет оценок') : fmt2(p.avg)}</b><span>${MONTHS_NOM[monthIdx(p)]} ${p.m.slice(0, 4)}${p.n ? ` · ${p.n} ${plural(p.n, 'оценка', 'оценки', 'оценок')}` : ''}</span>${p.all != null ? html`<span>все предметы: ${fmt2(p.all)}</span>` : ''}`);
    tip.hidden = false;
    const flip = x(i) + 14 + tip.offsetWidth > W;
    tip.style.left = (flip ? x(i) - tip.offsetWidth - 14 : x(i) + 14) + 'px';
    tip.style.top = Math.max(0, Math.min(H - tip.offsetHeight, (p.avg == null ? H / 2 : y(p.avg)) - tip.offsetHeight / 2)) + 'px';
  };
  box.onpointerleave = () => {
    tip.hidden = true; cross.setAttribute('visibility', 'hidden');
    for (const c of box.querySelectorAll('.pt.on')) c.classList.remove('on');
  };
}
