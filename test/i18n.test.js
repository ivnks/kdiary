'use strict';
// Полнота переводов: весь русский текст интерфейса должен быть в словаре.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const JS = path.join(__dirname, '..', 'src', 'renderer', 'js');
const load = f => import('file:///' + path.join(JS, 'lib', f).replace(/\\/g, '/'));
const CYR = /[А-Яа-яЁё]/;
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{},)])\/\/.*$/gm, '$1');
const marks = s => (s.match(/\{\d\}/g) || []).sort().join();

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
}

test('весь текст интерфейса есть в словаре', async () => {
  const { STRINGS, PLURALS } = await load('strings.js');
  const keys = new Set(STRINGS.map(s => s[0])), missing = [];
  for (const f of files(JS)) {
    if (/(strings|i18n|changelog|test-hooks)\.js$/.test(f)) continue;
    let src = strip(fs.readFileSync(f, 'utf8'));
    src = src.replace(/plural\([^']*'([^']+)',\s*'[^']+',\s*'[^']+'\)/g, (_m, one) => { if (!PLURALS[one]) missing.push('plural: ' + one); return ''; });
    for (const run of src.replace(/\{(\d)\}/g, '\u0001$1\u0002').split(/[<>"'`{}$\n]/)) {
      const s = run.replace(/\u0001(\d)\u0002/g, '{$1}').trim();
      if (CYR.test(s) && !keys.has(s) && !keys.has(s.replace(/\d+/, '{0}'))) missing.push(path.basename(f) + ': ' + s);
    }
  }
  assert.deepEqual(missing, []);
});

test('словари без пропусков, повторов и потерянных подстановок', async () => {
  const { STRINGS } = await load('strings.js');
  for (const list of [STRINGS, require('../src/main/i18n').STRINGS]) {
    assert.equal(new Set(list.map(s => s[0])).size, list.length, 'повторяющийся ключ');
    for (const [ru, lv, en] of list) for (const s of [lv, en]) {
      assert.ok(s && !CYR.test(s), ru);
      assert.equal(marks(s), marks(ru), ru);
    }
  }
});

test('список изменений: есть текущая версия, языки совпадают', async () => {
  const { CHANGELOG, since } = await load('changelog.js');
  assert.equal(CHANGELOG[0].version, require('../package.json').version);
  for (const c of CHANGELOG) {
    assert.ok(c.ru.length === c.lv.length && c.ru.length === c.en.length, c.version);
    for (const s of [...c.lv, ...c.en]) assert.ok(!CYR.test(s), s);
  }
  assert.deepEqual(since('0.2.0').map(c => c.version), CHANGELOG.slice(0, -1).map(c => c.version));
  assert.equal(since(null).length, CHANGELOG.length);
});

test('сообщения главного процесса переводятся', async () => {
  const { t, setLang } = await load('i18n.js');
  setLang('en');
  const dir = path.join(__dirname, '..', 'src', 'main', 'eklase');
  for (const f of ['client.js', 'session.js']) {
    const src = strip(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const m of src.matchAll(/(?:Error\(|m = |_setStatus\('\w+', |error: )'([^']*[А-Яа-я][^']*)'/g)) {
      const s = m[1].endsWith('(код ') ? m[1] + '-105)' : m[1].endsWith('ошибку ') ? m[1] + '503' : m[1].endsWith(': ') ? m[1] + 'net' : m[1];
      assert.ok(!CYR.test(t(s)), s);
    }
  }
  setLang('ru');
});

test('числа, даты и подстановки', async () => {
  const { t, setLang, plural, dm, withYear } = await load('i18n.js');
  const d = new Date(2026, 11, 21), n = x => plural(x, 'день', 'дня', 'дней');
  setLang('lv');
  assert.equal(t('через {0}', `21 ${n(21)}`), 'pēc 21 dienas');
  assert.equal(n(11), 'dienām');
  assert.equal(withYear(dm(d), 2026), '2026. gada 21. decembris');
  assert.equal(t(' на завтра'), ' uz rītdienu');
  assert.equal(t('Matemātika 5'), 'Matemātika 5');
  setLang('en');
  assert.equal(dm(d, true), '21 Dec');
  setLang('ru');
  assert.equal(dm(d), '21 декабря');
  assert.equal(n(22), 'дня');
});

test('уведомления на выбранном языке', () => {
  const i18n = require('../src/main/i18n'), { diff } = require('../src/main/notify');
  const snap = c => ({ user: { profileId: '1' }, days: c ? { a: { date: '2026-12-16', lessons: [], changes: [{ number: 2, kind: 'subject', from: 'Vēsture', to: 'Fizika' }] } } : {} });
  const now = new Date('2026-12-15T12:00:00'), base = diff(snap(false), null, now).state;
  i18n.setLang('lv');
  const i = diff(snap(true), base, now).items[0];
  i18n.setLang('ru');
  assert.equal(i.title, 'Izmaiņas stundu sarakstā, rīt');
  assert.equal(i.body, '2. stunda: Fizika, nevis Vēsture');
});
