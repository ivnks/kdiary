// Окно поверх программы: закрывается крестиком, Esc и щелчком по фону. Пока открыто, остальное недоступно.
import { html, mount, $ } from './dom.js';
import { icon } from './icons.js';
import { hydrate } from './ui.js';

let open = null;
export const modalOpen = () => !!open;
export const closeModal = () => { if (open) open.close(); };

// onKey(e) вызывается для клавиш, кроме Esc. Возвращает { el, close }.
export function openModal(content, { cls = '', label = '', onClose, onKey } = {}) {
  if (open) open.close();
  const root = document.getElementById('root'), back = document.activeElement;
  const el = document.createElement('div');
  el.className = 'modal-back';
  mount(el, html`<div class="modal card ${cls}" role="dialog" aria-modal="true" aria-label="${label}" tabindex="-1"><button class="btn icon sm quiet modal-x" title="Закрыть">${icon('x', 'sm')}</button>${content}</div>`);
  const keys = e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); } else if (onKey) onKey(e);
  };
  function close() {
    if (open !== me) return;
    open = null;
    root.inert = false;
    removeEventListener('keydown', keys, true);
    el.classList.remove('on');
    setTimeout(() => el.remove(), 250);
    if (back && back.isConnected) back.focus({ preventScroll: true });
    if (onClose) onClose();
  }
  const me = open = { el, close };
  el.addEventListener('mousedown', e => { if (e.target === el) close(); });
  $('.modal-x', el).onclick = close;
  addEventListener('keydown', keys, true);
  document.body.appendChild(el);
  root.inert = true;
  hydrate(el);
  void el.offsetWidth; el.classList.add('on');
  $('.modal', el).focus({ preventScroll: true });
  return me;
}
