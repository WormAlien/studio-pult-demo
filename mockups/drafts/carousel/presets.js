// presets.js - пресеты владельца: снимок всех восьми групп и что с ним делать.
//
// Модель, а не экран: ни DOM, ни fetch, ни таймеров, ни картинок. Всё, что уходит
// наружу, уходит через транспорт, который дают снаружи - тот же шов, что в state.js
// контракта (`transport({ kind, n, patch, code, index }) -> Result`). Демонстрационный
// транспорт отвечает `{ ok: false, code: 'demo', text: 'демонстрация' }`, и модуль
// показывает это как есть, а не как успех.
//
// Три вещи, ради которых модуль существует отдельно:
//   1. имя пресета ограничено 23 БАЙТАМИ, то есть одиннадцатью кириллическими знаками
//      (src/presets.h:18 и :148). Поле обязано считать байты, а не знаки, иначе имя
//      обрежется молча;
//   2. пресет - снимок ВСЕХ восьми групп, у каждой исход SKIP / OFF / ON / KEY
//      (src/presets.h:22-27). Восьмая - люстра LU (src/groups.h:32-41), и она
//      снимается наравне с остальными, а не «вне пресетов»;
//   3. видно, что пресет трогает, а что пропускает, и это видно ДО нажатия.
//
// 🔴 Стоп-лист, который держится прямо здесь:
//   - пресет ленты WLED пульт не переключает. Снимок всегда записывает «не трогать»
//     (0), а применение пресета, пришедшего с чужим номером пресета ленты, номер
//     не шлёт и говорит об этом строкой квитанции;
//   - ИК-группы умеют только KEY и SKIP: у них нет пары вкл/выкл (src/groups.h:116-123),
//     и ON им не выставляется ни снимком, ни правкой, ни применением;
//   - у ИК нет ни состояния, ни обратной связи, поэтому квитанция по ним говорит
//     «не ушло» честно, а не «включено».
//
// Словарь контракта соблюдается буквально: слово, которым в прошивке назван RF-адрес
// MiBoxer, здесь не употребляется ни разу - остановка кольца называется `stop`,
// в интерфейсе стоит имя остановки текстом. И `src_index` наружу не выходит никогда:
// везде колонка `n`, как её видит владелец.

// Остановки кольца и ответ «где живёт группа» берутся у кольца, а не переписываются
// здесь второй раз: `poses.js` - единственный владелец STOPS. Рукописная копия однажды
// уже отстала от него - в модуле лежал список из четырёх остановок с именами ГРУПП
// вместо имён остановок, а кольцо владелец свёл к пяти зонам 21.09. Цикла нет:
// `poses.js` не импортирует ничего.

import { STOPS, stopOfGroup } from './poses.js';

// --------------------------------------------------------------- исходы и лимиты

// Исход пресета на одну группу. Строки повторяют имена из прошивки (PK_SKIP, PK_OFF,
// PK_ON, PK_KEY), чтобы разговор о пресете шёл одними словами с кодом.
export const KIND = Object.freeze({ SKIP: 'SKIP', OFF: 'OFF', ON: 'ON', KEY: 'KEY' });

// Числа прошивки: PK_SKIP=0, PK_OFF=1, PK_ON=2, PK_KEY=3 (src/presets.h:22-27).
export const KIND_CODE = Object.freeze({ SKIP: 0, OFF: 1, ON: 2, KEY: 3 });
export const KIND_BY_CODE = Object.freeze({ 0: 'SKIP', 1: 'OFF', 2: 'ON', 3: 'KEY' });
export const KINDS = Object.freeze(['SKIP', 'OFF', 'ON', 'KEY']);

export const NAME_MAX_BYTES = 23; // src/presets.h:18, PRESET_NAME_LEN 24 минус NUL
export const PRESET_MAX = 12;     // src/presets.h:17
export const GROUP_COUNT = 8;     // src/groups.h:12
export const STOP_NONE = -1;      // группа вне кольца: люстра живёт на значке, а не в остановке

// 0 = «пресет ленты не трогать» (src/presets.h:47). 255 - метка миграции из PRS1
// (src/presets.h:16), номером пресета не является и в новом файле не встречается.
export const WLED_PLAIN_ON = 0;
export const WLED_LEGACY = 255;

export const TRANSPORT = Object.freeze({ RADIO: 'radio', WLED: 'wled', IR: 'ir', LU: 'lu' });

// Возможности по транспорту. Состав строки карточки задаётся ТОЛЬКО этим (контракт,
// раздел 2.6): `preset` у ленты - это кнопка пресета на самой ленте WLED, а не пресеты
// владельца, и она намеренно не рисуется (стоп-лист). У ИК `key_only`.
const CAPS = Object.freeze({
  radio: Object.freeze({ on_off: true, bright: true, hue: true, preset: false, key_only: false }),
  wled: Object.freeze({ on_off: true, bright: true, hue: false, preset: true, key_only: false }),
  ir: Object.freeze({ on_off: false, bright: false, hue: false, preset: false, key_only: true }),
  lu: Object.freeze({ on_off: true, bright: false, hue: false, preset: false, key_only: false }),
});

// Восемь групп в порядке n - так их видит владелец (ground-truth.md, колонка n).
// Имена групп - подписи владельца из канона, они не описывают сторону комнаты и
// переименованию интерфейсом не подлежат (контракт, раздел 7, строка 15).
//
// 🔴 Порядок здесь НЕ совпадает с порядком массива GROUPS в прошивке
// (M1, M2, M3, M4, IR1, IR2, WL, LU - src/groups.h:32-41): у WL n=5, а в массиве он
// седьмым слотом, поэтому `src_index` и `n` - разные числа, и внутрь не выходит первое.
export const GROUPS = Object.freeze([
  group(1, 'M1', 'Подсветка над окном', TRANSPORT.RADIO),
  group(2, 'M2', 'Панели над прослушкой', TRANSPORT.RADIO),
  group(3, 'M3', 'Левая в зоне', TRANSPORT.RADIO),
  group(4, 'M4', 'Правая', TRANSPORT.RADIO),
  group(5, 'WL', 'WLED', TRANSPORT.WLED),
  group(6, 'IR1', 'Зона TV', TRANSPORT.IR),
  group(7, 'IR2', 'Бассловушки у входа', TRANSPORT.IR),
  group(8, 'LU', 'Люстра', TRANSPORT.LU),
]);

// Полки остановок: пресеты показываются по остановке кольца, а не общим списком
// на двенадцать имён (worklog-draft-carousel.md, раздел 5). И имя, и состав полки
// берутся у самой остановки, в порядке кольца. Здесь стоял рукописный список из
// четырёх полок - с именами ГРУПП вместо имён остановок («Низ и правая», «Левая
// нижняя»), без пятой остановки и с составом, отставшим от кольца: он и разошёлся
// с кольцом, когда владелец свёл его к пяти зонам 21.09. Полка приборной остановки
// пуста по делу - групп света на ней нет, и пресету там взяться неоткуда: снимок
// такой остановки не собирается, а отказывает словами (captureForStop).
export const SHELF = Object.freeze(STOPS.map((s, i) => shelf(i, s.title, s.groups)));

// Номер остановки группа не носит с собой, а спрашивает у кольца (`stopOfGroup`): у
// люстры выходит `-1`, то есть STOP_NONE - своего места в кольце у неё нет, она висит
// над всей комнатой. Своей копии этого ответа в модуле нет намеренно: копия отвечала
// бы иначе, чем кольцо, а вопрос один и тот же.
function group(n, id, title, transport) {
  return Object.freeze({ n, id, title, transport, stop: stopOfGroup(n), caps: CAPS[transport] });
}

function shelf(index, title, groups) {
  return Object.freeze({ index, title, groups: Object.freeze(groups.slice()) });
}

// ------------------------------------------------------------------ группы: доступ

export function groupByN(n) {
  const i = Number(n) - 1;
  return Number.isInteger(i) && i >= 0 && i < GROUPS.length && GROUPS[i].n === Number(n)
    ? GROUPS[i]
    : null;
}

export function groupById(id) {
  const key = String(id);
  for (const g of GROUPS) if (g.id === key) return g;
  return null;
}

export function capsOf(n) {
  const g = groupByN(n);
  return g ? g.caps : null;
}

// У группы нет пары вкл/выкл - это свойство железа, а не настройка интерфейса.
export function isKeyOnly(n) {
  const g = groupByN(n);
  return !!(g && g.caps.key_only);
}

export function stopOf(n) {
  const g = groupByN(n);
  return g ? g.stop : STOP_NONE;
}

export function shelfOf(index) {
  const i = Number(index);
  return Number.isInteger(i) && i >= 0 && i < SHELF.length ? SHELF[i] : null;
}

export function groupsOfStop(index) {
  const s = shelfOf(index);
  return s ? s.groups.slice() : [];
}

// Части пресета, которые стоят на группах канона. Часть не по канону (чужой снимок,
// битая запись с устройства) в охват и в паспорт не попадает - её ловит validatePreset,
// и молча приписать ей действие было бы хуже, чем не показать её вовсе.
function canonParts(preset) {
  if (!preset || !Array.isArray(preset.groups)) return [];
  return preset.groups.filter((p) => p && typeof p === 'object' && groupByN(p.n));
}

// ------------------------------------------------------------------ имя пресета

// Байты UTF-8, а не знаки. Прошивка меряет строку в байтах (`name.length()`,
// src/presets.h:148), а кириллица стоит два байта за знак, поэтому 23 байта - это
// одиннадцать русских букв, а не двадцать три. Считаем вручную, без TextEncoder:
// модуль не зависит от окружения, а результат тот же.
// Одиночный суррогат считается за три байта - ровно так его и закодирует UTF-8
// (знаком замены U+FFFD), и молча пропустить его нельзя.
export function utf8Length(text) {
  const s = text == null ? '' : String(text);
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) {
      bytes += 1;
    } else if (c < 0x800) {
      bytes += 2;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        bytes += 4;
        i++;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

// Обрезка до предела в байтах, но по знакам: суррогатная пара не рвётся пополам,
// и многоточие не дописывается (оно съело бы байты и соврало про длину).
export function clampName(text, maxBytes = NAME_MAX_BYTES) {
  const s = text == null ? '' : String(text);
  let bytes = 0;
  let out = '';
  for (const ch of s) {
    const b = utf8Length(ch);
    if (bytes + b > maxBytes) break;
    out += ch;
    bytes += b;
  }
  return out;
}

// Проверка поля имени. Тексты повторяют прошивку, но с числом: «23 байт» владельцу
// ничего не объясняет, а «влезает 11 кириллических знаков» объясняет.
export function validateName(text) {
  const s = text == null ? '' : String(text);
  const bytes = utf8Length(s);
  if (!s.length) {
    return { ok: false, code: 'empty', bytes: 0, max: NAME_MAX_BYTES, text: 'не назван пресет' };
  }
  if (bytes > NAME_MAX_BYTES) {
    return {
      ok: false,
      code: 'long',
      bytes,
      max: NAME_MAX_BYTES,
      text:
        'имя длиннее ' + NAME_MAX_BYTES + ' байт: ' + bytes +
        ', влезает 11 кириллических знаков',
    };
  }
  return {
    ok: true,
    code: 'ok',
    bytes,
    max: NAME_MAX_BYTES,
    text: 'имя ' + bytes + ' из ' + NAME_MAX_BYTES + ' байт',
  };
}

// Имена сравниваются как в прошивке - strcmp (src/presets.h:117): регистр и пробелы
// значимы, «Свет», «свет» и «Свет » - три разных пресета. Нормализации здесь нет
// намеренно: normalizeTitle живёт в shots.js и служит именам кадров, а здесь имя -
// ключ пресета, и подмена ключа сломала бы адресацию.
export function sameName(a, b) {
  return (a == null ? '' : String(a)) === (b == null ? '' : String(b));
}

// 🔴 `id` пресета - позиция в файле, и он НЕ стабилен: `/preset/del` сдвигает все
// последующие записи (src/presets.h:277). Устойчивый ключ один - имя, поэтому и
// поиск, и обновление идут по имени.
export function indexOfName(presets, name) {
  const list = Array.isArray(presets) ? presets : [];
  for (let i = 0; i < list.length; i++) {
    if (list[i] && sameName(list[i].name, name)) return i;
  }
  return -1;
}

export function canAddPreset(presets) {
  const n = Array.isArray(presets) ? presets.length : 0;
  if (n >= PRESET_MAX) {
    return {
      ok: false,
      code: 'full',
      text: 'пресетов уже ' + PRESET_MAX + ', сначала удали ненужный',
    };
  }
  return { ok: true, code: 'ok', text: 'свободно ' + (PRESET_MAX - n) + ' из ' + PRESET_MAX };
}

// ------------------------------------------------------------- запись пресета

// Preset = {
//   name: string,            // <= 23 байт UTF-8
//   groups: [GroupPart x8],  // индекс = n - 1: порядок по n, а не по src_index
//   wledPreset: number,      // 0 = пресет ленты не трогать; иначе номер из записи
//   id: number,              // позиция в файле; -1 = «ещё не сохранён». Ключ пресета - имя
//   notes: [string],         // что поправили при сборке, словами, а не молча
// }
// GroupPart = { n, id, kind, br, hue, key }
//   br  - 0..255, только у ON радио и ленты (`bri` в прошивке, src/presets.h:248);
//   hue - 0..359, только у ON радио (`hue` в прошивке, :252); в транспорт уходит
//         полем `c`, как в `store.list()` контракта (раздел 2.5);
//   key - имя записанной ИК-кнопки, только у KEY.
// Яркость и оттенок хранятся только у ON намеренно: у OFF и SKIP они не применяются,
// а показанная в паспорте яркость, которую никто не отправит, - обещание.

function clampInt(value, min, max, fallback) {
  const v = Math.round(Number(value));
  if (!Number.isFinite(v)) return fallback;
  return v < min ? min : v > max ? max : v;
}

// Вид принимается и словом (`ON`, `on`), и числом (2), и числом в строке (`2`): в
// прошивке это число от 0 до 3, в разговоре о пресете - слово, а заставлять
// вызывающего переводить самому не за что. Непонятый вид - не пропуск, а ошибка:
// молча записать SKIP туда, где просили вкл, значит стереть действие группы.
function kindOrNull(value) {
  if (value == null) return null;
  let v = value;
  if (typeof v === 'string') {
    const up = v.trim().toUpperCase();
    if (KIND[up]) return KIND[up];
    if (!/^[0-9]+$/.test(up)) return null;
    v = Number(up);
  }
  return KIND_BY_CODE[Number(v)] || null;
}

function normalizeWled(value) {
  const v = Number(value);
  if (!Number.isFinite(v) || v <= 0 || v > 250) return WLED_PLAIN_ON;
  return Math.round(v);
}

// ------------------------------------------------------------- цвет и оттенок

// Одна величина живёт на двух швах под разными именами, и каждый шов говорит на своём:
//   - склад держит в `c` ЦВЕТ группы ('#rrggbb') - так его отдаёт `store.list()`
//     контракта (раздел 2.5), туда же его кладут печь, `set` и карточка (cards.js, `send`);
//   - пресет и прошивка держат в `hue` ОТТЕНЕК 0..359 (src/presets.h:252).
// Без перевода снимок молча терял цвет: `clampInt('#e8dcc0', 0, 359, null)` даёт `null`,
// и о потере не говорило ни одно слово `notes`. Импортировать перевод из cards.js нельзя:
// тамошний `hexToHue` отдаёт `0` и на неразобранном значении, и на сером, а модулю нужно
// уметь сказать «не разобрал», а не отправить красный (`hueToHex(0)` = '#ff0000').
// Насыщенность и светлота при обратном переводе берутся полные: пресет управляет тоном,
// а не пастелью.

// Цвет -> оттенок 0..359. Число принимается как градусы: вызывающий может отдать оттенок
// напрямую. `null` значит «не разобрал» - серый и белый тона не имеют.
function hueOfColor(value) {
  if (value == null) return null;
  if (typeof value === 'number') return clampInt(value, 0, 359, null);
  const m = /^#?([0-9a-f]{6})$/i.exec(String(value).trim());
  if (!m) return null;
  const v = parseInt(m[1], 16);
  const r = ((v >> 16) & 255) / 255;
  const g = ((v >> 8) & 255) / 255;
  const b = (v & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return null;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return clampInt((h * 60 + 360) % 360, 0, 359, null);
}

// Оттенок -> цвет. В транспорт уезжает цвет, а не градусы: в поле `c` у транспорта
// и у склада цвет, и градусы там остались бы значением чужого вида.
function colorOfHue(deg) {
  const h = ((Number(deg) || 0) % 360 + 360) % 360;
  const x = 1 - Math.abs(((h / 60) % 2) - 1);
  let rgb;
  if (h < 60) rgb = [1, x, 0];
  else if (h < 120) rgb = [x, 1, 0];
  else if (h < 180) rgb = [0, 1, x];
  else if (h < 240) rgb = [0, x, 1];
  else if (h < 300) rgb = [x, 0, 1];
  else rgb = [1, 0, x];
  const hx = (c) => Math.round(c * 255).toString(16).padStart(2, '0');
  return '#' + hx(rgb[0]) + hx(rgb[1]) + hx(rgb[2]);
}

function part(n, kind, raw = {}) {
  const g = groupByN(n);
  const caps = g ? g.caps : CAPS.ir;
  const on = kind === KIND.ON;
  return {
    n,
    id: g ? g.id : '',
    kind,
    br: on && caps.bright && raw.br != null ? clampInt(raw.br, 0, 255, null) : null,
    hue: on && caps.hue && raw.hue != null ? clampInt(raw.hue, 0, 359, null) : null,
    key: kind === KIND.KEY && caps.key_only && raw.key ? String(raw.key) : null,
  };
}

function copyPreset(preset) {
  return {
    name: preset.name,
    groups: preset.groups.map((p) => ({
      n: p.n,
      id: p.id,
      kind: p.kind,
      br: p.br,
      hue: p.hue,
      key: p.key,
    })),
    wledPreset: preset.wledPreset,
    id: preset.id,
    notes: preset.notes.slice(),
  };
}

export function validatePreset(preset) {
  if (!preset || typeof preset !== 'object') return { code: 'no-preset', text: 'пресета нет' };
  const check = validateName(preset.name);
  if (!check.ok) return { code: check.code, text: check.text };
  if (!Array.isArray(preset.groups) || preset.groups.length !== GROUP_COUNT) {
    return { code: 'bad-preset', text: 'в пресете не восемь групп' };
  }
  for (const p of preset.groups) {
    if (!p || typeof p !== 'object' || !groupByN(p.n)) {
      return { code: 'bad-group', text: 'в пресете группа не из канона: ' + String(p && p.n) };
    }
  }
  return null;
}

// Сборка записи из частей. Три запрета вшиты здесь, а не в вызывающем коде:
//   - ИК-группе не выставляется ни ON, ни OFF: у неё нет пары вкл/выкл, и снимок
//     для неё - пропуск (src/presets.h:168-170, src/groups.h:116-123);
//   - кнопку шлют только ИК-группы: KEY на радио или ленте - не команда, а ошибка;
//   - KEY без имени кнопки становится SKIP: ссылка в пустоту хуже пропуска.
// Каждая такая замена попадает в `notes`, потому что молчаливая правка чужого
// снимка - это ровно тот класс дефектов, который пульт не терпит.
function build(name, parts, options = {}) {
  const check = validateName(name);
  if (!check.ok) return { ok: false, code: check.code, text: check.text, preset: null };
  const byN = new Map();
  for (const p of Array.isArray(parts) ? parts : []) {
    const n = Number(p && p.n);
    if (groupByN(n)) byN.set(n, p);
  }
  const notes = [];
  const groups = [];
  for (const g of GROUPS) {
    const raw = byN.get(g.n) || {};
    const parsed = kindOrNull(raw.kind);
    if (raw.kind != null && parsed == null) {
      notes.push('(' + g.n + ') ' + g.title + ': вид не разобран, в снимке пропуск');
    }
    let kind = parsed || KIND.SKIP;
    if (g.caps.key_only && (kind === KIND.ON || kind === KIND.OFF)) {
      notes.push('(' + g.n + ') ' + g.title + ': у ИК только кнопки, в снимке пропуск');
      kind = KIND.SKIP;
    }
    if (kind === KIND.KEY && !g.caps.key_only) {
      notes.push('(' + g.n + ') ' + g.title + ': кнопку шлют только ИК-группы, в снимке пропуск');
      kind = KIND.SKIP;
    }
    if (kind === KIND.KEY && !raw.key) {
      notes.push('(' + g.n + ') ' + g.title + ': кнопка не названа, в снимке пропуск');
      kind = KIND.SKIP;
    }
    groups.push(part(g.n, kind, raw));
  }
  const id = Number.isInteger(Number(options.id)) ? Number(options.id) : -1;
  const preset = {
    name: String(name),
    groups,
    wledPreset: normalizeWled(options.wledPreset),
    id,
    notes,
  };
  return {
    ok: true,
    code: 'ok',
    text:
      'пресет ' + preset.name + ': трогает ' + preset.groups.filter((p) => p.kind !== KIND.SKIP).length +
      ' групп из ' + GROUP_COUNT,
    preset,
  };
}

// Снимок текущего состояния пульта - то, что владелец настроил руками
// (src/presets.h:145-181). Идёт по всем восьми группам:
//   радио  - ON/OFF по факту плюс яркость и оттенок;
//   лента  - ON/OFF по факту и яркость, оттенка у неё нет (`caps.hue` false);
//   люстра - только ON/OFF: она умеет только вкл/выкл (src/presets.h:164-167);
//   ИК     - всегда SKIP: состояния у неё нет, кнопка кладётся отдельной правкой.
// Номер пресета ленты WLED снимком НЕ берётся: стоп-лист. Номер, лежащий в настройке
// группы, снимку недоступен по построению (для того, что пришло с устройства, есть
// fromWire и detachWledPreset).
// `list` - ровно формат `store.list()`: [{ n, c, br, on }], где `c` - ЦВЕТ группы
// ('#rrggbb'), а не оттенок: в градусы его переводит `hueOfColor`, а неразобранный
// цвет попадает в `notes` строкой, а не пропадает молча.
export function capture(list, name) {
  const rows = new Map();
  for (const g of Array.isArray(list) ? list : []) {
    const n = Number(g && g.n);
    if (groupByN(n)) rows.set(n, g);
  }
  const notes = [];
  const parts = [];
  for (const g of GROUPS) {
    const row = rows.get(g.n);
    if (!row) {
      parts.push({ n: g.n, kind: KIND.SKIP });
      notes.push('(' + g.n + ') ' + g.title + ': группа не пришла с пульта, в снимке пропуск');
      continue;
    }
    if (g.caps.key_only) {
      parts.push({ n: g.n, kind: KIND.SKIP });
      continue;
    }
    const hue = hueOfColor(row.c);
    if (hue == null && row.c != null && row.on && g.caps.hue) {
      notes.push('(' + g.n + ') ' + g.title + ': цвет не разобран, в снимок не записан');
    }
    parts.push({
      n: g.n,
      kind: row.on ? KIND.ON : KIND.OFF,
      br: row.br,
      hue,
    });
  }
  const built = build(name, parts, { id: -1, wledPreset: WLED_PLAIN_ON });
  if (built.ok) built.preset.notes = built.preset.notes.concat(notes);
  return built;
}

// Разбор ответа `/preset/get?id=` (src/presets.h:314-331). Здесь номер пресета ленты
// приходит с устройства, поэтому он остаётся в записи как факт, но с оговоркой в
// `notes`: пульт его не переключает, а отцепка снимает (detachWledPreset).
// Группы устройства адресуются по `id`, а не по позиции: порядок в ответе - src_index,
// у WL там седьмой слот, и опираться на него нельзя.
export function fromWire(row) {
  const src = row && typeof row === 'object' ? row : {};
  const list = Array.isArray(src.groups) ? src.groups : [];
  const parts = [];
  for (const g of list) {
    const known = groupById(g && g.id);
    if (!known) continue;
    parts.push({ n: known.n, kind: g.kind, br: g.bri, hue: g.hue, key: g.key });
  }
  const built = build(src.name, parts, { id: src.id, wledPreset: src.wledPreset });
  if (built.ok) {
    if (src.irStale) built.preset.notes.push('ИК-часть пресета устарела на устройстве');
    if (built.preset.wledPreset !== WLED_PLAIN_ON) {
      built.preset.notes.push(
        'в записи лежит пресет ленты ' + built.preset.wledPreset + ': пульт его не переключает',
      );
    }
  }
  return built;
}

// Правка одной группы - то, что делает `/preset/set` (src/presets.h:230-271).
// Возвращает НОВУЮ запись, вход не меняется. Отказы - текстами прошивки.
export function setKind(preset, n, kind, extra = {}) {
  const bad = validatePreset(preset);
  if (bad) return { ok: false, code: bad.code, text: bad.text, preset: preset || null };
  const g = groupByN(n);
  if (!g) return { ok: false, code: 'no-group', text: 'нет такой группы: ' + n, preset };
  // Вид принимается и словом (`ON`), и числом (2): в прошивке он число, в разговоре
  // о пресете - слово, и заставлять вызывающего переводить самому не за что.
  const want = kindOrNull(kind);
  if (want == null) {
    return {
      ok: false,
      code: 'kind',
      text: 'вид 0..3: 0 не трогать, 1 выкл, 2 вкл, 3 кнопка',
      preset,
    };
  }
  if (want === KIND.KEY && !g.caps.key_only) {
    return { ok: false, code: 'kind-mismatch', text: 'вид не подходит группе', preset };
  }
  if ((want === KIND.ON || want === KIND.OFF) && !g.caps.on_off) {
    return { ok: false, code: 'kind-mismatch', text: 'вид не подходит группе', preset };
  }
  if (want === KIND.KEY) {
    if (extra.irKeys == null) {
      return {
        ok: false,
        code: 'keys-unknown',
        text: 'кнопки не видно: список записанных кнопок не пришёл',
        preset,
      };
    }
    const keys = (Array.isArray(extra.irKeys) ? extra.irKeys : []).map(String);
    const name = extra.key ? String(extra.key) : '';
    if (!name || keys.indexOf(name) < 0) {
      return { ok: false, code: 'no-key', text: 'нет такой записанной кнопки: ' + name, preset };
    }
  }
  const next = copyPreset(preset);
  next.groups[g.n - 1] = part(g.n, want, extra);
  return { ok: true, code: 'ok', text: g.id + ' в пресете ' + next.name + ': записано', preset: next };
}

// Снять привязку к пресету ленты (`pl=0`, src/presets.h:228). Это единственная ручка
// пресета ленты, которая в пульте есть: поставить номер нельзя (стоп-лист), снять -
// можно, иначе применение пресета переключит эффект, который владелец выбирал сам.
export function detachWledPreset(preset) {
  const bad = validatePreset(preset);
  if (bad) return { ok: false, code: bad.code, text: bad.text, preset: preset || null };
  if (preset.wledPreset === WLED_PLAIN_ON) {
    return { ok: true, code: 'ok', text: 'пресет ленты и так не тронут', preset };
  }
  const next = copyPreset(preset);
  const was = next.wledPreset;
  next.wledPreset = WLED_PLAIN_ON;
  next.notes.push('пресет ленты ' + was + ' отцеплен: применение его не переключит');
  return { ok: true, code: 'detached', text: 'пресет ленты ' + was + ' отцеплен', preset: next };
}

// «Пресет только для этой остановки»: снимок восьми групп, у которых всё, что вне
// остановки, помечено SKIP. Так выражается «пресет MiBoxer» без правки прошивки
// (worklog-preset-contract.md, раздел 3): в снимке живут группы самой остановки (у световой 1-5,
// лента живёт на ней же и уходит только вкл/выкл - номер пресета ленты не трогается, wledPreset = 0),
// остальные (6-8) пропуск.
// Остановка без групп света (прибор) и остановка из одних кнопок снимка не дают: снимать
// там нечего, а пустой пресет «трогает 0 групп из 8» - молчаливый отказ, а не ответ.
// Поэтому такой путь отвечает словами и не собирает снимка вовсе.
export function captureForStop(list, name, stopIndex) {
  const s = shelfOf(stopIndex);
  if (!s) return { ok: false, code: 'no-stop', text: 'нет такой остановки: ' + stopIndex, preset: null };
  if (!s.groups.some((n) => !isKeyOnly(n))) {
    return {
      ok: false,
      code: 'nothing-to-capture',
      text: s.groups.length
        ? 'на остановке «' + s.title + '» одни кнопки: снимок пресета телефоном не собрать'
        : 'на остановке «' + s.title + '» нет групп света: снимок пресета не из чего собрать',
      preset: null,
    };
  }
  const built = capture(list, name);
  if (!built.ok) return built;
  const next = copyPreset(built.preset);
  const inside = new Set(s.groups);
  for (let i = 0; i < next.groups.length; i++) {
    if (!inside.has(next.groups[i].n)) next.groups[i] = part(next.groups[i].n, KIND.SKIP, {});
  }
  if (s.groups.some((n) => isKeyOnly(n))) {
    next.notes.push('ИК-часть телефоном не снимается: кнопки кладутся отдельной правкой');
  }
  return { ok: true, code: 'ok', text: 'снимок для остановки «' + s.title + '»', preset: next };
}

// Что дослать на устройство после `/preset/save`, чтобы форма пресета уцелела.
// 🔴 Прошивка форму не помнит: `presetCapture` кладёт ленте и люстре ON/OFF по их
// состоянию, а не пропуск, значит повторная съёмка стирает расстановку SKIP и клиент
// повторяет пропуски сам (worklog-preset-contract.md, раздел 3). ИК-группы запроса не
// требуют: снимок и так кладёт им PK_SKIP (src/presets.h:168-170).
// `id` берётся из `/preset/list`: `/preset/save` его не возвращает.
// Это описание запросов, а не вызовы: fetch в модуле нет и не будет.
export function deviceSkipRequests(preset, id) {
  if (validatePreset(preset)) return [];
  const out = [];
  for (const p of preset.groups) {
    const g = groupByN(p.n);
    if (!g || g.caps.key_only || p.kind !== KIND.SKIP) continue;
    out.push({
      route: '/preset/set',
      params: { id: String(id), g: g.id, kind: String(KIND_CODE.SKIP) },
    });
  }
  return out;
}

// ------------------------------------------- что пресет трогает, а что пропускает

// Смысл этой части - ответить до нажатия, а не после. Паспорт пресета (долгий тап по
// чипу в макете) и строка-охват собираются отсюда, из одной функции: второго места,
// где считается «трогает или нет», в модуле нет.

export function partOf(preset, n) {
  if (!preset || !Array.isArray(preset.groups)) return null;
  const i = Number(n) - 1;
  return i >= 0 && i < preset.groups.length ? preset.groups[i] : null;
}

export function kindOf(preset, n) {
  const p = partOf(preset, n);
  return p ? p.kind : KIND.SKIP;
}

export function touches(preset, n) {
  return kindOf(preset, n) !== KIND.SKIP;
}

export function touchedGroups(preset) {
  return canonParts(preset)
    .filter((p) => p.kind !== KIND.SKIP)
    .map((p) => p.n);
}

export function skippedGroups(preset) {
  return canonParts(preset)
    .filter((p) => p.kind === KIND.SKIP)
    .map((p) => p.n);
}

export function keyGroups(preset) {
  return canonParts(preset).filter((p) => p.kind === KIND.KEY);
}

function titlesOf(ns) {
  return ns
    .map((n) => {
      const g = groupByN(n);
      return g ? g.title : String(n);
    })
    .join(', ');
}

// Охват целиком: сколько групп трогает, сколько пропускает, и какие именно. Имена
// групп в строке - подписи владельца из канона, новых слов о комнате здесь нет.
export function coverage(preset) {
  const touched = touchedGroups(preset);
  const skipped = skippedGroups(preset);
  const total = GROUP_COUNT;
  const text =
    'трогает ' + touched.length + ' из ' + total +
    (touched.length ? ': ' + titlesOf(touched) : '') +
    ' · не трогает ' + skipped.length +
    (skipped.length ? ': ' + titlesOf(skipped) : '');
  return { touched, skipped, touchedCount: touched.length, skippedCount: skipped.length, total, text };
}

// Слово о том, что группа сделает. Для ON отдельно называется яркость и оттенок:
// без них «включит» не говорит, каким светом.
export function actionText(part) {
  if (!part || part.kind === KIND.SKIP) return 'не трогает';
  if (part.kind === KIND.OFF) return 'выключит';
  if (part.kind === KIND.KEY) return 'кнопка «' + (part.key || '') + '»';
  const bits = [];
  if (part.br != null) bits.push('яркость ' + part.br + ' из 255');
  if (part.hue != null) bits.push('оттенок ' + part.hue + '°');
  return bits.length ? 'включит · ' + bits.join(' · ') : 'включит';
}

// Паспорт пресета: строка на каждую из восьми групп, по порядку n. Пропуск стоит в
// списке наравне с действием - иначе «что пресет не трогает» придётся выяснять
// перебором, а это и есть молчаливый отказ.
export function describePreset(preset) {
  const rows = canonParts(preset).map((p) => {
    const g = groupByN(p.n);
    const touch = p.kind !== KIND.SKIP;
    const notes = [];
    if (p.kind === KIND.ON && p.n === 5 && preset.wledPreset !== WLED_PLAIN_ON) {
      notes.push('пресет ленты ' + preset.wledPreset + ' не трогаем');
    }
    const action = actionText(p);
    return {
      n: p.n,
      id: g ? g.id : p.id,
      title: g ? g.title : '',
      transport: g ? g.transport : '',
      kind: p.kind,
      touches: touch,
      action,
      value: action,
      key: p.key,
      text:
        '(' + p.n + ') ' + (g ? g.title : p.id) + ': ' + action +
        (notes.length ? ' · ' + notes.join(' · ') : ''),
    };
  });
  return rows;
}

// Имена ИК-кнопок, которых больше нет в записанных. Прошивка сторожит это подписью
// имён (irSig, src/presets.h:58-66); модель держит имя кнопки, а не номер слота,
// потому что имя - то, что владелец видит на кнопке, и сдвиг слотов при удалении
// (/ir/del, web_routes.h:616-629) тогда ничего не ломает.
// `irKeys === null` значит «список кнопок не пришёл» и это НЕ то же самое, что пустой
// список: пустой - «кнопок не записано», null - «неизвестно».
export function staleKeys(preset, irKeys) {
  const keys = keyGroups(preset);
  if (!keys.length) return [];
  if (irKeys == null) return keys.map((p) => p.key);
  const known = (Array.isArray(irKeys) ? irKeys : []).map(String);
  return keys.map((p) => p.key).filter((name) => known.indexOf(name) < 0);
}

// ------------------------------------------------ полка остановки

// Полка показывает не все двенадцать пресетов, а те, что не выходят за группы
// остановки: иначе полка MiBoxer притворялась бы общим списком
// (worklog-draft-carousel.md, раздел 5).
export function outsideStop(preset, stopIndex) {
  const s = shelfOf(stopIndex);
  if (!s) return [];
  const inside = new Set(s.groups);
  return touchedGroups(preset).filter((n) => !inside.has(n));
}

export function onShelf(preset, stopIndex) {
  const touched = touchedGroups(preset);
  if (!touched.length) return false; // пресет, который ничего не трогает, на полке бесполезен
  return outsideStop(preset, stopIndex).length === 0;
}

// Почему пресета нет на полке - словами, а не пустым местом.
export function shelfReject(preset, stopIndex) {
  const s = shelfOf(stopIndex);
  if (!s) return { ok: false, code: 'no-stop', text: 'нет такой остановки: ' + stopIndex };
  const touched = touchedGroups(preset);
  if (!touched.length) return { ok: false, code: 'empty', text: 'пресет ничего не трогает' };
  const out = outsideStop(preset, stopIndex);
  if (out.length) {
    return {
      ok: false,
      code: 'outside',
      text: 'не для остановки «' + s.title + '»: трогает ' + titlesOf(out),
    };
  }
  return { ok: true, code: 'ok', text: 'на полке остановки «' + s.title + '»' };
}

export function shelfFor(stopIndex, presets) {
  const list = Array.isArray(presets) ? presets : [];
  return list.filter((p) => onShelf(p, stopIndex));
}

// ------------------------------------------------------------- применение и квитанция

// Тексты отказов взяты из прошивки дословно, чтобы квитанция пульта и ответ устройства
// читались одними словами (src/presets.h, src/groups.h).
export const FIRMWARE_TEXT = Object.freeze({
  kindRange: 'вид 0..3: 0 не трогать, 1 выкл, 2 вкл, 3 кнопка',
  kindMismatch: 'вид не подходит группе',
  irNoPair: 'ИК-группа: вкл/выкл не определён, шли кнопку',
  irStale: 'ИК-кнопки пресета изменились - перенастрой',
  noKeys: 'кнопки не записаны',
  keysUnknown: 'кнопки не видно: список записанных кнопок не пришёл',
  noKey: 'нет такой записанной кнопки',
  demo: 'демонстрация',
});

// Слово действия в квитанции короткое: квитанция говорит, что СДЕЛАЛИ, и не имеет
// права читаться как «горит». Полное слово живёт в паспорте (actionText).
function receiptAction(part) {
  if (!part || part.kind === KIND.SKIP) return 'не трогает';
  if (part.kind === KIND.ON) return 'вкл';
  if (part.kind === KIND.OFF) return 'выкл';
  return 'кнопка «' + (part.key || '') + '»';
}

// Один вызов наружу. Единственное место в модуле, где что-то уходит с пульта, и
// в демонстрации оно тоже уходит - но транспорт честно отвечает `demo`.
// Оттенок уезжает полем `c`, как в store.set контракта (раздел 2.5), а не `hue`:
// `hue` - имя поля в пресете прошивки, у транспорта своё. Значение при этом ЦВЕТ
// (`colorOfHue`), потому что `c` и у транспорта, и у склада цвет, а не градусы.
// Номер пресета ленты в patch не попадает НИКОГДА: стоп-лист.
function sendPart(transport, p) {
  const g = groupByN(p.n);
  if (p.kind === KIND.KEY) return transport({ kind: 'key', n: p.n, code: p.key });
  if (g && g.transport === TRANSPORT.LU) {
    return transport({ kind: 'lustre', n: p.n, patch: { on: p.kind === KIND.ON } });
  }
  const patch = { on: p.kind === KIND.ON };
  if (patch.on) {
    if (p.br != null) patch.br = p.br;
    if (p.hue != null) patch.c = colorOfHue(p.hue);
  }
  return transport({ kind: 'group', n: p.n, patch });
}

function refusedItem(g, p, text) {
  return {
    n: p.n,
    id: g ? g.id : p.id,
    title: g ? g.title : '',
    kind: p.kind,
    action: receiptAction(p),
    ok: false,
    code: 'refused',
    text: '(' + p.n + ') ' + (g ? g.title : p.id) + ' · ' + receiptAction(p) + ' · не ушло: ' + text,
  };
}

// Применение пресета. Разбирает группы по порядку n и говорит по каждой, что с ней
// сделали: пропустили, отправили, отказали. Ни один исход не проглатывается.
//
// options = {
//   transport: ({ kind, n, patch, code }) => Result,   // обязателен
//   irKeys: null | string[],                            // null - список кнопок не пришёл
// }
//
// Result = { ok, code: 'ok' | 'demo' | 'refused' | 'error', text } - как в контракте.
export function applyPreset(preset, options = {}) {
  const result = {
    ok: false,
    code: 'ok',
    text: '',
    name: preset && preset.name ? preset.name : '',
    preset: preset || null,
    sent: 0,
    skipped: 0,
    failed: 0,
    stale: 0,
    receipt: [],
    note: '',
  };
  const bad = validatePreset(preset);
  if (bad) {
    result.code = bad.code;
    result.text = bad.text;
    return result;
  }
  const transport = typeof options.transport === 'function' ? options.transport : null;
  if (!transport) {
    result.code = 'no-transport';
    result.text = 'транспорта нет: команду некуда отдать';
    return result;
  }
  const irKeys = options.irKeys === undefined ? null : options.irKeys;
  const unknown = new Set(staleKeys(preset, irKeys));
  const receipt = [];
  let demoed = 0;
  let failed = 0;

  for (const p of preset.groups) {
    const g = groupByN(p.n);
    const title = g ? g.title : p.id;

    if (p.kind === KIND.SKIP) {
      result.skipped++;
      receipt.push({
        n: p.n,
        id: g ? g.id : p.id,
        title,
        kind: KIND.SKIP,
        action: 'не трогает',
        ok: null,
        code: 'skip',
        text: '(' + p.n + ') ' + title + ' · не трогает',
      });
      continue;
    }

    // У ИК нет пары вкл/выкл. Такой исход в живом пресете появиться не может (снимок
    // и правка его не ставят), но пресет мог прийти с устройства битым, и тогда
    // команда не уходит вовсе, а не «уходит как получится».
    if ((p.kind === KIND.ON || p.kind === KIND.OFF) && !(g && g.caps.on_off)) {
      failed++;
      receipt.push(refusedItem(g, p, FIRMWARE_TEXT.irNoPair));
      continue;
    }

    if (p.kind === KIND.KEY) {
      if (irKeys == null) {
        failed++;
        receipt.push(refusedItem(g, p, FIRMWARE_TEXT.keysUnknown));
        continue;
      }
      if (!(Array.isArray(irKeys) && irKeys.length)) {
        failed++;
        receipt.push(refusedItem(g, p, FIRMWARE_TEXT.noKeys));
        continue;
      }
      if (unknown.has(p.key)) {
        // Кнопку удалили или переименовали: прошивка в этом случае не шлёт ничего и
        // говорит причину (src/presets.h:215, :222). В «не ушло» это входит - строка
        // квитанции ниже так и говорит, - а отдельный счётчик `stale` нужен, чтобы было
        // видно причину: не отказ транспорта, а изменившаяся запись.
        result.stale++;
        receipt.push({
          n: p.n,
          id: g ? g.id : p.id,
          title,
          kind: p.kind,
          action: receiptAction(p),
          ok: false,
          code: 'stale',
          text: '(' + p.n + ') ' + title + ' · ' + receiptAction(p) + ' · не ушло: ' + FIRMWARE_TEXT.irStale,
        });
        continue;
      }
    }

    const raw = sendPart(transport, p) || { ok: false, code: 'error', text: 'нет ответа транспорта' };
    let action = receiptAction(p);
    const suffix = [];
    if (p.kind === KIND.ON && p.n === 5 && preset.wledPreset !== WLED_PLAIN_ON) {
      suffix.push('пресет ленты ' + preset.wledPreset + ' не тронут');
    }
    let text;
    let code = raw.code;
    if (raw.ok) {
      result.sent++;
      text = '(' + p.n + ') ' + title + ' · ' + action + ' · ушло';
    } else {
      code = raw.code || 'error';
      if (code === 'demo') {
        demoed++;
        text = '(' + p.n + ') ' + title + ' · ' + action + ' · не ушло: ' + FIRMWARE_TEXT.demo;
      } else {
        failed++;
        const why = code === 'error' ? String(raw.text || 'error') : String(raw.text || code);
        text = '(' + p.n + ') ' + title + ' · ' + action + ' · не ушло: ' + why;
      }
    }
    if (suffix.length) text += ' · ' + suffix.join(' · ');
    receipt.push({
      n: p.n,
      id: g ? g.id : p.id,
      title,
      kind: p.kind,
      action,
      ok: !!raw.ok,
      code,
      text,
    });
  }

  result.receipt = receipt;
  result.failed = failed + result.stale;
  // Итог одной строкой, как её пишет прошивка (src/presets.h:221), плюс то, чего она
  // не называет: сколько групп не ушло и почему. Счёт в итоге и поле `failed` - одно
  // и то же число, чтобы строку и разбор не приходилось сверять на глаз.
  // Если что-то ушло, добавляется честная оговорка: обратной связи у групп нет,
  // «ушло» значит «команда отдана».
  let total = 'пресет ' + preset.name + ': отправлено ' + result.sent + ', пропущено ' + result.skipped;
  if (result.failed) total += ', не ушло ' + result.failed;
  if (result.stale) total += '; ' + FIRMWARE_TEXT.irStale;
  if (demoed) total += ', не ушло ' + demoed + ': ' + FIRMWARE_TEXT.demo;
  result.text = total;
  result.code = result.failed ? 'partial' : demoed ? 'demo' : 'ok';
  result.ok = result.failed === 0 && demoed === 0;
  if (result.sent) {
    result.note = 'обратной связи у групп нет: «ушло» значит «команда отдана», а не «горит»';
  }
  return result;
}
