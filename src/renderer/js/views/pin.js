// Окна «Настроить PIN-код» и «Удалить PIN-код». Сам код проверяет и хранит главный процесс.
import { html, $, $$ } from '../lib/dom.js';
import { openModal } from '../lib/modal.js';
import { toast } from '../lib/ui.js';
import { t as tr } from '../lib/i18n.js';

const field = (id, label) => html`<label class="pin-field"><span>${tr(label)}</span><input class="field pin" id="${id}" type="password" inputmode="numeric" maxlength="8" autocomplete="off"></label>`;

// submit(значения) возвращает текст ошибки или null, если всё получилось
function panel(title, text, fields, button, submit) {
  const m = openModal(html`<h2>${tr(title)}</h2><p class="faint">${tr(text)}</p>${fields}
    <p class="lock-msg" role="alert"></p>
    <div class="share-btns"><button class="btn quiet" data-cancel>Отмена</button><button class="btn accent" data-ok>${tr(button)}</button></div>`, { cls: 'pin-panel', label: tr(title) });
  const inputs = $$('input', m.el), ok = $('[data-ok]', m.el), msg = $('.lock-msg', m.el);
  const go = async () => {
    if (ok.disabled) return;
    ok.disabled = true;
    const err = await submit(inputs.map(i => i.value));
    ok.disabled = false;
    if (!err) { m.close(); return; }
    msg.textContent = err;
    const last = inputs[inputs.length - 1];
    last.value = ''; last.classList.remove('bad'); void last.offsetWidth; last.classList.add('bad'); last.focus();
  };
  inputs.forEach((x, i) => {
    x.oninput = () => { x.value = x.value.replace(/\D/g, ''); msg.textContent = ''; };
    x.onkeydown = e => { if (e.key !== 'Enter') return; e.preventDefault(); if (inputs[i + 1]) inputs[i + 1].focus(); else go(); };
  });
  $('[data-cancel]', m.el).onclick = m.close;
  ok.onclick = go;
  inputs[0].focus();
}

export function openPinSetup(done) {
  panel('Настроить PIN-код', 'Придумайте код от 4 до 8 цифр.', html`${field('pin1', 'PIN-код')}${field('pin2', 'Повторите PIN')}`, 'Включить', async ([a, b]) => {
    if (!/^\d{4,8}$/.test(a)) return tr('PIN: от 4 до 8 цифр');
    if (a !== b) return tr('PIN-коды не совпадают');
    const r = await window.kd.setPin(a);
    if (!r.ok) return tr('Не удалось сохранить PIN');
    done(r.lock); toast('PIN-код включён', 'ok');
    return null;
  });
}

export function openPinRemove(done) {
  panel('Удалить PIN-код?', 'kDiary будет открываться без кода. Для подтверждения введите текущий PIN.', field('pinNow', 'PIN-код'), 'Удалить', async ([a]) => {
    const r = await window.kd.clearPin(a);
    if (!r.ok) return r.wait ? tr('Слишком много попыток. Подождите {0}', tr('{0} мин', Math.ceil(r.wait / 60e3))) : tr('Неверный PIN');
    done(r.lock); toast('PIN-код удалён', 'ok');
    return null;
  });
}
