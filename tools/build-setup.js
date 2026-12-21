'use strict';
// Собирает загрузчик и то, что он скачивает (только Windows):
//   npm run dist:setup                         адрес берётся из package.json → repository
//   node tools/build-setup.js --base <https>   другой адрес папки с файлами
// Результат в dist/setup: kDiary-Setup.exe отдаётся людям, kDiary-win-x64.zip и latest.json
// выкладываются в GitHub Releases (последний релиз).
const { execFileSync, execSync } = require('child_process');
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const pkg = require('../package.json');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'dist', 'setup'), APP = path.join(ROOT, 'dist', 'win-unpacked');

// hook и test нужны только для самопроверки
function compile(baseUrl, exe, { name = 'kDiary', test = false, hook = '' } = {}) {
  const cfg = path.join(path.dirname(exe), 'Config.cs'), fw = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.writeFileSync(cfg, `static class Config { public const string Base = "${baseUrl}", Name = "${name}"; public static readonly bool Test = ${test}; public static void Hook(SetupWindow w) { ${hook} } }\n`);
  const refs = ['WPF\\PresentationFramework.dll', 'WPF\\PresentationCore.dll', 'WPF\\WindowsBase.dll', 'System.Xaml.dll', 'System.IO.Compression.dll', 'System.IO.Compression.FileSystem.dll', 'System.Core.dll', 'System.dll'];
  try {
    execFileSync(path.join(fw, 'csc.exe'), ['/nologo', '/codepage:65001', '/utf8output', '/optimize', '/target:winexe', '/platform:anycpu', '/out:' + exe,
      '/win32icon:' + path.join(ROOT, 'assets', 'icon.ico'), '/win32manifest:' + path.join(ROOT, 'setup', 'app.manifest'),
      ...refs.map(r => '/r:' + path.join(fw, r)), path.join(ROOT, 'setup', 'Setup.cs'), path.join(ROOT, 'setup', 'SetupWindow.cs'), cfg], { stdio: 'inherit' });
  } finally { fs.rmSync(cfg); }
}

function pack(out, from = APP) {
  const file = 'kDiary-win-x64.zip', zip = path.join(out, file);
  fs.mkdirSync(out, { recursive: true }); fs.rmSync(zip, { force: true });
  execFileSync('powershell', ['-NoProfile', '-Command', '$ErrorActionPreference="Stop"; Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:KD_FROM, $env:KD_TO)'], { env: { ...process.env, KD_FROM: from, KD_TO: zip }, stdio: 'inherit' });
  const m = { version: pkg.version, file, size: fs.statSync(zip).size, sha256: crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex') };
  fs.writeFileSync(path.join(out, 'latest.json'), JSON.stringify(m, null, 2));
  return m;
}

module.exports = { compile, pack };

if (require.main === module) {
  const i = process.argv.indexOf('--base');
  const repo = /github\.com[/:]([\w.-]+\/[\w.-]+?)(\.git)?$/.exec((pkg.repository && pkg.repository.url) || pkg.repository || '');
  const base = i > 0 ? process.argv[i + 1] : repo && `https://github.com/${repo[1]}/releases/latest/download/`;
  if (!base) { console.error('Не задан адрес загрузок: добавьте в package.json "repository": "https://github.com/имя/проект" или передайте --base.'); process.exit(1); }
  if (!/^https:\/\/[^"\\\s]+\/$/.test(base)) { console.error('Адрес должен начинаться с https:// и заканчиваться на /'); process.exit(1); }
  execSync('npx --yes electron-builder@26.18.0 --win dir --publish never', { cwd: ROOT, stdio: 'inherit' });
  const exe = path.join(OUT, 'kDiary-Setup.exe');
  compile(base, exe);
  fs.copyFileSync(exe, path.join(APP, 'Uninstall.exe'));   // удаляет и обновляет установленную программу
  const m = pack(OUT);
  console.log(`Готово: dist/setup, версия ${m.version}, архив ${Math.round(m.size / 1048576)} МБ, загрузчик ${Math.round(fs.statSync(exe).size / 1024)} КБ`);
}
