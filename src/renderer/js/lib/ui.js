// Общие элементы интерфейса: тосты, пустые состояния, скелетоны, сегменты, подсветка карточек
import { html, raw, esc } from './dom.js';
import { icon } from './icons.js';
import { picto, DotMatrix } from './dotmatrix.js';
import { t } from './i18n.js';
import { gradeClass } from './format.js';

// ---------- Тосты ----------
let toastRoot = null;
export function toast(text, kind = 'info', ms = 3200) {
  if (!toastRoot) { toastRoot = document.createElement('div'); toastRoot.className = 'toasts'; document.body.appendChild(toastRoot); }
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.setAttribute('role', 'status');
  el.innerHTML = String(icon(kind === 'ok' ? 'check' : kind === 'err' ? 'alert' : 'info')) + `<span>${esc(t(text))}</span>`;
  toastRoot.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, ms);
}

// ---------- Пустые состояния ----------
export function empty({ picto: p = 'moon', title, text = '', action = null }) {
  return html`<div class="empty"><canvas data-picto="${p}"></canvas><b>${t(title)}</b>${text ? html`<p>${t(text)}</p>` : ''}${action || ''}</div>`;
}

// Оживить пиктограммы и точечные числа после вставки разметки
export function hydrate(root) {
  for (const c of root.querySelectorAll('canvas[data-picto]')) { if (!c._dm) c._dm = picto(c, c.dataset.picto); }
  for (const c of root.querySelectorAll('canvas[data-dots]')) {
    if (c._dm) { c._dm.setText(c.dataset.dots); continue; }
    c._dm = new DotMatrix(c, { text: c.dataset.dots, height: Number(c.dataset.h) || 28, color: c.dataset.color || '--text', gap: 1 });
  }
}

export function skeletonRows(n = 4, h = 44) {
  return raw(Array.from({ length: n }, (_, i) => `<div class="skel" style="height:${h}px;margin-bottom:10px;opacity:${1 - i * 0.15}"></div>`).join(''));
}

// Отметка «сделано» у задания. Щелчок, которым выделяли текст, отметкой не считается (вернёт null).
export function toggleRow(row) {
  const sel = getSelection();
  if (sel && !sel.isCollapsed && row.contains(sel.anchorNode)) return null;
  const done = !row.classList.contains('done');
  row.classList.toggle('done', done);
  row.setAttribute('aria-checked', String(done));
  return done;
}

// ---------- Оценка ----------
export function grade(g, size = '') {
  const v = g.isNonAttendance ? (g.value || 'n') : g.value;
  return html`<span class="grade ${size} ${gradeClass(g)} ${g.isTest ? 'test' : ''}" title="${g.typeName || ''}">${v}</span>`;
}

// ---------- Сегментированный переключатель ----------
export function seg(name, items, value) {
  return html`<div class="seg" data-seg="${name}" role="tablist">${items.map(([v, label]) => html`<button role="tab" data-v="${v}" class="${v === value ? 'on' : ''}" aria-selected="${String(v === value)}">${t(label)}</button>`)}<span class="thumb"></span></div>`;
}
export function placeSegThumbs(root) {
  for (const s of root.querySelectorAll('.seg')) {
    const on = s.querySelector('button.on'), th = s.querySelector('.thumb');
    if (on && th) { th.style.left = on.offsetLeft + 'px'; th.style.width = on.offsetWidth + 'px'; }
  }
}

// Выбрать вариант на месте, без перерисовки
export function pickSeg(b) {
  for (const x of b.parentElement.querySelectorAll('button')) { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); }
  placeSegThumbs(b.parentElement.parentElement);
}

// ---------- Подсветка и наклон карточек за курсором ----------
export function attachSpotlight(root, enabledFn) {
  root.addEventListener('pointermove', e => {
    const card = e.target.closest('.card.hoverable');
    if (!card) return;
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    card.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
    card.style.setProperty('--my', (y * 100).toFixed(1) + '%');
    if (enabledFn()) card.style.transform = `perspective(1100px) rotateX(${((0.5 - y) * 2.4).toFixed(2)}deg) rotateY(${((x - 0.5) * 3.2).toFixed(2)}deg)`;
  });
  root.addEventListener('pointerout', e => {
    const card = e.target.closest('.card.hoverable');
    if (card && !card.contains(e.relatedTarget)) card.style.transform = '';
  });
}
