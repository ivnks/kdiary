// Подсчёты для итогов года (тест: test/app.test.js)
import { average, todayKey } from './format.js';
import { schoolLessons } from '../views/common.js';

const MIN = 3;   // по одной-двум оценкам лучший предмет и месяц не выбираем

function best(list, keyOf) {
  const m = new Map();
  for (const g of list) { const k = keyOf(g); if (!m.has(k)) m.set(k, []); m.get(k).push(g); }
  return [...m].filter(([, l]) => l.length >= MIN).map(([key, l]) => ({ key, avg: average(l), n: l.length })).sort((a, b) => b.avg - a.avg || b.n - a.n)[0] || null;
}

export function recapData(snap, today = todayKey()) {
  const year = (snap.periods || []).find(p => p.type === 'year'), cov = snap.gradesCoverage || {};
  const from = year ? year.from : cov.yearFrom || cov.from || '0000', to = year && year.to < today ? year.to : today;
  const inYear = x => x.date >= from && x.date <= to;
  const grades = (snap.grades || []).filter(g => !g.isNonAttendance && inYear(g)), nums = grades.filter(g => g.numeric != null);
  const lessons = Object.values(snap.days || {}).filter(inYear).flatMap(schoolLessons), a = snap.attendance;
  return {
    lessons: lessons.length, homework: lessons.reduce((n, l) => n + l.homework.length, 0),
    grades: grades.length, top: nums.filter(g => g.numeric >= 9).length, tests: grades.filter(g => g.isTest).length,
    avg: average(nums), subject: best(nums, g => g.subject), month: best(nums, g => g.date.slice(0, 7)),
    attendance: a && a.percent != null ? { percent: a.percent, missed: a.missed } : null,
  };
}
