'use strict';
// Отчёт о проблеме: версия, настройки и последние ошибки. Сам никуда не отправляется: пользователь видит
// весь текст и нажимает «Отправить». Приёмник: server/Reports.cs, адрес в package.json → reportUrl. Имени, школы, оценок, писем и логина здесь нет.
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

const pkg = require('../../package.json');
// KDIARY_REPORT_URL нужен для проверки и действует только при запуске из исходников
function address() {
  const { app } = require('electron');
  const u = (app && !app.isPackaged && process.env.KDIARY_REPORT_URL) || pkg.reportUrl || '';
  return /^https:\/\/[\w.-]+$/.test(u) || (app && !app.isPackaged && /^http:\/\/127\.0\.0\.1:\d+$/.test(u)) ? u : null;
}
async function send(text, info) {
  const url = address();
  text = String(text || '').trim().slice(0, 1500);
  if (!url || !text) return { ok: false };
  try {
    const { net } = require('electron');
    const r = await net.fetch(url + '/report', { method: 'POST', credentials: 'omit', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, info }), signal: AbortSignal.timeout(20000) });
    if (r.status === 429) return { ok: false, busy: true };
    const id = r.ok ? Number((await r.json()).id) : 0;
    return id > 0 ? { ok: true, id } : { ok: false };
  } catch { return { ok: false }; }
}

module.exports = { add, build, clean, send, online: () => !!address() };
