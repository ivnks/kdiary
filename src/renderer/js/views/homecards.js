// Настройка главной: порядок карточек и какие из них показывать
import { html, mount, $, on } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { openModal } from '../lib/modal.js';
import { t as tr } from '../lib/i18n.js';

export const CARDS = { sched: ['Расписание', 'calendar'], hw: ['Домашнее задание', 'pen'], tests: ['Контрольные', 'test'], grades: ['Последние оценки', 'grades'], news: ['Новости школы', 'news'] };
const DEFAULT = Object.keys(CARDS).join(',');
export const parseCards = s => String(s || DEFAULT).split(',').map(c => ({ id: c.replace('-', ''), on: c[0] !== '-' })).filter(c => CARDS[c.id]);

export function openHomeCards(settings, save) {
  let list = parseCards(settings.homeCards), drag = null;
  const m = openModal(html`<h2>Настроить главную</h2><p class="faint">Перетащите карточку или нажмите на стрелки. Первая карточка самая большая.</p><div class="hc-list"></div><div class="share-btns"><button class="btn quiet" data-reset>Вернуть как было</button><button class="btn accent" data-ok>Готово</button></div>`, { cls: 'homecards', label: tr('Настроить главную') });
  const box = $('.hc-list', m.el);
  const draw = () => mount(box, html`${list.map((c, i) => html`<div class="hc-row ${c.on ? '' : 'off'}" draggable="true" data-i="${i}">
    ${icon(CARDS[c.id][1], 'sm')}<b class="grow">${tr(CARDS[c.id][0])}</b>
    <button class="btn icon sm quiet" data-move="-1" title="Выше" ${i ? '' : 'disabled'}>${icon('up', 'sm')}</button><button class="btn icon sm quiet" data-move="1" title="Ниже" ${i < list.length - 1 ? '' : 'disabled'}>${icon('down', 'sm')}</button>
    <button class="switch" role="switch" aria-checked="${String(c.on)}" aria-label="${tr(CARDS[c.id][0])}" data-show></button></div>`)}`);
  const apply = () => { draw(); save(list.map(c => (c.on ? '' : '-') + c.id).join(',')); };
  const move = (from, to) => { list.splice(to, 0, ...list.splice(from, 1)); apply(); };
  const at = b => Number(b.closest('[data-i]').dataset.i);
  draw();
  on(box, 'click', '[data-move]', (_e, b) => { const i = at(b), d = Number(b.dataset.move); move(i, i + d); const n = box.querySelector(`[data-i="${i + d}"] [data-move="${d}"]`); if (n) n.focus(); });
  on(box, 'click', '[data-show]', (_e, b) => { const i = at(b); list[i].on = !list[i].on; apply(); });
  on(box, 'dragstart', '[data-i]', (e, r) => { drag = at(r); e.dataTransfer.effectAllowed = 'move'; r.classList.add('drag'); });
  on(box, 'dragover', '[data-i]', (e, r) => { if (drag === null) return; e.preventDefault(); const i = at(r); for (const x of box.children) x.classList.toggle('over', Number(x.dataset.i) === i && i !== drag); });
  on(box, 'drop', '[data-i]', (e, r) => { e.preventDefault(); const i = at(r), from = drag; drag = null; if (from !== null && from !== i) move(from, i); else draw(); });
  on(box, 'dragend', '[data-i]', () => { if (drag !== null) { drag = null; draw(); } });
  $('[data-reset]', m.el).onclick = () => { list = parseCards(DEFAULT); apply(); };
  $('[data-ok]', m.el).onclick = m.close;
}
