// Список изменений, новые версии сверху. Показывается после обновления и из настроек («О программе»).
// Для каждой версии нужны все три языка с одинаковым числом пунктов (test/i18n.test.js).
export const CHANGELOG = [
  { version: '0.3.1', date: '2026-12-21',
    ru: ['В трее kDiary занимает меньше памяти: спрятанное окно через три минуты выгружается. Уведомления приходят как раньше.'],
    lv: ['Fonā kDiary aizņem mazāk atmiņas: paslēptais logs pēc trim minūtēm tiek aizvērts pilnībā. Paziņojumi pienāk tāpat kā iepriekš.'],
    en: ['kDiary uses less memory in the tray: a hidden window is unloaded after three minutes. Notifications arrive as before.'] },
  { version: '0.3.0', date: '2026-12-21',
    ru: [
      'kDiary обновляется сам: когда выйдет новая версия, вверху появится кнопка «Обновить программу».',
      'Итоги года в карточках: откройте «Оценки» и нажмите «Итоги года».',
      'Расписание недели картинкой, чтобы отправить друзьям: кнопка в дневнике.',
      'Размер текста: четыре варианта в настройках.',
      'Запуск вместе с Windows: по желанию, при установке или в настройках.',
      'Дневник открывает новый день с первого урока.',
      'Задания можно отмечать с клавиатуры, а выделение текста больше не ставит галочку.',
      'Открытая новость не закрывается при обновлении, а загрузка истории оценок не зависает без интернета.',
      'После выхода из аккаунта фоновая загрузка сразу останавливается.',
    ],
    lv: [
      'kDiary atjauninās pats: kad iznāks jauna versija, augšā parādīsies poga «Atjaunināt».',
      'Gada kopsavilkums kartītēs: atveriet «Atzīmes» un nospiediet «Gada kopsavilkums».',
      'Nedēļas stundu saraksts kā attēls, ko nosūtīt draugiem: poga dienasgrāmatā.',
      'Teksta izmērs: četri varianti iestatījumos.',
      'Palaišana kopā ar Windows: pēc izvēles, instalējot vai iestatījumos.',
      'Dienasgrāmata jaunu dienu atver no pirmās stundas.',
      'Mājasdarbus var atzīmēt ar tastatūru, un teksta iezīmēšana vairs neieliek ķeksīti.',
      'Atvērta ziņa neaizveras atjaunošanas laikā, un atzīmju vēstures ielāde neiestrēgst bez interneta.',
      'Pēc iziešanas no konta ielāde fonā uzreiz apstājas.',
    ],
    en: [
      'kDiary updates itself: when a new version is out, an “Update” button appears at the top.',
      'Your year in cards: open Grades and press “Year in review”.',
      'Share the week’s timetable as a picture: there is a button in the diary.',
      'Text size: four options in Settings.',
      'Start with Windows: optional, during setup or in Settings.',
      'The diary opens each new day from the first lesson.',
      'Homework can be ticked from the keyboard, and selecting its text no longer ticks it.',
      'An open news item stays open during a refresh, and loading grade history no longer gets stuck offline.',
      'Background loading stops as soon as you sign out.',
    ] },
  { version: '0.2.0', date: '2026-12-20',
    ru: ['Первая публичная версия: дневник, оценки, письма, уведомления, пять расцветок, зима, кот и три языка.'],
    lv: ['Pirmā publiskā versija: dienasgrāmata, atzīmes, vēstules, paziņojumi, piecas krāsu tēmas, ziema, kaķis un trīs valodas.'],
    en: ['First public version: diary, grades, mail, notifications, five colour themes, winter, a cat and three languages.'] },
];

const num = v => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0);
// Всё, что вышло после версии from; без from: весь список
export const since = from => CHANGELOG.filter(c => !from || num(c.version) > num(from));
