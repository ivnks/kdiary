'use strict';
// Демо: вымышленные ученик и школа. В данных стоит demo: true, поэтому они никогда не сохраняются на диск
// и не смешиваются с настоящими данными e-klase.
const { dayKey, addDays, mondayOf } = require('./util/dates');

const BELLS = [['08:30', '09:10'], ['09:20', '10:00'], ['10:15', '10:55'], ['11:15', '11:55'], ['12:15', '12:55'], ['13:05', '13:45'], ['13:55', '14:35']];

const WEEK = [
  // Пн
  [['Matemātika', 'I. Kalniņa', '212'], ['Latviešu valoda', 'L. Bērziņa', '108'], ['Fizika', 'A. Ozols', '305'], ['Vēsture', 'M. Liepa', '201'], ['Angļu valoda', 'K. Smith', '114'], ['Datorika', 'R. Krūmiņš', '7']],
  // Вт
  [['Ķīmija', 'D. Vītola', '302'], ['Literatūra', 'L. Bērziņa', '108'], ['Bioloģija', 'S. Egle', '304'], ['Matemātika', 'I. Kalniņa', '212'], ['Sports', 'J. Priede', 'Zāle']],
  // Ср
  [['Angļu valoda', 'K. Smith', '114'], ['Matemātika', 'I. Kalniņa', '212'], ['Fizika', 'A. Ozols', '305'], ['Krievu valoda', 'O. Petrova', '110'], ['Sociālās zinības', 'M. Liepa', '201'], ['Mūzika', 'E. Zariņa', '6']],
  // Чт
  [['Latviešu valoda', 'L. Bērziņa', '108'], ['Ģeogrāfija', 'P. Siliņš', '203'], ['Matemātika', 'I. Kalniņa', '212'], ['Ķīmija', 'D. Vītola', '302'], ['Sports', 'J. Priede', 'Zāle'], ['Klases stunda', 'I. Kalniņa', '212']],
  // Пт
  [['Bioloģija', 'S. Egle', '304'], ['Angļu valoda', 'K. Smith', '114'], ['Vēsture', 'M. Liepa', '201'], ['Datorika', 'R. Krūmiņš', '7'], ['Literatūra', 'L. Bērziņa', '108']],
];

const HOMEWORK = {
  'Matemātika': ['Mācību grāmata 112. lpp., Nr. 5–12', 'Atkārtot saīsinātās reizināšanas formulas', 'Patstāvīgais darbs: lineāras nevienādības'],
  'Latviešu valoda': ['Sacerējums «Mans ideālais skolotājs» (150 vārdi)', 'Vingrinājums 4, 37. lpp.'],
  'Fizika': ['24. paragrāfs, atbildēt uz jautājumiem', 'Laboratorijas darba pārskats'],
  'Angļu valoda': ['Learn 20 new words (Unit 6)', 'Workbook p. 41, ex. 3'],
  'Ķīmija': ['Sagatavoties laboratorijas darbam', 'Uzdevumi 3–7'],
  'Bioloģija': ['Konspekts: šūnas uzbūve'],
  'Vēsture': ['Sagatavot prezentāciju par Latvijas neatkarību'],
  'Literatūra': ['Izlasīt 3. nodaļu'],
  'Datorika': ['Pabeigt projektu Python valodā'],
  'Ģeogrāfija': ['Kontūrkarte: Eiropas upes'],
};

const TESTS = [
  ['Matemātika', 'Kontroldarbs: lineāras nevienādības', 'test'],
  ['Vēsture', 'Pārbaudes darbs: Otrais pasaules karš', 'test'],
  ['Fizika', 'Kontroldarbs: Ņūtona likumi', 'test'],
  ['Angļu valoda', 'Test: Present Perfect', 'test'],
];

const GRADE_POOL = ['10', '9', '8', '8', '7', '9', '6', '8', '7', '10', '5', 'i', '9', '8'];

// Детерминированная псевдослучайность, чтобы демо не «прыгало» между обновлениями
function rng(seed) { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => (s = s * 16807 % 2147483647) / 2147483647; }

const BELL_MAP = Object.fromEntries(BELLS.map(([start, end], i) => [i + 1, { start, end }]));

function buildDay(date, rand) {
  const wd = date.getDay();
  const key = dayKey(date);
  if (wd === 0 || wd === 6) return { date: key, empty: true, lessons: [], notes: [], behaviour: [] };
  const plan = WEEK[wd - 1];
  const lessons = plan.map(([subject, teacher, room], i) => {
    const hw = HOMEWORK[subject];
    const text = hw && rand() > 0.35 ? hw[Math.floor(rand() * hw.length)] : null;
    return {
      id: `demo-${key}-${i + 1}`,
      number: i + 1,
      subject, room, teachers: [teacher],
      topic: rand() > 0.3 ? ['Atkārtojums', 'Jauna tēma: pamatjēdzieni', 'Praktiskais darbs', 'Diskusija par lasīto', 'Grupu darbs'][Math.floor(rand() * 5)] : '',
      topicAttachments: [],
      homework: text ? [{ id: `demo-hw-${key}-${i + 1}`, text, html: '', meaningful: true, subject, author: teacher, created: '', lessonDate: key, attachments: [] }] : [],
      evaluations: [],
      isTest: false, tests: [], isBreak: false, change: null, links: [], modified: '',
    };
  });
  return { date: key, empty: false, lessons, notes: [], behaviour: [] };
}

const USER = { name: 'Emīls Ozoliņš', firstName: 'Emīls', lastName: 'Ozoliņš', className: '9.b', school: 'Kļavkalnu vidusskola', personType: 'skolēns' };

function buildSnapshot(now = new Date()) {
  const monday = mondayOf(now);
  const today = dayKey(now);
  const days = {};
  // учебный год с 1 сентября по 31 мая
  const y = now.getMonth() >= 8 ? now.getFullYear() : now.getFullYear() - 1;
  const yearFrom = `${y}-09-01`, yearTo = `${y + 1}-05-31`;
  for (let d = new Date(y, 8, 1), end = addDays(monday, 14); d < end; d = addDays(d, 1)) {
    days[dayKey(d)] = buildDay(d, rng(Number(dayKey(d).replace(/-/g, ''))));
  }
  // оценки в прошедших уроках
  for (const day of Object.values(days)) {
    if (day.date >= today || day.date > yearTo) continue;
    const rand = rng(Number(day.date.replace(/-/g, '')) + 7);
    for (const l of day.lessons) {
      if (rand() > 0.72) {
        const isTest = rand() > 0.75;
        l.evaluations.push({ id: `demo-ev-${l.id}`, value: GRADE_POOL[Math.floor(rand() * GRADE_POOL.length)], isNonAttendance: false, isTest, typeName: isTest ? 'Pārbaudes darbs' : 'Mācību stunda', typeAbbr: isTest ? 'p.d.' : '', lessonDate: day.date, created: day.date + 'T12:00:00', topic: l.topic, weighted: false, isNew: false, hasComments: false });
      }
    }
  }
  // изменения расписания в демо
  const firstSchool = d => { let x = d; while (x.getDay() === 0 || x.getDay() === 6) x = addDays(x, 1); return x; };
  const t1 = days[dayKey(firstSchool(now))];
  if (t1 && t1.lessons[3]) t1.lessons[3].change = { type: 'week-only' };
  const t2 = days[dayKey(firstSchool(addDays(firstSchool(now), 1)))];
  if (t2 && t2.lessons[2]) { const l = t2.lessons[2]; const to = l.room === '305' ? '204' : '305'; l.change = { type: 'updated', kind: 'room', from: l.room, to }; l.room = to; }
  // предстоящие контрольные
  [2, 5, 9, 13].forEach((n, i) => {
    const day = days[dayKey(firstSchool(addDays(now, n)))];
    if (!day) return;
    const [subject, title] = TESTS[i];
    const lesson = day.lessons.find(l => l.subject === subject) || day.lessons[1];
    if (!lesson) return;
    if (lesson.subject !== subject) {   // урок заменён целиком: учитель, кабинет и задание тоже
      const src = WEEK.flat().find(w => w[0] === subject);
      Object.assign(lesson, { subject, teachers: [src[1]], room: src[2], homework: [], change: null });
    }
    lesson.isTest = true; lesson.topic = title;
  });
  const tests = [];
  for (const day of Object.values(days)) if (day.date >= today) for (const l of day.lessons) if (l.isTest) tests.push({ date: day.date, subject: l.subject, title: l.topic, number: l.number, source: 'diary' });
  tests.sort((a, b) => a.date.localeCompare(b.date));

  const grades = [];
  for (const day of Object.values(days)) for (const l of day.lessons) for (const e of l.evaluations) {
    const n = /^\d+$/.test(e.value) ? Number(e.value) : null;
    grades.push({ id: e.id, subject: l.subject, value: e.value, numeric: n, isNonAttendance: false, isTest: e.isTest, typeName: e.typeName, typeAbbr: e.typeAbbr, date: day.date, created: e.created, topic: e.topic, teachers: l.teachers, isNew: false });
  }
  grades.sort((a, b) => b.date.localeCompare(a.date));

  const h = 3600e3;
  const mail = [
    { id: 'd1', from: 'I. Kalniņa (darbinieks)', subject: 'Vecāku sapulce ceturtdien', date: new Date(now - h * 5).toISOString(), unread: true, preview: 'Labdien! Atgādinu, ka ceturtdien plkst. 18:00 notiks vecāku sapulce 212. kabinetā.', html: '<p>Labdien!</p><p>Atgādinu, ka ceturtdien plkst. 18:00 notiks vecāku sapulce 212. kabinetā.</p><p>Ar cieņu,<br>I. Kalniņa</p>', attachments: [], recipients: [USER.name] },
    { id: 'd2', from: 'Skolas administrācija', subject: 'Brīvlaika grafiks', date: new Date(now - h * 50).toISOString(), unread: false, preview: 'Informējam par brīvlaika datumiem un skolas darba laiku brīvlaikā.', html: '<p>Informējam par brīvlaika datumiem un skolas darba laiku brīvlaikā.</p>', attachments: [{ id: 'a1', name: 'grafiks.pdf', size: 182000 }], recipients: [] },
    { id: 'd3', from: 'K. Smith (darbinieks)', subject: 'Project deadline', date: new Date(now - h * 150).toISOString(), unread: false, preview: 'Hello everyone, please remember that the project is due next Friday.', html: '<p>Hello everyone,</p><p>Please remember that the project is due <strong>next Friday</strong>.</p><p>Best,<br>K. Smith</p>', attachments: [], recipients: [] },
  ];

  const past = Object.values(days).filter(d => d.date < today).reduce((n, d) => n + d.lessons.length, 0);
  const missed = Math.round(past * 0.035);
  return {
    demo: true,
    fetchedAt: now.toISOString(),
    user: { ...USER, studyYear: `${y}./${y + 1}.` },
    periods: [
      { type: 'year', name: 'Mācību gads', from: yearFrom, to: yearTo },
      { type: 'semester', name: '1. semestris', from: yearFrom, to: `${y}-12-31` },
      { type: 'semester', name: '2. semestris', from: `${y + 1}-01-01`, to: yearTo },
    ],
    days,
    bells: BELL_MAP,
    tests,
    grades,
    gradesCoverage: { from: yearFrom, to: dayKey(addDays(monday, 13)), yearFrom },
    attendance: { lessons: past, missed, justified: missed, sickness: missed, other: 0, unjustified: 0, percent: past ? Math.round((1 - missed / past) * 100) : null, justifiedDays: [], unjustifiedDays: [], excuses: [] },
    journals: [],
    news: [
      { title: 'Brīvlaika datumi ir zināmi', text: 'Skola atgādina par brīvlaika datumiem.', html: '<p>Skola atgādina par brīvlaika datumiem.</p>', date: new Date(now - h * 30).toISOString(), important: true, isNew: true, type: 'school' },
      { title: 'Konsultāciju grafiks', text: 'Atjaunots konsultāciju grafiks.', html: '<p>Atjaunots konsultāciju grafiks.</p>', date: new Date(now - h * 200).toISOString(), important: false, isNew: false, type: 'school' },
    ],
    mail: { available: true, folders: [], messages: mail, total: mail.length, unread: 1 },
    errors: {},
  };
}

module.exports = { buildSnapshot };
