// Форматирование дат, времени и оценок на языке интерфейса
import { t as tr, dm, dec, plural, WEEKDAYS, WEEKDAYS_SHORT, MONTHS, MONTHS_GEN, MONTHS_NOM, MONTHS_SHORT } from './i18n.js';
export { tr, plural, WEEKDAYS, WEEKDAYS_SHORT, MONTHS, MONTHS_GEN, MONTHS_NOM, MONTHS_SHORT };
export const pad = n => String(n).padStart(2, '0');
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = k => { const [y, m, d] = String(k).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const mondayOf = d => addDays(d, -((d.getDay() + 6) % 7));
export const todayKey = () => dayKey(new Date());

export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function daysBetween(fromKey, toKey) {
  return Math.round((parseKey(toKey) - parseKey(fromKey)) / 86400000);
}

export function relDay(key) {
  const n = daysBetween(todayKey(), key);
  if (n === 0) return tr('сегодня');
  if (n === 1) return tr('завтра');
  if (n === -1) return tr('вчера');
  const days = `${Math.abs(n)} ${plural(n, 'день', 'дня', 'дней')}`;
  return n > 0 ? tr('через {0}', days) : tr('{0} назад', days);
}

export const fmtDate = key => dm(parseKey(key));

export function fmtTime(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtAgo(iso) {
  const t = Date.parse(iso);
  if (!t) return '';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return tr('только что');
  const m = Math.round(s / 60);
  if (m < 60) return tr('{0} мин назад', m);
  const h = Math.round(m / 60);
  if (h < 24) return tr('{0} ч назад', h);
  const d = new Date(t);
  return `${dm(d, true)}, ${fmtTime(iso)}`;
}

export function fmtMailDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const k = dayKey(d);
  if (k === todayKey()) return fmtTime(iso);
  if (daysBetween(k, todayKey()) === 1) return tr('вчера');
  if (d.getFullYear() === new Date().getFullYear()) return dm(d, true);
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function fmtSize(b) {
  if (!b) return '';
  if (b < 1024) return `${b} ${tr('Б')}`;
  if (b < 1048576) return `${Math.round(b / 1024)} ${tr('КБ')}`;
  return `${dec((b / 1048576).toFixed(1))} ${tr('МБ')}`;
}

// Класс оценки по 10-балльной системе
export function gradeClass(g) {
  if (!g) return 'g-na';
  if (g.isNonAttendance) return 'g-na';
  const n = g.numeric != null ? g.numeric : (/^\d{1,2}$/.test(g.value) ? Number(g.value) : null);
  if (n == null) return 'g-na';
  if (n >= 9) return 'g-hi';
  if (n >= 6) return 'g-mid';
  if (n >= 4) return 'g-lo';
  return 'g-bad';
}

export function average(list) {
  const nums = list.map(g => g.numeric).filter(n => n != null);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}
export const fmtAvg = n => (n == null ? '—' : dec(n.toFixed(1)));

export function firstName(user) {
  return (user && (user.firstName || (user.name || '').split(' ')[0])) || '';
}

// Приветствие по времени суток
export function greeting(d = new Date()) {
  const h = d.getHours();
  if (h < 5) return tr('Доброй ночи');
  if (h < 12) return tr('Доброе утро');
  if (h < 18) return tr('Добрый день');
  return tr('Добрый вечер');
}

export const toMinutes = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
