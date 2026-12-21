'use strict';
// Обновление kDiary. Проверяет latest.json последнего релиза на GitHub: личные данные не отправляются.
// Само обновление ставит загрузчик (setup/Setup.cs): он лежит в папке программы как Uninstall.exe,
// дожидается закрытия kDiary, скачивает архив, сверяет SHA-256 и запускает новую версию.
const { app, net, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const pkg = require('../../package.json');

const REPO = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(pkg.repository || '') ? pkg.repository : null;
const BASE = pkg.updateBase || (REPO && REPO + '/releases/latest/download/');   // updateBase бывает только в проверочной сборке
const EVERY = 6 * 3600e3, AFTER_START = 8e3;

const parse = v => { const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '')); return m && m.slice(1).map(Number); };
// a новее b
function newer(a, b) {
  const x = parse(a), y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

let found = null;       // версия, до которой можно обновиться
let timer = null, busy = false;

async function check(onFound) {
  if (!BASE || busy || !net.isOnline()) return found;
  busy = true;
  try {
    const r = await net.fetch(BASE + 'latest.json', { cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(20000) });
    const v = r.ok ? (await r.json()).version : null;
    if (newer(v, app.getVersion()) && v !== found) { found = v; onFound(v); }
  } catch { /* нет сети или GitHub недоступен: проверим в следующий раз */ }
  finally { busy = false; }
  return found;
}

// enabled() спрашивается перед каждой проверкой, поэтому выключатель в настройках действует сразу
function start(enabled, onFound) {
  if (!app.isPackaged) return;
  const run = () => { if (enabled()) check(onFound); };
  setTimeout(run, AFTER_START);
  timer = timer || setInterval(run, EVERY);
}

const helper = () => path.join(path.dirname(process.execPath), 'Uninstall.exe');
const canInstall = () => app.isPackaged && process.platform === 'win32' && fs.existsSync(helper());

// true: загрузчик запущен, программу пора закрывать. false: открыта страница загрузки.
async function install(lang) {
  if (!found) return false;
  if (canInstall()) {
    const ok = await new Promise(res => {
      const p = spawn(helper(), ['--update', '--lang=' + lang], { detached: true, stdio: 'ignore', cwd: app.getPath('temp') });
      p.once('spawn', () => { p.unref(); res(true); });
      p.once('error', () => res(false));
    });
    if (ok) return true;
  }
  if (REPO) shell.openExternal(REPO + '/releases/latest');
  return false;
}

module.exports = { start, check, install, newer, available: () => found };
