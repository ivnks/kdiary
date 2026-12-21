'use strict';
// Загрузка данных, демо, итоги года и сравнение версий. Без сети и Electron.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { EKlaseClient } = require('../src/main/eklase/client');
const demo = require('../src/main/demo');
const { newer } = require('../src/main/updater');

const DAY = 86400e3;
const key = t => new Date(t).toISOString().slice(0, 10);
function client(api) {
  const saved = [], c = new EKlaseClient({}, { saveCache: () => saved.push(1), clearCache() {} });
  c._yearRange = () => ({ from: key(Date.now() - 40 * DAY), to: key(Date.now() + 40 * DAY) });
  c._api = api;
  return { c, saved };
}

test('история оценок: обрыв сети убирает индикатор загрузки', async () => {
  let n = 0, last;
  const { c } = client(async () => { if (++n > 2) throw Object.assign(new Error('x'), { code: 'OFFLINE' }); return []; });
  c.on('grades-progress', p => { last = p; });
  await c.syncGrades();
  assert.equal(last.done, last.total);
});

test('после выхода начатая загрузка ничего не сохраняет', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const { c, saved } = client(async () => { await gate; return []; });
  const grades = c.syncGrades(), mail = c.syncMail().catch(() => {}), week = c.week(key(Date.now())).catch(e => e.code);
  c.clear();
  release();
  await Promise.all([grades, mail]);
  assert.equal(await week, 'CANCELLED');
  assert.equal(saved.length, 0);
  assert.deepEqual(c.raw.weeks, {});
  assert.equal(c.raw.mail, null);
  assert.equal(c._gradesSync, null);
});

test('демо: данные согласованы в любой день года', () => {
  for (let i = 0; i < 366; i += 1) {
    const s = demo.buildSnapshot(new Date(2026, 8, 1 + i, 10));
    assert.ok(s.demo && !/demo/i.test(JSON.stringify(s.user)));
    for (const day of Object.values(s.days)) for (const l of day.lessons) {
      if (l.change && l.change.kind === 'room') assert.notEqual(l.change.from, l.change.to);
      for (const h of l.homework) assert.equal(h.subject, l.subject);
    }
  }
});

test('итоги года', async () => {
  const { recapData } = await import('../src/renderer/js/lib/recap.js');
  const g = (date, subject, numeric, o = {}) => ({ date, subject, numeric, value: String(numeric), ...o });
  const day = (date, n) => ({ date, lessons: Array.from({ length: n }, (_, i) => ({ isBreak: i === 1, homework: i ? [] : [{}] })) });
  const r = recapData({
    periods: [{ type: 'year', from: '2026-09-01', to: '2027-05-31' }],
    grades: [g('2026-08-30', 'A', 1), g('2026-09-10', 'A', 9), g('2026-09-11', 'A', 9), g('2026-10-01', 'A', 9), g('2026-10-02', 'B', 10), g('2026-10-03', 'B', 4, { isTest: true }), g('2026-10-04', 'B', null), g('2026-10-05', 'B', null, { isNonAttendance: true })],
    days: { a: day('2026-09-10', 3), b: day('2026-12-30', 3) }, attendance: null,
  }, '2026-12-21');
  assert.deepEqual([r.lessons, r.homework, r.grades, r.top, r.tests], [2, 1, 6, 4, 1]);
  assert.equal(r.avg, 8.2);
  assert.equal(r.subject.key, 'A');            // у «B» только две оценки в баллах
  assert.equal(r.month.key, '2026-10');
  assert.equal(r.attendance, null);
});

test('сравнение версий', () => {
  assert.ok(newer('0.3.0', '0.2.9') && newer('0.10.0', '0.9.0') && newer('1.0.0', '0.99.9'));
  assert.ok(!newer('0.3.0', '0.3.0') && !newer('0.2.0', '0.3.0') && !newer(null, '0.3.0') && !newer('1.0.0-evil', '0.3.0'));
});

test('PIN: проверка, ожидание после пяти ошибок и перезапуск', () => {
  const { Lock } = require('../src/main/lock');
  let disk = null;
  const file = { load: () => disk, save: s => { disk = s; } }, t = 1e12;
  const a = new Lock(file);
  assert.ok(!a.set('123') && !a.set('12a4') && !a.set('123456789') && !a.has());
  assert.ok(a.set('2468') && a.length() === 4 && !JSON.stringify(disk).includes('2468'));
  for (let i = 0; i < 4; i++) assert.deepEqual(a.check('1111', t), { ok: false, wait: 0 });
  assert.equal(a.check('1111', t).wait, 30e3);
  const b = new Lock(file);                            // счётчик пережил перезапуск
  assert.ok(!b.check('2468', t + 1000).ok);            // пока ждём, даже верный код не подходит
  assert.equal(b.check('1111', t + 31e3).wait, 60e3);
  assert.ok(b.check('2468', t + 92e3).ok && disk.fails === 0);
  b.clear();
  assert.ok(!new Lock(file).has());
});

test('отчёт о проблеме не содержит личных данных', () => {
  const report = require('../src/main/report');
  report.add('ui', 'Error at C:\\Users\\janis\\AppData\\x.js, user janis.b@skola.lv, https://family.e-klase.lv/api/diary?profile=77&from=1, id 6f1c2d3e-1111-2222-3333-444455556666, token: abc.def, 12345678');
  report.add('ui', 'x'); report.add('ui', 'x');
  const s = report.build({ version: '1', os: 'win32', electron: '1', window: '1x1', settings: { lang: 'lv' }, status: 'ok', fetchedAt: null });
  assert.ok(!/janis|skola|profile=|6f1c2d3e|abc\.def|12345678/.test(s), s);
  assert.ok(s.includes('family.e-klase.lv/api/diary') && s.includes('(x2)'));
});

test('страница предмета и рюкзак', async () => {
  const { subjectData, bagDay } = await import('../src/renderer/js/views/common.js');
  const now = new Date(2026, 10, 18, 7, 0), today = '2026-11-18', s = demo.buildSnapshot(now);
  const d = subjectData(s, 'Matemātika', today);
  assert.ok(d.grades.length && d.topics.length && d.homework.past.length && d.teachers.length === 1);
  assert.ok(d.next.date > today && d.homework.ahead.every(h => h.date >= today) && d.homework.past.every(h => h.date < today));
  assert.ok(d.topics[0].date > d.topics.at(-1).date && d.tests.ahead.every(t => t.date >= today));
  assert.equal(subjectData(s, 'Нет такого', today).avg, null);
  assert.equal(bagDay(s, now), today);                                  // до первого урока собираем на сегодня
  assert.equal(bagDay(s, new Date(2026, 10, 18, 18, 0)), '2026-11-19');
  assert.equal(bagDay(s, new Date(2026, 10, 20, 18, 0)), '2026-11-23');   // в пятницу вечером на понедельник
});

test('живой фон: солнце над Ригой', async () => {
  const { sun, skyColors, themed } = await import('../src/renderer/js/lib/sky.js');
  const at = s => sun(new Date(s));
  assert.ok(Math.abs(at('2026-06-21T10:25:00Z').alt - 56.5) < 0.5);       // летний полдень
  assert.ok(Math.abs(at('2026-12-21T07:00:00Z').alt) < 1.5 && at('2026-12-21T07:00:00Z').rising);   // зимний восход около 9:00
  assert.ok(Math.abs(at('2026-12-21T13:43:00Z').alt) < 1.5 && !at('2026-12-21T13:43:00Z').rising);
  for (let h = 0; h < 24; h++) {
    const sky = skyColors(at(`2026-03-20T${String(h).padStart(2, '0')}:00:00Z`));
    for (const t of ['graphite', 'warm', 'ocean', 'forest', 'cherry']) for (const c of themed(sky, t)) {
      assert.ok(c.every(v => v >= 0 && v <= 255));
      if (t === 'warm') assert.ok(c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11 > 140, `${h} ч: ${c}`);   // светлая тема светлая и ночью
    }
  }
});

test('сервер: статистика без имени, плашка после двух сбоев', async () => {
  const { Server } = require('../src/main/server');
  let disk = null, on = true, net = true, answer = 200; const sent = [], seen = [];
  const s = new Server({
    url: 'x', online: () => net, stats: () => on, load: () => disk, save: v => { disk = v; }, onChange: v => seen.push(v),
    info: () => ({ v: '1.0.0', os: 'Windows 11', lang: 'lv', open: true }),
    fetch: async (u, o) => { sent.push([u, o.body && JSON.parse(o.body)]); if (answer === 0) throw new Error('x'); return { ok: answer === 200, status: answer, json: async () => ({ ok: true }) }; },
  });
  const t = new Date(2027, 0, 5, 12);
  s.born = +t;
  await s.check(t); assert.deepEqual(sent.pop(), ['x/health', undefined]);       // первую минуту ничего не уходит
  await s.check(new Date(+t + 61e3));
  const [u, b] = sent.pop();
  assert.equal(u, 'x/ping');
  assert.deepEqual(Object.keys(b).sort(), ['day', 'first', 'lang', 'launch', 'open', 'os', 's', 'v']);
  assert.ok(b.launch && b.first && b.day && !JSON.stringify(disk).includes(b.s));   // номер на диск не попадает
  await s.check(new Date(+t + 120e3)); assert.ok(!sent.at(-1)[1].launch && !sent.at(-1)[1].first && !sent.at(-1)[1].day);
  await s.check(new Date(+t + 86400e3)); assert.ok(!sent.at(-1)[1].first && sent.at(-1)[1].day);
  on = false; await s.check(new Date(+t + 2 * 86400e3)); assert.equal(sent.at(-1)[0], 'x/health');
  answer = 502; await s.check(); assert.deepEqual(seen, []); await s.check(); assert.deepEqual(seen, [true]);
  net = false; await s.check(); assert.deepEqual(seen, [true, false]);            // нет интернета: плашка не о том
  net = true; answer = 0; await s.check(); await s.check(); answer = 200; await s.check(); assert.deepEqual(seen, [true, false, true, false]);
  answer = 429; await s.check(); await s.check(); assert.equal(seen.length, 4);
});
