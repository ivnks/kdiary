'use strict';
// Генерирует мелодии заставки assets/startup-*.wav (node tools/make-sounds.js).
// Опорные моменты совпадают с анимацией в src/renderer/js/splash.js:
// 0.05 логотип, 0.85 подпись, 1.65 загрузка, 5.0 переход к приложению. Шаг сетки 0.2 с.
const fs = require('fs'), path = require('path');
const SR = 44100, LEN = 5.4, N = Math.round(SR * LEN), TAU = Math.PI * 2;
const hz = m => 440 * 2 ** ((m - 69) / 12);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const stereo = () => [new Float64Array(N), new Float64Array(N)];

// Пила без цифрового звона (polyBLEP)
function saw(ph, dt) {
  let v = 2 * ph - 1;
  if (ph < dt) { const t = ph / dt; v -= t + t - t * t - 1; } else if (ph > 1 - dt) { const t = (ph - 1) / dt; v -= t * t + t + t + 1; }
  return v;
}
// Фильтр нижних частот с резонансом (state variable), частоту можно менять на ходу
function lowpass() {
  let a = 0, b = 0;
  return (x, fc, q) => {
    const g = Math.tan(Math.PI * Math.min(fc, 16000) / SR), k = 1 / q, h = 1 / (1 + g * (g + k));
    const v1 = h * (a + g * (x - b)), v2 = b + g * v1;
    a = 2 * v1 - a; b = 2 * v2 - b;
    return v2;
  };
}

class Track {
  constructor() { this.dry = stereo(); this.rev = stereo(); this.dly = stereo(); seed = 7; }
  put(i, l, r, rev, dly) {
    this.dry[0][i] += l; this.dry[1][i] += r;
    this.rev[0][i] += l * rev; this.rev[1][i] += r * rev;
    this.dly[0][i] += l * dly; this.dly[1][i] += r * dly;
  }
  // Широкий аккорд: семь расстроенных пил на ноту, фильтр cut(t) открывает звук, amp(t) громкость
  chord(t0, t1, notes, { vol, cut, amp, q = 0.8, rev = 0.5, spread = 0.008 }) {
    const osc = notes.flatMap(m => Array.from({ length: 7 }, (_, i) => {
      const d = (i - 3) / 3;
      return { ph: rnd(), dt: hz(m) * (1 + d * spread) / SR, l: Math.sqrt((1 - d * 0.85) / 2), r: Math.sqrt((1 + d * 0.85) / 2) };
    }));
    const fl = lowpass(), fr = lowpass(), k = vol / Math.sqrt(osc.length);
    for (let i = Math.round(t0 * SR); i < Math.min(N, t1 * SR); i++) {
      const t = i / SR - t0; let l = 0, r = 0;
      for (const o of osc) { const v = saw(o.ph, o.dt); l += v * o.l; r += v * o.r; o.ph += o.dt; if (o.ph >= 1) o.ph -= 1; }
      const a = amp(t) * k, c = cut(t);
      this.put(i, fl(l, c, q) * a, fr(r, c, q) * a, rev, 0);
    }
  }
  // Мягкий синтезаторный щипок: фильтр быстро закрывается
  pluck(t0, m, { vol, pan = 0, decay = 0.28, bright = 3200, rev = 0.35, dly = 0.4 }) {
    const dt = hz(m) / SR, f = lowpass(); let p1 = 0, p2 = 0.3;
    const s0 = Math.round(t0 * SR), gl = Math.sqrt((1 - pan) / 2), gr = Math.sqrt((1 + pan) / 2);
    for (let i = 0; s0 + i < N && i < decay * 7 * SR; i++) {
      const t = i / SR, e = Math.min(1, t / 0.004) * Math.exp(-t / decay);
      const x = saw(p1, dt) * 0.5 + saw(p2, dt * 1.004) * 0.5 + Math.sin(TAU * hz(m) * t) * 0.6;
      p1 = (p1 + dt) % 1; p2 = (p2 + dt * 1.004) % 1;
      const v = f(x, 260 + bright * Math.exp(-t / (decay * 0.45)), 1.4) * e * vol;
      this.put(s0 + i, v * gl, v * gr, rev, dly);
    }
  }
  sub(t0, t1, m, vol, { attack = 0.03, release = 0.5, drive = 1.6 } = {}) {
    for (let i = Math.round(t0 * SR); i < Math.min(N, t1 * SR); i++) {
      const t = i / SR - t0, e = Math.min(1, t / attack) * clamp((t1 - t0 - t) / release, 0, 1);
      const v = Math.tanh(Math.sin(TAU * hz(m) * t) * drive) / drive * vol * e * 1.3;
      this.put(i, v, v, 0, 0);
    }
  }
  kick(t0, vol) {
    let ph = 0;
    for (let i = 0; i < 0.35 * SR; i++) {
      const t = i / SR, j = Math.round(t0 * SR) + i; if (j >= N) break;
      ph += (46 + 95 * Math.exp(-t / 0.028)) / SR;
      const v = Math.sin(TAU * ph) * Math.exp(-t / 0.11) * Math.min(1, t / 0.002) * vol;
      this.put(j, v, v, 0.04, 0);
    }
  }
  // Воздух: отфильтрованный шум, который нарастает к моменту t1
  air(t0, t1, vol, from, to) {
    const fl = lowpass(), fr = lowpass(), hl = lowpass(), hr = lowpass();
    for (let i = Math.round(t0 * SR); i < Math.min(N, (t1 + 0.35) * SR); i++) {
      const t = i / SR, k = clamp((t - t0) / (t1 - t0), 0, 1), e = t < t1 ? k * k : Math.exp(-(t - t1) / 0.08), c = from * (to / from) ** k;
      const a = rnd() * 2 - 1, b = rnd() * 2 - 1;
      this.put(i, (fl(a, c, 1) - hl(a, c * 0.4, 0.7)) * e * vol, (fr(b, c, 1) - hr(b, c * 0.4, 0.7)) * e * vol, 0.5, 0);
    }
  }
  hat(t0, vol, pan) {
    const f = lowpass();
    for (let i = 0; i < 0.07 * SR; i++) {
      const j = Math.round(t0 * SR) + i; if (j >= N) break;
      const x = rnd() * 2 - 1, v = (x - f(x, 7000, 0.7)) * Math.exp(-i / SR / 0.014) * vol;
      this.put(j, v * (1 - pan), v * (1 + pan), 0.15, 0.1);
    }
  }
  // Приглушение под удары, даёт «дыхание» электронной музыки
  duck(times, depth) {
    for (const bus of [this.dry, this.rev]) for (let i = 0; i < N; i++) {
      const t = i / SR, last = times.filter(x => x <= t).pop();
      if (last !== undefined) { const g = 1 - depth * Math.exp(-(t - last) / 0.13); bus[0][i] *= g; bus[1][i] *= g; }
    }
  }
  render(name, peakTo) {
    const out = stereo();
    // повторы крест-накрест, три шага сетки
    const d = Math.round(0.3 * SR), [a, b] = this.dly;
    for (let i = d; i < N; i++) { a[i] += b[i - d] * 0.45; b[i] += a[i - d] * 0.45; }
    for (let i = d; i < N; i++) { out[0][i] += b[i - d] * 0.6; out[1][i] += a[i - d] * 0.6; this.rev[0][i] += b[i - d] * 0.3; this.rev[1][i] += a[i - d] * 0.3; }
    reverb(this.rev, out);
    let peak = 0;
    for (const c of [0, 1]) {
      let hp = 0;
      for (let i = 0; i < N; i++) {
        let v = out[c][i] + this.dry[c][i];
        hp += (v - hp) * 0.0035; v -= hp;                      // убираем постоянную составляющую и гул
        out[c][i] = Math.tanh(v * 1.15) * Math.min(1, (N - i) / SR / 1.1) ** 1.6;
        peak = Math.max(peak, Math.abs(out[c][i]));
      }
    }
    const buf = Buffer.alloc(44 + N * 4);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
    buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
    buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
    for (let i = 0; i < N; i++) for (const c of [0, 1]) buf.writeInt16LE(Math.round(out[c][i] / peak * peakTo * 32767), 44 + i * 4 + c * 2);
    fs.writeFileSync(path.join(__dirname, '..', 'assets', `startup-${name}.wav`), buf);
  }
}

// Реверберация Freeverb: восемь гребенчатых и четыре фазовых фильтра на канал
function reverb(input, out, room = 0.86, damp = 0.35, wet = 0.055) {
  for (const c of [0, 1]) {
    const comb = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(n => ({ b: new Float64Array(n + c * 23), i: 0, s: 0 }));
    const all = [556, 441, 341, 225].map(n => ({ b: new Float64Array(n + c * 23), i: 0 }));
    for (let i = 0; i < N; i++) {
      const x = input[c][i] * 0.8 + input[1 - c][i] * 0.2; let y = 0;
      for (const f of comb) { const o = f.b[f.i]; f.s = o * (1 - damp) + f.s * damp; f.b[f.i] = x + f.s * room; f.i = (f.i + 1) % f.b.length; y += o; }
      for (const f of all) { const o = f.b[f.i], v = o - y; f.b[f.i] = y + o * 0.5; f.i = (f.i + 1) % f.b.length; y = v; }
      out[c][i] += y * wet;
    }
  }
}

const swell = (up, hold, down) => t => (t < up ? Math.sin(t / up * Math.PI / 2) ** 2 : t < up + hold ? 1 : Math.exp(-(t - up - hold) / down));

// «Рассвет»: широкий синтезаторный аккорд раскрывается из тишины, Dmaj9
{
  const s = new Track();
  s.sub(0.05, 1.7, 38, 0.3, { attack: 0.05, release: 0.9 });
  s.chord(0.05, 1.9, [50, 57, 61], { vol: 0.2, cut: t => 220 + 500 * t, amp: swell(0.5, 0.7, 0.3), rev: 0.7 });
  s.pluck(0.05, 69, { vol: 0.2, pan: -0.3, decay: 0.4, bright: 1500 });
  s.pluck(0.85, 76, { vol: 0.2, pan: 0.3, decay: 0.4, bright: 1800 });
  s.air(0.7, 1.65, 0.12, 500, 6000);
  s.sub(1.65, 5.2, 38, 0.42, { attack: 0.02, release: 2.4 });
  s.chord(1.65, 5.4, [50, 57, 61, 64, 66], { vol: 0.5, cut: t => 380 + 4200 * Math.exp(-((t - 0.75) ** 2) / 0.5), amp: swell(0.12, 1.3, 0.8), rev: 0.6 });
  [[2.45, 78], [2.65, 81], [2.85, 85], [3.25, 88]].forEach(([t, m], i) => s.pluck(t, m, { vol: 0.09, pan: i % 2 ? 0.6 : -0.6, decay: 0.3, bright: 2600, dly: 0.7 }));
  s.render('dawn', 0.55);
}

// «Пульс»: мягкий бит, глубокий бас и короткие щипки с эхом, Fm9
{
  const s = new Track(), beats = [0.05, 0.85, 1.65, 2.45, 3.25];
  s.chord(0.05, 3.3, [53, 56, 60, 63], { vol: 0.26, cut: t => 350 + 420 * t, amp: swell(0.4, 2.7, 0.2), rev: 0.5 });
  s.chord(3.25, 5.4, [53, 60, 63, 67], { vol: 0.42, cut: t => 500 + 2600 * Math.exp(-t / 0.7), amp: swell(0.02, 0.5, 0.7), rev: 0.7 });
  s.duck(beats, 0.65);
  beats.forEach((t, i) => s.kick(t, i === 4 ? 0.6 : 0.5));
  s.sub(0.05, 1.6, 41, 0.24, { release: 0.3 }); s.sub(1.65, 3.2, 37, 0.26, { release: 0.3 }); s.sub(3.25, 5.2, 41, 0.34, { release: 1.6 });
  [[0.85, 72], [1.25, 75], [1.65, 79], [1.85, 75], [2.25, 80], [2.45, 79], [2.65, 75], [3.05, 72], [3.25, 84]].forEach(([t, m], i) => s.pluck(t, m, { vol: 0.2, pan: i % 2 ? 0.45 : -0.45, decay: 0.16, bright: 3000, dly: 0.55 }));
  for (let t = 1.85; t < 3.2; t += 0.4) s.hat(t, 0.1, t % 0.8 > 0.4 ? 0.4 : -0.4);
  s.render('pulse', 0.6);
}

// «Неон»: разгоняющийся перебор и вспышка аккорда, Am9 и Fmaj9
{
  const s = new Track();
  s.sub(0.05, 1.6, 33, 0.3, { release: 0.3 }); s.sub(1.65, 3.2, 41 - 12, 0.32, { release: 0.3 }); s.sub(3.25, 5.2, 33, 0.42, { release: 1.7 });
  const arp = [57, 64, 67, 71, 72, 71, 67, 64, 57, 64, 69, 72, 76, 72, 69, 76];
  arp.forEach((m, i) => s.pluck(0.05 + i * 0.2, m + (i > 11 ? 12 : 0), { vol: 0.13 + i * 0.006, pan: Math.sin(i * 1.3) * 0.5, decay: 0.12 + i * 0.006, bright: 700 + i * 260, rev: 0.3, dly: 0.35 }));
  s.chord(1.65, 3.3, [53, 57, 60, 64], { vol: 0.24, cut: t => 300 + 900 * t * t, amp: swell(0.8, 0.8, 0.1), rev: 0.5 });
  s.air(2.0, 3.25, 0.16, 400, 9000);
  s.chord(3.25, 5.4, [57, 60, 64, 67, 71], { vol: 0.55, cut: t => 450 + 5200 * Math.exp(-t / 0.55), amp: swell(0.01, 0.4, 0.75), rev: 0.7, spread: 0.01 });
  s.kick(3.25, 0.5);
  s.pluck(3.25, 88, { vol: 0.12, decay: 0.4, bright: 4000, dly: 0.7 });
  s.render('neon', 0.58);
}
