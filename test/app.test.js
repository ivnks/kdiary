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
