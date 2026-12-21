// Тихие звуки нажатий. Синтезируются на лету, файлов нет.
import { state } from '../app.js';

const VOLUME = 0.045;
let ac = null, idle = 0;

// from → to: скольжение тона в Гц, len: длительность в секундах
function blip(from, to, len, vol = 1) {
  const t = ac.currentTime + 0.005, o = ac.createOscillator(), g = ac.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(VOLUME * vol, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ac.destination);
  o.start(t); o.stop(t + len + 0.02);
}
const SOUNDS = {
  tap: () => blip(760, 520, 0.05),
  nav: () => blip(480, 640, 0.07),
  on: () => blip(520, 880, 0.09),
  off: () => blip(700, 420, 0.09),
  pet: () => blip(620, 1050, 0.14, 0.9),
};

export async function play(name) {
  try {
    if (!ac) ac = new AudioContext();
    if (ac.state !== 'running') await ac.resume();
    SOUNDS[name]();
    // без дела звуковое устройство не держим
    clearTimeout(idle); idle = setTimeout(() => ac.suspend(), 3000);
  } catch { /* нет звукового устройства: работаем молча */ }
}

const CLICKABLE = 'button, a, [role=button], [role=checkbox], [data-hw], [data-news], .sync';
function kind(el) {
  if (el.matches('.switch')) return el.getAttribute('aria-checked') === 'true' ? 'off' : 'on';
  if (el.matches('[data-hw]')) return el.classList.contains('done') ? 'off' : 'on';
  if (el.matches('.nav-item')) return 'nav';
  if (el.matches('.pet-body')) return 'pet';
  return 'tap';
}
// На фазе погружения: состояние переключателя ещё старое, по нему видно направление
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest(CLICKABLE);
  if (!el) return;
  const turnsOn = el.dataset.key === 'clicks' && el.getAttribute('aria-checked') !== 'true';
  if (state.settings.clicks || turnsOn) play(kind(el));
}, true);
