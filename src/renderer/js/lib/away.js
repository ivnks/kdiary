// Окно не в фокусе: бесконечные анимации, снег и кот замирают, чтобы не занимать видеокарту.
// Данные, часы и появление нового содержимого работают как обычно.
let now = !document.hasFocus() || document.hidden;
export const away = () => now;

function check() {
  const v = !document.hasFocus() || document.hidden;
  document.documentElement.classList.toggle('away', v);
  if (v === now) return;
  now = v;
  dispatchEvent(new Event('kd:away'));
}
for (const ev of ['focus', 'blur']) addEventListener(ev, check);
document.addEventListener('visibilitychange', check);
check();
