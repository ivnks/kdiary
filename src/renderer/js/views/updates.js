// Обновление программы: кнопка вверху окна и окно «Что нового» после обновления
import { html, mount, $ } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { openModal } from '../lib/modal.js';
import { toast } from '../lib/ui.js';
import { t as tr, lang, withYear, dm } from '../lib/i18n.js';
import { parseKey } from '../lib/format.js';
import { since } from '../lib/changelog.js';

// Плашка живёт вне разделов, поэтому видна и на экране входа
let pill = null, version = null;
export function showUpdate(v) {
  version = v || version;
  if (!version) return;
  if (!pill) { pill = document.createElement('div'); pill.className = 'update-pill'; pill.setAttribute('role', 'status'); document.body.appendChild(pill); }
  mount(pill, html`${icon('download', 'sm')}<span>${tr('Вышла версия {0}', version)}</span><button class="btn accent sm" data-up>Обновить программу</button><button class="btn icon sm quiet" data-later title="Позже">${icon('x', 'sm')}</button>`);
  $('[data-later]', pill).onclick = () => { pill.remove(); pill = version = null; };
  $('[data-up]', pill).onclick = async e => {
    const b = e.currentTarget;
    b.disabled = true; b.textContent = tr('Закрываем kDiary…');
    const r = await window.kd.installUpdate().catch(() => ({ ok: false }));
    if (r.ok) return;                     // программа сейчас закроется, дальше работает загрузчик
    toast(tr('Скачайте новую версию на открывшейся странице'), 'info', 5000);
    showUpdate();
  };
}

// Сервер kDiary не отвечает. Закрытая плашка вернётся только при следующем сбое.
let down = null, closed = false;
export function showServer(v) {
  if (!v) { if (down) down.remove(); down = null; closed = false; return; }
  if (closed) return;
  if (!down) { down = document.createElement('div'); down.className = 'update-pill server-pill'; down.setAttribute('role', 'status'); document.body.appendChild(down); }
  mount(down, html`${icon('alert', 'sm')}<span><b>Сервер kDiary временно недоступен.</b> Некоторые функции могут быть отключены.</span><button class="btn icon sm quiet" data-hide title="Закрыть">${icon('x', 'sm')}</button>`);
  $('[data-hide]', down).onclick = () => { down.remove(); down = null; closed = true; };
}

export function showWhatsNew(from, onClose) {
  const list = since(from);
  if (!list.length) { if (onClose) onClose(); return; }
  const m = openModal(html`
    <div class="wn-head"><span class="eyebrow">${from ? tr('kDiary обновлён') : tr('История версий')}</span><h2>Что нового</h2></div>
    <div class="wn-body selectable">${list.map(c => { const d = parseKey(c.date); return html`
      <section><div class="wn-ver"><b>${c.version}</b><span class="faint">${withYear(dm(d), d.getFullYear())}</span></div><ul>${c[lang].map(x => html`<li>${x}</li>`)}</ul></section>`; })}</div>
    <div class="wn-foot"><button class="btn accent" data-ok>Понятно</button></div>`, { cls: 'whatsnew', label: tr('Что нового'), onClose });
  $('[data-ok]', m.el).onclick = m.close;
}
