// Экран PIN-кода. Данные дневника сюда не попадают: главный процесс отдаёт их только после верного кода.
import { html, mount, $ } from '../lib/dom.js';
import { icon, brandMark } from '../lib/icons.js';
import { t as tr } from '../lib/i18n.js';

let root = null, ctx = null, timer = null, forgot = false;

export function render(r, c) { root = r; ctx = c; forgot = false; draw(); }
export function destroy() { clearInterval(timer); root = null; }
export function redraw() { if (root) draw(); }

function draw() {
  clearInterval(timer);
  mount(root, html`<div class="titlebar"></div>
    <div class="lock"><div class="lock-card">
      ${brandMark()}
      ${forgot ? html`<h2>Забыли PIN?</h2>
        <p class="faint">PIN нельзя восстановить. Можно выйти из аккаунта: PIN, пароль автовхода и сохранённый дневник удалятся с этого компьютера, и нужно будет снова войти через e-klase.</p>
        <button class="btn accent lg" data-out>Выйти из аккаунта</button><button class="btn quiet" data-back>Назад</button>`
      : html`<h2>Введите PIN-код</h2>
        <input class="field pin" id="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="off" aria-label="PIN-код">
        <p class="lock-msg" role="status"></p>
        <button class="btn quiet sm" data-forgot>${icon('lock', 'sm')}Забыли PIN?</button>`}
    </div></div>`);
  if (forgot) {
    $('[data-back]', root).onclick = () => { forgot = false; draw(); };
    $('[data-out]', root).onclick = () => ctx.forgot();
    return;
  }
  $('[data-forgot]', root).onclick = () => { forgot = true; draw(); };
  const input = $('#pin', root);
  input.oninput = () => { input.value = input.value.replace(/\D/g, ''); if (input.value.length === ctx.state.lock.length) submit(input); };
  input.onkeydown = e => { if (e.key === 'Enter' && input.value) submit(input); };
  input.focus();
  if (ctx.state.lock.wait) wait(input, ctx.state.lock.wait);
}

async function submit(input) {
  if (input.disabled) return;
  input.disabled = true;
  const r = await window.kd.unlock(input.value);
  if (!root) return;
  if (r.ok) { ctx.unlocked(r); return; }
  input.value = ''; input.disabled = false;
  input.classList.remove('bad'); void input.offsetWidth; input.classList.add('bad');
  if (r.wait) wait(input, r.wait); else { $('.lock-msg', root).textContent = tr('Неверный PIN'); input.focus(); }
}

function wait(input, ms) {
  const end = Date.now() + ms, msg = $('.lock-msg', root);
  input.disabled = true;
  const tick = () => {
    const s = Math.ceil((end - Date.now()) / 1000);
    if (s > 0) { msg.textContent = tr('Слишком много попыток. Подождите {0}', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); return; }
    clearInterval(timer); msg.textContent = ''; input.disabled = false; input.focus();
  };
  clearInterval(timer); timer = setInterval(tick, 1000); tick();
}
