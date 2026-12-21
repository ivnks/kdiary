// Общие вычисления для разделов: учебные дни, время уроков, текущий урок
import { dayKey, addDays, parseKey, todayKey, toMinutes } from '../lib/format.js';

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

export function isToday(k) { return k === todayKey(); }

export function weekKeys(mondayKey) {
  const m = parseKey(mondayKey);
  return Array.from({ length: 7 }, (_, i) => dayKey(addDays(m, i)));
}
