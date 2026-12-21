// Точечная матрица в стиле Nothing OS.
// Рисует только пока есть движение: когда все точки пришли в конечное состояние,
// цикл requestAnimationFrame останавливается (часы не грузят процессор впустую).

import { away } from './away.js';

export const GLYPHS = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ':': ['0', '0', '1', '0', '1', '0', '0'],
  ';': ['0', '0', '0', '0', '0', '0', '0'],   // «погасшее» двоеточие
  ',': ['00', '00', '00', '00', '00', '01', '10'],
  '.': ['0', '0', '0', '0', '0', '0', '1'],
  '-': ['000', '000', '000', '111', '000', '000', '000'],
  '—': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  ' ': ['00', '00', '00', '00', '00', '00', '00'],
  'k': ['10000', '10000', '10010', '10100', '11000', '10100', '10010'],
  'D': ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  'i': ['1', '0', '1', '1', '1', '1', '1'],
  'a': ['00000', '00000', '01110', '00001', '01111', '10001', '01111'],
  'r': ['0000', '0000', '1011', '1100', '1000', '1000', '1000'],
  'y': ['00000', '10001', '10001', '10001', '01111', '00001', '11110'],
};

// Пиктограммы 9×9 для пустых состояний
export const PICTO = {
  moon:  ['000111000', '001110000', '011100000', '011100000', '011100000', '011110000', '001111110', '000111100', '000000000'],
  check: ['000000000', '000000001', '000000011', '000000110', '100001100', '110011000', '011110000', '001100000', '000000000'],
  inbox: ['000000000', '111111111', '100000001', '100000001', '111000111', '100111001', '100000001', '111111111', '000000000'],
  cloud: ['000000000', '000111000', '001000100', '011000110', '100000001', '100000001', '011111110', '000000000', '000000000'],
  star:  ['000010000', '000111000', '000111000', '111111111', '011111110', '001111100', '011101110', '110000011', '000000000'],
  alert: ['000010000', '000111000', '000101000', '001101100', '001101100', '011111110', '011101110', '111111111', '000000000'],
  key:   ['011100000', '100010000', '100010000', '011111111', '000000101', '000000101', '000000000', '000000000', '000000000'],
};

// Цвет можно задать именем переменной темы ('--accent-2'). Значения кэшируются до смены темы.
const tokens = new Map();
addEventListener('kd:theme', () => tokens.clear());
const css = c => {
  if (!c.startsWith('--')) return c;
  if (!tokens.has(c)) {
    tokens.set(c, getComputedStyle(document.documentElement).getPropertyValue(c).trim());
  }
  return tokens.get(c);
};

// Точка со свечением рисуется один раз, дальше копируется: размытие на каждом кадре дорого обходится видеокарте
const sprites = new Map();
addEventListener('kd:theme', () => sprites.clear());
function sprite(color, r, blur) {
  const key = `${color} ${r.toFixed(2)} ${blur.toFixed(2)}`;
  if (!sprites.has(key)) {
    if (sprites.size > 60) sprites.clear();
    const c = document.createElement('canvas'), x = c.getContext('2d'), h = Math.ceil(r + blur * 1.5) + 1;
    c.width = c.height = h * 2;
    if (blur) { x.shadowColor = color; x.shadowBlur = blur; }
    x.fillStyle = color; x.beginPath(); x.arc(h, h, r, 0, 6.2832); x.fill();
    sprites.set(key, c);
  }
  return sprites.get(key);
}
const FRAME = 22;   // мс между кадрами: на экранах 144–165 Гц чаще рисовать незачем

const reduced = () => away() || document.documentElement.classList.contains('no-fx') || matchMedia('(prefers-reduced-motion: reduce)').matches;

export class DotMatrix {
  // opts: text | pattern, height (px, высота матрицы) | width, color (строка или fn(i)), dim, gap, intro, glow
  constructor(canvas, opts = {}) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.o = { dim: '--dot-dim', color: '--text', gap: 1, intro: true, glow: true, radius: 0.38, ...opts };
    this.cells = [];
    this.running = false;
    this.t0 = performance.now();
    this._onVis = () => { if (!document.hidden) this.kick(); };
    document.addEventListener('visibilitychange', this._onVis);
    this._onTheme = () => this.kick(true);
    addEventListener('kd:theme', this._onTheme);
    if (this.o.pattern) this.setPattern(this.o.pattern);
    else this.setText(this.o.text || '');
  }

  destroy() { this.dead = true; removeEventListener('kd:theme', this._onTheme); document.removeEventListener('visibilitychange', this._onVis); }

  _glyphs(text) {
    return [...String(text)].map(ch => GLYPHS[ch] || GLYPHS[' ']);
  }

  setPattern(rows) {
    this.layout([rows], () => this.o.color);
  }

  setText(text, { wave = false } = {}) {
    text = String(text);
    const gl = this._glyphs(text);
    const sig = gl.map(g => g[0].length).join(',');
    if (sig !== this._sig) { this._sig = sig; this.layout(gl, i => (typeof this.o.color === 'function' ? this.o.color(i, text[i]) : this.o.color)); }
    const now = performance.now();
    gl.forEach((g, i) => {
      const slot = this.slots[i];
      const changed = slot.ch !== undefined && slot.ch !== text[i];
      slot.ch = text[i];
      slot.color = typeof this.o.color === 'function' ? this.o.color(i, text[i]) : this.o.color;
      for (const cell of slot.cells) {
        cell.target = g[cell.r] && g[cell.r][cell.c] === '1' ? 1 : 0;
        if (wave && changed && !reduced()) { cell.pulse = 1; cell.pulseAt = now + cell.c * 28 + cell.r * 14; }
      }
    });
    this.kick();
  }

  layout(glyphs, colorFn) {
    let x = 0;
    this.slots = [];
    this.cells = [];
    const intro = this.o.intro && !reduced();
    glyphs.forEach((g, i) => {
      const w = g[0].length;
      const slot = { x, w, cells: [], color: colorFn(i) };
      for (let r = 0; r < g.length; r++) for (let c = 0; c < w; c++) {
        const cell = { x: x + c, y: r, c, r, v: intro ? 0 : (g[r][c] === '1' ? 1 : 0), target: g[r][c] === '1' ? 1 : 0, start: intro ? this.t0 + 80 + Math.random() * 700 + (x + c) * 10 : 0, pulse: 0, pulseAt: 0 };
        slot.cells.push(cell); this.cells.push(cell);
      }
      this.slots.push(slot);
      x += w + this.o.gap;
    });
    this.cols = Math.max(1, x - this.o.gap);
    this.rows = glyphs.reduce((m, g) => Math.max(m, g.length), 1);
    this.resize();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    let pitch;
    if (this.o.height) pitch = this.o.height / this.rows;
    else if (this.o.width) pitch = this.o.width / this.cols;
    else { const w = this.c.parentElement ? this.c.parentElement.clientWidth : 200; pitch = Math.max(2, w / this.cols); }
    if (this.o.maxPitch) pitch = Math.min(pitch, this.o.maxPitch);
    this.pitch = pitch;
    const w = pitch * this.cols, h = pitch * this.rows;
    this.c.style.width = w + 'px'; this.c.style.height = h + 'px';
    this.c.width = Math.max(1, Math.round(w * dpr)); this.c.height = Math.max(1, Math.round(h * dpr));
    this.dpr = dpr;
    this.kick(true);
  }

  setHeight(h) { this.o.height = h; this.o.width = null; this.resize(); }

  kick(force) {
    if (force) this._dirty = true;
    if (this.running || this.dead || document.hidden) return;
    this.running = true; this.last = 0;
    requestAnimationFrame(() => this.frame());
  }

  frame() {
    if (this.dead) { this.running = false; return; }
    const now = performance.now(), ctx = this.ctx, p = this.pitch * this.dpr;
    if (now - this.last < FRAME) { requestAnimationFrame(() => this.frame()); return; }
    const step = this.last ? Math.min(4, (now - this.last) / 16.7) : 1, ease = 1 - 0.8 ** step;   // скорость не зависит от частоты экрана
    this.last = now;
    ctx.clearRect(0, 0, this.c.width, this.c.height);
    const R = p * this.o.radius;
    let active = false;
    const fast = reduced(), dim = css(this.o.dim), glow = this.o.glow ? Number(css('--dot-glow')) : 0;
    for (const s of this.slots) { const dot = sprite(css(s.color), R, glow * p * 0.55); for (const cell of s.cells) {
      const goal = now < cell.start ? 0 : cell.target;
      if (fast) cell.v = goal; else cell.v += (goal - cell.v) * ease;
      if (Math.abs(goal - cell.v) > 0.01 || now < cell.start) active = true; else cell.v = goal;
      let boost = 0;
      if (cell.pulse > 0) { active = true; if (now >= cell.pulseAt) { boost = cell.pulse; cell.pulse = Math.max(0, cell.pulse - 0.05 * step); } }
      const cx = (cell.x + 0.5) * p, cy = (cell.y + 0.5) * p;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832);
      ctx.fillStyle = dim; ctx.fill();
      if (cell.v > 0.02) {
        const d = dot.width * (0.86 + 0.14 * cell.v + 0.4 * boost);
        if (boost && glow) { ctx.globalAlpha = 0.35 * boost; ctx.drawImage(dot, cx - d, cy - d, d * 2, d * 2); }   // вспышка волны
        ctx.globalAlpha = Math.min(1, cell.v);
        ctx.drawImage(dot, cx - d / 2, cy - d / 2, d, d);
        ctx.globalAlpha = 1;
      }
    } }
    if (active && !document.hidden) requestAnimationFrame(() => this.frame());
    else this.running = false;
  }
}

// Пиктограмма пустого состояния
export function picto(canvas, name, color = '--picto') {
  return new DotMatrix(canvas, { pattern: PICTO[name] || PICTO.moon, height: 54, color, glow: true });
}
