'use strict';
// Собирает программу для сервера: сайт, сообщения о проблемах, статистика (только Windows): npm run dist:reports
// Результат: dist/reports/kDiary-Reports.exe, один файл, ставить ничего не нужно.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'dist', 'reports'), EXE = path.join(OUT, 'kDiary-Reports.exe');
const fw = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
fs.mkdirSync(OUT, { recursive: true });
execFileSync(path.join(fw, 'csc.exe'), ['/nologo', '/codepage:65001', '/utf8output', '/optimize', '/target:winexe', '/platform:anycpu', '/out:' + EXE,
  '/win32icon:' + path.join(ROOT, 'assets', 'icon.ico'), '/win32manifest:' + path.join(ROOT, 'setup', 'app.manifest'),
  ...fs.readdirSync(path.join(ROOT, 'server', 'site')).map(f => `/resource:${path.join(ROOT, 'server', 'site', f)},site/${f}`),
  ...['System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll', 'System.Web.Extensions.dll'].map(r => '/r:' + path.join(fw, r)), path.join(ROOT, 'server', 'Reports.cs')], { stdio: 'inherit' });
console.log(`Готово: ${EXE}, ${Math.round(fs.statSync(EXE).size / 1024)} КБ`);
