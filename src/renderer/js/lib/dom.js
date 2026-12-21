// Безопасные HTML-шаблоны: все подстановки экранируются, кроме явно помеченных raw().
import { translateChunks } from './i18n.js';

export class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(String(s));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = v => String(v).replace(/[&<>"']/g, c => ESC[c]);

function part(v) {
  if (v == null || v === false || v === true) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  return esc(v);
}

export function html(source, ...vals) {
  const strings = translateChunks(source);
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
  return new Raw(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function mount(el, tpl) { el.innerHTML = tpl instanceof Raw ? tpl.s : esc(tpl); return el; }

// Делегирование событий: on(root, 'click', '[data-act]', (e, el) => ...)
// Повторный вызов с теми же root/type/sel ЗАМЕНЯЕТ обработчик: разделы вызывают on() при каждой
// перерисовке, и иначе один клик срабатывал бы несколько раз.
const bound = new WeakMap();
export function on(root, type, sel, fn) {
  if (!bound.has(root)) bound.set(root, new Map());
  const map = bound.get(root), key = type + ' ' + sel;
  if (map.has(key)) root.removeEventListener(type, map.get(key).h);
  const h = e => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); };
  root.addEventListener(type, h);
  map.set(key, { type, h });
}
// Снять все обработчики on() с элемента (при смене раздела)
export function offAll(root) {
  const map = bound.get(root);
  if (!map) return;
  for (const { type, h } of map.values()) root.removeEventListener(type, h);
  bound.delete(root);
}
