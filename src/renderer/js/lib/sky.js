// «Живой фон»: цвет неба по высоте солнца над Ригой. Считается по часам компьютера, без интернета
// и геолокации. Картинка неподвижна и меняется раз в несколько минут, поэтому компьютер не нагружает.
const LAT = 56.95, LON = 24.1, RAD = Math.PI / 180;

// Высота солнца в градусах и поднимается ли оно
export function sun(date) {
  const d = date / 86400e3 - 10957.5, g = (357.529 + 0.98560028 * d) * RAD;
  const L = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const h = ((18.697374558 + 24.06570982441908 * d) * 15 + LON) * RAD - ra;
  return { alt: Math.asin(Math.sin(LAT * RAD) * Math.sin(dec) + Math.cos(LAT * RAD) * Math.cos(dec) * Math.cos(h)) / RAD, rising: Math.sin(h) < 0 };
}

// Высота солнца: верх неба, середина, горизонт
const NIGHT = [-14, [10, 16, 52], [16, 22, 58], [22, 26, 60]], DAY = [10, [38, 104, 180], [70, 140, 205], [130, 180, 220]];
const MORNING = [NIGHT, [-5, [34, 44, 104], [120, 72, 134], [206, 104, 128]], [1, [62, 92, 156], [196, 130, 156], [250, 178, 132]], DAY];
const EVENING = [NIGHT, [-5, [30, 34, 92], [124, 52, 104], [214, 92, 66]], [1, [66, 70, 140], [204, 98, 98], [252, 160, 76]], DAY];

export function skyColors({ alt, rising }) {
  const p = rising ? MORNING : EVENING;
  if (alt <= p[0][0]) return p[0].slice(1);
  const i = p.findIndex(x => x[0] >= alt);
  if (i < 0) return DAY.slice(1);
  const a = p[i - 1], b = p[i], t = (alt - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((c, k) => c.map((v, j) => Math.round(v + (b[k + 1][j] - v) * t)));
}

function stars() {
  let seed = 11, out = '';
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) out += `<circle cx="${(rnd() * 900).toFixed(1)}" cy="${(rnd() * 600).toFixed(1)}" r="${(0.4 + rnd() * rnd() * 1.1).toFixed(2)}" opacity="${(0.3 + rnd() * 0.7).toFixed(2)}"/>`;
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" fill="#fff">${out}</svg>`)}")`;
}

let el = null, drawn = '';
export function applySky(s, now = new Date()) {
  document.documentElement.classList.toggle('has-sky', !!s.sky);
  if (!s.sky) { if (el) el.remove(); el = null; drawn = ''; return; }
  if (!el) {
    el = document.createElement('div'); el.className = 'sky'; el.appendChild(document.createElement('i'));
    el.firstChild.style.backgroundImage = stars();
    document.querySelector('.backdrop').appendChild(el);
  }
  const p = sun(now), [a, b, c] = skyColors(p).map(x => `rgb(${x.join(' ')})`), dark = Math.max(0, Math.min(1, (-2 - p.alt) / 10)).toFixed(2);
  const sig = [a, b, c, dark].join();
  if (sig === drawn) return;
  drawn = sig;
  el.style.backgroundImage = `linear-gradient(180deg, ${a}, ${b} 42%, ${c} 78%)`;
  el.style.setProperty('--dark', dark);
}
