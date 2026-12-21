'use strict';
// Тексты главного процесса: уведомления, трей, заголовок окна входа. [русский (ключ), латышский, английский]
// Статусы и ошибки уходят в интерфейс на русском и переводятся там (renderer/js/lib/strings.js).
const STRINGS = [
  ['Открыть kDiary', 'Atvērt kDiary', 'Open kDiary'],
  ['Обновить сейчас', 'Atjaunot tagad', 'Refresh now'],
  ['Выйти', 'Iziet', 'Quit'],
  ['Вид', 'Skats', 'View'],
  ['Вход в e-klase', 'Ienākšana e-klasē', 'Sign in to e-klase'],
  ['kDiary работает в трее', 'kDiary darbojas fonā', 'kDiary is still running'],
  ['Так приходят уведомления. Чтобы выйти, нажмите на значок правой кнопкой. Отключить можно в настройках.', 'Tā var pienākt paziņojumi. Lai izietu, noklikšķiniet uz ikonas ar peles labo pogu. Izslēgt var iestatījumos.', 'This is how notifications reach you. To quit, right-click the tray icon. You can turn this off in Settings.'],
  ['Нужно войти в e-klase', 'Jāienāk e-klasē', 'Sign in to e-klase again'],
  ['Сессия истекла, новые данные не загружаются.', 'Sesija ir beigusies, jauni dati netiek ielādēti.', 'Your session has expired, so new data is not loading.'],
  ['Уведомления работают', 'Paziņojumi darbojas', 'Notifications work'],
  ['Так kDiary сообщит о новой оценке, письме или замене урока.', 'Tā kDiary paziņos par jaunu atzīmi, vēstuli vai stundas maiņu.', 'This is how kDiary will tell you about a new grade, message or lesson change.'],
  ['Проверочная работа', 'Pārbaudes darbs', 'Test'],
  ['Новая оценка', 'Jauna atzīme', 'New grade'],
  ['Письмо: {0}', 'Vēstule: {0}', 'Mail: {0}'],
  ['сегодня', 'šodien', 'today'],
  ['завтра', 'rīt', 'tomorrow'],
  ['Изменение в расписании, {0}', 'Izmaiņas stundu sarakstā, {0}', 'Timetable change, {0}'],
  ['Завтра контрольная: {0}', 'Rīt pārbaudes darbs: {0}', 'Test tomorrow: {0}'],
  ['Проверьте, всё ли готово', 'Pārbaudiet, vai viss ir gatavs', 'Check that you are ready'],
  ['{0}. урок: {1} вместо {2}', '{0}. stunda: {1}, nevis {2}', 'Lesson {0}: {1} instead of {2}'],
  ['{0}. урок{1}: кабинет {2}', '{0}. stunda{1}: kabinets {2}', 'Lesson {0}{1}: room {2}'],
  ['{0}. урок{1}: кабинет {2} вместо {3}', '{0}. stunda{1}: kabinets {2}, nevis {3}', 'Lesson {0}{1}: room {2} instead of {3}'],
  ['{0}. урок ({1}) убран', '{0}. stunda ({1}) noņemta', 'Lesson {0} ({1}) removed'],
  ['Добавлен {0}. урок: {1}', 'Pievienota {0}. stunda: {1}', 'Lesson {0} added: {1}'],
  ['Новых оценок: {0}', 'Jaunas atzīmes: {0}', 'New grades: {0}'],
  ['Новых писем: {0}', 'Jaunas vēstules: {0}', 'New messages: {0}'],
  ['Изменений в расписании: {0}', 'Izmaiņas stundu sarakstā: {0}', 'Timetable changes: {0}'],
  ['Контрольных завтра: {0}', 'Pārbaudes darbi rīt: {0}', 'Tests tomorrow: {0}'],
];
const COL = { ru: 0, lv: 1, en: 2 };
const MAP = new Map(STRINGS.map(s => [s[0], s]));
let col = 0;

const setLang = l => { col = COL[l] || 0; };
function t(key, ...args) {
  const row = MAP.get(key);
  return (row ? row[col] : key).replace(/\{(\d)\}/g, (_m, i) => String(args[i] ?? ''));
}
// Язык системы для первого запуска
const fromLocale = loc => (/^lv/i.test(loc) ? 'lv' : /^ru/i.test(loc) ? 'ru' : 'en');

module.exports = { t, setLang, fromLocale, STRINGS };
