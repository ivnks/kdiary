'use strict';
// Что нового в снимке данных по сравнению с тем, о чём уже сообщали.
// Чистые функции без Electron (тесты: test/notify.test.js).
//
// state = { profile, since, seen: { ключ: время } }. При первом запуске (или смене ученика)
// всё, что уже есть в дневнике, считается известным. История за год догружается позже, поэтому
// дополнительно сверяется дата создания: старые записи никогда не становятся «новыми».
const { dayKey, addDays } = require('./util/dates');
const { t: tr } = require('./i18n');

const DAY = 86400e3;
const SLACK = 3 * 3600e3;        // e-klase не указывает часовой пояс, допускаем сдвиг
const TESTS_FROM_HOUR = 15;      // о завтрашней контрольной напоминаем после уроков

const time = s => { const t = Date.parse(s || ''); return Number.isFinite(t) ? t : 0; };

function diff(snap, prev, now = new Date()) {
  const profile = (snap.user && (snap.user.profileId || snap.user.name)) || '';
  const first = !prev || !prev.since || prev.profile !== profile;
  const state = first ? { profile, since: now.getTime(), seen: {} } : { ...prev, seen: { ...prev.seen } };
  const items = [];
  let changed = first;
  const add = (key, item) => {
    if (state.seen[key]) return;
    state.seen[key] = now.getTime(); changed = true;
    if (!first && item) items.push(item);
  };
  const fresh = iso => { const t = time(iso); return t >= state.since - SLACK && now.getTime() - t < 7 * DAY; };

  for (const g of snap.grades || []) {
    // без времени создания берём конец дня урока
    const isNew = !g.isNonAttendance && fresh(g.created || g.date + 'T23:59:00');
    add('g:' + g.id, isNew && { type: 'grades', view: 'grades', title: `${g.subject}: ${g.value}`, body: [tr(g.isTest ? 'Проверочная работа' : 'Новая оценка'), g.topic].filter(Boolean).join(' · ') });
  }
  for (const m of (snap.mail && snap.mail.messages) || []) {
    add('m:' + m.id, m.unread && fresh(m.date) && { type: 'mail', view: 'mail', title: tr('Письмо: {0}', m.from.replace(/\s*\([^)]*\)\s*$/, '')), body: m.subject });
  }
  const today = dayKey(now), tomorrow = dayKey(addDays(now, 1));
  const when = d => (d === today ? tr('сегодня') : d === tomorrow ? tr('завтра') : d.split('-').reverse().slice(0, 2).join('.'));
  for (const day of Object.values(snap.days || {})) {
    if (day.date < today) continue;
    for (const c of day.changes || []) {
      add(['c', day.date, c.number, c.kind, c.subject || '', c.from || '', c.to || ''].join(':'), { type: 'changes', view: 'diary', title: tr('Изменение в расписании, {0}', when(day.date)), body: changeText(c, day) });
    }
  }
  if (now.getHours() >= TESTS_FROM_HOUR) {
    for (const t of snap.tests || []) {
      if (t.date !== tomorrow) continue;
      const key = `t:${t.date}:${t.subject}`;
      if (state.seen[key]) continue;
      state.seen[key] = now.getTime(); changed = true;
      items.push({ type: 'tests', view: 'home', title: tr('Завтра контрольная: {0}', t.subject), body: t.title || tr('Проверьте, всё ли готово') });
    }
  }
  return { items, state, changed };
}

function changeText(c, day) {
  const l = (day.lessons || []).find(x => x.number === c.number);
  if (c.kind === 'subject') return tr('{0}. урок: {1} вместо {2}', c.number, c.to, c.from);
  if (c.kind === 'room') return tr(c.from ? '{0}. урок{1}: кабинет {2} вместо {3}' : '{0}. урок{1}: кабинет {2}', c.number, l ? ` (${l.subject})` : '', c.to || '—', c.from);
  if (c.kind === 'removed') return tr('{0}. урок ({1}) убран', c.number, c.subject);
  return tr('Добавлен {0}. урок: {1}', c.number, c.subject);
}

// Больше трёх сообщений одного вида сворачиваем в одно
const MANY = { grades: 'Новых оценок: {0}', mail: 'Новых писем: {0}', changes: 'Изменений в расписании: {0}', tests: 'Контрольных завтра: {0}' };
function group(items) {
  const out = [];
  for (const type of Object.keys(MANY)) {
    const list = items.filter(i => i.type === type);
    if (list.length <= 3) out.push(...list);
    else out.push({ type, view: list[0].view, title: tr(MANY[type], list.length), body: list.slice(0, 3).map(i => i.title).join('\n') });
  }
  return out;
}

// С включённым PIN-кодом содержимое не показываем: только сколько и чего нового
function plain(items) {
  return Object.keys(MANY).map(type => items.filter(i => i.type === type)).filter(l => l.length)
    .map(l => ({ type: l[0].type, view: l[0].view, title: tr(MANY[l[0].type], l.length), body: '' }));
}

module.exports = { diff, group, plain };
