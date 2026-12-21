// Цвет и значок предмета. Известные предметы узнаём по названию, остальным цвет достаётся
// по самому названию, поэтому он всегда один и тот же. Цвета: --c1…--c10 в css/subject.css.
import { html } from './dom.js';
import { icon } from './icons.js';

const KNOWN = [
  [/matem|algebr|ģeometr|math/, 'calc', 1],
  [/fizika|physic/, 'atom', 5],
  [/ķīmij|chem/, 'test', 6],
  [/bioloģ|biolog|dabaszin|scienc/, 'leaf', 3],
  [/ģeogrāf|geogr/, 'globe', 10],
  [/vēstur|histor/, 'column', 2],
  [/latv/, 'pen', 4],
  [/literat/, 'book', 8],
  [/angļu|english/, 'chat', 7],
  [/krievu/, 'chat', 2],
  [/valod|language/, 'chat', 10],
  [/dator|informāt|programm|robot|comput/, 'code', 7],
  [/sport|peld/, 'ball', 4],
  [/mūzik|music|koris/, 'note', 8],
  [/māksl|zīmēš/, 'palette', 5],
  [/sociāl|ekonom|uzņēm|social/, 'people', 9],
  [/dizain|tehnoloģ|mājtur|design/, 'tools', 6],
  [/klases st|audzin/, 'star', 9],
];

export function subjectStyle(name) {
  const s = String(name).toLowerCase(), k = KNOWN.find(x => x[0].test(s));
  if (k) return { icon: k[1], color: k[2] };
  let h = 0;
  for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return { icon: 'book', color: h % 10 + 1 };
}
export function subjectIcon(name, cls = '') {
  const s = subjectStyle(name);
  return html`<span class="si ${cls}" style="--sc:var(--c${s.color})">${icon(s.icon)}</span>`;
}
