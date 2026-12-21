// Зимнее оформление: снегопад, сугробы, сосульки, гирлянда, иней, шапки.
// Всё лежит поверх интерфейса и не перехватывает клики. Картинки рисуются здесь же, без файлов.
import { away } from './away.js';

const uri = svg => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
const root = document.documentElement;

let layer = null, snow = null, garlandOn = false;

function ensureLayer() {
  if (layer) return;
  layer = document.createElement('div');
  layer.className = 'winter'; layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = '<div class="w-frost"></div><div class="w-ground"></div><div class="w-garland"></div><canvas class="w-snow"></canvas>';
  document.body.appendChild(layer);
}

export function applyWinter(s) {
  const on = k => !!(s.winter && s[k]);
  for (const k of ['drifts', 'icicles', 'garland', 'frost', 'hat']) root.classList.toggle('w-' + k, on(k));
  root.classList.toggle('w-edge', on('drifts') || on('icicles'));
  if (!s.winter) {
    if (snow) { snow.stop(); snow = null; }
    if (layer) { layer.remove(); layer = null; }
    garlandOn = false;
    return;
  }
  ensureLayer();
  root.style.setProperty('--w-edge', edgeImage(on('drifts'), on('icicles')));
  if (on('drifts')) root.style.setProperty('--w-ground', groundImage());
  garlandOn = on('garland');
  if (garlandOn) drawGarland();
  const frost = layer.querySelector('.w-frost');
  if (!on('frost')) frost.innerHTML = ''; else if (!frost.firstChild) frost.innerHTML = frostCorners();
  // Снегопад это анимация, поэтому главный переключатель анимаций его выключает
  if (on('snow') && s.fx) { if (!snow) snow = new Snow(layer.querySelector('.w-snow')); snow.setAmount(s.snowAmount); }
  else if (snow) { snow.stop(); snow = null; }
}

// ---------- Сугробы и сосульки на краях карточек ----------
// Картинка для border-image: верх 30px (12 из них над карточкой), низ 30px (14 под ней), углы по 26px.
function edgeImage(drifts, icicles) {
  const cap = `<path fill="url(#s)" d="M1.5 26C3 14 12 4 26 5C50 0 62 1 80 4C100 7 115 8 135 4C160 -1 185 1 205 5C222 8 236 6 246 5C260 4 269 14 270.5 26C266 19 258 17 246 17C232 17 225 21 212 20C196 19 190 15 172 16C150 17 146 22 130 21C112 20 105 15 88 16C70 17 62 21 48 20C38 19 33 17 26 17C14 17 6 19 1.5 26Z"/>`;
  const ice = [[30, 9, 11], [42, 6, 6], [70, 8, 13], [81, 6, 7], [118, 9, 10], [150, 7, 13], [160, 6, 6], [190, 8, 9], [222, 8, 12], [233, 6, 6]]
    .map(([x, w, h]) => `<path fill="url(#i)" d="M${x} 55H${x + w}Q${x + w * 0.62} ${55 + h * 0.5} ${x + w / 2} ${55 + h}Q${x + w * 0.38} ${55 + h * 0.5} ${x} 55Z"/>`).join('');
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" width="272" height="70" viewBox="0 0 272 70"><defs>
<linearGradient id="s" gradientUnits="userSpaceOnUse" x1="0" y1="2" x2="0" y2="24"><stop offset=".25" stop-color="#fff"/><stop offset="1" stop-color="#bdd3ea"/></linearGradient>
<linearGradient id="i" gradientUnits="userSpaceOnUse" x1="0" y1="55" x2="0" y2="68"><stop offset="0" stop-color="#e6f3ff"/><stop offset="1" stop-color="#86bdea" stop-opacity=".75"/></linearGradient>
</defs>${drifts ? cap : ''}${icicles ? ice : ''}</svg>`);
}

// Сугробы вдоль нижнего края окна
function groundImage() {
  return uri(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="26" viewBox="0 0 640 26"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#c3d7ec"/></linearGradient></defs>
<path fill="#a9c4e0" d="M0 17C70 6 130 9 190 15S330 5 400 12S560 22 640 17V26H0Z"/><path fill="url(#g)" d="M0 20C60 14 100 12 160 18S290 22 350 15S500 10 560 17S620 22 640 20V26H0Z"/></svg>`);
}

// ---------- Гирлянда ----------
const BULBS = ['#ff5d5d', '#ffc94d', '#5fd68b', '#5cb8ff', '#d58bff'];
function drawGarland() {
  const box = layer && layer.querySelector('.w-garland');
  if (!box) return;
  const controls = parseFloat(getComputedStyle(root).getPropertyValue('--win-controls')) || 0;
  // слева остаётся место логотипу (на macOS ещё и кнопкам окна)
  const left = root.classList.contains('platform-darwin') ? 116 : 54;
  const W = Math.max(200, innerWidth - controls - left), n = Math.max(2, Math.round(W / 130)), span = W / n, sag = 9;
  let wire = 'M0 1', bulbs = '', k = 0;
  for (let i = 0; i < n; i++) {
    const x0 = i * span;
    wire += `Q${(x0 + span / 2).toFixed(1)} ${1 + sag * 2} ${(x0 + span).toFixed(1)} 1`;
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const x = (x0 + span * t).toFixed(1), y = (1 + 4 * sag * t * (1 - t)).toFixed(1), c = BULBS[k % BULBS.length];
      bulbs += `<g class="bulb" style="animation-delay:${-(k % 7) * 0.43}s" transform="translate(${x} ${y})" fill="${c}"><circle cy="5" r="7" opacity=".22"/><ellipse cy="5" rx="2.6" ry="3.8"/></g><rect x="${x - 1.2}" y="${y - 0.6}" width="2.4" height="2.6" rx=".6" fill="#4b5a50"/>`;
      k++;
    }
  }
  box.innerHTML = `<svg width="${W}" height="28" style="margin-left:${left}px"><path d="${wire}" fill="none" stroke="#4b5a50" stroke-width="1.2"/>${bulbs}</svg>`;
}
addEventListener('resize', () => { if (garlandOn) drawGarland(); });

// ---------- Иней по углам ----------
function frostCorners() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let d = '';
  const branch = (x, y, a, len, depth) => {
    const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
    d += `M${x.toFixed(1)} ${y.toFixed(1)}L${ex.toFixed(1)} ${ey.toFixed(1)}`;
    if (!depth) return;
    const n = Math.max(3, Math.round(len / 11));
    for (let i = 1; i < n; i++) {
      const t = i / n, l = len * 0.36 * (1 - t * 0.7);
      for (const side of [-1, 1]) branch(x + (ex - x) * t, y + (ey - y) * t, a + side * 1.02, l * (0.7 + rnd() * 0.5), depth - 1);
    }
  };
  for (let i = 0; i < 7; i++) branch(0, 0, 0.04 + i * 0.247, 90 + rnd() * 110, 2);
  const svg = `<svg viewBox="0 0 240 240" width="240" height="240"><path d="${d}" fill="none" stroke="currentColor" stroke-width=".8" stroke-linecap="round"/></svg>`;
  return ['tl', 'tr', 'bl', 'br'].map(c => `<div class="fc ${c}">${svg}</div>`).join('');
}

// ---------- Снегопад ----------
const AMOUNT = {
  light: { n: 45, speed: 0.75, wind: 8 },
  normal: { n: 120, speed: 1, wind: 14 },
  blizzard: { n: 340, speed: 2.1, wind: 120 },
};
// Три слоя глубины: дальние снежинки мельче, медленнее и бледнее
const DEPTH = [{ r: 1.1, v: 26, a: 0.4 }, { r: 1.8, v: 42, a: 0.6 }, { r: 2.7, v: 62, a: 0.8 }];

class Snow {
  constructor(canvas) {
    this.c = canvas; this.x = canvas.getContext('2d'); this.flakes = []; this.raf = 0; this.last = 0;
    this._size = () => this.resize();
    this._vis = () => this.play();
    this._color = () => { this.color = getComputedStyle(root).getPropertyValue('--snow').trim(); };
    addEventListener('resize', this._size);
    addEventListener('kd:theme', this._color);
    addEventListener('kd:away', this._vis);
    this._color(); this.resize(); this.play();
  }
  setAmount(name) { this.amount = AMOUNT[name] || AMOUNT.normal; this.fill(); }
  resize() {
    const k = Math.min(1.5, devicePixelRatio || 1);
    this.W = innerWidth; this.H = innerHeight;
    this.c.width = Math.round(this.W * k); this.c.height = Math.round(this.H * k);
    this.x.setTransform(k, 0, 0, k, 0, 0);
    if (this.amount) this.fill();
  }
  fill() {
    const n = Math.round(this.amount.n * Math.min(2, (this.W * this.H) / 1050000));
    while (this.flakes.length < n) this.flakes.push({ x: Math.random() * this.W, y: Math.random() * this.H, d: this.flakes.length % 3, p: Math.random() * 6.28, k: 0.75 + Math.random() * 0.5 });
    this.flakes.length = n;
  }
  play() { if (!this.raf && !away()) { this.last = 0; this.raf = requestAnimationFrame(t => this.frame(t)); } }
  frame(t) {
    if (away()) { this.raf = 0; return; }
    if (this.last && t - this.last < 15) { this.raf = requestAnimationFrame(n => this.frame(n)); return; }   // не чаще 60 кадров
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 0; this.last = t;
    const { x, W, H, amount: A } = this, s = t / 1000;
    const wind = A ? A.wind * (0.7 + 0.5 * Math.sin(s * 0.23) + 0.3 * Math.sin(s * 0.71)) : 0;
    x.clearRect(0, 0, W, H);
    if (A) DEPTH.forEach((L, d) => {
      x.fillStyle = `rgb(${this.color} / ${L.a})`; x.beginPath();
      for (const f of this.flakes) {
        if (f.d !== d) continue;
        f.y += L.v * A.speed * f.k * dt;
        f.x += (wind * (0.5 + d * 0.35) + Math.sin(s * 0.9 + f.p) * 9) * dt;
        if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
        if (f.x > W + 4) f.x = -4; else if (f.x < -4) f.x = W + 4;
        const r = L.r * f.k;
        x.moveTo(f.x + r, f.y); x.arc(f.x, f.y, r, 0, 6.2832);
      }
      x.fill();
    });
    this.raf = requestAnimationFrame(n => this.frame(n));
  }
  stop() {
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this._size); removeEventListener('kd:theme', this._color);
    removeEventListener('kd:away', this._vis);
    this.x.clearRect(0, 0, this.W, this.H);
  }
}
