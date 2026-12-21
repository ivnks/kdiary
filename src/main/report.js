'use strict';
// Отчёт о проблеме: версия, настройки и последние ошибки. Сам никуда не отправляется: пользователь видит
// весь текст и решает, куда его отдать. Имени, школы, оценок, писем и логина здесь нет.
const MAX = 15;
const errors = [];

// Убирает из текста ошибки то, что может указывать на человека
function clean(s) {
  return String(s || '')
    .replace(/(https?:\/\/[^\s"'<>?#]+)[?#][^\s"'<>]*/gi, '$1')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<почта>')
    .replace(/\b([A-Za-z]:)?[\\/]+(Users|home)[\\/]+[^\\/\r\n:"']+/gi, '<папка>')
    .replace(/\beyJ[\w.-]{10,}/g, '<токен>')
    .replace(/\b(bearer|token|password|pass|authorization)\b\s*[:=]?\s*\S+/gi, '$1 <скрыто>')
    .replace(/[0-9a-f]{8}-[0-9a-f-]{20,}/gi, '<id>')
    .replace(/\d{5,}/g, '<число>')
    .slice(0, 300);
}

function add(where, message, now = new Date()) {
  const text = clean(message);
  if (!text) return;
  const last = errors[errors.length - 1];
  if (last && last.text === text && last.where === where) { last.n++; return; }
  errors.push({ time: now.toTimeString().slice(0, 5), where, text, n: 1 });
  if (errors.length > MAX) errors.shift();
}

const SHOW = ['lang', 'theme', 'textSize', 'fx', 'sky', 'winter', 'pet', 'notify', 'tray', 'refreshMinutes', 'updates'];
function build({ version, os, electron, window, settings, status, fetchedAt }, now = new Date()) {
  const age = fetchedAt ? Math.round((now - Date.parse(fetchedAt)) / 60e3) + ' min' : '-';
  return [
    `kDiary ${version}, ${os}, Electron ${electron}`,
    `window: ${window}`,
    `settings: ${SHOW.map(k => `${k}=${settings[k]}`).join(', ')}`,
    `sync: ${status}, last data: ${age}`,
    'errors:' + (errors.length ? '' : ' -'),
    ...errors.map(e => `  ${e.time} ${e.where}: ${e.text}${e.n > 1 ? ` (x${e.n})` : ''}`),
  ].join('\n');
}

module.exports = { add, build, clean };
