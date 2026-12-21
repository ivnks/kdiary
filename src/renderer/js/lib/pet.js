// Кот внизу окна: гуляет, сидит, спит ночью, следит глазами за курсором, мурчит от клика.
// Кликабелен только сам кот, остальной слой пропускает нажатия.
import { state } from '../app.js';
import { homeworkFor, nextSchoolDay } from '../views/common.js';
import { t as tr } from './i18n.js';
import { away } from './away.js';
import { todayKey, daysBetween, plural } from './format.js';

const W = 92, SPEED = 46;                 // ширина кота в px и скорость шага в px/с
const rnd = (a, b) => a + Math.random() * (b - a);
const isNight = () => { const h = new Date().getHours(); return h >= 22 || h < 6; };

const SVG = `<svg viewBox="0 0 96 84" width="${W}" height="80">
  <ellipse class="shadow" cx="46" cy="80" rx="30" ry="3"/>
  <g class="pose walk">
    <path class="tail" d="M20 54C6 52 3 38 9 28"/>
    <g class="legs far"><rect class="l1" x="26" y="60" width="8" height="19" rx="4"/><rect class="l2" x="54" y="60" width="8" height="19" rx="4"/></g>
    <ellipse class="fur" cx="42" cy="56" rx="27" ry="15"/>
    <path class="stripe" d="M30 44q2 5 0 10M39 43q2 5 0 10M48 43q2 5 0 10"/>
    <g class="legs"><rect class="l2" x="19" y="61" width="8" height="18" rx="4"/><rect class="l1" x="47" y="61" width="8" height="18" rx="4"/></g>
  </g>
  <g class="pose sit">
    <path class="tail" d="M58 74C76 78 84 66 76 56"/>
    <path class="fur" d="M46 40C62 40 68 60 67 72Q66 80 56 80H36Q26 80 25 72C24 60 30 40 46 40Z"/>
    <ellipse class="cream" cx="46" cy="64" rx="10" ry="12"/>
    <path class="stripe" d="M28 62q5 1 7 4M64 62q-5 1-7 4"/>
    <ellipse class="paw" cx="39" cy="77" rx="7" ry="4"/><ellipse class="paw" cx="53" cy="77" rx="7" ry="4"/>
  </g>
  <g class="pose sleep">
    <path class="fur" d="M12 72C12 54 28 47 46 47S82 55 82 71Q82 80 70 80H24Q12 80 12 72Z"/>
    <path class="stripe" d="M28 53q3 6 1 11M38 50q3 6 1 11"/>
    <path class="tail" d="M18 75C28 81 44 76 52 77"/>
  </g>
  <g class="head"><g class="tilt">
    <path class="fur" d="M-19-6L-17-24Q-16-27-13-25L-3-16ZM19-6L17-24Q16-27 13-25L3-16Z"/>
    <path class="ear" d="M-15-12L-14-20L-8-15ZM15-12L14-20L8-15Z"/>
    <ellipse class="fur" rx="21" ry="17.5"/>
    <path class="stripe" d="M0-16v5M-6-15l1 4M6-15l-1 4"/>
    <ellipse class="cream" cy="7" rx="9" ry="6.5"/>
    <g class="eyes"><ellipse cx="-9" cy="0" rx="3.3" ry="4.2"/><ellipse cx="9" cy="0" rx="3.3" ry="4.2"/><circle class="hl" cx="-7.9" cy="-1.6" r="1.3"/><circle class="hl" cx="10.1" cy="-1.6" r="1.3"/></g>
    <path class="line closed" d="M-13 0q4 4 8 0M5 0q4 4 8 0"/><path class="line glad" d="M-13 2q4-5 8 0M5 2q4-5 8 0"/>
    <path class="nose" d="M-2 4.5h4L0 7Z"/><path class="line" d="M0 7q-1 3.5-4 2.5M0 7q1 3.5 4 2.5"/>
    <ellipse class="blush" cx="-14" cy="6" rx="3.2" ry="2"/><ellipse class="blush" cx="14" cy="6" rx="3.2" ry="2"/>
    <path class="whisk" d="M-17 3l-9-2M-17 6l-9 1M17 3l9-2M17 6l9 1"/>
    <g class="cap"><path fill="#d8343c" d="M-13-14C-9-29 6-33 16-24L19-18Q12-21 11-14Z"/><rect x="-15" y="-17" width="28" height="6" rx="3" fill="#fff"/><circle cx="19" cy="-17" r="3.5" fill="#fff"/></g>
  </g></g>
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

class Pet {
  constructor() {
    this.el = document.createElement('div');
    this.el.className = 'pet sitting';
    this.el.innerHTML = `<div class="pet-say" role="status"></div><div class="pet-z" aria-hidden="true"><i>z</i><i>z</i><i>z</i></div><button class="pet-body">${SVG}</button>`;
    document.body.appendChild(this.el);
    this.eyes = this.el.querySelector('.eyes');
    this.dir = 1; this.mode = 'sitting'; this.motion = null; this.timers = new Set(); this.pets = 0;
    const [a, b] = this.range(); this.x = a + (b - a) * 0.72; this.place();
    this.el.querySelector('button').addEventListener('click', () => this.stroke());
    this._move = e => this.look(e);
    this._size = () => { this.x = this.clamp(this.x); this.place(); };
    addEventListener('pointermove', this._move, { passive: true }); addEventListener('resize', this._size);
    // окно не в фокусе: кот садится и ждёт
    this._away = () => { this.clear(); if (this.mode === 'walking') this.set('sitting'); if (this.motion && !away()) this.later(() => this.next(), 1500); };
    addEventListener('kd:away', this._away);
  }
  destroy() {
    this.clear(); this.dead = true;
    removeEventListener('pointermove', this._move); removeEventListener('resize', this._size); removeEventListener('kd:away', this._away);
    this.el.remove();
  }
  setMotion(v) {
    if (this.motion === v) return;
    this.motion = v; this.clear();
    this.set(isNight() ? 'sleeping' : 'sitting');
    if (v) this.later(() => this.next(), 2500);
  }

  // Кот не заходит на боковую панель
  range() { const sb = document.querySelector('.sidebar'); return [(sb ? sb.getBoundingClientRect().right : 0) + 12, innerWidth - W - 16]; }
  clamp(x) { const [a, b] = this.range(); return Math.max(a, Math.min(Math.max(a, b), x)); }
  place() { this.el.style.transform = `translateX(${this.x.toFixed(1)}px)`; }
  set(mode) {
    this.mode = mode;
    this.el.classList.remove('walking', 'sitting', 'sleeping'); this.el.classList.add(mode);
    if (mode === 'sleeping') this.eyes.style.transform = '';
  }
  later(fn, ms) { const id = setTimeout(() => { this.timers.delete(id); if (!this.dead) fn(); }, ms); this.timers.add(id); }
  clear() {
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear(); cancelAnimationFrame(this.raf);
    this.el.classList.remove('joy', 'talk');
  }

  // Что делать дальше
  next() {
    if (!this.motion || away()) return;
    const r = Math.random();
    if (isNight() ? r < 0.85 : r < 0.12) { this.set('sleeping'); this.later(() => this.next(), rnd(25000, 60000)); }
    else if (r < 0.5 && this.mode !== 'sitting') { this.set('sitting'); this.later(() => this.next(), rnd(5000, 12000)); }
    else this.walk();
  }
  walk() {
    const [a, b] = this.range();
    let to = rnd(a, b);
    if (Math.abs(to - this.x) < 80) to = this.clamp(this.x + (this.x > (a + b) / 2 ? -160 : 160));
    if (Math.abs(to - this.x) < 20) { this.set('sitting'); this.later(() => this.next(), 6000); return; }
    this.dir = to > this.x ? 1 : -1;
    this.el.classList.toggle('left', this.dir < 0);
    this.set('walking');
    let last = 0;
    const step = t => {
      if (last && t - last < 22) { this.raf = requestAnimationFrame(step); return; }   // не чаще 45 кадров в секунду
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t;
      this.x += this.dir * SPEED * dt; this.place();
      if ((to - this.x) * this.dir <= 0) { this.set('sitting'); this.later(() => this.next(), rnd(5000, 12000)); }
      else this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }

  look(e) {
    if (this.mode === 'sleeping' || !this.motion) return;
    const dx = e.clientX - (this.x + W / 2), dy = e.clientY - (innerHeight - 50), d = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, d / 120) * 1.8;
    const flip = this.el.classList.contains('left') && this.mode === 'walking' ? -1 : 1;
    this.eyes.style.transform = `translate(${(dx / d * k * flip).toFixed(2)}px, ${(dy / d * k).toFixed(2)}px)`;
  }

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
