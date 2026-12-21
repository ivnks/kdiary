// Общие вычисления для разделов: учебные дни, время уроков, текущий урок
import { dayKey, addDays, parseKey, todayKey, toMinutes, average } from '../lib/format.js';

export const schoolLessons = day => (day ? day.lessons.filter(l => !l.isBreak) : []);
export const hasLessons = day => !!day && !day.empty && schoolLessons(day).length > 0;

// Следующий день с уроками после даты (не включая её)
export function nextSchoolDay(days, fromKey, limit = 14) {
  for (let i = 1; i <= limit; i++) {
    const k = dayKey(addDays(parseKey(fromKey), i));
    if (hasLessons(days[k])) return k;
  }
  return null;
}

export function lessonTime(bells, l) {
  if (!bells || l.number == null) return null;
  return bells[l.number] || bells[String(l.number)] || null;
}

// Состояние дня: какой урок идёт, какой следующий, закончились ли уроки
export function dayProgress(day, bells, now = new Date()) {
  if (!day || !bells) return null;
  const mins = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  const ls = day.lessons.filter(l => lessonTime(bells, l));
  if (!ls.length) return null;
  let current = null, next = null;
  for (const l of ls) {
    const t = lessonTime(bells, l), a = toMinutes(t.start), b = toMinutes(t.end);
    if (a == null || b == null) continue;
    if (mins >= a && mins < b) current = { lesson: l, start: a, end: b, progress: (mins - a) / (b - a) };
    else if (mins < a && !next) next = { lesson: l, start: a, end: b, inMin: Math.ceil(a - mins) };
  }
  const first = toMinutes(lessonTime(bells, ls[0]).start), last = toMinutes(lessonTime(bells, ls[ls.length - 1]).end);
  return { current, next, before: mins < first, after: mins >= last, dayProgress: Math.max(0, Math.min(1, (mins - first) / (last - first))), first, last };
}

export function homeworkFor(day) {
  const out = [];
  if (!day) return out;
  for (const l of day.lessons) for (const h of l.homework) out.push({ ...h, subject: l.subject, lessonNumber: l.number });
  return out;
}

// Всё о предмете из загруженного дневника. Темы, прошлые задания и оценки идут от новых к старым.
export function subjectData(snap, name, today) {
  const year = (snap.periods || []).find(p => p.type === 'year'), days = snap.days || {};
  const keys = Object.keys(days).filter(k => !year || (k >= year.from && k <= year.to)).sort();
  const ahead = [], past = [], topics = [], testsPast = [], teachers = new Set();
  let next = null;
  for (const date of keys) for (const lesson of schoolLessons(days[date])) {
    if (lesson.subject !== name) continue;
    if (!next && date > today) next = { date, lesson };
    for (const t of lesson.teachers) { teachers.delete(t); teachers.add(t); }     // последние учителя в конце
    for (const h of lesson.homework) (date >= today ? ahead : past).push({ ...h, date });
    if (lesson.topic) topics.push({ date, topic: lesson.topic });
    const got = lesson.evaluations.filter(e => e.isTest);
    if (date < today && (lesson.isTest || got.length)) testsPast.push({ date, title: lesson.topic, grades: got });
  }
  const grades = (snap.grades || []).filter(g => g.subject === name && !g.isNonAttendance && (!year || (g.date >= year.from && g.date <= year.to)));
  return {
    teachers: [...teachers].slice(-3), next, homework: { ahead, past: past.reverse() }, topics: topics.reverse(),
    tests: { ahead: (snap.tests || []).filter(t => t.subject === name && t.date >= today), past: testsPast.reverse() },
    grades, avg: average(grades),
  };
}

// Какой день собирать: сегодня до первого урока, иначе ближайший учебный
export function bagDay(snap, now = new Date()) {
  const days = snap.days || {}, today = dayKey(now), p = dayProgress(days[today], snap.bells, now);
  return hasLessons(days[today]) && p && p.before ? today : nextSchoolDay(days, today);
}

export function isToday(k) { return k === todayKey(); }

export function weekKeys(mondayKey) {
  const m = parseKey(mondayKey);
  return Array.from({ length: 7 }, (_, i) => dayKey(addDays(m, i)));
}
