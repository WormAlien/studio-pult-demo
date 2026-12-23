/* lustre.js - ЛЮСТРА: модель её органов и карточка, которая их показывает.
 *
 * Почему она отдельно от cards.js. Карточка остановки собирает строки по `caps`
 * группы, а у люстры группы нет вовсе: в presets.js она живёт с `stop: STOP_NONE`,
 * потому что своего места в кольце у неё нет - она висит над всей комнатой. Значит
 * ни строка остановки, ни её `caps` к ней не подходят, и подмешивать люстру в
 * карточку остановки значило бы соврать про состав.
 *
 * Что здесь есть, а чего нет:
 *   - есть ТОЛЬКО органы люстры и перевод её режима в цвет и яркость для комнаты;
 *   - нет ни одной отправки: наружу модуль отдаёт разбор нажатия через `onSend`,
 *     а транспорт живёт в сборке страницы - тот же шов, что у cards.js;
 *   - нет ни одного значения стиля: классы берутся канонические (`.card`, `.row`,
 *     `.switch`, `.slider`, `.hue`), а два новых органа объявлены в `lustre.css`.
 *
 * 🔴 ДВА ВИДА НА ОДНИ ОРГАНЫ (22.09). Люстру показывает и карточка (здесь), и
 * нарисованный пульт - панель `lustre` в сборке карусели: владелец 22.09 попросил
 * люстре «свою нарисованную панель», как у телевизоров и кондиционера. Шкалы, перевод
 * в цвет и отправка живут в МОДЕЛИ (`createLustreModel`), а карточка - только один из
 * двух видов на неё: вторая копия шкал разошлась бы с первой на первой же правке, и
 * комната показывала бы одно, пока пульт обещает другое.
 *
 * Два органа в каноне новые, и оба - не украшение:
 *   .seg       - Белый / Цвет. У лампы Zengge 0x35 это РАЗНЫЕ команды прошивке
 *                (`mode=white` и `mode=rgb`), вместе они не живут;
 *   .hue--temp - полоса температуры: та же геометрия, что у оттенка, но заливка
 *                от тёплого к холодному, потому что температура - не цвет.
 *
 * Числа ровно те, что принимает прошивка (`src/chandelier.h`): `bri` 0..100,
 * `temp` 0..100 от тёплого к холодному (в протоколе это доля холодного), `r/g/b`
 * 0..255. Шкалы групп (255 и 359) сюда не заходят: у люстры своя, и подменять её
 * значило бы обещать точность, которой у лампы нет. */

import { hueToHex } from './cards.js';

/* Температура: те же пять точек, что нарисованы на полосе (`lustre.css`) и на полосе
   панели пульта (`tools/make_screen_remotes.py`, `tempStrip`). Держать их
   согласованными обязательно - полоса обещает цвет, а комната его показывает, и
   разойтись им нельзя. */
const TEMP_STOPS = Object.freeze([
  [0, '#ff9b2e'], [35, '#ffd9a0'], [55, '#fff6e6'], [80, '#dfeaff'], [100, '#9dc4ff'],
]);

function tempHex(temp) {
  const t = Math.max(0, Math.min(100, Number(temp) || 0));
  for (let i = 1; i < TEMP_STOPS.length; i++) {
    const [t1, c1] = TEMP_STOPS[i];
    if (t > t1) continue;
    const [t0, c0] = TEMP_STOPS[i - 1];
    const k = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
    return mixHex(c0, c1, k);
  }
  return TEMP_STOPS[TEMP_STOPS.length - 1][1];
}

function mixHex(a, b, k) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (v, s) => Math.round(((v >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return '#' + [16, 8, 0].map(s => ch(pa, s).toString(16).padStart(2, '0')).join('');
}

/* Слова о температуре - человеческие, а не «35 из 100»: ползунок показывает
   положение, а слово должно объяснять, что оно значит. */
function tempWord(t) {
  if (t < 20) return 'тёплый';
  if (t < 45) return 'теплее середины';
  if (t < 60) return 'середина';
  if (t < 80) return 'холоднее середины';
  return 'холодный';
}

function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'style') node.setAttribute('style', v);
    else node.setAttribute(k, String(v));
  }
  for (const kid of kids) if (kid) node.append(kid);
  return node;
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* Значения по умолчанию - не «ноль», а «как снята»: комната показывает люстру
   горящей, потому что она такой ЗАПЕЧЕНА. Первое же нажатие уводит от этого
   состояния, и с этого момента `touched` уже не сбрасывается.
   🔴 ПО УМОЛЧАНИЮ ЛЮСТРА В ЦВЕТЕ, а не в белом. Владелец 21.09: «люстра должна быть
   по умолчанию в RGB режиме». Это её обычное состояние в студии: белым она светит,
   когда нужен рабочий свет, а включённой её видят цветной. Отсюда и то, что комната
   при открытии пульта показывает венчик на потолке, а не белый свет вниз. */
const LUSTRE_INIT = Object.freeze({ on: true, mode: 'rgb', bri: 70, temp: 35, hue: 210 });

/* МОДЕЛЬ ЛЮСТРЫ. `truthOf` - достоверность ('sent'/'unread'): её знает транспорт,
   а не модель. Наружу отдаётся `state()` как единственный ответ на вопрос «что
   сейчас у люстры»: этим живут и карточка, и панель, и проба, и диагностика. */
export function createLustreModel(options = {}) {
  const onSend = typeof options.onSend === 'function' ? options.onSend : () => ({ ok: true, text: '' });
  const onLight = typeof options.onLight === 'function' ? options.onLight : () => {};
  const truthOf = typeof options.truth === 'function' ? options.truth : () => 'unknown';

  const st = { ...LUSTRE_INIT, touched: false };
  /* Что В ЭТУ СЕССИЮ отправили, по каждому полю отдельно. Одним флагом (`touched`)
     здесь не обойтись: после одиночного нажатия тумблера он встал бы, и ползунок тут же
     объявил бы «70 %», а полоса оттенка «210°» - числа, которых никто не посылал. Пока
     флага нет, у органа положения НЕТ, и карточка обязана рисовать его пустым (cards.js:
     положение ручки - это что послали; `ground-truth.md`: чтения люстры у пульта нет). */
  const sent = { on: false, mode: false, bri: false, temp: false, hue: false };
  let lastLine = 'Команды никуда не уходят';

  /* Что за цвет у люстры сейчас: в цвете - кружок оттенка, в белом - точка температуры. */
  function hex() {
    return st.mode === 'rgb' ? hueToHex(st.hue) : tempHex(st.temp);
  }

  /* Что уходит в комнату. `on` едет булевым только после первого нажатия: пока люстру
     не трогали, комната показывает её такой, какой она ЗАПЕЧЕНА (включённой), а не
     выдуманной заново, поэтому до первого касания сюда уходит null - «как есть».
     Режим едет отдельным полем, потому что он и есть разные стороны света: белый
     уходит вниз, в комнату, а цвет - на потолок, венчиком вокруг плафона. По нему
     рендер решает, какому из двух слоёв люстры отдать цвет. */
  function light() {
    return { on: st.touched ? st.on : null, mode: st.mode, c: hex(), br: st.bri };
  }

  /* Нажатие меняет состояние ТОЛЬКО через `send`: второе место, где модель люстры
     правится в обход транспорта, разошлось бы с квитанцией на первой же правке. */
  function set(patch) {
    for (const [k, v] of Object.entries(patch)) {
      st[k] = v;
      if (k in sent) sent[k] = true;
    }
    st.touched = true;
    const res = onSend({ on: st.on, mode: st.mode, bri: st.bri, temp: st.temp, hue: st.hue }) || {};
    lastLine = res.text || '';
    onLight();
    return res;
  }

  return {
    state: () => ({ ...st, sent: { ...sent }, hex: hex(), line: lastLine }),
    set, light, hex,
    tempWord,
    line: () => lastLine,
    truth: truthOf,
  };
}

export function createLustre(root, options = {}) {
  const model = createLustreModel(options);

  /* --- узлы ---------------------------------------------------------------- */
  /* Собирается сразу в положении «нет положения» и ролью переключателя не наделён:
     положения никто не читал и не посылал, а `aria-checked="false"` произносилось бы
     «выключено» - то же вранье, только для незрячего (cards.js, `buildSwitchBlock`).
     Роль `switch` и `aria-checked` карточка наденет на него в `paint` - ровно тогда,
     когда появится что сказать, то есть после первой отправки. */
  const swOn = el('button', {
    class: 'switch', type: 'button', role: 'button', 'data-pos': 'none',
    'aria-label': 'Люстра: ничего не посылали, нажатие отправит «выключить»',
  }, el('span', { class: 'switch__track' }, el('span', { class: 'switch__knob' })));

  const segWhite = el('button', { class: 'seg__opt', type: 'button', 'aria-pressed': 'true' }, 'Белый');
  const segRgb = el('button', { class: 'seg__opt', type: 'button', 'aria-pressed': 'false' }, 'Цвет');
  const seg = el('span', { class: 'seg', role: 'group', 'aria-label': 'Режим люстры' }, segWhite, segRgb);

  /* Три шкалы: `aria-valuenow` на старте не ставится вовсе - пока значения не посылали,
     его нет («если известного значения нет, атрибут не ставить»), а `data-pos="none"`
     прячет и заливку, и кружок, и точку (pult.css). Ни одного числа из печи на экране. */
  const slBright = el('span', {
    class: 'slider', role: 'slider', tabindex: '0', 'data-pos': 'none',
    'aria-label': 'Яркость люстры',
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuetext': 'неизвестно',
  }, el('span', { class: 'slider__track' }), el('span', { class: 'slider__knob' }));

  const stTemp = el('span', {
    class: 'hue hue--temp', role: 'slider', tabindex: '0', 'data-pos': 'none',
    'aria-label': 'Температура: от тёплого к холодному',
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuetext': 'неизвестно',
  }, el('span', { class: 'hue__dot' }));

  const stHue = el('span', {
    class: 'hue', role: 'slider', tabindex: '0', 'data-pos': 'none',
    'aria-label': 'Цвет люстры',
    'aria-valuemin': '0', 'aria-valuemax': '359', 'aria-valuetext': 'неизвестно',
  }, el('span', { class: 'hue__dot' }));

  const spot = el('i', { class: 'row__spot' });
  const onWord = el('span', { class: 'row__value' });
  const briWord = el('span', { class: 'row__value' });
  const tempValWord = el('span', { class: 'row__value' });
  const hueValWord = el('span', { class: 'row__value' });
  const stateEl = el('span', { class: 'card__state' });
  const sumEl = el('span', { class: 'card__handle-summary' });
  const footEl = el('p', { class: 'card__foot-line' });

  const rowOn = el('div', { class: 'row is-open', 'data-group': 'lu' }, spot, el('span', { class: 'row__name' }, 'Свет'),
    onWord, el('span', { class: 'row__controls', 'data-cap': 'on_off' }, swOn));
  const rowMode = el('div', { class: 'row is-open', 'data-group': 'lu' }, el('span', { class: 'row__name' }, 'Режим'),
    el('span', { class: 'row__controls', 'data-cap': 'mode' }, seg));
  const rowBright = el('div', { class: 'row is-open', 'data-group': 'lu' }, el('span', { class: 'row__name' }, 'Яркость'),
    briWord, el('span', { class: 'row__controls', 'data-cap': 'bright' }, slBright));
  const rowTemp = el('div', { class: 'row is-open', 'data-group': 'lu' }, el('span', { class: 'row__name' }, 'Температура'),
    tempValWord, el('span', { class: 'row__controls', 'data-cap': 'temp' }, stTemp));
  const rowHue = el('div', { class: 'row is-open', 'data-group': 'lu' }, el('span', { class: 'row__name' }, 'Цвет'),
    hueValWord, el('span', { class: 'row__controls', 'data-cap': 'hue' }, stHue));

  const handle = el('button', { class: 'card__handle', type: 'button', 'aria-expanded': 'true' },
    el('span', { class: 'card__handle-name' }, 'Люстра'), sumEl);
  const card = el('div', { class: 'card is-lustre', hidden: true },
    handle,
    el('div', { class: 'card__head' }, el('span', { class: 'card__title' }, 'Люстра'), stateEl),
    el('div', { class: 'card__rows' }, rowOn, rowMode, rowBright, rowTemp, rowHue),
    el('div', { class: 'card__foot', role: 'status', 'aria-live': 'polite' }, footEl));
  if (root && typeof root.append === 'function') root.append(card);

  /* Роспись карточки по состоянию модели. 🔴 ПОЛОЖЕНИЕ ОРГАНА ЕСТЬ ТОЛЬКО ТАМ, ГДЕ
     В ЭТУ СЕССИЮ ЧТО-ТО УШЛО (`st.sent`), и это не придирка: `LUSTRE_INIT` - значение,
     которым живет КОМНАТА (какой люстра запечена и как её красить), а не прочитанное
     или посланное. Показать его ручками значило бы объявить знанием то, чего никто не
     читал; у пульта чтения люстры нет вовсе (`ground-truth.md`). Пока органа не
     касались, он пуст и молчит - ровно как строки групп в `cards.js`. */
  function paint() {
    const st = model.state();
    const sp = st.mode === 'rgb' ? `hsl(${st.hue}deg var(--hue-knob-sat) var(--hue-knob-light))` : tempHex(st.temp);
    const knownOn = st.sent.on;
    swOn.setAttribute('data-pos', knownOn ? (st.on ? 'on' : 'off') : 'none');
    if (knownOn) {
      swOn.setAttribute('role', 'switch');
      swOn.setAttribute('aria-checked', st.on ? 'true' : 'false');
      swOn.setAttribute('aria-label', st.on ? 'Люстра: включена' : 'Люстра: выключена');
    } else {
      /* Переключателем узел быть не может: третьего положения у `switch` нет (`mixed`
         не поддерживается), а `false` произносилось бы как «выключено». Кнопка называет
         то, что сделает нажатие, - и это единственное, что о ней известно: нажатие
         отправляет `!st.on`. */
      swOn.setAttribute('role', 'button');
      swOn.removeAttribute('aria-checked');
      swOn.setAttribute('aria-label',
        `Люстра: ничего не посылали, нажатие отправит «${st.on ? 'выключить' : 'включить'}»`);
    }
    onWord.textContent = knownOn ? (st.on ? 'горит' : 'не горит') : 'неизвестно';
    segWhite.setAttribute('aria-pressed', st.mode === 'white' ? 'true' : 'false');
    segRgb.setAttribute('aria-pressed', st.mode === 'rgb' ? 'true' : 'false');
    rowTemp.hidden = st.mode !== 'white';
    rowHue.hidden = st.mode !== 'rgb';

    if (st.sent.bri) {
      slBright.setAttribute('data-pos', 'set');
      slBright.style.setProperty('--br', String(Math.round(st.bri / 100 * 255)));
      slBright.setAttribute('aria-valuenow', String(st.bri));
      slBright.removeAttribute('aria-valuetext');
    } else {
      /* Числа не протекают и в обход CSS: нет значения - нет ни `--br`, ни `aria-valuenow`
         (cards.js, `paintBright`). */
      slBright.setAttribute('data-pos', 'none');
      slBright.style.removeProperty('--br');
      slBright.removeAttribute('aria-valuenow');
      slBright.setAttribute('aria-valuetext', 'неизвестно');
    }
    slBright.style.setProperty('--spot', sp);
    briWord.textContent = st.sent.bri ? st.bri + ' %' : 'неизвестно';

    if (st.sent.temp) {
      stTemp.setAttribute('data-pos', 'set');
      stTemp.style.setProperty('--hue', String(Math.round(st.temp * 3.59)));
      stTemp.setAttribute('aria-valuenow', String(st.temp));
      stTemp.removeAttribute('aria-valuetext');
    } else {
      stTemp.setAttribute('data-pos', 'none');
      stTemp.style.removeProperty('--hue');
      stTemp.removeAttribute('aria-valuenow');
      stTemp.setAttribute('aria-valuetext', 'неизвестно');
    }
    tempValWord.textContent = st.sent.temp ? tempWord(st.temp) : 'неизвестно';

    if (st.sent.hue) {
      stHue.setAttribute('data-pos', 'set');
      stHue.style.setProperty('--hue', String(st.hue));
      stHue.setAttribute('aria-valuenow', String(st.hue));
      stHue.removeAttribute('aria-valuetext');
    } else {
      stHue.setAttribute('data-pos', 'none');
      stHue.style.removeProperty('--hue');
      stHue.removeAttribute('aria-valuenow');
      stHue.setAttribute('aria-valuetext', 'неизвестно');
    }
    hueValWord.textContent = st.sent.hue ? st.hue + '°' : 'неизвестно';

    spot.style.setProperty('--spot', sp);
    stateEl.textContent = model.truth() === 'sent' ? 'послано' : 'неизвестно';
    /* Сводка ручки (её видно только у свёрнутой карточки) называет РОВНО то, что ушло:
       режим и яркость берутся из `sent`, а не из `LUSTRE_INIT`, иначе «цвет · 70 %»
       объявляли бы прочитанным то, чего никто не читал, - та же ложь, что и в ручках,
       только одним словом. */
    const bits = [];
    if (st.sent.on) bits.push(st.on ? 'горит' : 'выкл');
    if (st.sent.mode) bits.push(st.mode === 'white' ? 'белый' : 'цвет');
    if (st.sent.bri) bits.push(st.bri + ' %');
    sumEl.textContent = bits.length ? bits.join(' · ') : 'неизвестно';
    footEl.textContent = model.line();
  }

  /* Нажатие органа карточки: состояние правит модель, карточка только перерисовывается
     по нему. Второго места, где люстра меняется в обход модели, здесь нет. */
  function send(patch) {
    const res = model.set(patch);
    paint();
    return res;
  }

  /* --- жест ---------------------------------------------------------------- */
  /* Полоса и ползунок: один обработчик на три органа, разница только в поле и
     диапазоне. Клавиши - чтобы орган был органом и с клавиатуры, а не картинкой. */
  function track(node, opts) {
    function put(value) {
      send({ [opts.key]: clamp(Math.round(value), opts.min, opts.max) });
    }
    function at(event) {
      const r = node.getBoundingClientRect();
      const k = (event.clientX - r.left) / Math.max(1, r.width);
      put(opts.min + clamp(k, 0, 1) * (opts.max - opts.min));
    }
    node.addEventListener('pointerdown', event => {
      event.preventDefault();
      event.stopPropagation();
      node.setPointerCapture(event.pointerId);
      at(event);
    });
    node.addEventListener('pointermove', event => {
      if (!node.hasPointerCapture || !node.hasPointerCapture(event.pointerId)) return;
      event.stopPropagation();
      at(event);
    });
    node.addEventListener('keydown', event => {
      const d = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (!d) return;
      event.preventDefault();
      put(Number(node.getAttribute('aria-valuenow')) + d * opts.step);
    });
  }
  track(slBright, { key: 'bri', min: 0, max: 100, step: 5 });
  track(stTemp, { key: 'temp', min: 0, max: 100, step: 5 });
  track(stHue, { key: 'hue', min: 0, max: 359, step: 15 });

  /* Палец, севший на орган, принадлежит органу: иначе жест всплыл бы в сцену и
     кольцо уехало бы на соседнюю остановку прямо во время правки люстры. */
  card.addEventListener('pointerdown', event => {
    if (event.target.closest('.slider, .hue, .switch, .seg')) event.stopPropagation();
  });

  swOn.addEventListener('click', () => send({ on: !model.state().on }));
  segWhite.addEventListener('click', () => send({ mode: 'white' }));
  segRgb.addEventListener('click', () => send({ mode: 'rgb' }));

  function setCollapsed(flag) {
    card.classList.toggle('is-collapsed', flag !== false);
    handle.setAttribute('aria-expanded', flag === false ? 'true' : 'false');
  }
  handle.addEventListener('click', () => setCollapsed(false));
  setCollapsed(true);

  /* Карточка открывается РАЗВЁРНУТОЙ: она и есть весь ответ на нажатие значка, и
     свёрнутая она показала бы одну ручку - то есть ничего. Свёртка остаётся как
     способ убрать её с дороги, но сама себя карточка не сворачивает. */
  function open() {
    setCollapsed(false);
    card.hidden = false;
    paint();
    requestAnimationFrame(() => { if (!card.hidden) card.classList.add('is-open'); });
  }
  function close() {
    card.classList.remove('is-open');
    card.hidden = true;
  }

  paint();

  return {
    element: card,
    open, close,
    isOpen: () => !card.hidden,
    paint,
    light: model.light,
    /* Всё, что модуль знает о люстре, одним объектом: этим живут и проба, и
       диагностика страницы, и второй способ узнать состояние не заводится. */
    state: model.state,
    /* Правка состояния снаружи - только для проб и приёмки: тем же путём, каким
       идут нажатия, чтобы приёмка не шла мимо транспорта. */
    set: send,
  };
}
