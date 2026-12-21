// Экран «Синхронизация» поверх всего окна: пока он открыт, нажать ничего нельзя.
// Показывается при открытии программы и при обновлении по кнопке (app.js). Фоновое обновление его не вызывает.
import { startLoader } from './loader.js';
import { t } from './i18n.js';

const MIN_MS = 700;          // чтобы экран не мелькал
const STALL_MS = 60e3;       // если минуту ничего не происходит, не держим пользователя взаперти
let el = null, loader = null, since = 0, stall = 0;

export const syncShown = () => !!el;

export function showSync(motion) {
  if (el) return;
  since = Date.now();
  el = document.createElement('div');
  el.className = 'sync-screen';
  el.setAttribute('role', 'status');
  el.innerHTML = '<div class="ss-drag"></div><div class="ss-box"><b></b><canvas aria-hidden="true"></canvas><span></span></div>';
  el.querySelector('b').textContent = t('Синхронизация');
  document.body.appendChild(el);
  document.getElementById('root').inert = true;      // ни мышь, ни Tab не достанут до интерфейса
  if (document.activeElement) document.activeElement.blur();
  loader = startLoader(el.querySelector('canvas'), { motion });
  void el.offsetWidth; el.classList.add('on');
  stepSync(0.06, 'Загрузка дневника');
}

export function stepSync(p, text) {
  if (!el) return;
  loader.to(p);
  if (text) el.querySelector('span').textContent = t(text);
  clearTimeout(stall); stall = setTimeout(() => hideSync(true), STALL_MS);
}

export async function hideSync(now = false) {
  if (!el) return;
  const e = el, l = loader;
  clearTimeout(stall);
  if (!now) { l.done(); await new Promise(r => setTimeout(r, Math.max(350, MIN_MS - (Date.now() - since)))); }
  if (el !== e) return;
  el = loader = null;
  document.getElementById('root').inert = false;
  e.classList.remove('on');
  setTimeout(() => { l.stop(); e.remove(); }, 350);
}
