// Заставка: анимация синхронизирована с мелодией startup-*.wav (по времени звука)
import { DotMatrix } from './lib/dotmatrix.js';
import { startLoader } from './lib/loader.js';
import { t } from './lib/i18n.js';
import { startParticles } from './lib/particles.js';

const NOTE1 = 0.05;    // 1-я нота: появляется kDiary
const NOTE2 = 0.85;    // 2-я нота: заголовок вверх + подпись
const LOADER = 1.65;    // индикатор загрузки
const DONE_AT = 5.0;   // конец мелодии: переход к приложению

const $ = id => document.getElementById(id);
const snd = $('snd');
let settings = { sound: true, fx: true };
let clock = null, started = false, finished = false;
let statusText = 'Запуск';

// Доля пути для каждого этапа загрузки (сообщения приходят из главного процесса)
const STAGES = { 'Проверка сессии e-klase': 0.3, 'Загрузка дневника': 0.55, 'Загрузка предметов и контрольных': 0.8, 'Данные обновлены': 0.92 };
let loader = null, progress = 0.12;

function setStatus(msg) {
  if (!msg || msg === statusText) return;
  statusText = msg;
  progress = Math.max(progress, STAGES[msg] || 0);
  if (loader) loader.to(progress);
  const el = $('status');
  el.classList.add('swap');
  setTimeout(() => { el.textContent = t(statusText); el.classList.remove('swap'); }, 200);
}

const steps = [
  { t: NOTE1, run() {
    $('title').classList.add('show'); $('glow').classList.add('on');
    new DotMatrix($('logo'), { text: 'kDiary', height: 74, color: i => (i === 0 ? '--text' : '--accent-2'), gap: 1 });
  } },
  { t: NOTE2, run() { $('title').classList.add('up'); $('sub').classList.add('show'); } },
  { t: LOADER, run() { $('loader').classList.add('show'); loader = startLoader($('wave'), { motion: settings.fx }); loader.to(progress); $('status').textContent = t(statusText); } },
  { t: DONE_AT, run() { finish(); } },
];

function tick() {
  const now = clock();
  for (const s of steps) if (!s.done && now >= s.t) { s.done = true; s.run(); }
  if (steps.some(s => !s.done)) requestAnimationFrame(tick);
}

function start(useAudio) {
  if (started) return; started = true;
  if (useAudio) clock = () => snd.currentTime;               // строго по звуку
  else { const t0 = performance.now(); clock = () => (performance.now() - t0) / 1000; }
  requestAnimationFrame(tick);
}

async function finish() {
  if (finished) return; finished = true;
  await window.kdSplash.finished();     // главный процесс дождётся проверки входа и откроет окно
  if (loader) loader.done();            // волна выравнивается в сплошную линию
  setTimeout(() => document.body.classList.add('out'), 260);
}

$('subText').innerHTML = t('неофициальный клиент e-klase').replace('e-klase', '<b>e-klase</b>');
window.kdSplash.onStatus(setStatus);

(async () => {
  try { settings = await window.kdSplash.settings(); } catch {}
  document.documentElement.classList.toggle('no-fx', !settings.fx);
  startParticles($('pt'), { count: 48, enabled: () => settings.fx });
  snd.addEventListener('playing', () => start(true));
  // Звук кончился или прервался раньше последнего шага: заставка не должна зависнуть
  for (const ev of ['ended', 'error']) snd.addEventListener(ev, () => { start(false); clock = () => Infinity; });
  // Если окно заставки перекрыто, браузер не рисует кадры и анимация стоит: открываем программу по таймеру
  setTimeout(finish, 9000);
  if (settings.sound) snd.src = `assets/startup-${settings.startupSound}.wav`;
  if (settings.sound) snd.play().catch(() => start(false)); else start(false);
  setTimeout(() => start(false), 1500);   // страховка, если звук не запустился
})();
