'use strict';
// Тесты парсеров на синтетических данных той же формы, что и ответы e-klase.
// Реальные ответы (с личными данными) в репозиторий не попадают.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/main/eklase/parsers');

const byYear = {
  studyYears: [
    { name: '2025./2026.', isCurrent: false, profiles: [{ identity: { profileId: '100', classId: 1 }, user: { firstName: 'Anna', lastName: 'Bērziņa', schoolName: 'Testa skola', className: '8.a' } }] },
    { name: '2026./2027.', isCurrent: true, profiles: [{ identity: { profileId: '200', classId: 2 }, user: { firstName: 'Anna', lastName: 'Bērziņa', schoolName: 'Testa skola', className: '9.a', personTypeName: 'Skolēns' } }] },
  ],
};

test('parseUser: архивный профиль заменяется текущим', () => {
  const u = P.parseUser({ firstName: 'Anna', lastName: 'Bērziņa', isArchived: true, class: { name: '6.b' }, school: { name: 'Testa skola' }, userPublicId: '50' }, byYear);
  assert.equal(u.name, 'Anna Bērziņa');
  assert.equal(u.className, '9.a');
  assert.equal(u.studyYear, '2026./2027.');
  assert.equal(u.profileId, '200');
});

test('parseUser: текущий профиль из /api/user используется как есть', () => {
  const u = P.parseUser({ firstName: 'Anna', lastName: 'Bērziņa', isArchived: false, class: { name: '9.a' }, school: { name: 'Testa skola' }, userPublicId: '200', studyYear: { name: '2026./2027.', datePeriod: { from: '2026-09-01T00:00:00', to: '2027-08-31T00:00:00' } } }, byYear);
  assert.equal(u.className, '9.a');
  assert.deepEqual(u.studyYearRange, { from: '2026-09-01', to: '2027-08-31' });
});

test('parsePeriods', () => {
  const p = P.parsePeriods([{ name: '1. semestris', typeCode: 'ptid_Semester', datePeriod: { from: '2026-09-01T00:00:00', to: '2026-12-23T00:00:00' } }, { name: 'x', typeCode: 'ptid_Year' }]);
  assert.deepEqual(p, [{ name: '1. semestris', type: 'semester', from: '2026-09-01', to: '2026-12-23' }]);
});

test('parseJournals: вакансии отфильтрованы', () => {
  const j = P.parseJournals([{ name: 'Matemātika', journalTeachers: [{ firstName: 'Ilze', lastName: 'Kalniņa' }, { firstName: 'Vakance', lastName: '' }] }]);
  assert.deepEqual(j, [{ name: 'Matemātika', teachers: ['Ilze Kalniņa'] }]);
});

const diaryFixture = [
  {
    date: '2026-12-21T00:00:00', isEmptyDay: false,
    diaryNotes: [{ teacherName: 'I. Kalniņa', text: 'Paraksts', timeCreated: '2026-12-21T10:00:00' }],
    behaviourEntries: [],
    lessons: [
      { lessonNumber: 2, classJournalName: 'Fizika', roomNumber: '305.', lessonSubjects: [{ value: { text: '<p>Kontroldarbs: kustība</p>', attachments: [] }, isTest: true, isDraft: false }], homeTasks: [], evaluations: [], scheduledTests: [] },
      { lessonNumber: 1, classJournalName: 'Matemātika', roomNumber: '212', isOnlyForCurrentWeek: true,
        lessonSubjects: [{ value: { text: '<p>Vienādojumi</p>' }, isDraft: false }],
        homeTasks: [
          { id: 11, task: { text: '<p>Nr. 5&ndash;12</p>', attachments: [{ id: 'a1', name: 'lapa.pdf', sizeInBytes: 2048 }] }, authorName: 'I. Kalniņa', journalName: 'Matemātika', lessonDate: '2026-12-21T00:00:00' },
          { id: 12, task: { text: '<p>-</p>', attachments: [] }, authorName: 'I. Kalniņa' },
        ],
        evaluations: [{ id: 'e1', value: '8', isNonAttendance: false, timeCreated: '2026-12-21T12:00:00', lesson: { date: '2026-12-21T00:00:00', isTest: false, type: { name: 'Mācību stunda', lessonTypeId: 'ltid_Lesson' } } }] },
      { classJournalName: 'PUSDIENAS', lessonSubjects: [], homeTasks: [], evaluations: [] },
      { lessonNumber: 3, classJournalName: 'Vēsture', roomNumber: '201', lessonSubjects: [], homeTasks: [], evaluations: [
        { id: 'e2', value: 'n', isNonAttendance: true, lesson: { date: '2026-12-21T00:00:00', type: {} } },
        { id: 'e3', value: '6', lesson: { date: '2026-12-21T00:00:00', isTest: true, type: { lessonTypeId: 'ltid_Test', name: 'Pārbaudes darbs' } } },
      ] },
    ],
  },
  { date: '2026-12-26T00:00:00', isEmptyDay: true, lessons: [] },
];

test('parseDiary: уроки, задания, перемены, изменения', () => {
  const days = P.parseDiary(diaryFixture, [{ name: 'Matemātika', teachers: ['Ilze Kalniņa'] }]);
  const d = days['2026-12-21'];
  assert.equal(d.empty, false);
  assert.deepEqual(d.lessons.map(l => l.number), [1, 2, 3, null]);
  const math = d.lessons[0];
  assert.equal(math.room, '212');
  assert.deepEqual(math.teachers, ['Ilze Kalniņa']);
  assert.equal(math.topic, 'Vienādojumi');
  assert.equal(math.homework.length, 1, 'заглушка «-» отфильтрована');
  assert.equal(math.homework[0].attachments[0].name, 'lapa.pdf');
  assert.deepEqual(math.change, { type: 'week-only' });
  assert.equal(d.lessons[1].room, '305', 'точка в номере кабинета убрана');
  assert.equal(d.lessons[1].isTest, true);
  assert.equal(d.lessons[3].isBreak, true);
  assert.equal(d.notes[0].text, 'Paraksts');
  assert.equal(days['2026-12-26'].empty, true);
});

test('collectGrades и collectTests', () => {
  const days = P.parseDiary(diaryFixture, []);
  const g = P.collectGrades(days);
  assert.equal(g.length, 3);
  assert.equal(g.find(x => x.id === 'e1').numeric, 8);
  assert.equal(g.find(x => x.id === 'e2').numeric, null);
  assert.equal(g.find(x => x.id === 'e3').isTest, true);
  const tests = P.collectTests(days, [{ date: '2026-12-28', subject: 'Ķīmija', title: '', source: 'schedule' }], '2026-12-21');
  assert.deepEqual(tests.map(t => t.subject), ['Fizika', 'Ķīmija'], 'уже оценённая контрольная не считается предстоящей');
  assert.equal(tests[0].title, 'Kontroldarbs: kustība');
});

test('numericGrade', () => {
  assert.equal(P.numericGrade('10'), 10);
  assert.equal(P.numericGrade('0'), null);
  assert.equal(P.numericGrade('ieskaitīts'), null);
  assert.equal(P.numericGrade('85%'), null);
});

test('diffDay', () => {
  const mk = ls => ({ lessons: ls.map(([number, subject, room]) => ({ number, subject, room })) });
  const ch = P.diffDay(mk([[1, 'A', '1'], [2, 'B', '2'], [3, 'C', '3']]), mk([[1, 'A', '9'], [2, 'X', '2'], [4, 'D', '4']]));
  assert.deepEqual(ch.map(c => c.kind).sort(), ['added', 'removed', 'room', 'subject']);
});

test('parseAttendance', () => {
  const a = P.parseAttendance({
    justified: [{ date: '2026-10-01T00:00:00', nonAttendances: [{ disciplineName: 'Fizika', value: 's', type: 'Sickness' }] }],
    nonJustified: [{ date: '2026-11-02T00:00:00', nonAttendances: [{ disciplineName: 'Vēsture', value: 'n', type: 'Other' }] }],
    disciplineTypes: [{ type: 'MandatoryContent', attendableLessonsCount: 200, total: 13, justifiedCount: 12, sicknessCount: 10, otherCount: 2, nonJustifiedCount: 1 }],
  }, [{ period: { from: '2026-10-01T00:00:00', to: '2026-10-02T00:00:00' }, type: 'Sickness', notes: '', authorName: 'Vecāks' }]);
  assert.equal(a.percent, 93);
  assert.equal(a.unjustified, 1);
  assert.equal(a.unjustifiedDays[0].date, '2026-11-02');
  assert.equal(a.excuses[0].from, '2026-10-01');
  assert.equal(P.parseAttendance(null), null);
});

test('parseMessages: превью без истории переписки, статус прочтения', () => {
  const m = P.parseMessages([
    { id: 1, subject: 'Sapulce', body: '<p>Labdien!</p><p>Tiekamies 18:00.</p>__________<p>vecā vēstule</p>', timeCreated: '2026-12-20T19:00:00', authorName: 'I. Kalniņa (darbinieks)', status: 'read', recipientsData: { hideRecipients: false, recipients: [{ name: 'Anna' }] } },
    { id: 2, subject: '', body: '', status: 'unread', recipientsData: { hideRecipients: true, recipients: [{ name: 'X' }] } },
  ]);
  assert.equal(m[0].preview, 'Labdien! Tiekamies 18:00.');
  assert.equal(m[0].unread, false);
  assert.deepEqual(m[0].recipients, ['Anna']);
  assert.equal(m[1].unread, true);
  assert.equal(m[1].subject, '(bez tēmas)');
  assert.deepEqual(m[1].recipients, []);
});

test('parseBellTimes: JSON и текст', () => {
  const json = P.parseBellTimes([{ lessonNumber: 1, startTime: '8:30', endTime: '09:10' }, { lessonNumber: 2, startTime: '09:20', endTime: '10:00' }, { lessonNumber: 3, startTime: '10:15', endTime: '10:55' }]);
  assert.deepEqual(json[1], { start: '08:30', end: '09:10' });
  const text = P.parseBellTimes('Stundu laiki\n1. 8:30 - 9:10\n2. 9:20 - 10:00\n3. 10:15 - 10:55');
  assert.deepEqual(text[3], { start: '10:15', end: '10:55' });
  assert.equal(P.parseBellTimes('1. 8:30-9:10'), null, 'меньше трёх строк - не считаем расписанием звонков');
});

test('htmlToText и isMeaningful', () => {
  assert.equal(P.htmlToText('<p>A&amp;B</p><ul><li>x</li></ul>'), 'A&B\n• x');
  assert.equal(P.isMeaningful('—'), false);
  assert.equal(P.isMeaningful('Lasīt'), true);
});
