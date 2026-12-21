'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { diff, group } = require('../src/main/notify');

const at = (d, h = 12) => new Date(`${d}T${String(h).padStart(2, '0')}:00:00`);
const grade = (id, created, extra = {}) => ({ id, subject: 'Fizika', value: '9', date: created.slice(0, 10), created, ...extra });
const snap = (o = {}) => ({ user: { profileId: '1' }, grades: [], tests: [], days: {}, mail: { messages: [] }, ...o });
const base = diff(snap({ grades: [grade('a', '2026-12-10T10:00:00')] }), null, at('2026-12-14')).state;

test('первый запуск молчит, новая оценка сообщается один раз', () => {
  const r0 = diff(snap({ grades: [grade('a', '2026-12-14T11:00:00')] }), null, at('2026-12-14'));
  assert.equal(r0.items.length, 0);
  const s = snap({ grades: [grade('b', '2026-12-15T10:00:00')] });
  const r1 = diff(s, base, at('2026-12-15'));
  assert.equal(r1.items[0].title, 'Fizika: 9');
  const r2 = diff(s, r1.state, at('2026-12-15', 13));
  assert.equal(r2.items.length, 0); assert.equal(r2.changed, false);
});

test('догруженная история, пропуски и давние оценки не сообщаются', () => {
  assert.equal(diff(snap({ grades: [grade('old', '2026-10-01T10:00:00'), grade('n', '2026-12-15T10:00:00', { isNonAttendance: true })] }), base, at('2026-12-15')).items.length, 0);
  assert.equal(diff(snap({ grades: [grade('b', '2026-12-15T10:00:00')] }), base, at('2026-12-30')).items.length, 0);
});

test('смена ученика начинает заново', () => {
  assert.equal(diff(snap({ user: { profileId: '2' }, grades: [grade('z', '2026-12-15T10:00:00')] }), base, at('2026-12-15')).items.length, 0);
});

test('письма: только непрочитанные', () => {
  const m = (id, unread) => ({ id, unread, from: 'I. Kalniņa (darbinieks)', subject: 'Sapulce', date: '2026-12-15T10:00:00' });
  const r = diff(snap({ mail: { messages: [m('1', true), m('2', false)] } }), base, at('2026-12-15'));
  assert.deepEqual(r.items.map(i => i.title), ['Письмо: I. Kalniņa']);
});

test('замена урока: будущие дни, без повторов', () => {
  const day = d => ({ date: d, lessons: [], changes: [{ number: 2, kind: 'subject', from: 'Vēsture', to: 'Fizika' }] });
  const s = snap({ days: { a: day('2026-12-16'), b: day('2026-12-14') } });
  const r = diff(s, base, at('2026-12-15'));
  assert.equal(r.items.length, 1);
  assert.match(r.items[0].title, /завтра/); assert.equal(r.items[0].body, '2. урок: Fizika вместо Vēsture');
  assert.equal(diff(s, r.state, at('2026-12-15')).items.length, 0);
});

test('контрольная: накануне и только после уроков', () => {
  const s = snap({ tests: [{ date: '2026-12-16', subject: 'Matemātika', title: '' }] });
  assert.equal(diff(s, base, at('2026-12-15', 9)).items.length, 0);
  assert.equal(diff(s, base, at('2026-12-15', 16)).items.length, 1);
  assert.equal(diff(s, base, at('2026-12-14', 16)).items.length, 0);
});

test('много сообщений одного вида сворачиваются', () => {
  const many = Array.from({ length: 5 }, (_, i) => ({ type: 'grades', view: 'grades', title: 'T' + i, body: '' }));
  assert.deepEqual(group(many).map(i => i.title), ['Новых оценок: 5']);
  assert.equal(group(many.slice(0, 3)).length, 3);
});
