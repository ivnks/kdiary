// Итоги года: карточки по данным дневника, в конце картинка, которой можно поделиться
import { html, mount, $, $$ } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { openModal } from '../lib/modal.js';
import { hydrate } from '../lib/ui.js';
import { drawRecap, shareButtons, bindShare } from '../lib/share.js';
import { tr, plural, fmtAvg, firstName, MONTHS_NOM } from '../lib/format.js';
import { recapData } from '../lib/recap.js';

const monthName = k => MONTHS_NOM[Number(k.slice(5)) - 1];

function slides(d) {
  const s = [];
  if (d.lessons) s.push({ top: tr('Позади'), big: String(d.lessons), dots: true, label: plural(d.lessons, 'урок', 'урока', 'уроков'), sub: d.homework ? `${d.homework} ${plural(d.homework, 'задание', 'задания', 'заданий')} ${tr('на дом')}` : '' });
  if (d.grades) s.push({ top: tr('Получено'), big: String(d.grades), dots: true, label: plural(d.grades, 'оценка', 'оценки', 'оценок'), sub: d.top ? tr('Девяток и десяток: {0}', d.top) : '' });
  if (d.avg != null) s.push({ top: tr('За год'), big: fmtAvg(d.avg), dots: true, label: tr('средний балл'), sub: d.tests ? tr('Проверочных работ: {0}', d.tests) : '' });
  if (d.subject) s.push({ top: tr('Лучший предмет'), big: d.subject.key, label: tr('средний {0}', fmtAvg(d.subject.avg)), sub: `${d.subject.n} ${plural(d.subject.n, 'оценка', 'оценки', 'оценок')}`, short: tr('лучший предмет') });
  if (d.month) s.push({ top: tr('Лучший месяц'), big: monthName(d.month.key), label: tr('средний {0}', fmtAvg(d.month.avg)), sub: `${d.month.n} ${plural(d.month.n, 'оценка', 'оценки', 'оценок')}`, short: tr('лучший месяц') });
  if (d.attendance) s.push({ top: tr('Посещаемость'), big: d.attendance.percent + '%', dots: true, label: tr('уроков посещено'), sub: tr('Пропущено уроков: {0}', d.attendance.missed) });
  return s;
}

export function openRecap(snap) {
  const user = snap.user || {}, items = slides(recapData(snap)), total = items.length + 2;
  let i = 0;
  const m = openModal(html`<div class="rc-bars">${Array.from({ length: total }, () => html`<i></i>`)}</div><div class="rc-body"></div>
    <div class="rc-nav"><button class="btn icon quiet" data-step="-1" title="Назад">${icon('left')}</button><span class="faint num"></span><button class="btn icon quiet" data-step="1" title="Дальше">${icon('right')}</button></div>`,
  { cls: 'recap', label: tr('Итоги года'), onKey: e => { if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); } });
  const body = $('.rc-body', m.el);

  function go(n) {
    const next = Math.max(0, Math.min(total - 1, i + n));
    if (next !== i) { i = next; draw(); }
  }
  function draw() {
    $$('.rc-bars i', m.el).forEach((b, n) => b.classList.toggle('on', n <= i));
    $('.rc-nav span', m.el).textContent = `${i + 1} / ${total}`;
    $('[data-step="-1"]', m.el).disabled = i === 0;
    $('[data-step="1"]', m.el).disabled = i === total - 1;
    if (i === 0) mount(body, html`<div class="rc-card"><span class="eyebrow">${user.studyYear || ''}</span><h2 class="rise">Итоги года</h2><p class="rise" style="--i:3">${firstName(user) ? tr('{0}, вот что получилось с начала учебного года', firstName(user)) : tr('Вот что получилось с начала учебного года')}</p></div>`);
    else if (i < total - 1) {
      const s = items[i - 1];
      mount(body, html`<div class="rc-card"><span class="eyebrow">${s.top}</span>${s.dots ? html`<canvas data-dots="${s.big}" data-h="104" data-color="--accent-2"></canvas>` : html`<h2 class="rc-word rise">${s.big}</h2>`}<p class="rc-label rise" style="--i:3">${s.label}</p>${s.sub ? html`<p class="faint rise" style="--i:6">${s.sub}</p>` : ''}</div>`);
      hydrate(body);
    } else {
      mount(body, html`<div class="rc-card rc-last"><canvas class="share-prev rise"></canvas>${shareButtons()}</div>`);
      const c = drawRecap($('.share-prev', body), { name: firstName(user), year: user.studyYear, items: items.map(s => ({ big: s.big, dots: s.dots, label: s.short || s.label })) });
      bindShare(body, c, 'kDiary ' + tr('Итоги года'));
    }
  }
  $$('[data-step]', m.el).forEach(b => { b.onclick = () => go(Number(b.dataset.step)); });
  body.onclick = e => { if (!e.target.closest('button, .rc-last')) go(1); };
  draw();
}
