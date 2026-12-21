// Язык интерфейса: ru (исходный), lv, en. Русский текст служит ключом словаря strings.js.
// Шаблоны html`...` переводят свой постоянный текст сами (dom.js), остальное проходит через t().
import { STRINGS, PLURALS } from './strings.js';

export const LANGS = [['ru', 'Русский'], ['lv', 'Latviešu'], ['en', 'English']];
export let lang = 'ru';

const DICT = { lv: new Map(STRINGS.map(s => [s[0], s[1]])), en: new Map(STRINGS.map(s => [s[0], s[2]])) };
const CYR = /[А-Яа-яЁё]/;

// Массивы меняются на месте, поэтому импортировавшие их модули сразу видят новый язык
export const WEEKDAYS = [], WEEKDAYS_SHORT = [], MONTHS = [], MONTHS_GEN = [], MONTHS_NOM = [], MONTHS_SHORT = [];
const list = s => s.split(' ');
const EN_MONTHS = list('January February March April May June July August September October November December');
const LV_MONTHS = list('janvāris februāris marts aprīlis maijs jūnijs jūlijs augusts septembris oktobris novembris decembris');
const RU_GEN = list('января февраля марта апреля мая июня июля августа сентября октября ноября декабря');
const upper = a => a.map(s => s[0].toUpperCase() + s.slice(1));
const DATES = {
  ru: [list('воскресенье понедельник вторник среда четверг пятница суббота'), list('Вс Пн Вт Ср Чт Пт Сб'), RU_GEN, RU_GEN,
    list('Январь Февраль Март Апрель Май Июнь Июль Август Сентябрь Октябрь Ноябрь Декабрь'), list('янв фев мар апр мая июн июл авг сен окт ноя дек')],
  lv: [list('svētdiena pirmdiena otrdiena trešdiena ceturtdiena piektdiena sestdiena'), list('Sv P O T C Pk S'), LV_MONTHS,
    list('janvāra februāra marta aprīļa maija jūnija jūlija augusta septembra oktobra novembra decembra'),
    upper(LV_MONTHS), list('janv. febr. marts apr. maijs jūn. jūl. aug. sept. okt. nov. dec.')],
  en: [list('Sunday Monday Tuesday Wednesday Thursday Friday Saturday'), list('Sun Mon Tue Wed Thu Fri Sat'), EN_MONTHS, EN_MONTHS, EN_MONTHS, EN_MONTHS.map(m => m.slice(0, 3))],
};

export function setLang(l) {
  lang = DATES[l] ? l : 'ru';
  [WEEKDAYS, WEEKDAYS_SHORT, MONTHS, MONTHS_GEN, MONTHS_NOM, MONTHS_SHORT].forEach((a, i) => a.splice(0, a.length, ...DATES[lang][i]));
  if (globalThis.document) document.documentElement.lang = lang;
}
setLang(globalThis.location ? new URLSearchParams(location.search).get('lang') : 'ru');

const fill = (s, args) => (args.length ? s.replace(/\{(\d)\}/g, (_m, i) => String(args[i] ?? '')) : s);

// Перевод строки. Пробелы по краям сохраняются, неизвестный текст возвращается как есть.
export function t(s, ...args) {
  if (s == null) return s;
  s = String(s);
  if (lang === 'ru' || !CYR.test(s)) return fill(s, args);
  const [, a, key, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s), dict = DICT[lang];
  if (dict.has(key)) return a + fill(dict.get(key), args) + b;
  // Готовые сообщения главного процесса: «… ошибку 503» ищем как «… ошибку {0}», «Ошибка сети: …» по началу
  const nums = [], gen = key.replace(/\d+/g, n => `{${nums.push(n) - 1}}`);
  if (nums.length && dict.has(gen)) return a + fill(dict.get(gen), nums) + b;
  const colon = key.indexOf(': ');
  if (colon > 0 && dict.has(key.slice(0, colon))) return a + dict.get(key.slice(0, colon)) + key.slice(colon) + b;
  return fill(s, args);
}

// Постоянные части html-шаблона: переводится текст между тегами и в атрибутах
const cache = new WeakMap();
export function translateChunks(strings) {
  if (lang === 'ru') return strings;
  let c = cache.get(strings);
  if (!c) cache.set(strings, c = {});
  return c[lang] || (c[lang] = strings.map(s => (CYR.test(s) ? s.replace(/[^<>"]+/g, m => t(m)) : s)));
}

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (lang === 'en') return PLURALS[one][1][Math.abs(n) === 1 ? 0 : 1];
  if (lang === 'lv') return PLURALS[one][0][b === 1 && a !== 11 ? 0 : 1];
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  return b === 1 ? one : many;
}

// «21 декабря», «21. decembris», «21 December»
export const dm = (d, short = false) => `${d.getDate()}${lang === 'lv' ? '.' : ''} ${(short ? MONTHS_SHORT : MONTHS)[d.getMonth()]}`;
export const withYear = (s, y) => (lang === 'lv' ? `${y}. gada ${s}` : `${s} ${y}`);
// Дробная часть: в английском точка, иначе запятая
export const dec = s => (lang === 'en' ? s : s.replace('.', ','));
// Строчные буквы внутри фразы: в английском дни недели и месяцы остаются с заглавной
export const low = s => (lang === 'en' && !/^(Today|Tomorrow)$/.test(s) ? s : s.toLowerCase());
