/* cards.js - карточка остановки пульта студии.
   Модуль 9 контракта `design/CONTRACT-carousel.md` (там он назван `card.js`).
   Наполняется по разделам 2.6 (интерфейс), 4.2 и 4.4 (кто чем владеет, места жестов),
   5 (классы, атрибуты, токены), 6 (утверждения приёмки У5, У6, У7, У8, У9), 7 (расхождения).

   ОДНО ПРАВИЛО ФАЙЛА: состав строки задаётся ТОЛЬКО полями `caps` группы.
   Ни транспорт, ни имя, ни порядок в остановке на состав не влияют.

   ЧЕГО ЭТОТ МОДУЛЬ НЕ ДЕЛАЕТ (проверяется приёмкой):
   - не рисует комнату и не трогает `room-baked.js`;
   - не листает кольцо и не знает про жесты (`ring.js`, `flight.js`);
   - не зовёт `fetch`: единственный вход команд - `store.set` / `store.press` (контракт 4.6);
   - не переключает пресет ленты WLED: `caps.preset` читается и НАМЕРЕННО не рисуется,
     на месте блока стоит комментарий (стоп-лист, контракт 7 п.1);
   - не рисует у ИК-групп ничего, кроме кнопок: ни тумблера, ни ползунка, ни серого призрака,
     ни индикатора правды (контракт 2.5 п.3, design-system раздел 4 «кому не ставится»);
   - не показывает настоящего состояния света: обратной связи нет ни у одной группы,
     кроме люстры, и люстра живёт в `frame.js`, а не здесь;
   - не добавляет ни одного слова о стороне комнаты (стоп-лист, контракт 7 п.15).

   🔴 ДВА РАЗНЫХ ВОПРОСА, И ОНИ НЕ ЖИВУТ В ОДНОМ ЭЛЕМЕНТЕ (design-system, раздел 4):
   1. ПОЛОЖЕНИЕ ручки (тумблер, ползунок, точка оттенка) - «что мы послали». Хранится
      и не гаснет. До первой команды в этой сессии его НЕТ ВООБЩЕ.
   2. ДОСТОВЕРНОСТЬ (точка у имени) - «насколько мы этому верим». Гаснет за `--ms-echo`.
   Положение приходит из `store.sent(n)` (что послали), достоверность - из `store.truth(n)`.
   Значения из печи (`baked/index.json`) - это краска комнаты, а не посланное, и ручкам
   они не показываются: показывать их значило бы утверждать состояние, которого никто
   не читал (`ground-truth.md`: обратной связи нет ни у одной из семи групп).
   Пока положения нет, орган рисуется пустым: заливки нет, кружка/точки/переезда нет
   (`motion` 6.4, «неизвестно» никогда не рисуется как «выкл»). У тумблера в этом
   положении и роли переключателя нет: `aria-checked="mixed"` для `role="switch"` не
   поддерживается, а `aria-checked="false"` произносило бы «выключено» - то же вранье,
   только для незрячего.

   ПЯТЬ ИМЁН СВЕРХ СПИСКА КЛАССОВ РАЗДЕЛА 5.4, все названы, чтобы `pult.css` их знал:
   1. `.row__meta` - подпись рядом с именем: «ТОЛЬКО КНОПКИ» (design-system раздел 3,
      вариант C) и «не в кадре» (design-system 6.3 п.4). Без неё вариант C теряет
      обязательную пометку состава.
   2. `.keys__note` - текст внутри `.keys`, когда кнопок нет. Требования спорят:
      контракт 6.5 требует не рисовать пустую сетку, а приёмка У5 требует наличия `.keys`
      в ИК-строках. Разведено так: контейнер `.keys` есть всегда, кнопки внутри - только
      записанные.
   3. `.card__handle-name` и 4. `.card__handle-summary` - две части ручки свёртки:
      имя остановки и сводка «4 группы · послано 3» (design-system раздел 2, состояние
      `collapsed`). Без них ручку нечем разложить.
   5. `.card__foot-line` - одна строка нижнего поля (абзац). Нижнее поле - единственная
      зона длинного текста в пульте, строк в нём до пяти, и их надо чем-то разделять.

   ЧТО ЗНАЕТ ПРО CSS (в этом файле стилей нет, значения только через токены):
   - `.switch` - это кнопка, а не дорожка: видимая дорожка 43x26 живёт в `.switch__track`,
     а сама кнопка обязана быть не меньше 44x44 (приёмка У8). То же `.slider` (`.slider__track`,
     `.slider__knob` внутри) и `.hue` (точка `.hue__dot`);
   - положение ручек CSS считает из переменных, значения которых ставит этот модуль:
     `left: calc(var(--br) / 255 * 100%)` для `.slider__knob` и `calc(var(--hue) / 359 * 100%)`
     для `.hue__dot`. Это не инлайновый стиль, а значение: пиксельная арифметика остаётся
     в CSS, как и требует правило системы («в разметке нет ни одного сырого значения»).
     Инлайновая `--spot` - единственная переменная внешности, она из контракта 5.4;
   - `.row` - цель раскрытия строки, и это единственный узел, которому контракт гарантирует
     высоту больше 44 (`--row-h: 56px`). Поэтому `role="button"` и обработчик раскрытия
     стоят на строке, а не на имени: имя по контракту сжимается до 96 px и высоты 44 ему
     никто не обещал. Цена названа честно: органы строки оказываются внутри узла с ролью
     кнопки, поэтому они гасят указатель на себе (`stopPropagation` на `pointerdown`,
     контракт 4.4 п.2) и не пускают клик до строки (список `ORGAN_SELECTOR`).
*/

export const CARDS_MODULE_VERSION = '1.0.0';

/* Порядок блоков ЖЁСТКИЙ (контракт 2.6): on_off - bright - hue. Третьего порядка нет. */
export const CAP_ORDER = ['on_off', 'bright', 'hue'];

const BR_MAX = 255;          /* шкала яркости прошивки, ground-truth: br 255 = полная */
const HUE_MAX = 359;         /* оттенок в градусах, miboxerHue(deg) */
const TAP_SLOP = 8;          /* motion 1.2: путь меньше 8 px - тап, а не жест */
const FOLD_SLOP = 24;        /* свёртка: путь вниз больше тапа (движение руки, --ms-fold) */
const PRESS_MS = 120;        /* запасное значение --ms-press */
const ECHO_MS = 2400;        /* запасное значение --ms-echo, контракт 7 п.4 */

/* Три положения правды. Четвёртого нет и не будет (design-system раздел 4). */
const TRUTH_WORD = { unknown: 'неизвестно', sent: 'послано', read: 'последнее' };
const TRUTH_TITLE = {
  unknown: 'неизвестно: в этой сессии ничего не посылали',
  sent: 'послано: ответа нет и не будет',
  /* «прочитано» зарезервировано за люстрой и кондиционером, где это правда
     (worklog-uxpm, вопрос 4). У групп третий токен - «последнее». */
  read: 'последнее: прочитано из журнала посылок пульта',
};

const WORD_NONE = 'неизвестно';
const WORD_ON = 'вкл';
const WORD_OFF = 'выкл';
const STATE_NONE = 'состояния нет';       /* у остановки есть ИК-группа: состояния нет вовсе */
const CAPTION_KEYS = 'ТОЛЬКО КНОПКИ';     /* стоп-лист: у ИК нечего кроме кнопок */
const OUT_OF_FRAME = 'не в кадре';        /* design-system 6.3 п.4 */
/* Положения ручки нет: в этой сессии к группе не ушло ни одной команды.
   Значение `data-pos` на всех трёх органах и на самом тумблере. */
const POS_NONE = 'none';
const POS_SET = 'set';

/* Селектор органов. Шире, чем `button, input` образца (a11y, правило 4). */
const ORGAN_SELECTOR = [
  'button', 'input', 'a', 'select', 'label', 'summary',
  '[role="button"]', '[role="slider"]', '[role="switch"]', '[tabindex]',
].join(', ');

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const key of Object.keys(attrs)) {
      const v = attrs[key];
      if (v === null || v === undefined || v === false) continue;
      node.setAttribute(key, v === true ? '' : String(v));
    }
  }
  for (const kid of kids.flat(4)) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

/* Русское число с правильным словом: 1 кнопка, 3 кнопки, 5 кнопок. */
function plural(n, one, few, many) {
  const abs = Math.abs(Number(n) || 0);
  const ten = abs % 100;
  const unit = ten % 10;
  if (ten > 10 && ten < 20) return many;
  if (unit === 1) return one;
  if (unit >= 2 && unit <= 4) return few;
  return many;
}

function clamp(v, min, max) {
  const num = Number(v);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

/* Значение CSS-токена времени читается в момент вызова, а не при создании:
   настройку владелец меняет на ходу (motion раздел 5, про reduced motion и не только). */
function tokenMs(name, fallback) {
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name);
    const num = parseFloat(raw);
    return Number.isFinite(num) && num > 0 ? num : fallback;
  } catch (_) {
    return fallback;
  }
}

/* --- цвета: оттенок как угол и как цвет -----------------------------------
   `store` держит цвет группы (`list()[].c`), а пульт крутит ОТТЕНОК (градусы).
   Пересчёт в одну сторону и обратно, обе функции чистые. Насыщенность и светлота
   при обратном пересчёте берутся полные: пульт управляет тоном, а не пастелью. */

export function hexToHue(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return 0;
  const v = parseInt(m[1], 16);
  const r = ((v >> 16) & 255) / 255;
  const g = ((v >> 8) & 255) / 255;
  const b = (v & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;                       /* серый: тона нет, край - 0 */
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}

export function hueToHex(deg) {
  const h = ((Number(deg) || 0) % 360 + 360) % 360;
  const x = 1 - Math.abs(((h / 60) % 2) - 1);
  let rgb;
  if (h < 60) rgb = [1, x, 0];
  else if (h < 120) rgb = [x, 1, 0];
  else if (h < 180) rgb = [0, 1, x];
  else if (h < 240) rgb = [0, x, 1];
  else if (h < 300) rgb = [x, 0, 1];
  else rgb = [1, 0, x];
  const hx = c => Math.round(c * 255).toString(16).padStart(2, '0');
  return `#${hx(rgb[0])}${hx(rgb[1])}${hx(rgb[2])}`;
}

/* --- мета группы ----------------------------------------------------------- */

function capsOf(meta) {
  const src = (meta && (meta.caps || meta.capabilities)) || {};
  return {
    on_off: src.on_off === true,
    bright: src.bright === true,
    hue: src.hue === true,
    key_only: src.key_only === true,
    /* Читается, но не рисуется: стоп-лист запрещает пульту переключать пресет ленты WLED.
       См. блок в `buildControls` - там на месте этого блока стоит комментарий,
       чтобы следующий автор не восстановил его по симметрии с `bright`. */
    preset: src.preset === true,
  };
}

function transportOf(meta) {
  const raw = String((meta && (meta.transport || meta.tr)) || '').toLowerCase();
  if (raw.indexOf('wled') >= 0) return 'wled';
  if (raw.indexOf('ir') >= 0 || raw.indexOf('ик') >= 0) return 'ir';
  return 'radio';
}

function titleOf(meta) {
  if (!meta) return '';
  return String(meta.title || meta.name || meta.id || '');
}

/* Пятно группы ставится единственной инлайновой переменной внешности (контракт 5.4).
   Токенов ровно семь, по колонке `n`; восьмой слот (люстра) сюда не приходит. */
function spotVar(n) {
  return Number.isInteger(n) && n >= 1 && n <= 7 ? `var(--c-g${n})` : '';
}

function receiptTail(res) {
  const code = res && res.code ? String(res.code) : (res && res.ok ? 'ok' : 'error');
  const text = res && res.text ? String(res.text) : '';
  if (code === 'ok') return 'ушло';
  if (code === 'demo') return `не ушло: ${text || 'демонстрация'}`;
  if (code === 'refused') return `не ушло: ${text || 'отказ'}`;
  return `не ушло: ${text || code}`;
}

/* Подпись перехода к другой остановке. Стоп-лист запрещает слова о стороне комнаты,
   поэтому подпись проверяется: если она называет сторону, печатается нейтральная.
   Своих слов модуль не добавляет ни одного (контракт 7 п.15). */
function safeChipText(text) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw) return 'к пульту';
  if (/(^|[^а-яё])(лев|прав|слева|справа|влево|вправо)/i.test(raw)) return 'к пульту';
  return raw;
}

function normalizeKeys(src) {
  if (typeof src === 'function') return src;
  if (src && typeof src === 'object') return n => (n in src ? src[n] : null);
  /* Ответа нет: рисуем «Кнопок не видно» и не рисуем ни одной кнопки (контракт 6.5). */
  return () => null;
}

function normalizeNotes(src) {
  if (typeof src === 'function') return src;
  if (Array.isArray(src)) return () => src;
  return () => [];
}

/* --- карточка -------------------------------------------------------------- */

export function createCard(root, options = {}) {
  const store = options.store || null;
  const stops = Array.isArray(options.stops) ? options.stops : [];
  const onJump = typeof options.onJump === 'function' ? options.onJump : null;
  const keysOf = normalizeKeys(options.keys);
  const notesOf = normalizeNotes(options.notes);
  const groupNoteOf = typeof options.groupNote === 'function' ? options.groupNote : null;

  const metaByN = new Map();
  for (const g of (Array.isArray(options.groups) ? options.groups : [])) {
    const n = Number(g && g.n);
    if (Number.isFinite(n)) metaByN.set(n, g);
  }
  function metaOf(n) {
    if (metaByN.has(n)) return metaByN.get(n);
    /* Запасной путь: если сборщик не передал мету, спрашиваем store. Пустой ответ -
       пустые caps, и тогда в строке не будет ни одного блока: дорисовывать по симметрии
       запрещено, состав задаётся только `caps`. */
    if (store && typeof store.meta === 'function') return store.meta(n) || {};
    return {};
  }

  const offs = [];
  let current = null;       /* { stopIndex, stop, hasShot, outOfFrame: Set } */
  let rows = [];            /* строки: группы остановки плюс строка перехода */
  let openN = null;         /* открыта ровно одна строка: её номер группы */
  let lastSend = null;      /* { n, name, res } - последняя отправка ИЗ этой карточки */
  let flashTimer = 0;
  let echoTimer = 0;
  let swallowClick = false;

  /* --- узлы карточки --- */
  const handleName = el('span', { class: 'card__handle-name' });
  const handleSummary = el('span', { class: 'card__handle-summary' });
  const handle = el('button', {
    class: 'card__handle', type: 'button', 'aria-expanded': 'true',
  }, handleName, handleSummary);

  const titleEl = el('span', { class: 'card__title' });
  const groupsEl = el('span', { class: 'card__groups' });
  const stateEl = el('span', { class: 'card__state' });
  const head = el('div', { class: 'card__head' }, titleEl, groupsEl, stateEl);

  const rowsEl = el('div', { class: 'card__rows' });
  /* Квитанция - единственное место, где видно, что код не ушёл (design-system раздел 5),
     поэтому поле живое: строка «не ушло» объявляется словами, а не мигает молча. */
  const footEl = el('div', { class: 'card__foot', role: 'status', 'aria-live': 'polite' });

  const card = el('div', { class: 'card' }, handle, head, rowsEl, footEl);
  if (root && typeof root.append === 'function') root.append(card);

  /* --- чтение состояния --------------------------------------------------- */

  /* Что послали в этой сессии, или null. Единственный источник положения ручек:
     `store.list()` для этого не годится - он в формате `room.update()` и заполнен
     краской из печи, то есть показывает свет, а не отправленное. */
  function sentOf(n) {
    if (!store || typeof store.sent !== 'function') return null;
    const s = store.sent(n);
    return s && typeof s === 'object' ? s : null;
  }

  function truthOf(n) {
    if (!store || typeof store.truth !== 'function') return 'unknown';
    const t = store.truth(n);
    return t === 'sent' || t === 'read' ? t : 'unknown';
  }

  /* Одно слово о том, что послано: `вкл` / `выкл` / `неизвестно`. Третье слово тут
     не украшение: пока в эту сессию группе ничего не посылали, положения нет, и
     слова `вкл`/`выкл` были бы утверждением о свете в комнате. */
  function wordOf(n) {
    const s = sentOf(n);
    if (!s || (s.on !== true && s.on !== false)) return WORD_NONE;
    return s.on ? WORD_ON : WORD_OFF;
  }

  function keyListOf(n) {
    const raw = keysOf(n);
    if (raw === null || raw === undefined) return null;      /* ответа нет */
    const arr = Array.isArray(raw) ? raw : (Array.isArray(raw.list) ? raw.list : []);
    const list = [];
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (typeof item === 'string') { if (item) list.push({ index: i + 1, name: item, code: null }); continue; }
      if (!item || typeof item !== 'object') continue;
      const name = String(item.name || item.id || item.title || '');
      if (!name) continue;
      list.push({ index: Number.isFinite(Number(item.index)) ? Number(item.index) : i + 1, name, code: item.code });
    }
    return list;
  }

  function stopGroups(stop) {
    const src = Array.isArray(stop && stop.groups) ? stop.groups : [];
    const out = [];
    for (const g of src) {
      const n = Number(g);
      if (Number.isFinite(n) && !out.includes(n)) out.push(n);
    }
    return out;
  }

  /* --- команды: единственный вход, дальше store ---------------------------- */

  /* Идёт перелёт: команда не проходит (design-system, состояние `is-flying`).
     Класс живёт на самой карточке или выше неё (`#scene`) - одним и тем же именем,
     потому что другого имени у этого состояния в контракте нет.
     🔴 Гасится только КОМАНДА, а `pointerdown` не перехватывается: иначе кольцо не
     поймало бы летящий кадр пальцем, а это штатный жест (motion 3.1, «схватил
     посреди полёта»). Поэтому молча уезжает один клик, а жест остаётся живым. */
  function frozen() {
    return card.classList.contains('is-flying') || Boolean(card.closest('.is-flying'));
  }
  card.addEventListener('click', e => {
    if (!frozen()) return;
    e.stopPropagation();
    e.preventDefault();
  }, true);

  function send(patch) {
    if (!store || typeof store.set !== 'function') {
      return { ok: false, code: 'error', text: 'состояние не подключено' };
    }
    return store.set(patch.n, patch.patch) || { ok: false, code: 'error', text: 'пустой ответ' };
  }

  function afterSend(n, name, res) {
    lastSend = { n, name, res };
    /* Эхо: точка сама гаснет в «неизвестно» не позже --ms-echo (У6). Если store это
       делает молча, без события, карточка всё равно перечитает правду по таймеру. */
    if (echoTimer) clearTimeout(echoTimer);
    echoTimer = setTimeout(() => { echoTimer = 0; sync(); }, tokenMs('--ms-echo', ECHO_MS));
    sync();
  }

  function markTouched() {
    if (store && typeof store.markTouched === 'function') store.markTouched();
  }

  /* --- сборка строк ------------------------------------------------------- */

  function buildDot(n) {
    return el('i', {
      class: 'row__dot', 'data-truth': 'unknown', role: 'img',
      title: TRUTH_TITLE.unknown, 'aria-label': TRUTH_TITLE.unknown,
      style: spotVar(n) ? `--spot:${spotVar(n)}` : null,
    });
  }

  function buildControls(row, caps) {
    /* Порядок блоков жёсткий: on_off - bright - hue. Ни одного блока сверх.
       🔴 `caps.preset` СЮДА НЕ ПОПАДАЕТ НАМЕРЕННО: стоп-лист запрещает пульту
       переключать пресет ленты WLED (владелец: «на WLED меняется мой пресет,
       там только нужно выключать и включать»). Строка `WL` = on_off + bright.
       Если блока здесь нет, это не забывчивость: это требование. */
    for (const cap of CAP_ORDER) {
      if (caps[cap] !== true) continue;
      if (cap === 'on_off') row.node.append(buildSwitchBlock(row));
      else if (cap === 'bright') row.node.append(buildBrightBlock(row));
      else if (cap === 'hue') row.node.append(buildHueBlock(row));
    }
  }

  function buildSwitchBlock(row) {
    const knob = el('span', { class: 'switch__knob', 'aria-hidden': 'true' });
    const track = el('span', { class: 'switch__track' }, knob);
    /* Собирается сразу в положении «нет положения» и роли переключателя не несёт:
       `updateRow` переведёт её в `switch` ровно тогда, когда появится что сказать -
       после первой отправки в эту группу. Ставить `aria-checked="false"` на старте
       значило бы объявить группу выключенной. */
    const node = el('span', { class: 'row__controls', 'data-cap': 'on_off' }, el('button', {
      class: 'switch', type: 'button', role: 'button', 'data-pos': POS_NONE,
      'aria-label': (row.title || `Группа ${row.n}`) + ': ничего не посылали, нажатие отправит «включить»',
    }, track));
    const button = node.firstElementChild;
    /* Орган гасит указатель на себе: палец, севший на тумблер, принадлежит тумблеру. */
    node.addEventListener('pointerdown', e => {
      if (frozen()) return;              /* летит: орган не берёт палец */
      e.stopPropagation();
    });
    button.addEventListener('click', () => {
      const next = button.getAttribute('aria-checked') !== 'true';
      const res = send({ n: row.n, patch: { on: next } });
      markTouched();
      afterSend(row.n, row.title || `Группа ${row.n}`, res);
    });
    row.switch = button;
    return node;
  }

  function buildBrightBlock(row) {
    const knob = el('span', { class: 'slider__knob', 'aria-hidden': 'true' });
    const track = el('span', { class: 'slider__track' }, knob);
    /* `aria-valuenow` на старте не ставится вовсе: пока значения не посылали, его нет.
       «Если известного значения нет, атрибут не ставить» - это правило самого ARIA
       про `aria-valuenow` (indeterminate), и оно совпадает с требованием стоп-листа
       не показывать состояние как факт. */
    const node = el('span', {
      class: 'row__controls', 'data-cap': 'bright',
    }, el('span', {
      class: 'slider', role: 'slider', tabindex: '0', 'data-pos': POS_NONE,
      'aria-label': `Яркость: ${row.title || `группа ${row.n}`}`,
      'aria-valuemin': '0', 'aria-valuemax': String(BR_MAX),
      'aria-valuetext': WORD_NONE,
    }, track));
    const slider = node.firstElementChild;
    row.slider = slider;

    let branch = null;
    /* `dirty` - ручка трогалась с момента захвата. Без него протяжка молча не уходила бы:
       `pointermove` уже поставил значение, и на `pointerup` сравнивать было бы нечего. */
    let dirty = false;
    const apply = (raw, commit) => {
      const v = Math.round(clamp(raw, 0, BR_MAX));
      if (v !== row.br) {
        row.br = v;
        dirty = true;
        paintBright(row);
      }
      if (!commit || !dirty) return;
      dirty = false;
      const res = send({ n: row.n, patch: { br: v } });
      markTouched();
      lastSend = { n: row.n, name: row.title || `Группа ${row.n}`, res };
      sync();
    };
    const fromPointer = e => {
      const box = slider.getBoundingClientRect();
      if (!box.width) return row.br;
      return (e.clientX - box.left) / box.width * BR_MAX;
    };

    node.addEventListener('pointerdown', e => {
      if (frozen()) return;              /* летит: орган не берёт палец, жест уходит кольцу */
      e.stopPropagation();
      if (!e.isPrimary || e.button !== 0) return;
      branch = e.pointerId;
      dirty = false;
      try { slider.setPointerCapture(e.pointerId); } catch (_) { /* указатель уже неактивен */ }
      apply(fromPointer(e), false);
      e.preventDefault();
    });
    node.addEventListener('pointermove', e => {
      if (e.pointerId !== branch) return;
      apply(fromPointer(e), false);
    });
    const finish = e => {
      if (e.pointerId !== branch) return;
      branch = null;
      try { slider.releasePointerCapture(e.pointerId); } catch (_) { /* уже отпущен */ }
      apply(row.br, true);
    };
    node.addEventListener('pointerup', finish);
    node.addEventListener('pointercancel', finish);

    slider.addEventListener('keydown', e => {
      const step = e.shiftKey ? 25 : 5;
      /* Положения нет - считаем от нуля: стрелка тогда отдаёт первое значение,
         а не «прибавляет к неизвестному». */
      const from = Number.isFinite(row.br) ? row.br : 0;
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = from + step;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = from - step;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = BR_MAX;
      else return;
      e.preventDefault();
      apply(next, true);
    });
    return node;
  }

  function buildHueBlock(row) {
    const dot = el('span', { class: 'hue__dot', 'aria-hidden': 'true' });
    const node = el('span', {
      class: 'row__controls', 'data-cap': 'hue',
    }, el('span', {
      class: 'hue', role: 'slider', tabindex: '0', 'data-pos': POS_NONE,
      'aria-label': `Оттенок: ${row.title || `группа ${row.n}`}`,
      'aria-valuemin': '0', 'aria-valuemax': String(HUE_MAX),
      'aria-valuetext': WORD_NONE,
    }, dot));
    const hue = node.firstElementChild;
    row.hue = hue;

    let branch = null;
    let dirty = false;               /* то же, что у яркости: без него протяжка не уходила бы */
    const apply = (raw, commit) => {
      const deg = Math.round(clamp(raw, 0, HUE_MAX));
      if (deg !== row.deg) {
        row.deg = deg;
        dirty = true;
        paintHue(row);
      }
      if (!commit || !dirty) return;
      dirty = false;
      /* Пульт шлёт ЦВЕТ (`store.set(n, { c })`), а крутит оттенок: пересчёт в градусах. */
      const res = send({ n: row.n, patch: { c: hueToHex(deg) } });
      markTouched();
      lastSend = { n: row.n, name: row.title || `Группа ${row.n}`, res };
      sync();
    };
    const fromPointer = e => {
      const box = hue.getBoundingClientRect();
      if (!box.width) return row.deg;
      return (e.clientX - box.left) / box.width * (HUE_MAX + 1);
    };

    node.addEventListener('pointerdown', e => {
      if (frozen()) return;              /* летит: орган не берёт палец, жест уходит кольцу */
      e.stopPropagation();
      if (!e.isPrimary || e.button !== 0) return;
      branch = e.pointerId;
      dirty = false;
      try { hue.setPointerCapture(e.pointerId); } catch (_) { /* указатель уже неактивен */ }
      apply(fromPointer(e), false);
      e.preventDefault();
    });
    node.addEventListener('pointermove', e => {
      if (e.pointerId !== branch) return;
      apply(fromPointer(e), false);
    });
    const finish = e => {
      if (e.pointerId !== branch) return;
      branch = null;
      try { hue.releasePointerCapture(e.pointerId); } catch (_) { /* уже отпущен */ }
      apply(row.deg, true);
    };
    node.addEventListener('pointerup', finish);
    node.addEventListener('pointercancel', finish);

    hue.addEventListener('keydown', e => {
      const step = e.shiftKey ? 10 : 1;
      /* Положения нет - считаем от нуля, как у яркости. */
      const from = Number.isFinite(row.deg) ? row.deg : 0;
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = from + step;
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = from - step;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = HUE_MAX;
      else return;
      e.preventDefault();
      apply(next, true);
    });
    return node;
  }

  /* ИК: вместо всех трёх блоков - сетка записанных кнопок. Одно состояние: нажал и улетело.
     Ни тумблера, ни ползунка, ни серого призрака: у ИК `is_zone: false`, `key_only: true`,
     и `groupApply` для них честно отказывает. */
  function buildKeysBlock(row) {
    const keys = el('div', { class: 'keys' });
    const node = el('span', { class: 'row__controls', 'data-cap': 'key_only' }, keys);
    node.addEventListener('pointerdown', e => {
      if (frozen()) return;              /* летит: орган не берёт палец */
      e.stopPropagation();
    });
    row.keysBox = keys;
    return node;
  }

  function buildKeys(row) {
    const box = row.keysBox;
    if (!box) return;
    const list = row.keys;
    box.replaceChildren();
    /* Контейнер `.keys` есть всегда, кнопки внутри - только записанные. Пустая сетка
       серых квадратов запрещена: она выглядит как сломанная вёрстка и обещает нажатие. */
    if (list === null) {
      box.append(el('span', { class: 'keys__note' }, 'Кнопок не видно'));
      return;
    }
    if (!list.length) {
      box.append(el('span', { class: 'keys__note' }, 'Кнопки не записаны'));
      return;
    }
    for (const item of list) {
      const num = el('span', { class: 'key__num', 'aria-hidden': 'true' }, String(item.index));
      const button = el('button', { class: 'key', type: 'button' }, item.name, num);
      /* Код снят нулевым (сегодня так у всех трёх встроенных): кнопка нарисована и
         подписана, но помечена. Тап всё равно уходит в store.press: квитанция
         «не ушло: код не снят с пульта» - единственный честный ответ, а молчаливый
         отказ запрещён (design-system раздел 5, контракт 4.6). */
      if (item.code === 0) button.setAttribute('data-dead', '1');
      button.addEventListener('click', () => {
        button.classList.add('is-pressed');
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = setTimeout(() => {
          flashTimer = 0;
          button.classList.remove('is-pressed');
        }, tokenMs('--ms-press', PRESS_MS));
        const name = item.name;
        const res = store && typeof store.press === 'function'
          ? (store.press(row.n, name) || { ok: false, code: 'error', text: 'пустой ответ' })
          : { ok: false, code: 'error', text: 'состояние не подключено' };
        /* Состояния у ИК-кнопки нет: `press` не пишет ни on, ни br, ни c. */
        lastSend = { n: row.n, name, res };
        sync();
      });
      box.append(button);
    }
  }

  function buildRow(n) {
    const meta = metaOf(n);
    const caps = capsOf(meta);
    const title = titleOf(meta);
    const row = {
      n, title, caps, keyOnly: caps.key_only,
      node: null, dot: null, spot: null, name: null, meta: null, value: null,
      switch: null, slider: null, hue: null, keysBox: null,
      /* `br` и `deg` - положение ручки: число, когда мы его посылали, и `null`,
         когда нет. `null` отличается от нуля ровно как «неизвестно» от «ноль». */
      keys: null, br: null, deg: null, jump: false,
    };

    const spot = el('i', {
      class: 'row__spot', 'aria-hidden': 'true',
      style: spotVar(n) ? `--spot:${spotVar(n)}` : null,
    });
    const name = el('span', { class: 'row__name' }, title || `(${n})`);
    const meta_ = el('span', { class: 'row__meta' });
    const value = el('span', { class: 'row__value' });

    row.node = el('div', {
      class: 'row', 'data-group': String(n), 'data-transport': transportOf(meta),
      role: 'button', tabindex: '0', 'aria-expanded': 'false',
    });
    row.spot = spot;
    row.name = name;
    row.meta = meta_;
    row.value = value;
    /* Индикатор правды ИК-группам не ставится: у них нет ни состояния, ни пары вкл/выкл
       (design-system раздел 4, «кому не ставится»). */
    if (!caps.key_only) {
      row.dot = buildDot(n);
      row.node.append(row.dot);
    }
    row.node.append(spot, name, meta_, value);

    if (caps.key_only) {
      row.keys = keyListOf(n);
      row.node.append(buildKeysBlock(row));
      buildKeys(row);
    } else {
      /* Тумблер (`on_off`) стоит в строке всегда: он и есть правое поле свёрнутой строки.
         Блоки `bright` и `hue` достраиваются при раскрытии (см. `openRow`) и снимаются
         при закрытии: у закрытой строки их нет в DOM вовсе. Так ни один орган не остаётся
         в документе размером 0x0 (приёмка У8 мерит боксы у всех `[role=slider]`). */
      buildControls(row, caps);
    }

    row.node.addEventListener('click', e => {
      if (swallowClick) { swallowClick = false; return; }
      if (organOf(e.target, row.node)) return;
      toggleRow(row);
    });
    row.node.addEventListener('keydown', e => {
      if (e.target !== row.node) return;    /* Enter на тумблере не раскрывает строку */
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleRow(row);
      }
    });
    attachFold(row.node);
    return row;
  }

  function buildJumpRow(stop) {
    const chip = stop.chip || {};
    const cn = Number(chip.group);
    const meta = Number.isFinite(cn) ? metaOf(cn) : null;
    const spot = el('i', {
      class: 'row__spot', 'aria-hidden': 'true',
      style: Number.isFinite(cn) && spotVar(cn) ? `--spot:${spotVar(cn)}` : null,
    });
    const name = el('span', { class: 'row__name' }, 'Видно отсюда');
    const value = el('span', { class: 'row__value' });
    const key = el('button', { class: 'key', type: 'button' }, safeChipText(chip.text));
    key.addEventListener('click', () => { if (onJump && Number.isFinite(cn)) onJump(cn); });
    /* `.keys` здесь НАМЕРЕННО не используется: это не сетка записанных ИК-кнопок,
       а одна кнопка перехода. Считать `.keys` на дверной остановке должно быть
       однозначно - их там ровно столько, сколько ИК-групп. */
    const controls = el('span', { class: 'row__controls', 'data-cap': 'key_only' }, key);
    /* Строка перехода: не группа и не орган света. Ни `data-group`, ни `data-cap` сверх
       сетки: дублировать пульт второй остановки запрещено (design-system раздел 9). */
    const node = el('div', { class: 'row' }, spot, name, value, controls);
    return {
      n: Number.isFinite(cn) ? cn : null, title: titleOf(meta) || 'видно отсюда',
      caps: {}, keyOnly: false, node, dot: null, spot, name, meta: null, value,
      switch: null, slider: null, hue: null, keysBox: null, keys: null,
      br: null, deg: null, jump: true,
    };
  }

  function organOf(target, rowNode) {
    let node = target instanceof Element ? target : null;
    while (node && node !== rowNode) {
      if (node.matches && node.matches(ORGAN_SELECTOR)) return node;
      node = node.parentElement;
    }
    return null;
  }

  function toggleRow(row) {
    if (row.jump) return;
    /* Раскрыта ровно одна строка: открытие второй закрывает первую. Тап по уже
       открытой ничего не меняет - иначе на дверной остановке можно закрыть
       единственную строку и остаться без кнопок вовсе. */
    if (openN === row.n) return;
    openN = row.n;
    for (const other of rows) {
      if (other === row) continue;
      closeRow(other);
    }
    openRow(row);
    if (store && typeof store.select === 'function') store.select(row.n);
    sync();
  }

  function openRow(row) {
    row.node.classList.add('is-open');
    row.node.setAttribute('aria-expanded', 'true');
    if (row.keyOnly) return;                 /* у ИК раскрывать нечего: сетка уже стоит */
    if (!row.slider && row.caps.bright) row.node.append(buildBrightBlock(row));
    if (!row.hue && row.caps.hue) row.node.append(buildHueBlock(row));
  }

  function closeRow(row) {
    if (!row.node.classList.contains('is-open')) return;
    row.node.classList.remove('is-open');
    row.node.setAttribute('aria-expanded', 'false');
    if (row.slider) { row.slider.parentElement.remove(); row.slider = null; }
    if (row.hue) { row.hue.parentElement.remove(); row.hue = null; }
  }

  /* --- перерисовка из store, без пересборки DOM ---------------------------- */

  /* Ручка показывает то, что послали, и только это. Заливка дорожки - значение,
     кружок - положение; пока ни того, ни другого нет, не рисуется ни заливка, ни
     кружок, и `aria-valuenow` не ставится: «если известного значения нет, атрибут
     не ставить». Словами при этом говорится ровно одно слово - `неизвестно`. */
  function paintBright(row) {
    if (!row.slider) return;
    const known = row.br !== null && Number.isFinite(row.br);
    row.slider.setAttribute('data-pos', known ? POS_SET : POS_NONE);
    if (!known) {
      row.slider.removeAttribute('aria-valuenow');
      row.slider.setAttribute('aria-valuetext', WORD_NONE);
      row.slider.style.removeProperty('--br');
      return;
    }
    const pct = Math.round(row.br / BR_MAX * 100);
    row.slider.style.setProperty('--br', String(row.br));
    row.slider.setAttribute('aria-valuenow', String(row.br));
    row.slider.setAttribute('aria-valuetext', `${pct} %`);
  }

  function paintHue(row) {
    if (!row.hue) return;
    const known = row.deg !== null && Number.isFinite(row.deg);
    row.hue.setAttribute('data-pos', known ? POS_SET : POS_NONE);
    if (!known) {
      row.hue.removeAttribute('aria-valuenow');
      row.hue.setAttribute('aria-valuetext', WORD_NONE);
      row.hue.style.removeProperty('--hue');
      return;
    }
    row.hue.style.setProperty('--hue', String(row.deg));
    row.hue.setAttribute('aria-valuenow', String(row.deg));
    row.hue.setAttribute('aria-valuetext', `${row.deg} градусов`);
  }

  function valueOf(row) {
    if (row.jump) return '';
    if (row.keyOnly) {
      if (row.keys === null) return '';
      const count = row.keys.length;
      return count ? `${count} ${plural(count, 'кнопка', 'кнопки', 'кнопок')}` : '';
    }
    const pos = sentOf(row.n);
    if (openN === row.n && row.caps.bright && pos && Number.isFinite(Number(pos.br))) {
      return `${Math.round(row.br / BR_MAX * 100)}%`;
    }
    return wordOf(row.n);
  }

  /* Подпись рядом с именем. Два случая и только два: состав строки («только кнопки»,
     он обязателен, иначе карточка читается как недогруженная) и «не в кадре»
     (группа есть, её пятна нет в текущем кадре). */
  function rowMetaText(row) {
    const parts = [];
    if (row.keyOnly) parts.push(CAPTION_KEYS);
    if (current && current.outOfFrame.has(row.n)) parts.push(OUT_OF_FRAME);
    return parts.join(' · ');
  }

  function updateRow(row) {
    if (row.jump) return;
    const pos = sentOf(row.n);              /* что послали в этой сессии, или ничего */
    const truth = truthOf(row.n);

    if (row.dot) {
      row.dot.setAttribute('data-truth', truth);
      row.dot.setAttribute('title', TRUTH_TITLE[truth]);
      row.dot.setAttribute('aria-label', TRUTH_TITLE[truth]);
    }
    if (row.switch) {
      const known = pos && (pos.on === true || pos.on === false);
      row.switch.setAttribute('data-pos', known ? (pos.on ? 'on' : 'off') : POS_NONE);
      if (known) {
        row.switch.setAttribute('role', 'switch');
        row.switch.setAttribute('aria-checked', pos.on ? 'true' : 'false');
        row.switch.setAttribute('aria-label', row.title || `Группа ${row.n}`);
      } else {
        /* Положения нет - и переключателем узел быть не может: у `switch` третьего
           положения не бывает (`mixed` не поддерживается), а `false` произносилось бы
           как «выключено». Кнопка с именем, из которого слышно и то, что неизвестно,
           и то, что сделает нажатие, - единственное честное объявление. */
        row.switch.setAttribute('role', 'button');
        row.switch.removeAttribute('aria-checked');
        row.switch.setAttribute('aria-label',
          `${row.title || `Группа ${row.n}`}: ничего не посылали, нажатие отправит «включить»`);
      }
    }
    row.br = pos && Number.isFinite(Number(pos.br)) ? Math.round(clamp(pos.br, 0, BR_MAX)) : null;
    row.deg = pos && pos.c ? hexToHue(pos.c) : null;
    paintBright(row);
    paintHue(row);
    row.value.textContent = valueOf(row);
    row.meta.textContent = rowMetaText(row);
    row.meta.hidden = !row.meta.textContent;

    const unavailable = row.keyOnly && (row.keys === null || row.keys.length === 0);
    row.node.classList.toggle('is-unavailable', unavailable);
    row.node.classList.toggle('is-out-of-frame', Boolean(current && current.outOfFrame.has(row.n)));
  }

  function zoneStateWord() {
    if (!current) return '';
    let worst = 'read';
    let anyKeys = false;
    let anyRow = false;
    for (const row of rows) {
      if (row.jump) continue;
      anyRow = true;
      if (row.keyOnly) { anyKeys = true; continue; }
      const t = truthOf(row.n);
      if (t === 'unknown') worst = 'unknown';
      else if (t === 'sent' && worst !== 'unknown') worst = 'sent';
    }
    if (!anyRow) return '';
    /* Индикатор остановки показывает ХУДШЕЕ положение и говорит словами, а не точкой:
       точка усреднила бы. Там, где состояния нет вовсе (ИК), он говорит это прямо. */
    if (anyKeys) return STATE_NONE;
    return TRUTH_WORD[worst];
  }

  /* Сводка ручки свёрнутой карточки: сколько групп в остановке и в сколько из них
     что-то послали. 🔴 Число берётся ИЗ ОТПРАВОК, а не из того, что стоит в ручках:
     значения из печи - это краска комнаты, и «послано 4» по ним было бы утверждением
     о свете, которого никто не читал. Счёт не гаснет вместе с эхом: он говорит
     «в эту группу команду отдавали», а не «ответ пришёл». */
  function summary() {
    let total = 0;
    let sent = 0;
    for (const row of rows) {
      if (row.jump) continue;
      total += 1;
      if (!row.keyOnly && sentOf(row.n)) sent += 1;
    }
    let text = `${total} ${plural(total, 'группа', 'группы', 'групп')}`;
    if (sent) text += ` · послано ${sent}`;
    return text;
  }

  function footLines() {
    const lines = [];
    for (const note of notesOf()) {
      const text = String(note == null ? '' : note).trim();
      if (text) lines.push(text);
    }
    for (const row of rows) {
      if (row.jump || !row.keyOnly) continue;
      /* Предупреждение «одна кнопка бьёт по всем объектам группы» не жертвуется
         никогда (design-system раздел 9). Перечень объектов знает сборщик. */
      const detail = groupNoteOf ? groupNoteOf(row.n) : null;
      /* Перечень печатается только там, где кнопки есть: без ответа (`keys` = null)
         строка уже говорит «Кнопок не видно», и фраза про кнопку спорила бы с ней. */
      if (row.keys && row.keys.length) {
        lines.push(detail
          ? `Одна кнопка бьёт по всем объектам группы: ${detail}`
          : 'Одна кнопка бьёт по всем объектам группы');
      }
      /* Ответа о кнопках нет (`keys` = null) - поле об этом молчит: то же состояние
         называет сама строка («Кнопок не видно», buildKeys), а поле живое (role
         status) и повторяло бы эту строку на каждом тапе. Пустой список - другое
         состояние, и его признак не жертвуется никогда (design-system раздел 9). */
      if (row.keys && !row.keys.length) lines.push('Кнопки не записаны. Сначала сними их с пультов');
    }
    if (current && current.hasShot === false) {
      lines.push('Кадр не снят: тап по пятну не работает');
    }
    /* 🔴 КВИТАНЦИЯ ДЕМОНСТРАЦИИ В ПОЛЕ НЕ ПЕЧАТАЕТСЯ - ЭТО РЕШЕНИЕ, А НЕ ЗАБЫВЧИВОСТЬ.
       Транспорт этой сборки отвечает `{ok:false, code:'demo', text:'демонстрация'}`
       на любую команду, и строка «не ушло: демонстрация» вставала бы на экране после
       каждого нажатия, то есть вердикт о проводке, которого владелец не хочет видеть
       (CONTRACT-mockup-theme.md: ни одного предупреждения о проводке на экране;
       CONTRACT-carousel.md: макет ничего не шлёт, и отсутствие отправки - не дефект).
       Поле говорит только то, что несущественно для самого нажатия: `refused` - правда
       о возможностях группы, `error` - сбой. Эти две ветки не трогать, а ветку `demo`
       не восстанавливать «по симметрии» с четырьмя записями `lastSend` выше: полный
       текст квитанции остаётся у сборщика в `store.receipt()`, откуда его берёт проба. */
    if (lastSend && (lastSend.res || {}).code !== 'demo') {
      const res = lastSend.res || {};
      const text = res.text ? String(res.text) : '';
      /* Если транспорт уже собрал строку целиком, она печатается как есть:
         иначе имя группы удвоилось бы. */
      const line = text.charAt(0) === '('
        ? text
        : `(${lastSend.n}) ${lastSend.name} · ${receiptTail(res)}`;
      lines.push(line);
    }
    return lines.filter((line, i) => lines.indexOf(line) === i);
  }

  function renderFoot() {
    const lines = footLines();
    footEl.replaceChildren();
    for (const line of lines) footEl.append(el('p', { class: 'card__foot-line' }, line));
    footEl.hidden = lines.length === 0;
  }

  function sync() {
    if (!current) return;
    titleEl.textContent = String(current.stop.title || '');
    groupsEl.textContent = rows.filter(r => !r.jump).map(r => `(${r.n})`).join(' ');
    stateEl.textContent = zoneStateWord();
    for (const row of rows) updateRow(row);
    handleName.textContent = String(current.stop.title || '');
    handleSummary.textContent = summary();
    renderFoot();
  }

  /* --- свёртка ------------------------------------------------------------- */

  function attachFold(node) {
    let id = null;
    let y0 = 0;
    let moved = 0;
    let dy = 0;
    node.addEventListener('pointerdown', e => {
      if (id !== null || !e.isPrimary || e.button !== 0) return;
      swallowClick = false;              /* новый жест начинается с чистого листа */
      id = e.pointerId;
      y0 = e.clientY;
      moved = 0;
      dy = 0;
    });
    node.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return;
      dy = e.clientY - y0;
      moved = Math.max(moved, Math.abs(dy));
    });
    node.addEventListener('pointerup', e => {
      if (e.pointerId !== id) return;
      const path = moved;
      const delta = dy;
      id = null;
      /* Тап здесь ничего не делает: он принадлежит ручке (у неё свой click).
         Строка карты мест 4.4: у шапки тап - «ничего», у ручки - свёртка. */
      if (path < TAP_SLOP) return;
      swallowClick = true;
      if (delta >= FOLD_SLOP) setCollapsed(true);
      else if (delta <= -FOLD_SLOP) setCollapsed(false);
    });
    node.addEventListener('pointercancel', () => { id = null; });
    /* Свайп вбок по шапке обязан дойти до кольца: `stopPropagation` здесь нет. */
  }

  handle.addEventListener('click', () => {
    if (swallowClick) { swallowClick = false; return; }
    setCollapsed(!collapsed());
  });
  attachFold(handle);
  attachFold(head);
  attachFold(footEl);

  function setCollapsed(flag) {
    const next = flag !== false;
    card.classList.toggle('is-collapsed', next);
    handle.setAttribute('aria-expanded', next ? 'false' : 'true');
    if (next) {
      for (const row of rows) closeRow(row);
      openN = null;
    } else if (openN === null) {
      const first = rows.find(r => !r.jump);
      if (first) { openN = first.n; openRow(first); }
    }
    sync();
  }

  function collapsed() {
    return card.classList.contains('is-collapsed');
  }

  /* --- внешний интерфейс ---------------------------------------------------- */

  function show(stopIndex, opts = {}) {
    const index = Number(stopIndex);
    const stop = stops[index];
    if (!stop) { hide(); return; }
    current = {
      stopIndex: index,
      stop,
      hasShot: opts.hasShot === false ? false : true,
      outOfFrame: new Set(
        (Array.isArray(opts.outOfFrame) ? opts.outOfFrame : []).map(Number).filter(Number.isFinite)
      ),
    };
    const groupNs = stopGroups(stop);
    if (openN === null || !groupNs.includes(openN)) openN = groupNs.length ? groupNs[0] : null;

    rows = [];
    rowsEl.replaceChildren();
    for (const n of groupNs) {
      const row = buildRow(n);
      rows.push(row);
      rowsEl.append(row.node);
    }
    if (stop.chip && Number.isFinite(Number(stop.chip.group))) {
      const jump = buildJumpRow(stop);
      rows.push(jump);
      rowsEl.append(jump.node);
    }
    /* Раскрыта ровно одна строка: первая, у которой есть что раскрыть. */
    for (const row of rows) if (row.n === openN) openRow(row);

    /* 🔴 ОСТАНОВКА БЕЗ ЕДИНОГО ОРГАНА КАРТОЧКИ НЕ ОТКРЫВАЕТ. У «Телевизоров» и
       «Кондиционера» групп света нет вовсе (`groups: []`), и открытая карточка
       показывала бы сводку «0 групп» и ручку, раскрывающую пустые `.card__rows`,
       то есть кнопку, которая не называет действия. Имя остановки и без неё стоит
       в шапке кадра.
       Слово достоверности гасится ЗДЕСЬ ЖЕ: сборщик читает его из `.card__state`
       (`cardStateWord`), а `hide()` текст не чистит - протухшее слово предыдущей
       остановки уехало бы в шапку новой. */
    if (!rows.length) {
      hide();
      stateEl.textContent = '';
      return;
    }

    card.hidden = false;
    if (store && typeof store.select === 'function' && openN !== null) store.select(openN);
    sync();
  }

  function hide() {
    card.hidden = true;
    current = null;
    rows = [];
    rowsEl.replaceChildren();
  }

  function destroy() {
    if (flashTimer) clearTimeout(flashTimer);
    if (echoTimer) clearTimeout(echoTimer);
    flashTimer = 0;
    echoTimer = 0;
    for (const off of offs) { try { off(); } catch (_) { /* уже отписан */ } }
    offs.length = 0;
    card.remove();
    current = null;
    rows = [];
  }

  if (store && typeof store.on === 'function') {
    offs.push(store.on('change', () => sync()));
  }

  /* Стартовое состояние: карточка пуста и не притворяется, что что-то знает.
     Ни одной написанной строки, ни одной отправки, ни одного своего слова о свете.
     Раскрытой карточка станет в первом `show` - там появятся строки остановки. */
  card.hidden = true;
  /* 🔴 Карточка открывается СВЁРНУТОЙ. Владелец 18.09 открыл страницу с телефона и
     сказал: «Страница открывается с развернутым пультом. Это так не надо». Он хотел
     минимум: облёты каруселью, а органы - по тапу. Развёрнутая карточка занимала две
     трети экрана и закрывала комнату, ради которой всё и делается.
     Приводим к свёрнутому виду тем же путём, что и ручка, а не только атрибутом:
     иначе класс и `aria-expanded` разошлись бы на первой же правке. */
  setCollapsed(true);

  return {
    show,
    hide,
    sync,
    setCollapsed,
    collapsed,
    destroy,
    /* Всё, что не названо контрактом 2.6, наружу не выводится: сборщику хватает
       `element`, чтобы поставить карточку в разметку и увидеть её состояние. */
    element: card,
  };
}
