'use strict';
// Преобразование ответов API family.e-klase.lv в модель kDiary.
// Структуры взяты из реальных ответов сайта.
// Все функции чистые: без сети и Electron, покрыты тестами (test/parsers.test.js).

const arr = v => (Array.isArray(v) ? v : []);
const str = v => (v == null ? '' : String(v));
const dateOnly = s => str(s).slice(0, 10);   // "2026-12-21T00:00:00" -> "2026-12-21"

// HTML из e-klase -> обычный текст (для коротких превью и поиска)
function htmlToText(html) {
  return str(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Пустые задания вида "<p>-</p>" учителя ставят как заглушку
const isMeaningful = text => !!text && !/^[-–—.\s]*$/.test(text);

// ---------- Пользователь ----------
// /api/user в контексте выбранного профиля + /api/user/profiles/by-year.
// Важно: без заголовков x-profile-id/x-class-id /api/user может вернуть архивный профиль,
// поэтому текущий профиль определяется по by-year (isCurrent) и сверяется.
function parseUser(user, byYear) {
  const cur = currentProfile(byYear);
  const u = user && typeof user === 'object' ? user : {};
  const fromUser = {
    firstName: str(u.firstName), lastName: str(u.lastName),
    className: u.class ? str(u.class.name) : '', school: u.school ? str(u.school.name) : '',
    studyYear: u.studyYear ? str(u.studyYear.name) : '',
    profileId: str(u.userPublicId), archived: !!u.isArchived,
  };
  const useCur = cur && (fromUser.archived || !fromUser.className || (fromUser.profileId && cur.profileId && fromUser.profileId !== cur.profileId));
  const r = useCur ? {
    firstName: cur.firstName || fromUser.firstName, lastName: cur.lastName || fromUser.lastName,
    className: cur.className, school: cur.schoolName, studyYear: cur.yearName, profileId: cur.profileId, archived: false,
  } : fromUser;
  r.name = [r.firstName, r.lastName].filter(Boolean).join(' ');
  r.personType = str(u.personTypeName) || (cur && cur.personTypeName) || '';
  if (u.studyYear && u.studyYear.datePeriod) r.studyYearRange = { from: dateOnly(u.studyYear.datePeriod.from), to: dateOnly(u.studyYear.datePeriod.to) };
  return r;
}

function currentProfile(byYear) {
  const years = arr(byYear && byYear.studyYears);
  const y = years.find(x => x.isCurrent) || years[0];
  if (!y) return null;
  const p = arr(y.profiles)[0];
  if (!p) return null;
  const pu = p.user || {};
  return {
    yearName: str(y.name), profileId: str(p.identity && p.identity.profileId), classId: p.identity ? p.identity.classId : null,
    firstName: str(pu.firstName), lastName: str(pu.lastName), schoolName: str(pu.schoolName), className: str(pu.className),
    personTypeName: str(pu.personTypeName),
  };
}

// ---------- Периоды учебного года ----------
function parsePeriods(list) {
  return arr(list).map(p => ({
    name: str(p.name), type: str(p.typeCode).replace(/^ptid_/, '').toLowerCase(),
    from: dateOnly(p.datePeriod && p.datePeriod.from), to: dateOnly(p.datePeriod && p.datePeriod.to),
  })).filter(p => p.from && p.to);
}

// ---------- Журналы (предметы и учителя) ----------
function parseJournals(list) {
  return arr(list).map(j => ({
    name: str(j.name),
    teachers: arr(j.journalTeachers).map(t => [t.firstName, t.lastName].filter(Boolean).join(' ')).filter(n => n && !/^vakance/i.test(n)),
  })).filter(j => j.name);
}

function teacherIndex(journals) {
  const m = new Map();
  for (const j of journals || []) if (!m.has(j.name)) m.set(j.name, j.teachers);
  return m;
}

// ---------- Дневник ----------
const BREAK_RE = /^(pusdienas|starpbrīdis|brīvstunda)$/i;

function parseEvaluation(e) {
  const l = e.lesson || {};
  const type = l.type || {};
  return {
    id: str(e.id),
    value: str(e.value),
    isNonAttendance: !!e.isNonAttendance,
    isTest: !!l.isTest || type.lessonTypeId === 'ltid_Test',
    typeName: str(type.name), typeAbbr: str(type.abbreviation),
    lessonDate: dateOnly(l.date),
    created: str(e.timeCreated),
    topic: htmlToText(l.subject),
    weighted: !!e.isWeighted, isNew: !!e.isNew, hasComments: !!e.hasComments,
  };
}

function parseHomework(h) {
  const task = h.task || {};
  const text = htmlToText(task.text);
  return {
    id: str(h.id),
    text, html: str(task.text),
    meaningful: isMeaningful(text) || arr(task.attachments).length > 0,
    subject: str(h.journalName),
    author: str(h.authorName),
    created: str(h.timeCreated),
    modified: h.lastModification ? str(h.lastModification.timeModified) : '',
    lessonDate: dateOnly(h.lessonDate),
    attachments: arr(task.attachments).map(a => ({ id: str(a.id), name: str(a.name), size: Number(a.sizeInBytes) || 0 })),
  };
}

function parseLesson(l, date, idx, teachers) {
  const subject = str(l.classJournalName);
  const topics = arr(l.lessonSubjects).filter(s => !s.isDraft);
  const topicText = topics.map(s => htmlToText(s.value && s.value.text)).filter(Boolean).join('\n\n');
  const topicAttachments = topics.flatMap(s => arr(s.value && s.value.attachments)).map(a => ({ id: str(a.id), name: str(a.name), size: Number(a.sizeInBytes) || 0 }));
  const homework = arr(l.homeTasks).map(parseHomework).filter(h => h.meaningful);
  const evaluations = arr(l.evaluations).map(parseEvaluation);
  const tests = arr(l.scheduledTests).map(t => ({ title: htmlToText(t.name || t.title || t.description || t.subject || '') || 'Pārbaudes darbs' }));
  const number = Number.isFinite(l.lessonNumber) ? l.lessonNumber : null;
  const isTest = topics.some(s => s.isTest) || tests.length > 0 || evaluations.some(e => e.isTest);
  let t = teachers && teachers.get(subject);
  if ((!t || !t.length) && homework.length) t = [...new Set(homework.map(h => h.author).filter(Boolean))];
  return {
    id: `${date}-${number == null ? 'x' + idx : number}-${subject}`,
    number,
    subject,
    room: str(l.roomNumber).replace(/\.$/, ''),
    teachers: t || [],
    topic: topicText,
    topicAttachments,
    homework,
    evaluations,
    isTest,
    tests,
    isBreak: BREAK_RE.test(subject.trim()),
    // Официальный признак разового изменения: урок только для текущей недели
    change: l.isOnlyForCurrentWeek ? { type: 'week-only' } : null,
    links: arr(l.thirdPartyEvents).map(e => ({ name: str(e.name), app: str(e.applicationName) })).filter(e => e.name),
    modified: l.lastModification ? str(l.lastModification.timeModified) : '',
  };
}

function parseDiary(list, journals) {
  const teachers = teacherIndex(journals);
  const days = {};
  for (const d of arr(list)) {
    const date = dateOnly(d.date);
    if (!date) continue;
    const lessons = arr(d.lessons).map((l, i) => parseLesson(l, date, i, teachers));
    // уроки с номером по порядку, «внеплановые» записи (без номера) в конце
    lessons.sort((a, b) => (a.number == null) - (b.number == null) || (a.number || 0) - (b.number || 0));
    days[date] = {
      date,
      empty: !!d.isEmptyDay || lessons.length === 0,
      lessons,
      notes: arr(d.diaryNotes).map(n => ({ teacher: str(n.teacherName), text: str(n.text), created: str(n.timeCreated) })),
      behaviour: arr(d.behaviourEntries).map(b => ({ text: htmlToText(b.text || b.description || b.comment || ''), teacher: str(b.teacherName || b.authorName), created: str(b.timeCreated) })).filter(b => b.text),
    };
  }
  return days;
}

// Изменения между двумя версиями одного дня (по данным предыдущего обновления)
function diffDay(prev, next) {
  if (!prev || !next) return [];
  const key = l => (l.number == null ? null : l.number);
  const before = new Map(prev.lessons.filter(l => key(l) != null).map(l => [key(l), l]));
  const changes = [];
  for (const l of next.lessons) {
    if (key(l) == null) continue;
    const p = before.get(key(l));
    if (!p) changes.push({ number: l.number, kind: 'added', subject: l.subject });
    else if (p.subject !== l.subject) changes.push({ number: l.number, kind: 'subject', from: p.subject, to: l.subject });
    else if (p.room !== l.room) changes.push({ number: l.number, kind: 'room', from: p.room, to: l.room });
    before.delete(key(l));
  }
  for (const p of before.values()) changes.push({ number: p.number, kind: 'removed', subject: p.subject });
  return changes;
}

// ---------- Оценки ----------
// Числовое значение оценки (10-балльная система, проценты, зачёт)
function numericGrade(v) {
  const s = str(v).trim().replace(',', '.');
  if (/^\d{1,2}$/.test(s)) { const n = Number(s); return n >= 1 && n <= 10 ? n : null; }
  const pct = s.match(/^(\d{1,3})\s*%$/);
  if (pct) return null;
  return null;
}

function collectGrades(days) {
  const out = [];
  for (const day of Object.values(days || {})) {
    for (const l of day.lessons) {
      for (const e of l.evaluations) {
        out.push({
          id: e.id, subject: l.subject, value: e.value, numeric: e.isNonAttendance ? null : numericGrade(e.value),
          isNonAttendance: e.isNonAttendance, isTest: e.isTest, typeName: e.typeName, typeAbbr: e.typeAbbr,
          date: e.lessonDate || day.date, created: e.created, topic: e.topic, teachers: l.teachers, isNew: e.isNew,
        });
      }
    }
  }
  // одна оценка может прийти в двух неделях (если запросы пересекаются)
  const seen = new Set();
  return out.filter(g => (seen.has(g.id) ? false : seen.add(g.id))).sort((a, b) => b.date.localeCompare(a.date) || b.created.localeCompare(a.created));
}

// ---------- Контрольные ----------
// Источники: официальный график (/api/test-schedules) и пометки «pārbaudes darbs» в уроках дневника.
function parseTestSchedules(list) {
  const out = [];
  const walk = (v, ctx) => {
    if (Array.isArray(v)) return v.forEach(x => walk(x, ctx));
    if (!v || typeof v !== 'object') return;
    const date = dateOnly(v.date || v.testDate || v.lessonDate || (v.datePeriod && v.datePeriod.from) || '');
    const subject = str(v.journalName || v.disciplineName || v.subject || v.classJournalName || ctx.subject || '');
    const title = htmlToText(v.name || v.title || v.description || v.theme || '');
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && (subject || title)) out.push({ date, subject: subject || title, title: title && title !== subject ? title : '', source: 'schedule' });
    for (const val of Object.values(v)) if (val && typeof val === 'object') walk(val, { subject: subject || ctx.subject });
  };
  walk(list, {});
  return out;
}

function collectTests(days, scheduled, fromDate) {
  const out = [];
  for (const day of Object.values(days || {})) {
    if (fromDate && day.date < fromDate) continue;
    for (const l of day.lessons) {
      if (!l.isTest || l.evaluations.some(e => e.isTest && e.value)) continue;   // уже оценено - не «предстоящая»
      out.push({ date: day.date, subject: l.subject, title: l.tests[0] ? l.tests[0].title : firstLine(l.topic), number: l.number, source: 'diary' });
    }
  }
  for (const t of scheduled || []) {
    if (fromDate && t.date < fromDate) continue;
    if (!out.some(o => o.date === t.date && o.subject === t.subject)) out.push(t);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.number || 0) - (b.number || 0));
}

const firstLine = t => {
  const line = str(t).split('\n').map(s => s.trim()).find(Boolean) || '';
  if (line.length <= 120) return line;
  const cut = line.slice(0, 120);
  const at = Math.max(cut.lastIndexOf(' / '), cut.lastIndexOf('. '), cut.lastIndexOf('? '));
  return (at > 40 ? cut.slice(0, at + 1) : cut.replace(/\s+\S*$/, '')).trim() + '…';
};

// ---------- Посещаемость ----------
function parseAttendance(stats, excuses) {
  if (!stats || typeof stats !== 'object') return null;
  const types = arr(stats.disciplineTypes);
  const main = types.find(t => t.type === 'MandatoryContent') || types[0] || null;
  const days = k => arr(stats[k]).map(g => ({ date: dateOnly(g.date), lessons: arr(g.nonAttendances).map(n => ({ subject: str(n.disciplineName), value: str(n.value), type: str(n.type) })) }));
  const res = {
    lessons: main ? Number(main.attendableLessonsCount) || 0 : 0,
    missed: main ? Number(main.total) || 0 : 0,
    justified: main ? Number(main.justifiedCount) || 0 : 0,
    sickness: main ? Number(main.sicknessCount) || 0 : 0,
    other: main ? Number(main.otherCount) || 0 : 0,
    unjustified: main ? Number(main.nonJustifiedCount) || 0 : 0,
    justifiedDays: days('justified'),
    unjustifiedDays: days('nonJustified'),
    excuses: arr(excuses).map(e => ({ from: dateOnly(e.period && e.period.from), to: dateOnly(e.period && e.period.to), type: str(e.type), notes: str(e.notes), author: str(e.authorName) })),
  };
  res.percent = res.lessons ? Math.floor(((res.lessons - res.missed) / res.lessons) * 100) : null;
  return res;
}

// ---------- Новости школы ----------
function parseNews(list) {
  return arr(list).map(n => ({
    title: str(n.title), html: str(n.body), text: htmlToText(n.body), date: str(n.lastModificationDate),
    important: !!n.isImportant, isNew: !!n.isNew, type: str(n.type),
  })).filter(n => n.title).slice(0, 20);
}

// ---------- Почта ----------
function parseMailFolders(list) {
  return arr(list).map(f => ({ type: str(f.type), name: str(f.name) })).filter(f => f.type);
}

function parseMessages(list) {
  return arr(list).map(m => ({
    id: str(m.id),
    subject: str(m.subject) || '(bez tēmas)',
    from: str(m.authorName),
    date: str(m.timeCreated),
    html: str(m.body),
    preview: htmlToText(str(m.body).split(/_{10,}/)[0]).replace(/\s+/g, ' ').slice(0, 180),
    unread: str(m.status).toLowerCase() !== 'read' || !!m.isNew,
    attachments: arr(m.attachments).map(a => ({ id: str(a.id || a.fileId), name: str(a.name || a.fileName), size: Number(a.sizeInBytes || a.size) || 0 })),
    recipients: m.recipientsData && !m.recipientsData.hideRecipients ? arr(m.recipientsData.recipients).map(r => str(r.name)) : [],
  }));
}

// ---------- Время уроков ----------
// Ищем пары времени «ЧЧ:ММ» в ответе API или в тексте окна «Stundu laiki».
function parseBellTimes(source) {
  const bells = {};
  const put = (n, a, b) => { n = Number(n); if (n >= 0 && n <= 15 && a && b && !bells[n]) bells[n] = { start: normTime(a), end: normTime(b) }; };
  const T = /(\d{1,2})[:.](\d{2})/;
  if (source && typeof source === 'object') {
    const walk = v => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (!v || typeof v !== 'object') return;
      const vals = Object.entries(v);
      const num = vals.find(([k, x]) => /number|index|nr|lesson/i.test(k) && Number.isFinite(Number(x)) && x !== '' && typeof x !== 'object');
      const start = vals.find(([k, x]) => /start|from|begin|sakum/i.test(k) && typeof x === 'string' && T.test(x));
      const end = vals.find(([k, x]) => /end|to|beig/i.test(k) && typeof x === 'string' && T.test(x));
      if (num && start && end) put(num[1], start[1].match(T)[0], end[1].match(T)[0]);
      vals.forEach(([, x]) => { if (x && typeof x === 'object') walk(x); });
    };
    walk(source);
  } else if (typeof source === 'string') {
    const re = /(?:^|\n)\s*(\d{1,2})\.?\s*(?:stunda)?\s*\n?\s*(\d{1,2}[:.]\d{2})\s*[-–‑—]\s*(\d{1,2}[:.]\d{2})/g;
    let m; while ((m = re.exec(source))) put(m[1], m[2], m[3]);
  }
  return Object.keys(bells).length >= 3 ? bells : null;
}
const normTime = t => { const m = str(t).match(/(\d{1,2})[:.](\d{2})/); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };

module.exports = {
  htmlToText, isMeaningful, parseUser, currentProfile, parsePeriods, parseJournals, parseDiary, diffDay,
  numericGrade, collectGrades, parseTestSchedules, collectTests, parseAttendance, parseNews,
  parseMailFolders, parseMessages, parseBellTimes, dateOnly,
};
