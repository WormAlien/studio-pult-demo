// live.js - мост между 3D-пультом студии и живой платой.
//
// Чистый ES-модуль без DOM: только маппинг событий пульта в HTTP-пути прошивки
// и два сетевых помощника (чтение состояния и последовательная отправка).
// Никаких исключений наружу сетевые функции не бросают: ошибка - это данные.

export const DEFAULT_BOARD = 'http://192.168.10.247';
export const DEFAULT_WLED = 'http://192.168.10.143';
export const DEFAULT_TV_BRIDGE = 'http://192.168.10.174:8100';
export const DEFAULT_WORKSTATION = 'http://192.168.10.189:8099';

// Канон групп: n пульта -> id прошивки (src/groups.h: GROUPS).
export const GROUP_BOARD_IDS = Object.freeze({
  1: 'M1', 2: 'M2', 3: 'M3', 4: 'M4', 5: 'WL', 6: 'IR1', 7: 'IR2', 8: 'LU',
});

export function boardGroupNumber(id) {
  if (id == null) return 0;
  const s = String(id).trim();
  for (const [n, gid] of Object.entries(GROUP_BOARD_IDS)) {
    if (gid === s) return Number(n);
  }
  return 0;
}

// ------------------------------------------------------------------ цвет

export function hexToRgb(hex) {
  if (typeof hex !== 'string') return null;
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r, g, b) {
  const ch = v => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) return 0;
    return n < 0 ? 0 : n > 255 ? 255 : n;
  };
  return '#' + [r, g, b].map(v => ch(v).toString(16).padStart(2, '0')).join('');
}

// HSV (h 0..360, s/v 0..1) -> '#rrggbb'. Нужен для ползунка оттенка люстры.
function hsvToHex(h, s = 1, v = 1) {
  const hh = ((Number(h) % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = v - c;
  let rgb;
  if (hh < 60) rgb = [c, x, 0];
  else if (hh < 120) rgb = [x, c, 0];
  else if (hh < 180) rgb = [0, c, x];
  else if (hh < 240) rgb = [0, x, c];
  else if (hh < 300) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  return rgbToHex((rgb[0] + m) * 255, (rgb[1] + m) * 255, (rgb[2] + m) * 255);
}

// ------------------------------------------------------------------ числа

function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function clampNumber(value, min, max, fallback) {
  const n = toNumber(value);
  if (n == null) return fallback;
  return n < min ? min : n > max ? max : n;
}

function clampInt(value, min, max, fallback) {
  const n = clampNumber(value, min, max, fallback);
  return Math.round(n);
}

// ------------------------------------------------------------------ Toshiba

// Ключи пульта студии -> имена VIDAA KEY_* (src/remotes_page.h: TOSHIBA_WIFI).
const TOSHIBA_KEYS = Object.freeze({
  input: 'KEY_INPUT',
  menu: 'KEY_MENU',
  nav_up: 'KEY_UP',
  nav_down: 'KEY_DOWN',
  nav_left: 'KEY_LEFT',
  nav_right: 'KEY_RIGHT',
  ok: 'KEY_OK',
  back: 'KEY_RETURNS',
  vol_up: 'KEY_VOLUMEUP',
  vol_down: 'KEY_VOLUMEDOWN',
  mute: 'KEY_MUTE',
  ch_up: 'KEY_CHANNELUP',
  ch_down: 'KEY_CHANNELDOWN',
  num_0: 'KEY_0',
  num_1: 'KEY_1',
  num_2: 'KEY_2',
  num_3: 'KEY_3',
  num_4: 'KEY_4',
  num_5: 'KEY_5',
  num_6: 'KEY_6',
  num_7: 'KEY_7',
  num_8: 'KEY_8',
  num_9: 'KEY_9',
  color_red: 'KEY_RED',
  color_green: 'KEY_GREEN',
  color_yellow: 'KEY_YELLOW',
  color_blue: 'KEY_BLUE',
  home: 'KEY_HOME',
  exit: 'KEY_EXIT',
  guide: 'KEY_EPG',
  ch_list: 'KEY_CHLIST',
  subtitle: 'KEY_SUBTITLE',
  text: 'KEY_TEXT',
  play_pause: 'KEY_PAUSE',
});

// Приложения Toshiba: data-key -> /tv/app?name= (Netflix на ТВ не установлен).
const TOSHIBA_APPS = Object.freeze({
  app_youtube: 'youtube',
  app_prime: 'prime',
  app_ivi: 'ivi',
  app_okko: 'okko',
});

function mapToshiba(key) {
  if (typeof key !== 'string') return [];
  if (key === 'power' || key === 'power-off') return ['/tv/up'];
  if (Object.hasOwn(TOSHIBA_KEYS, key)) return [`/tv/key?k=${TOSHIBA_KEYS[key]}`];
  if (Object.hasOwn(TOSHIBA_APPS, key)) return [`/tv/app?name=${TOSHIBA_APPS[key]}`];
  return [];
}

// ------------------------------------------------------------------ Philips

// Подтверждённые прямые ручки нижнего телевизора (src/ir_send.h: tvTryBegin).
const PHILIPS_DIRECT = Object.freeze({
  power: '/tv/down/power',
  'power-off': '/tv/down/power',
  volup: '/tv/down/volup',
  voldown: '/tv/down/voldown',
  pc: '/tv/down/input_pc',
  av: '/tv/down/input_av',
});

// RC6 mode0 номера команд (src/philips_page.h).
const PHILIPS_RC6 = Object.freeze({
  source: 56,
  options: 64,
  back: 10,
  exit: 159,
  mute: 13,
  chplus: 32,
  chminus: 33,
  format: 245,
  info: 15,
  num0: 0,
  num1: 1,
  num2: 2,
  num3: 3,
  num4: 4,
  num5: 5,
  num6: 6,
  num7: 7,
  num8: 8,
  num9: 9,
});

// Навигация Philips: RC5X, адрес 0 (src/philips_page.h: defs).
const PHILIPS_RC5X = Object.freeze({
  menu: 82,
  up: 80,
  down: 81,
  left: 85,
  right: 86,
  ok: 87,
});

function mapPhilips(key) {
  if (typeof key !== 'string') return [];
  if (Object.hasOwn(PHILIPS_DIRECT, key)) return [PHILIPS_DIRECT[key]];
  if (Object.hasOwn(PHILIPS_RC6, key)) return [`/tv/down/rc6?c=${PHILIPS_RC6[key]}`];
  if (Object.hasOwn(PHILIPS_RC5X, key)) {
    return [`/tv/down/try?proto=rc5x&addr=0&cmd=${PHILIPS_RC5X[key]}&mode=0&n=1&tog=flip`];
  }
  return [];
}

// ------------------------------------------------------------------ Carrier

// Имена из прошивки (src/ac.h: AC_MODE_NAMES, acFanFrom).
const AC_MODES = Object.freeze(['cool', 'dry', 'auto', 'heat', 'fan']);
const AC_FANS = Object.freeze(['auto', 'low', 'med', 'high']);
const AC_TEMP_MIN = 17;
const AC_TEMP_MAX = 30;

function acModeName(value, fallback) {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim()))) {
    const n = Number(value);
    if (Number.isInteger(n) && n >= 0 && n < AC_MODES.length) return AC_MODES[n];
    return fallback;
  }
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    if (AC_MODES.includes(s)) return s;
  }
  return fallback;
}

function acFanName(value, fallback) {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value.trim()))) {
    const n = Number(value);
    if (Number.isInteger(n) && n >= 0 && n < AC_FANS.length) return AC_FANS[n];
    return fallback;
  }
  if (typeof value === 'string') {
    const s = value.trim().toLowerCase();
    if (AC_FANS.includes(s)) return s;
  }
  return fallback;
}

function acState(ctx) {
  const ac = ctx && ctx.ac && typeof ctx.ac === 'object' ? ctx.ac : {};
  return {
    on: Boolean(ac.on),
    t: clampInt(ac.t, AC_TEMP_MIN, AC_TEMP_MAX, 24),
    mode: acModeName(ac.mode, 'cool'),
    fan: acFanName(ac.fan, 'auto'),
    sleep: Boolean(ac.sleep),
    follow: Boolean(ac.follow),
  };
}

function acOnPath(t, mode, fan) {
  return `/ac/on?t=${t}&mode=${mode}&fan=${fan}`;
}

function acStagePath(t, mode, fan) {
  return `/ac/stage?t=${t}&mode=${mode}&fan=${fan}`;
}

function mapCarrier(key, value, ctx, event = {}) {
  if (typeof key !== 'string') return [];
  const ac = acState(ctx);
  switch (key) {
    case 'power':
      if (value === true || value === 1 || value === 'on') return [acOnPath(ac.t, ac.mode, ac.fan)];
      if (value === false || value === 0 || value === 'off') return ['/ac/off'];
      return ac.on ? ['/ac/off'] : [acOnPath(ac.t, ac.mode, ac.fan)];
    case 'on':
      return [acOnPath(ac.t, ac.mode, ac.fan)];
    case 'off':
      return ['/ac/off'];
    case 'stage': {
      const t = clampInt(event.t ?? ac.t, AC_TEMP_MIN, AC_TEMP_MAX, ac.t);
      const mode = acModeName(event.mode ?? ac.mode, ac.mode);
      const fan = acFanName(event.fan ?? ac.fan, ac.fan);
      return [acStagePath(t, mode, fan)];
    }
    case 'state': {
      const t = clampInt(event.t ?? ac.t, AC_TEMP_MIN, AC_TEMP_MAX, ac.t);
      const mode = acModeName(event.mode ?? ac.mode, ac.mode);
      const fan = acFanName(event.fan ?? ac.fan, ac.fan);
      return [acOnPath(t, mode, fan)];
    }
    case 'temp_up':
      return [acOnPath(Math.min(AC_TEMP_MAX, ac.t + 1), ac.mode, ac.fan)];
    case 'temp_down':
      return [acOnPath(Math.max(AC_TEMP_MIN, ac.t - 1), ac.mode, ac.fan)];
    case 'temperature': {
      const n = toNumber(value);
      if (n == null) return [];
      return [acOnPath(clampInt(n, AC_TEMP_MIN, AC_TEMP_MAX, ac.t), ac.mode, ac.fan)];
    }
    case 'mode': {
      if (value == null || value === '') return [];
      const name = acModeName(value, null);
      if (!name) return [];
      return [acOnPath(ac.t, name, ac.fan)];
    }
    case 'fan': {
      if (value == null || value === '') return [];
      const name = acFanName(value, null);
      if (!name) return [];
      return [acOnPath(ac.t, ac.mode, name)];
    }
    case 'swing_vertical':
      return ['/ac/raw?name=ac_swing_manual'];
    case 'swing_horizontal':
      return ['/ac/raw?name=ac_swing_h'];
    case 'my_mode':
      return ['/ac/raw?name=ac_my_mode'];
    case 'my_mode_recall':
      return ['/ac/my_mode'];
    case 'my_mode_save':
      return ['/ac/my_mode?save=1'];
    case 'turbo':
      return ['/ac/turbo'];
    case 'led':
      return ['/ac/led'];
    case 'sleep':
      return [ac.sleep ? '/ac/sleep?off=1' : '/ac/sleep?on=1'];
    case 'follow_me':
      return ac.follow ? ['/ac/follow?off=1'] : [`/ac/follow?t=${ac.t}&min=3`];
    case 'timer_on': {
      const m = clampInt(value, 0, 1440, 90);
      return [`/ac/timer_on?min=${m}`];
    }
    case 'timer_off': {
      const m = clampInt(value, 0, 1440, 90);
      return [`/ac/timer_off?min=${m}`];
    }
    default:
      return [];
  }
}

// ------------------------------------------------------------------ свет

function isNeutralHex(hex) {
  const c = hexToRgb(hex);
  return !!c && c.r === c.g && c.g === c.b;
}

// Режим люстры: явный event.mode главнее контекста (app.js шлёт уже новое значение).
function lustreMode(event, ctx) {
  if (event.mode === 'rgb') return 'rgb';
  if (event.mode === 'white') return 'white';
  const l = ctx && ctx.lustre && typeof ctx.lustre === 'object' ? ctx.lustre : {};
  if (l.mode === 'rgb') return 'rgb';
  if (typeof event.c === 'string' && !isNeutralHex(event.c)) return 'rgb';
  return 'white';
}

function chandelierRgbPath(hex, bri) {
  const c = hexToRgb(hex);
  if (!c) return null;
  return `/chandelier/set?mode=rgb&r=${c.r}&g=${c.g}&b=${c.b}&bri=${bri}`;
}

function chandelierWhitePath(temp, bri) {
  return `/chandelier/set?mode=white&temp=${temp}&bri=${bri}`;
}

function mapLustre(rawKey, rawEvent, ctx) {
  const key = rawKey;
  if (typeof key !== 'string') return [];
  // studio-controls кладёт mode/c/temp в event.patch; принимаем и плоские поля.
  const patch = rawEvent.patch && typeof rawEvent.patch === 'object' ? rawEvent.patch : {};
  const event = {
    ...rawEvent,
    mode: rawEvent.mode ?? patch.mode,
    c: rawEvent.c ?? patch.c,
    temp: rawEvent.temp ?? patch.temp,
  };
  const l = ctx && ctx.lustre && typeof ctx.lustre === 'object' ? ctx.lustre : {};
  const briCtx = clampInt(l.br, 0, 100, 100);
  const colorCtx = typeof event.c === 'string' ? event.c : l.c;
  const tempCtx = clampInt(l.temp, 0, 100, 50);

  switch (key) {
    case 'off':
      return ['/chandelier/off'];
    case 'on':
    case 'color':
    case 'bright':
    case 'power': {
      if (key === 'power' && (event.value === false || event.value === 0 || event.value === 'off')) {
        return ['/chandelier/off'];
      }
      if (key === 'power' && (event.value === true || event.value === 1 || event.value === 'on')) {
        // Включение: прошивка умеет только /chandelier/on (цвет/яркость не трогает).
        return ['/chandelier/on'];
      }
      const mode = lustreMode(event, ctx);
      const valueNum = toNumber(event.value);
      const bri = valueNum == null ? briCtx : clampInt(valueNum, 0, 100, briCtx);
      if (mode === 'rgb') {
        const path = chandelierRgbPath(colorCtx, bri);
        return path ? [path] : [];
      }
      const temp = clampInt(event.temp, 0, 100, tempCtx);
      return [chandelierWhitePath(temp, bri)];
    }
    case 'bri': {
      const valueNum = toNumber(event.value);
      if (valueNum == null) return [];
      const bri = clampInt(valueNum, 0, 100, briCtx);
      const mode = lustreMode(event, ctx);
      if (mode === 'rgb') {
        const path = chandelierRgbPath(colorCtx, bri);
        return path ? [path] : [];
      }
      const temp = clampInt(event.temp, 0, 100, tempCtx);
      return [chandelierWhitePath(temp, bri)];
    }
    case 'temp': {
      const valueNum = toNumber(event.value);
      if (valueNum == null) return [];
      return [chandelierWhitePath(clampInt(valueNum, 0, 100, 50), briCtx)];
    }
    case 'hue': {
      const valueNum = toNumber(event.value);
      if (valueNum == null) return [];
      const hex = typeof event.c === 'string' && hexToRgb(event.c)
        ? event.c
        : hsvToHex(((valueNum % 360) + 360) % 360, 1, 1);
      const path = chandelierRgbPath(hex, briCtx < 5 ? 100 : briCtx);
      return path ? [path] : [];
    }
    case 'white': {
      const v = toNumber(event.value);
      const bri = v == null ? (briCtx < 15 ? 100 : briCtx) : clampInt(v, 1, 100, 100);
      return [chandelierWhitePath(clampInt(event.temp, 0, 100, 100), bri)];
    }
    case 'rgb': {
      if (event.value == null || event.value === '') return [];
      const path = chandelierRgbPath(colorCtx, briCtx);
      return path ? [path] : [];
    }
    default:
      return [];
  }
}

function mapLighting(key, ctx, event = {}) {
  if (typeof key !== 'string') return [];
  const ir1WasOn = event.ir1WasOn !== undefined ? Boolean(event.ir1WasOn) : true;
  const ir2WasOn = event.ir2WasOn !== undefined ? Boolean(event.ir2WasOn) : true;
  // 🪤 ПОРЯДОК КРИТИЧЕН: IR1 (потолочная Зона TV) ВСЕГДА идёт САМЫМ ПОСЛЕД��ИМ запросом после
  // MiBoxer, WLED, люстры и IR2 — иначе следующий HTTP/TCP-запрос к плате прилетает в Wi-Fi стек
  // ESP8266 ровно посреди фоновых контрольных дострелов irCeilingTick()!
  const ir2Off = ir2WasOn ? mapIr('IR2', 'off', ctx) : [];
  const ir1Off = ir1WasOn ? mapIr('IR1', 'off', ctx) : [];
  const offLustre = event.lustreWasOn === false ? [] : ['/chandelier/off'];
  switch (key) {
    case 'off':
      return ['/miboxer/off', '/group/off?id=WL', ...offLustre, ...ir2Off, ...ir1Off];
    case 'work':
    case 'normal': {
      const snapGroups = Array.isArray(event.snapshotGroups) ? event.snapshotGroups : null;
      const paths = [];
      if (snapGroups) {
        const mbRows = snapGroups.filter(g => g && g.n >= 1 && g.n <= 4);
        const allMbOn = mbRows.length === 4 && mbRows.every(g => g.on);
        const anyMbOn = mbRows.some(g => g.on);
        if (allMbOn || !mbRows.length || !anyMbOn) paths.push('/miboxer/on');
        else {
          for (const g of mbRows) {
            const boardZ = g.n === 2 ? 3 : (g.n === 3 ? 2 : g.n);
            if (g.on) paths.push(`/group/on?id=${GROUP_BOARD_IDS[boardZ]}`);
          }
        }
      } else {
        paths.push('/miboxer/on');
      }
      const wSnap = snapGroups ? snapGroups.find(g => g && g.n === 5) : null;
      if (!wSnap || wSnap.on) {
        const wBri = clampInt(ctx && ctx.wledRestoreBright, 1, 255, 0);
        if (wBri > 0) paths.push(`/group/set?id=WL&on=1&bri=${wBri}`);
        else paths.push('/group/on?id=WL');
      }
      // Люстру возвращаем общим «Светом» ТОЛЬКО если она в снимке горела в цветном режиме (mode === 'rgb')!
      // Ставим люстру и IR2 ПЕРЕД IR1, чтобы IR1 закрывал цепочку в полной радиотишине.
      const l = ctx && ctx.lustre && typeof ctx.lustre === 'object' ? ctx.lustre : null;
      if (l && l.on === true && l.mode === 'rgb' && typeof l.c === 'string') {
        const lBri = clampInt(l.br, 1, 100, 100);
        const p = chandelierRgbPath(l.c, lBri);
        if (p) paths.push(p);
      }
      const ir1Tail = [];
      if (snapGroups) {
        const ir6 = snapGroups.find(g => g && g.n === 6);
        const ir7 = snapGroups.find(g => g && g.n === 7);
        const want6 = !ir6 || Boolean(ir6.on);
        const want7 = !ir7 || Boolean(ir7.on);
        if (want7 && !ir2WasOn) paths.push(...mapIr('IR2', 'on', ctx));
        else if (!want7 && ir2WasOn) paths.push(...mapIr('IR2', 'off', ctx));
        if (want6) ir1Tail.push(...mapIr('IR1', 'on', ctx));
        else if (ir1WasOn) ir1Tail.push(...mapIr('IR1', 'off', ctx));
      } else {
        if (event.ir2WasOn === undefined || !ir2WasOn) paths.push(...mapIr('IR2', 'on', ctx));
        ir1Tail.push(...mapIr('IR1', 'on', ctx));
      }
      paths.push(...ir1Tail);
      return paths;
    }
    case 'vibe':
      return ['/scene/vibe'];
    case 'night': {
      const min = clampInt(ctx && ctx.wledMinBright, 0, 255, 10);
      return ['/miboxer/off', '/group/on?id=WL', `/group/set?id=WL&bri=${min}`, ...offLustre, ...ir2Off, ...ir1Off];
    }
    case 'brightness':
      return [];
    default:
      return [];
  }
}

function miboxerTogglePath(id, value, ctx) {
  let on;
  if (typeof value === 'boolean') on = value;
  else if (ctx && typeof ctx.groupOn === 'boolean') on = ctx.groupOn;
  else if (ctx && ctx.groupOn != null) on = Boolean(ctx.groupOn);
  else return null;
  return `/group/${on ? 'on' : 'off'}?id=${id}`;
}

function miboxerPercent(value) {
  const n = toNumber(value);
  if (n == null) return null;
  return Math.round((n < 0 ? 0 : n > 100 ? 100 : n) * 255 / 100);
}

function mapMiboxer(id, zone, key, value, ctx) {
  if (typeof key !== 'string' || !id) return [];
  switch (key) {
    case 'on':
      return [`/group/on?id=${id}`];
    case 'off':
      return [`/group/off?id=${id}`];
    case 'power': {
      const path = miboxerTogglePath(id, value, ctx);
      return path ? [path] : [];
    }
    case 'bright': {
      const bri = miboxerPercent(value);
      if (bri == null) return [];
      return [`/miboxer/level?v=${bri}&z=${zone}`];
    }
    case 'bri': {
      const n = toNumber(value);
      if (n == null) return [];
      return [`/group/set?id=${id}&bri=${clampInt(n, 0, 255, 0)}`];
    }
    case 'hue': {
      const n = toNumber(value);
      if (n == null) return [];
      return [`/miboxer/color?h=${clampInt(n, 0, 359, 0)}&z=${zone}`];
    }
    case 'white':
      return [`/miboxer/white?z=${zone}`];
    default:
      return [];
  }
}

// Зона 0 пульта (кнопка «Все»): яркость/цвет/белый без z - на все зоны,
// вкл/выкл - общий кадр /miboxer/on и /miboxer/off (одна команда пульта ON/OFF,
// не перебор четырёх зон по очереди).
function mapMiboxerAll(key, value) {
  if (typeof key !== 'string') return [];
  switch (key) {
    case 'on':
      return ['/miboxer/on'];
    case 'off':
      return ['/miboxer/off'];
    case 'bright': {
      const bri = miboxerPercent(value);
      if (bri == null) return [];
      return [`/miboxer/level?v=${bri}`];
    }
    case 'hue': {
      const n = toNumber(value);
      if (n == null) return [];
      return [`/miboxer/color?h=${clampInt(n, 0, 359, 0)}`];
    }
    case 'white':
      return ['/miboxer/white'];
    default:
      return [];
  }
}

function mapWled(key, value, ctx) {
  if (typeof key !== 'string') return [];
  switch (key) {
    case 'on':
      return ['/group/on?id=WL'];
    case 'off':
      return ['/group/off?id=WL'];
    case 'power': {
      const path = miboxerTogglePath('WL', value, ctx);
      return path ? [path] : [];
    }
    case 'bright': {
      const n = toNumber(value);
      if (n == null) return [];
      const bri = Math.round((n < 0 ? 0 : n > 100 ? 100 : n) * 255 / 100);
      return [`/group/set?id=WL&on=${bri > 0 ? 1 : 0}&bri=${bri}`];
    }
    case 'bri': {
      const n = toNumber(value);
      if (n == null) return [];
      const bri = clampInt(n, 0, 255, 0);
      return [`/group/set?id=WL&on=${bri > 0 ? 1 : 0}&bri=${bri}`];
    }
    case 'preset-work':
      return ['/wled/preset?pl=1'];
    case 'preset-vibe':
      return ['/wled/preset?pl=2'];
    case 'preset': {
      const n = toNumber(value);
      if (n == null || !Number.isInteger(n) || n < 1 || n > 250) return [];
      return [`/wled/preset?pl=${n}`];
    }
    default:
      return [];
  }
}

// ИК-группа: кнопки шлются по имени привязанной записанной кнопки (src/binds.h).
const IR_ON_RE = /(^|[_\-\s])on($|[_\-\s])/i;
const IR_OFF_RE = /(^|[_\-\s])off($|[_\-\s])/i;
const IR_ON_OFF_RE = /on[_\-\s]?off/i;

function pickIrBinding(bindings, groupId, key) {
  const on = key === 'on';
  const exact = bindings.find(b => b.key === key);
  if (exact) return exact;
  if (groupId === 'IR2') {
    const pair = bindings.find(b => IR_ON_OFF_RE.test(b.key));
    if (pair) return pair;
  }
  if (on) {
    const clean = bindings.find(b => /on/i.test(b.key) && !/off/i.test(b.key));
    if (clean) return clean;
    const marked = bindings.find(b => IR_ON_RE.test(b.key));
    if (marked) return marked;
    return bindings[0] || null;
  }
  const marked = bindings.find(b => IR_OFF_RE.test(b.key));
  if (marked) return marked;
  const loose = bindings.find(b => /off/i.test(b.key));
  if (loose) return loose;
  return bindings[0] || null;
}

// Токены для остальных кнопок ИК-группы: яркость, быстрые цвета и 20 слотов сетки пульта (c01..c20).
// Порядок /bind/list — это порядок привязки, а не номер слота, поэтому алиасы
// перебираем по приоритету: сначала канонический слот пульта, потом запасные.
// Иначе red на IR1 попадал в ir1_c01 (битый) вместо ir1_c05, purple — в ir1_c19 вместо ir1_c15.
// На Пульте 1 (IR1) записано 16 из 20 слотов: c07 (синий) записан как ik_blue, c06 (зелёный) берёт живой c02 (тёмно-зелёный).
// 🪤 На IR1 правая колонка сетки (c08, c12, c16, c20) — не цвета, а режимы (strobe/flash/…),
// поэтому их НЕЛЬЗЯ держать в цветовых алиасах: «Белый» не должен падать в режим c08, «Голубой» — в c16.
const IR_TOKEN_ALIASES = Object.freeze({
  brighter: ['brighter'],
  dimmer: ['dimmer'],
  // 🎯 На 24/44-кнопочных RGB-пультах колонка B: c03 (1-й ряд) — настоящий чистый Синий (0x00F7609F / 0x00FFA25D),
  // а c07 / ik_blue (2-й ряд под B) подмешивает зелёный канал и светит голубым! Поэтому c03 идёт ПЕРВЫМ.
  blue: ['c03', 'blue', 'c07'],
  white: ['white', 'c04'],
  // На IR1 слоты c05 (61 имп.) и c09 (37 имп.) записаны обрезанными, а c01 (0x00F720DF, чистый R 1-й ряд) — целые 71 имп.!
  red: ['red', 'c01', 'c05', 'c09'],
  green: ['green', 'c02', 'c06', 'c18'],
  purple: ['purple', 'violet', 'c15', 'c11', 'c19'],
  // На IR1 слот c10 (21 имп.) обрезан, а c14 (0x00F78877) — чистые 71 имп. бирюзового/голубого!
  cyan: ['cyan', 'aqua', 'c14', 'c10'],
  orange: ['orange', 'amber', 'c13', 'c09'],
  yellow: ['yellow', 'c17'],
});

function irAliasRe(alias) {
  return new RegExp(`(^|[_\\-])${String(alias).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[_\\-])`, 'i');
}

function pickIrAlias(list, token) {
  const aliases = IR_TOKEN_ALIASES[token];
  if (!aliases) return null;
  for (const alias of aliases) {
    const hit = list.find(b => irAliasRe(alias).test(b.key));
    if (hit) return hit.key;
  }
  return null;
}

/**
 * Имя записанной кнопки ИК-группы для команды пульта (on/off/brighter/dimmer/цвет или c01..c20).
 * null - такой привязки нет, UI показывает кнопку неактивной.
 */
export function irBindingKey(bindings, groupId, key) {
  if (!groupId || typeof key !== 'string') return null;
  const list = Array.isArray(bindings)
    ? bindings.filter(b => b && typeof b.key === 'string' && b.target === groupId)
    : [];
  if (!list.length) return null;
  if (key === 'on' || key === 'off') {
    const pick = pickIrBinding(list, groupId, key);
    return pick ? pick.key : null;
  }
  // Прямой слот 20-цветной сетки пульта (c01..c20): например ir1_c01, ir2_c19 или совместимость со старыми именами
  const slotMatch = /^c(\d{2})$/i.exec(key);
  if (slotMatch) {
    const code = `c${slotMatch[1]}`;
    const direct = list.find(b => new RegExp(`(^|[_\\-])${code}($|[_\\-])`, 'i').test(b.key));
    if (direct) return direct.key;
    // Обратная совместимость: если раньше записали ik_blue / ir1_red — подсветим соответствующую ячейку сетки!
    const fallbackToken = {c04:'white', c05:'red', c06:'green', c07:'blue', c10:'cyan', c13:'orange', c15:'purple', c17:'yellow'}[code];
    if (fallbackToken) return pickIrAlias(list, fallbackToken);
    return null;
  }
  return pickIrAlias(list, key);
}

function mapIr(groupId, key, ctx) {
  if (!groupId || typeof key !== 'string') return [];
  const picked = irBindingKey(ctx && ctx.bindings, groupId, key);
  if (!picked) return [];
  return [`/group/press?id=${groupId}&key=${encodeURIComponent(picked)}`];
}

// ------------------------------------------------------------------ mapEvent

/**
 * Событие пульта -> массив путей относительно платы.
 * event = {slug, key, value, group?, patch?, mode?, c?, label?}
 * ctx = {ac?, lustre?, bindings?, group?, groupOn?, wledMinBright?}
 * Неподдержанная команда -> [] (честно, без выдуманного пути).
 */
export function mapEvent(event, ctx = {}) {
  if (!event || typeof event !== 'object') return [];
  const context = ctx && typeof ctx === 'object' ? ctx : {};
  const key = event.key;
  const value = event.value;
  const rawSlug = event.slug;

  if (rawSlug === 'clap') {
    if (key === 'on') return ['/clap/on'];
    if (key === 'off') return ['/clap/off'];
    return [];
  }

  if (rawSlug === 'sync') {
    const id = typeof event.id === 'string' ? event.id : GROUP_BOARD_IDS[Number(event.group)];
    if (!id) return [];
    const qs = [`id=${encodeURIComponent(id)}`];
    if (event.on != null) qs.push(`on=${event.on ? 1 : 0}`);
    if (event.bri != null) qs.push(`bri=${clampInt(event.bri, 0, 255, 255)}`);
    if (event.hue != null) qs.push(`hue=${clampInt(event.hue, 0, 359, 0)}`);
    return [`/group/sync?${qs.join('&')}`];
  }

  let target = null;
  let groupN = 0;
  const readGroup = value => {
    const n = toNumber(value);
    if (n != null && Number.isInteger(n)) return n;
    return boardGroupNumber(value);
  };

  if (typeof rawSlug === 'string') {
    const s = rawSlug.trim();
    if (s === 'toshiba' || s === 'philips' || s === 'carrier' || s === 'lighting'
        || s === 'lustre' || s === 'wled' || s === 'miboxer' || s === 'ir') {
      target = s;
      if (s === 'miboxer' || s === 'ir') {
        groupN = readGroup(event.group ?? context.group);
      }
    } else if (/^[1-8]$/.test(s)) {
      groupN = Number(s);
    } else {
      groupN = boardGroupNumber(s);
    }
  } else if (typeof rawSlug === 'number' && Number.isInteger(rawSlug) && rawSlug >= 1 && rawSlug <= 8) {
    groupN = rawSlug;
  } else if (rawSlug == null || rawSlug === '') {
    const g = readGroup(event.group);
    if (g >= 1 && g <= 8) groupN = g;
  }

  if (!target && groupN) {
    if (groupN === 5) target = 'wled';
    else if (groupN === 6 || groupN === 7) target = 'ir';
    else if (groupN === 8) target = 'lustre';
    else target = 'miboxer';
  }
  if (target === 'miboxer' && groupN === 5) target = 'wled';

  switch (target) {
    case 'toshiba':
      return mapToshiba(key);
    case 'philips':
      return mapPhilips(key);
    case 'carrier':
      return mapCarrier(key, value, context, event);
    case 'lighting':
      return mapLighting(key, context, event);
    case 'lustre':
      return mapLustre(key, event, context);
    case 'wled':
      return mapWled(key, value, context);
    case 'miboxer': {
      if (groupN === 0) return mapMiboxerAll(key, value);
      const id = GROUP_BOARD_IDS[groupN] || null;
      if (!id || groupN === 5 || groupN === 6 || groupN === 7 || groupN === 8) return [];
      return mapMiboxer(id, groupN, key, value, context);
    }
    case 'ir': {
      const id = groupN === 6 ? 'IR1' : groupN === 7 ? 'IR2' : null;
      return mapIr(id, key, context);
    }
    default:
      return [];
  }
}

// ------------------------------------------------------------------ сеть

function trimBase(base) {
  return String(base == null ? '' : base).replace(/\/+$/, '');
}

function errorText(error) {
  if (error && typeof error.message === 'string' && error.message) return error.message;
  return String(error);
}

// AbortSignal.timeout, если есть; иначе свой AbortController с очисткой таймера.
function makeTimeout(timeoutMs) {
  const ms = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0 ? Number(timeoutMs) : 2500;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    try {
      return { signal: AbortSignal.timeout(ms), cleanup() {} };
    } catch {
      // падаем в ручной таймер ниже
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return {
    signal: controller.signal,
    cleanup() { clearTimeout(timer); },
  };
}

function isOkResponse(res) {
  if (!res) return false;
  if (typeof res.ok === 'boolean') return res.ok;
  return typeof res.status === 'number' && res.status >= 200 && res.status < 300;
}

async function readResponse(res, as) {
  if (as === 'json') {
    if (typeof res.json === 'function') return res.json();
    if (typeof res.text === 'function') return JSON.parse(await res.text());
    throw new Error('пустое тело ответа');
  }
  if (typeof res.text === 'function') return res.text();
  if (typeof res.json === 'function') return JSON.stringify(await res.json());
  return '';
}

async function request(base, path, { fetchImpl, timeoutMs, as }) {
  const url = `${trimBase(base)}${path}`;
  const { signal, cleanup } = makeTimeout(timeoutMs);
  try {
    const res = await fetchImpl(url, { method: 'GET', cache: 'no-store', signal });
    if (!isOkResponse(res)) {
      const status = res && res.status != null ? res.status : '?';
      throw new Error(`HTTP ${status}`);
    }
    return await readResponse(res, as);
  } finally {
    cleanup();
  }
}

function defaultGroups() {
  const out = {};
  for (const [n, id] of Object.entries(GROUP_BOARD_IDS)) {
    out[id] = {
      id,
      title: id,
      on: 0,
      bri: 255,
      hue: 0,
      zone: 0,
      zoneKnown: 0,
      pl: 0,
    };
    void n;
  }
  return out;
}

function normalizeGroups(rows) {
  const out = defaultGroups();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const id = typeof row.id === 'string' ? row.id : '';
    if (!Object.hasOwn(out, id)) continue;
    const def = out[id];
    out[id] = {
      id,
      title: typeof row.title === 'string' ? row.title : def.title,
      on: clampInt(row.on, 0, 1, def.on),
      bri: clampInt(row.bri, 0, 255, def.bri),
      hue: clampInt(row.hue, 0, 359, def.hue),
      zone: clampInt(row.zone, 0, 8, def.zone),
      zoneKnown: clampInt(row.zoneKnown, 0, 1, def.zoneKnown),
      pl: clampInt(row.pl, 0, 255, def.pl),
    };
  }
  return out;
}

// «люстра: не ответила» в /status/fast — плата сама сказала, что люстра offline.
export function lustreOfflineFromStatus(status) {
  return /люстра:\s*не ответила/i.test(String(status || ''));
}

function defaultLustre() {
  return {
    known: false,
    on: null,
    mode: 'unknown',
    r: 0, g: 0, b: 0, ww: 0, cw: 0,
    bri: null,
    temp: null,
  };
}

function defaultAc() {
  return { on: 0, t: 24, mode: 0, fan: 0, sleep: 0, follow: 0, min: 0 };
}

function normalizeLustre(j) {
  const known = Boolean(j && j.known);
  const out = defaultLustre();
  out.known = known;
  if (!j || typeof j !== 'object') return out;
  out.on = known ? Boolean(j.on) : (j.on == null ? null : Boolean(j.on));
  out.mode = typeof j.mode === 'string' ? j.mode : 'unknown';
  out.r = clampInt(j.r, 0, 255, 0);
  out.g = clampInt(j.g, 0, 255, 0);
  out.b = clampInt(j.b, 0, 255, 0);
  out.ww = clampInt(j.ww, 0, 255, 0);
  out.cw = clampInt(j.cw, 0, 255, 0);
  out.bri = j.bri == null ? null : clampInt(j.bri, 0, 100, 0);
  out.temp = j.temp == null ? null : clampInt(j.temp, 0, 100, 0);
  return out;
}

function normalizeAc(j) {
  const out = defaultAc();
  if (!j || typeof j !== 'object') return out;
  out.on = clampInt(j.on, 0, 1, 0);
  out.t = clampInt(j.t, AC_TEMP_MIN, AC_TEMP_MAX, 24);
  out.mode = clampInt(j.mode, 0, 4, 0);
  out.fan = clampInt(j.fan, 0, 3, 0);
  out.sleep = clampInt(j.sleep, 0, 1, 0);
  out.follow = clampInt(j.follow, AC_TEMP_MIN, AC_TEMP_MAX, 0);
  out.min = clampInt(j.min, 0, 60, 0);
  return out;
}

function parseIrKeys(text) {
  const out = [];
  const re = /^\d+\)\s+(\S+)/gm;
  let m;
  while ((m = re.exec(String(text == null ? '' : text)))) {
    if (!out.includes(m[1])) out.push(m[1]);
  }
  return out;
}

function normalizeWled(j) {
  if (!j || typeof j !== 'object') return null;
  return {
    on: Boolean(j.on),
    bri: clampInt(j.bri, 0, 255, 0),
    ps: clampInt(j.ps, 0, 255, 0),
  };
}

/**
 * Прочитать состояние платы и ленты. Никогда не бросает.
 * ok = удалось получить groups.json (главный признак связи с платой).
 */
export async function fetchBoardState(base = DEFAULT_BOARD, {
  fetchImpl = fetch,
  timeoutMs = 2500,
  wledBase = DEFAULT_WLED,
  tvBridgeBase = '',
  includeChandelier = true,
  includeIrKeys = true,
  lightOnly = false,
} = {}) {
  const board = trimBase(base);
  const wledRoot = trimBase(wledBase);
  const tvRoot = trimBase(tvBridgeBase);
  const opts = { fetchImpl, timeoutMs };
  const one = async (fn) => {
    try { const value = await fn(); return { status: 'fulfilled', value }; }
    catch (reason) { return { status: 'rejected', reason }; }
  };
  const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  const gRes = await one(() => request(board, '/groups.json', { ...opts, as: 'json' }));
  if (!lightOnly) await pause(25);
  const aRes = !lightOnly
    ? await one(() => request(board, '/ac.json', { ...opts, as: 'json' }))
    : { status: 'fulfilled', value: defaultAc() };
  if (!lightOnly) await pause(25);
  const bRes = !lightOnly
    ? await one(() => request(board, '/bind/list', { ...opts, as: 'json' }))
    : { status: 'fulfilled', value: [] };
  if (!lightOnly && includeIrKeys) await pause(25);
  const iRes = (!lightOnly && includeIrKeys)
    ? await one(() => request(board, '/ir/keys', { ...opts, as: 'text' }))
    : { status: 'fulfilled', value: '' };
  if (!lightOnly) await pause(25);
  const sRes = !lightOnly
    ? await one(() => request(board, '/status/fast', { ...opts, as: 'text' }))
    : { status: 'fulfilled', value: '' };
  const wRes = await one(() => request(wledRoot, '/json/state', { ...opts, as: 'json' }));
  const tvRes = tvRoot
    ? await one(() => request(tvRoot, '/status', { ...opts, as: 'json' }))
    : { status: 'fulfilled', value: null };
  // /chandelier.json на живой плате отвечает ~2.8 с (опрос люстры), поэтому читаем его последним:
  // раньше он задерживал /bind/list, и ИК-кнопки в пульте гасли на это время после входа.
  let cRes = { status: 'fulfilled', value: null };
  if (!lightOnly && includeChandelier) {
    await pause(25);
    cRes = await one(() => request(board, '/chandelier.json', { ...opts, as: 'json' }));
  }
  const errors = [];

  let ok = false;
  let groups = defaultGroups();
  if (gRes.status === 'fulfilled') {
    const value = gRes.value;
    const rows = Array.isArray(value) ? value : (value && Array.isArray(value.groups) ? value.groups : null);
    if (rows) {
      groups = normalizeGroups(rows);
      ok = true;
    } else {
      errors.push('groups.json: неожиданный ответ');
    }
  } else {
    errors.push(`groups.json: ${errorText(gRes.reason)}`);
  }

  let lustre = defaultLustre();
  if (includeChandelier) {
    if (cRes.status === 'fulfilled') {
      if (cRes.value && typeof cRes.value === 'object') lustre = normalizeLustre(cRes.value);
      else errors.push('chandelier.json: неожиданный ответ');
    } else {
      errors.push(`chandelier.json: ${errorText(cRes.reason)}`);
    }
  }

  let ac = defaultAc();
  if (aRes.status === 'fulfilled') {
    if (aRes.value && typeof aRes.value === 'object') ac = normalizeAc(aRes.value);
    else errors.push('ac.json: неожиданный ответ');
  } else {
    errors.push(`ac.json: ${errorText(aRes.reason)}`);
  }

  let binds = [];
  let bindsOk = false;
  if (bRes.status === 'fulfilled') {
    if (Array.isArray(bRes.value)) {
      binds = bRes.value
        .filter(r => r && typeof r.key === 'string' && typeof r.target === 'string')
        .map(r => ({ key: r.key, target: r.target }));
      bindsOk = true;
    } else {
      errors.push('bind/list: неожиданный ответ');
    }
  } else {
    errors.push(`bind/list: ${errorText(bRes.reason)}`);
  }

  let irKeys = [];
  let irKeysOk = false;
  if (!lightOnly && includeIrKeys) {
    if (iRes.status === 'fulfilled') {
      irKeys = parseIrKeys(iRes.value);
      irKeysOk = true;
    } else {
      errors.push(`ir/keys: ${errorText(iRes.reason)}`);
    }
  }

  let status = '';
  if (sRes.status === 'fulfilled') {
    status = typeof sRes.value === 'string' ? sRes.value : '';
  } else {
    errors.push(`status/fast: ${errorText(sRes.reason)}`);
  }

  let wled = null;
  if (wRes.status === 'fulfilled') {
    wled = normalizeWled(wRes.value);
    if (!wled) errors.push('wled: неожиданный ответ');
  } else {
    errors.push(`wled: ${errorText(wRes.reason)}`);
  }

  let tv = null;
  if (tvRoot && tvRes.status === 'fulfilled' && tvRes.value && typeof tvRes.value === 'object') {
    tv = {
      connected: Boolean(tvRes.value.connected),
      on: typeof tvRes.value.on === 'boolean' ? tvRes.value.on : Boolean(tvRes.value.connected),
      stateType: typeof tvRes.value.state_type === 'string' ? tvRes.value.state_type : '',
    };
  }

  return {
    ok,
    error: errors.join('; '),
    groups,
    ac,
    lustre,
    binds,
    irKeys,
    bindsOk,
    irKeysOk,
    status,
    wled,
    tv,
  };
}

/**
 * Привязки ИК для UI: обновляем только при успешном ответе /bind/list,
 * иначе оставляем ранее загруженные, чтобы кнопки подсветок не гасли при сбое сети.
 */
export function keepPrevBinds(prev, state) {
  const old = Array.isArray(prev) ? prev : [];
  if (!state || state.bindsOk === false) return old;
  return Array.isArray(state.binds) ? state.binds : old;
}

/**
 * Прочитать питание мониторов ASUS (ACI27EC) и BenQ (BNQ78CA) с рабочей станции (:8099/api/monitors).
 * Никогда не бросает; если станция выключена/недоступна — ok:false и оба монитора false.
 */
export async function fetchMonitorsState(base = DEFAULT_WORKSTATION, { fetchImpl = fetch, timeoutMs = 1200 } = {}) {
  const root = trimBase(base);
  if (!root) return { ok: false, asus: false, benq: false };
  try {
    const j = await request(root, '/api/monitors', { fetchImpl, timeoutMs, as: 'json' });
    if (!j || typeof j !== 'object') return { ok: false, asus: false, benq: false };
    return {
      ok: Boolean(j.ok ?? true),
      asus: Boolean(j.asus),
      benq: Boolean(j.benq),
    };
  } catch {
    return { ok: false, asus: false, benq: false };
  }
}

/**
 * Последовательная отправка GET-путей. Никогда не бросает.
 * paths = ['/group/on?id=M1', ...]
 */
export async function sendPaths(base, paths, { fetchImpl = fetch, timeoutMs = 4500 } = {}) {
  const list = Array.isArray(paths) ? paths : [];
  if (!list.length) return { ok: true, results: [] };
  const root = trimBase(base);
  const results = [];
  let prevWasIr2 = false;
  for (const raw of list) {
    const path = String(raw == null ? '' : raw);
    const isIr1 = /[?&]id=IR1(&|$)/i.test(path);
    if (prevWasIr2 && isIr1) {
      // Такая же пауза 300 мс после IR2 перед единой 3-пачечной посылкой IR1, как в roomIrOff/roomIrOn прошивки!
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    prevWasIr2 = /[?&]id=IR2(&|$)/i.test(path);
    const url = /^https?:\/\//i.test(path) ? path : `${root}${path.startsWith('/') ? path : `/${path}`}`;
    const { signal, cleanup } = makeTimeout(timeoutMs);
    try {
      const res = await fetchImpl(url, { method: 'GET', cache: 'no-store', signal });
      const ok = isOkResponse(res);
      let text = '';
      try {
        text = await readResponse(res, 'text');
      } catch (error) {
        if (ok) {
          results.push({ path, ok: false, text: errorText(error).slice(0, 160) });
          continue;
        }
      }
      results.push({ path, ok, text: String(text == null ? '' : text).slice(0, 160) });
    } catch (error) {
      results.push({ path, ok: false, text: errorText(error).slice(0, 160) });
    } finally {
      cleanup();
    }
  }
  return { ok: results.every(r => r.ok), results };
}
