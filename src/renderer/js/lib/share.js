// Картинки «Поделиться»: расписание недели и итоги года. Рисуются в текущей расцветке, с пометкой kDiary.
// В расписание не попадают имя, школа, оценки и задания.
import { html, $ } from './dom.js';
import { icon } from './icons.js';
import { GLYPHS } from './dotmatrix.js';
import { openModal } from './modal.js';
import { toast } from './ui.js';
import { t as tr, dm, WEEKDAYS } from './i18n.js';
import { parseKey, cap } from './format.js';
import { schoolLessons, lessonTime } from '../views/common.js';

const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const FONT = '"Segoe UI Variable Display","Segoe UI",system-ui,sans-serif';

function box(g, x, y, w, h, r, fill, stroke) {
  g.beginPath(); g.roundRect(x, y, w, h, r);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.5; g.stroke(); }
}
function text(g, s, x, y, font, color, align = 'left') { g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillText(s, x, y); }

// Перенос по словам, лишнее обрезается многоточием
function wrap(g, s, width, max) {
  const out = [''];
  for (const w of String(s).split(/\s+/)) {
    const next = out[out.length - 1] ? out[out.length - 1] + ' ' + w : w;
    if (g.measureText(next).width <= width || !out[out.length - 1]) out[out.length - 1] = next; else out.push(w);
  }
  const cut = out.slice(0, max);
  for (let i = 0; i < cut.length; i++) {
    let l = cut[i], more = i === max - 1 && out.length > max;
    while (l.length > 1 && g.measureText(l + (more ? '…' : '')).width > width) { l = l.slice(0, -1).trimEnd(); more = true; }
    cut[i] = l + (more ? '…' : '');
  }
  return cut;
}

// Точечная надпись; right: правый край вместо левого
export function dots(g, str, x, y, pitch, color, right = false) {
  const gl = [...str].map(c => GLYPHS[c] || GLYPHS[' ']), width = gl.reduce((n, m) => n + m[0].length + 1, -1) * pitch;
  let cx = right ? x - width : x;
  gl.forEach((m, i) => {
    g.fillStyle = typeof color === 'function' ? color(i) : color;
    m.forEach((row, r) => [...row].forEach((v, c) => { if (v === '1') { g.beginPath(); g.arc(cx + (c + 0.5) * pitch, y + (r + 0.5) * pitch, pitch * 0.4, 0, 6.2832); g.fill(); } }));
    cx += (m[0].length + 1) * pitch;
  });
  return width;
}
const mark = (g, x, y, pitch, right) => dots(g, 'kDiary', x, y, pitch, i => (i ? css('--accent-2') : css('--text')), right);

function background(g, w, h) {
  g.fillStyle = css('--bg'); g.fillRect(0, 0, w, h);
  const r = g.createRadialGradient(w * 0.85, 0, 0, w * 0.85, 0, w * 0.6);
  g.globalAlpha = 0.28; r.addColorStop(0, css('--glow-1')); r.addColorStop(1, 'transparent');
  g.fillStyle = r; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
}

export function drawSchedule(canvas, { keys, days, bells, range, className }) {
  const W = 1600, P = 56, GAP = 16, ROW = 96, HEAD = 168, COL = 66;
  const rows = Math.max(1, ...keys.map(k => schoolLessons(days[k]).length));
  const H = HEAD + COL + rows * ROW + 14 + 96, cw = (W - P * 2 - GAP * (keys.length - 1)) / keys.length;
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  background(g, W, H);
  text(g, tr('Расписание'), P, 92, `650 50px ${FONT}`, css('--text'));
  text(g, range, P, 132, `400 24px ${FONT}`, css('--text-2'));
  if (className) {
    g.font = `650 26px ${FONT}`; const w = g.measureText(className).width + 40;
    box(g, W - P - w, 58, w, 50, 25, css('--accent-soft-2'), css('--accent-line'));
    text(g, className, W - P - w / 2, 92, g.font, css('--accent-3'), 'center');
  }
  keys.forEach((k, i) => {
    const x = P + i * (cw + GAP), d = parseKey(k), ls = schoolLessons(days[k]);
    box(g, x, HEAD, cw, COL + rows * ROW + 14, 22, css('--surface'), css('--line-2'));
    text(g, cap(WEEKDAYS[d.getDay()]), x + 20, HEAD + 42, `650 23px ${FONT}`, css('--text'));
    text(g, dm(d, true), x + cw - 20, HEAD + 42, `400 18px ${FONT}`, css('--text-3'), 'right');
    if (!ls.length) text(g, tr('уроков нет'), x + cw / 2, HEAD + COL + 50, `400 20px ${FONT}`, css('--text-3'), 'center');
    ls.forEach((l, j) => {
      const y = HEAD + COL + j * ROW, t = lessonTime(bells, l), tx = x + 54;
      box(g, x + 10, y, cw - 20, ROW - 10, 14, css('--surface-2'));
      text(g, l.number != null ? String(l.number) : '·', x + 32, y + 36, `700 21px ${FONT}`, css('--accent-2'), 'center');
      g.font = `600 20px ${FONT}`;
      const lines = wrap(g, l.subject, cw - 54 - 22, 2);
      lines.forEach((s, n) => text(g, s, tx, y + (lines.length > 1 ? 28 : 36) + n * 23, g.font, css('--text')));
      const sub = [t && `${t.start}–${t.end}`, l.room].filter(Boolean).join(' · ');
      if (sub) { g.font = `400 16.5px ${FONT}`; text(g, wrap(g, sub, cw - 54 - 22, 1)[0], tx, y + (lines.length > 1 ? 74 : 64), g.font, css('--text-3')); }
    });
  });
  mark(g, W - P, H - 62, 5, true);
  return canvas;
}

export function drawRecap(canvas, { name, year, items }) {
  const W = 1080, H = 1230, P = 72, GAP = 24, cw = (W - P * 2 - GAP) / 2, ch = 248;
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');
  background(g, W, H);
  text(g, tr('Итоги года'), P, 138, `700 76px ${FONT}`, css('--text'));
  text(g, [name, year].filter(Boolean).join(' · '), P, 192, `400 32px ${FONT}`, css('--text-2'));
  items.slice(0, 6).forEach((it, i) => {
    const x = P + (i % 2) * (cw + GAP), y = 250 + Math.floor(i / 2) * (ch + GAP);
    box(g, x, y, cw, ch, 32, css('--surface'), css('--line-2'));
    if (it.dots) dots(g, it.big, x + 34, y + 38, 11, css('--accent-2'));
    else { g.font = `700 40px ${FONT}`; const l = wrap(g, it.big, cw - 68, 2); l.forEach((s, n) => text(g, s, x + 34, y + 76 + n * 46, g.font, css('--accent-2'))); }
    g.font = `400 26px ${FONT}`;
    const l = wrap(g, it.label, cw - 68, 2);
    l.forEach((s, n) => text(g, s, x + 34, y + ch - 34 - (l.length - 1 - n) * 32, g.font, css('--text-2')));
  });
  mark(g, W - P, H - 106, 8, true);
  return canvas;
}

const bytes = canvas => new Promise(r => canvas.toBlob(async b => r(new Uint8Array(await b.arrayBuffer())), 'image/png'));

export const shareButtons = () => html`<div class="share-btns"><button class="btn ghost" data-copy>${icon('clip', 'sm')}Скопировать</button><button class="btn accent" data-save>${icon('download', 'sm')}Сохранить</button></div>`;
export function bindShare(root, canvas, file) {
  $('[data-copy]', root).onclick = async () => {
    const r = await window.kd.copyImage(await bytes(canvas)).catch(() => null);
    toast(r ? tr('Картинка скопирована, вставьте её в чат') : tr('Не удалось скопировать картинку'), r ? 'ok' : 'err');
  };
  $('[data-save]', root).onclick = async () => {
    const r = await window.kd.saveImage(await bytes(canvas), file).catch(() => null);
    if (!r) toast(tr('Не удалось сохранить картинку'), 'err'); else if (r.ok) toast(tr('Картинка сохранена'), 'ok');
  };
}

export function shareSchedule(data) {
  const m = openModal(html`<h2>Расписание картинкой</h2><p class="faint">Только уроки, время и кабинеты. Имени, оценок и заданий здесь нет.</p><canvas class="share-prev"></canvas>${shareButtons()}`, { cls: 'share', label: tr('Расписание картинкой') });
  const c = drawSchedule($('.share-prev', m.el), data);
  bindShare(m.el, c, `kDiary ${data.keys[0]}`);
}
