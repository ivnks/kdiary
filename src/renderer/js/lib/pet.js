// Кот: гуляет внизу окна, лазает по стенам, запрыгивает на кнопки и карточки, спит ночью, следит глазами
// за курсором, мурчит от клика. Кликабелен только сам кот, остальной слой пропускает нажатия.
import { state } from '../app.js';
import { homeworkFor, nextSchoolDay } from '../views/common.js';
import { t as tr } from './i18n.js';
import { away } from './away.js';
import { todayKey, daysBetween, plural } from './format.js';

const W = 92, H = 80, SPEED = 46, CLIMB = 74;   // размеры кота в px, скорости в px/с
const ON_UI = 0.72, ON_WALL = 0.86;             // на кнопках и стенах кот чуть меньше
const TOP = 118;                                // выше кот не садится: там заголовок окна
const rnd = (a, b) => a + Math.random() * (b - a);
const isNight = () => { const h = new Date().getHours(); return h >= 22 || h < 6; };

const leg = (cls, x) => `<g class="${cls}"><rect class="fur" x="${x}" y="58" width="9" height="21" rx="4.5"/><path class="cream" d="M${x} 73h9v1.8a4.2 4.2 0 0 1-4.2 4.2h-.6a4.2 4.2 0 0 1-4.2-4.2z"/></g>`;
const tail = (d, tip) => `<g class="tail"><path d="${d}"/><path class="rings" d="${d}"/><path class="tip" d="${tip}"/></g>`;
const eye = x => `<g class="eye"><ellipse class="iris" cx="${x}" cy="0" rx="4.7" ry="5.3"/><g class="pup"><ellipse cx="${x}" cy=".2" rx="3" ry="4.3"/><circle class="hl" cx="${x + 1.3}" cy="-1.9" r="1.5"/><circle class="hl" cx="${x - 1.3}" cy="1.9" r=".7"/></g></g>`;

const SVG = `<svg viewBox="0 0 96 84" width="${W}" height="${H}">
  <defs>
    <linearGradient id="petFur" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fabd78"/><stop offset="1" stop-color="#ec9349"/></linearGradient>
    <linearGradient id="petIris" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f9e6b"/><stop offset="1" stop-color="#b5e08a"/></linearGradient>
  </defs>
  <ellipse class="shadow" cx="46" cy="80" rx="29" ry="3"/>
  <g class="pose walk">
    ${tail('M20 54C7 51 4 38 11 26', 'M7.6 34Q8 30 11 26')}
    <g class="legs far">${leg('l1', 27)}${leg('l2', 54)}</g>
    <path class="fur" d="M16 56C16 44 26 41 38 42S62 40 68 48 68 68 58 69 34 71 26 70 16 65 16 56Z"/>
    <path class="cream" d="M27 69.5Q42 64 58 68.5 42 73 27 69.5Z"/>
    <path class="stripe" d="M27 44q3 5 0 11M36 42.500q3 5 0 11M45 42.500q3 5 0 10"/>
    <g class="legs">${leg('l2', 18)}${leg('l1', 47)}</g>
  </g>
  <g class="pose sit">
    ${tail('M60 75C78 79 86 66 77 54', 'M81 62Q81 58 77 54')}
    <path class="fur" d="M46 38C60 38 65 52 68 64 71 76 66 80 57 80H35C26 80 21 76 24 64 27 52 32 38 46 38Z"/>
    <path class="stripe" d="M27.500 56q5 0 7 3M25.500 63.500q5 0 7 3M64.500 56q-5 0-7 3M66.500 63.500q-5 0-7 3"/>
    <path class="cream" d="M46 46C55 46 57 53 55 58L52.500 62 51 60 48.500 66 46 63 43.500 66 41 60 39.500 62 37 58C35 53 37 46 46 46Z"/>
    <path class="crease" d="M46 68v10"/>
    <ellipse class="cream" cx="38.500" cy="77" rx="7.500" ry="4.300"/><ellipse class="cream pw" cx="53.500" cy="77" rx="7.500" ry="4.300"/>
    <path class="crease" d="M36.500 77v2.500M40.500 77v2.500"/><path class="crease pw" d="M51.500 77v2.500M55.500 77v2.500"/>
  </g>
  <g class="pose sleep">
    <path class="fur" d="M11 71C11 54 27 46 46 46S83 54 83 71Q83 80 71 80H23Q11 80 11 71Z"/>
    <path class="stripe" d="M25 53q4 5 2 12M35 49q4 5 2 12M45 47.500q3 4 2 8"/>
    ${tail('M17 74C28 81 42 76 53 77', 'M44 76.700Q49 76.600 53 77')}
  </g>
  <g class="head"><g class="tilt">
    <path class="fur" d="M-20-4L-18.500-24Q-17.500-28-14-25.500L-3-16ZM20-4L18.500-24Q17.500-28 14-25.500L3-16Z"/>
    <path class="ear" d="M-16.500-11L-15.500-21L-7.500-15ZM16.500-11L15.500-21L7.500-15Z"/>
    <path class="fur" d="M0-18C13-18 22-11 22.500-1 22.700 2 26 4 27 6.500 24.500 7 24 8 25 10.500 22 10.500 20 11.500 18 13 13 17.500 7 19 0 19S-13 17.500-18 13C-20 11.500-22 10.500-25 10.500-24 8-24.500 7-27 6.500-26 4-22.700 2-22.500-1-22-11-13-18 0-18Z"/>
    <path class="stripe" d="M0-17v6M-6-16l1.200 5M6-16l-1.200 5"/><path class="stripe thin" d="M-22.500-1.500l4.500 1M22.500-1.500l-4.500 1"/>
    <path class="cream" d="M0 2C3 2 4 4 5 5 10 6 11.500 9.500 10 13 8 16.500 4 17.500 0 17.500S-8 16.500-10 13C-11.500 9.500-10 6-5 5-4 4-3 2 0 2Z"/>
    <g class="eyes">${eye(-10)}${eye(10)}</g>
    <path class="line closed" d="M-14.500 1q4.500 4 9 0M5.500 1q4.500 4 9 0"/><path class="line glad" d="M-14.500 2.500q4.500-6 9 0M5.500 2.500q4.500-6 9 0"/>
    <path class="nose" d="M-2.600 5.500Q0 4.600 2.600 5.500 2.400 7.600 0 8.800-2.400 7.600-2.600 5.500Z"/><path class="line" d="M0 8.800v1.400M0 10.200q-1.600 3-4.500 1.800M0 10.200q1.600 3 4.500 1.800"/>
    <ellipse class="blush" cx="-15.500" cy="7.500" rx="3.300" ry="2"/><ellipse class="blush" cx="15.500" cy="7.500" rx="3.300" ry="2"/>
    <path class="whisk" d="M-18 6l-12-2.500M-18 9l-12 1.500M18 6l12-2.500M18 9l12 1.500"/>
    <g class="cap"><path fill="#d8343c" d="M-13-14C-9-29 6-33 16-24L19-18Q12-21 11-14Z"/><rect x="-15" y="-17" width="28" height="6" rx="3" fill="#fff"/><circle cx="19" cy="-17" r="3.500" fill="#fff"/></g>
  </g></g>
  <g class="arm"><path class="limb" d="M57 66Q66 58 60 47"/><ellipse class="cream" cx="60" cy="45" rx="5" ry="5.500"/></g>
</svg>`;

let pet = null;
export function applyPet(s) {
  const on = !!s.pet;
  document.documentElement.classList.toggle('has-pet', on);
  if (!on) { if (pet) { pet.destroy(); pet = null; } return; }
  if (!pet) pet = new Pet();
  pet.el.querySelector('button').setAttribute('aria-label', tr('Погладить кота'));
  pet.setMotion(s.fx && !matchMedia('(prefers-reduced-motion: reduce)').matches);
}
export function petCheer(text) { if (pet) pet.joy(text); }
export const petForTest = () => pet;

class Pet {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'pet sitting';
    this.el.innerHTML = `<div class="pet-say" role="status"></div><div class="pet-z" aria-hidden="true"><i>z</i><i>z</i><i>z</i></div><button class="pet-body">${SVG}</button>`;
    document.body.appendChild(this.el);
    this.svg = this.el.querySelector('svg'); this.eyes = this.el.querySelector('.eyes');
    this.mode = 'sitting'; this.motion = null; this.timers = new Set(); this.pets = 0;
    this.dir = 1; this.y = 0; this.k = 1; this.perch = null;   // y: высота над низом окна, perch: на чём сидит
    const [a, b] = this.range(); this.x = a + (b - a) * 0.72; this.place();
    this.el.querySelector('button').addEventListener('click', () => this.stroke());
    this.on = [
      [window, 'pointermove', e => this.look(e), { passive: true }],
      [window, 'resize', () => { if (this.perch) this.follow(true); else if (!this.busy()) { this.x = this.clamp(this.x); this.place(); } }],
      [document, 'scroll', () => this.follow(true), { passive: true, capture: true }],
      [window, 'kd:view', () => { if (this.perch) this.drop(); }],   // сменили раздел: спрыгнуть
      // окно не в фокусе: кот садится и ждёт, начатый прыжок заканчивает
      [window, 'kd:away', () => {
        if (this.mode === 'jumping') return;
        this.clear();
        if (this.mode === 'climbing') { this.drop(); return; }
        if (this.mode === 'walking' || this.mode === 'washing') this.set('sitting');
        if (this.motion && !away()) this.later(() => this.next(), 1500);
      }],
    ];
    for (const [t, ...a] of this.on) t.addEventListener(...a);
  }
  destroy() {
    this.clear(); this.leave(); this.dead = true;
    for (const [t, ...a] of this.on) t.removeEventListener(...a);
    this.el.remove();
  }
  setMotion(v) {
    if (this.motion === v) return;
    this.motion = v; this.clear(); this.leave();
    this.y = 0; this.k = 1; this.x = this.clamp(this.x);
    this.set(isNight() ? 'sleeping' : 'sitting'); this.place();
    if (v) this.later(() => this.next(), 2500);
  }

  // По низу кот не заходит на боковую панель
  side() { const sb = document.querySelector('.sidebar'); return sb ? sb.getBoundingClientRect().right : 0; }
  range() { return [this.side() + 12, innerWidth - W - 16]; }
  clamp(x) { const [a, b] = this.range(); return Math.max(a, Math.min(Math.max(a, b), x)); }
  base() { return document.documentElement.classList.contains('w-drifts') ? 9 : 0; }   // сугробы внизу
  busy() { return this.mode === 'jumping' || this.mode === 'climbing'; }
  place() {
    this.el.style.transform = `translate(${this.x.toFixed(1)}px, ${(-this.y).toFixed(1)}px)`;
    this.el.style.setProperty('--k', this.k.toFixed(3));
  }
  turn(rot = 0) {
    const flip = this.dir < 0 && this.mode !== 'sitting' && this.mode !== 'washing';
    this.el.classList.toggle('left', flip);
    this.svg.style.transform = rot || flip ? `rotate(${rot.toFixed(1)}deg) scaleX(${flip ? -1 : 1})` : '';
  }
  set(mode, rot) {
    this.el.classList.remove(this.mode, 'still'); this.el.classList.add(mode);
    this.mode = mode; this.turn(rot);
    if (mode === 'sleeping') this.gaze(0, 0);
  }
  later(fn, ms) { const id = setTimeout(() => { this.timers.delete(id); if (!this.dead) fn(); }, ms); this.timers.add(id); }
  clear() {
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear(); cancelAnimationFrame(this.raf);
    this.el.classList.remove('joy', 'talk');
  }
  // Кадры движения: fn(секунды с прошлого кадра) возвращает true, когда закончено
  run(fn, done) {
    let last = 0;
    const step = t => {
      if (last && t - last < (this.mode === 'jumping' ? 15 : 22)) { this.raf = requestAnimationFrame(step); return; }   // не чаще 45 кадров в секунду, в прыжке 60
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t;
      if (fn(dt)) done(); else this.raf = requestAnimationFrame(step);
    };
    cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(step);
  }

  // Что делать дальше
  next() {
    if (!this.motion || away() || this.busy()) return;
    const r = Math.random(), night = isNight();
    if (this.perch) {
      if (this.mode !== 'sleeping' && r < (night ? 0.8 : 0.3)) this.rest('sleeping', 20000, 45000);
      else if (r < 0.55) this.rest('washing', 3500, 5500);
      else this.drop();
      return;
    }
    if (night ? r < 0.8 : r < 0.1) this.rest('sleeping', 25000, 60000);
    else if (r < 0.32 && this.mode !== 'sitting') this.rest('sitting', 5000, 12000);
    else if (r < 0.42) this.rest('washing', 3500, 5500);
    else if (r < 0.66) { const p = this.findPerch(); if (p) this.goTo(p); else this.walk(); }
    else if (r < 0.76) this.climbWall();
    else this.walk();
  }
  rest(mode, a, b) { this.set(mode); this.later(() => this.next(), rnd(a, b)); }
  walk() {
    const [a, b] = this.range();
    let to = rnd(a, b);
    if (Math.abs(to - this.x) < 80) to = this.clamp(this.x + (this.x > (a + b) / 2 ? -160 : 160));
    this.walkTo(to, () => this.rest('sitting', 5000, 12000));
  }
  walkTo(to, done, speed = SPEED) {
    to = this.clamp(to);
    if (Math.abs(to - this.x) < 6) { done(); return; }
    this.dir = to > this.x ? 1 : -1; this.set('walking');
    this.run(dt => { this.x += this.dir * speed * dt; this.place(); return (to - this.x) * this.dir <= 0; }, done);
  }

  // Прыжок по дуге. target() спрашивается каждый кадр: страницу могли прокрутить.
  jump(target, k, done) {
    const x0 = this.x, y0 = this.y, k0 = this.k, t0 = target(), dist = Math.hypot(t0.x - x0, t0.y - y0);
    const time = Math.max(0.42, Math.min(0.95, 0.34 + dist / 1000)), h = 24 + Math.min(70, dist * 0.14);
    if (Math.abs(t0.x - x0) > 4) this.dir = t0.x > x0 ? 1 : -1;
    this.set('jumping');
    let p = 0, was = y0, lean = 0;
    this.run(dt => {
      p = Math.min(1, p + dt / time);
      const t = target() || { x: this.x, y: 0 };
      this.x = x0 + (t.x - x0) * p; this.y = y0 + (t.y - y0) * p + h * 4 * p * (1 - p); this.k = k0 + (k - k0) * p;
      const v = dt ? (this.y - was) / dt : 0; was = this.y;
      lean += (Math.max(-24, Math.min(24, v / 18)) - lean) * 0.3;
      this.turn(-lean * this.dir); this.place();
      return p >= 1;
    }, done);
  }
  landed(ms = [3000, 8000]) {
    this.rest('sitting', ...ms);
    if (this.cheer) { const c = this.cheer; this.cheer = null; this.joy(c); }
  }
  // Спрыгнуть на пол с кнопки, карточки или стены
  drop() {
    this.clear(); this.leave();
    if (!this.motion) { this.y = 0; this.k = 1; this.x = this.clamp(this.x); this.place(); return; }
    const [a, b] = this.range(), way = this.x < a + 60 ? 1 : this.x > b - 60 ? -1 : Math.random() < 0.5 ? 1 : -1;
    const x = this.clamp(this.x + way * rnd(50, 130));
    this.jump(() => ({ x, y: 0 }), 1, () => this.landed());
  }

  // ---------- Стены ----------
  climbWall() {
    const right = this.x > (this.side() + innerWidth) / 2;
    this.climb(right, rnd(0.3, 0.75) * innerHeight, () => this.later(() => { const p = Math.random() < 0.5 && this.findPerch(right); if (p) this.hop(p); else this.drop(); }, rnd(900, 2600)));
  }
  // right: по правому краю окна, иначе по краю боковой панели
  climb(right, height, done) {
    const [a, b] = this.range();
    height = Math.min(height, innerHeight - TOP - H);
    this.walkTo(right ? b : a, () => {
      const wall = () => ({ x: right ? innerWidth - W / 2 - 31 : this.side() - W / 2 + 31, y: 26 });
      this.jump(wall, ON_WALL, () => {
        this.dir = right ? 1 : -1; this.set('climbing', right ? -90 : 90);
        let t = 0;
        this.run(dt => { t += dt; this.x = wall().x; this.y += CLIMB * (0.6 + 0.4 * Math.sin(t * 9)) * dt; this.place(); return this.y >= height; },
          () => { this.el.classList.add('still'); done(); });
      });
    }, SPEED * 1.6);
  }

  // ---------- Сидеть на кнопках и карточках ----------
  spot(p) {
    const r = p.el.isConnected && p.el.getBoundingClientRect();
    if (!r || !r.width || r.top < TOP || r.top > innerHeight - 40) return null;
    return { x: r.left + Math.min(p.dx, r.width - 8) - W / 2, y: innerHeight - this.base() - r.top - 3 };
  }
  // Место, где кот не закроет ни текст, ни кнопку. near: только рядом с этой стеной (true: правая)
  findPerch(near) {
    if (!document.querySelector('#view') || document.querySelector('.modal, .sync-screen')) return null;
    const els = [...document.querySelectorAll('#view .card, #view .btn, #view .seg, #view .switch, #view .date-tile, .nav-item, .me')].sort(() => Math.random() - 0.5);
    let tries = 60;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.top < TOP || r.top > innerHeight - 90 || r.left < 0 || r.right > innerWidth) continue;
      for (let i = 0; i < 3 && tries-- > 0; i++) {
        const p = { el, dx: r.width < 90 ? r.width / 2 : rnd(34, r.width - 34) }, x = r.left + p.dx, high = innerHeight - r.top > 240;
        const right = x > (this.side() + innerWidth) / 2, gap = Math.abs(x - (right ? innerWidth : this.side()));
        if ((high || near !== undefined) && gap > 460) continue;   // так далеко со стены не допрыгнуть
        if (near !== undefined && right !== near) continue;
        if (this.free(el, x, r.top)) return { ...p, high, right };
      }
    }
    return null;
  }
  free(el, x, top) {
    const at = (px, py) => document.elementsFromPoint(px, py).find(e => !this.el.contains(e));
    const own = at(x, top + 5);
    if (!own || !(el === own || el.contains(own))) return false;
    for (const dx of [-28, 0, 28]) for (const dy of [6, 26, 48]) {
      const e = at(x + dx, top - dy);
      if (!e || e.closest('button, a, input, textarea, canvas, svg, [role=checkbox], [role=switch]') || getComputedStyle(e).cursor === 'pointer') return false;
      for (const n of e.childNodes) {
        if (n.nodeType !== 3 || !n.data.trim()) continue;
        const range = document.createRange(); range.selectNodeContents(n);
        for (const q of range.getClientRects()) if (x + 34 > q.left && x - 34 < q.right && top - 56 < q.bottom && top > q.top) return false;
      }
    }
    return true;
  }
  goTo(p) {
    if (p.high) { const s = this.spot(p); this.climb(p.right, s.y, () => this.later(() => this.hop(p), 500)); return; }
    const s = this.spot(p);
    this.walkTo(s.x + (s.x > this.x ? -70 : 70), () => { this.set('sitting'); this.later(() => this.hop(p), 450); }, SPEED * 2);
  }
  hop(p) {
    if (!this.spot(p)) { if (this.y) this.drop(); else this.rest('sitting', 3000, 6000); return; }
    this.perch = p;
    this.jump(() => this.spot(p), ON_UI, () => {
      if (!this.spot(p)) { this.drop(); return; }
      this.watch = setInterval(() => this.follow(), 250);
      this.landed([12000, 30000]);
    });
  }
  leave() { clearInterval(this.watch); this.perch = null; }
  // Держаться за свою кнопку при прокрутке; спрыгнуть, если она исчезла или ушла с экрана
  follow(exact) {
    if (!this.perch || this.busy()) return;
    const s = this.spot(this.perch);
    if (!s || document.querySelector('.sync-screen')) { this.drop(); return; }
    if (!exact && Math.hypot(s.x - this.x, s.y - this.y) < 5) return;   // карточка чуть наклонилась за курсором
    this.x = s.x; this.y = s.y; this.place();
  }

  look(e) {
    if (this.mode === 'sleeping' || !this.motion) return;
    const dx = e.clientX - (this.x + W / 2), dy = e.clientY - (innerHeight - this.y - 50 * this.k), d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 120) * 1.5;
    if (this.mode === 'climbing') this.gaze(-dy / d * k, dx / d * k * this.dir);
    else this.gaze(dx / d * k * (this.el.classList.contains('left') ? -1 : 1), dy / d * k);
  }
  gaze(x, y) { this.eyes.style.setProperty('--ex', x.toFixed(2) + 'px'); this.eyes.style.setProperty('--ey', y.toFixed(2) + 'px'); }

  stroke() {
    const asleep = this.mode === 'sleeping';
    this.pets++;
    this.joy(asleep ? tr('Мр?.. Я не сплю') : this.pets % 3 === 0 ? this.advice() : [tr('Мур-р-р'), tr('Мяу!'), tr('Ещё!'), tr('Мрр ♥')][Math.floor(Math.random() * 4)]);
  }
  // Каждый третий раз кот напоминает о заданиях
  advice() {
    const days = (state.snapshot && state.snapshot.days) || {}, day = nextSchoolDay(days, todayKey());
    if (!day) return tr('Мур! Уроков впереди не вижу');
    const all = homeworkFor(days[day]), left = all.filter(h => !state.homeworkDone[h.id]).length;
    const when = daysBetween(todayKey(), day) === 1 ? tr('на завтра') : tr('на следующий учебный день');
    if (!all.length) return tr('Мур! Заданий {0} нет', when);
    return left ? tr('Мяу! Осталось {0} {1}', `${left} ${plural(left, 'задание', 'задания', 'заданий')}`, when) : tr('Все задания сделаны. Мур!');
  }
  joy(text) {
    if (this.busy()) { this.cheer = text; return; }   // порадуется, когда приземлится
    this.clear();
    this.set('sitting');
    const say = this.el.querySelector('.pet-say');
    say.textContent = tr(text || tr('Мур!'));
    say.classList.toggle('to-left', this.x > innerWidth - 400);   // облачко не выходит за край окна
    void this.el.offsetWidth;
    this.el.classList.add('joy', 'talk');
    if (this.motion) for (let i = 0; i < 4; i++) {
      const h = document.createElement('span');
      h.className = 'pet-heart'; h.textContent = '♥';
      h.style.cssText = `left:${rnd(18, 66)}px;animation-delay:${i * 130}ms;--dx:${rnd(-16, 16)}px`;
      this.el.appendChild(h); setTimeout(() => h.remove(), 1900);
    }
    this.later(() => this.el.classList.remove('joy'), 1800);
    this.later(() => this.el.classList.remove('talk'), 3200);
    this.later(() => this.next(), 5000);
  }
}
