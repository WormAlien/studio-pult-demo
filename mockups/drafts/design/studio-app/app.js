import {validateGeometry} from '../../carousel/world.js';
import {zonePose, devicePose} from './detail-poses.js';
import {STOPS, profileForViewport, parseFlight, flightUrl, buildRing, stopOfGroup} from '../../carousel/poses.js';
import {deviceOf} from '../../carousel/devices.js';
import {createCamera} from '../studio-camera.js?v=2112i';
import {GROUPS, TRANSPORT, PRESET_MAX, NAME_MAX_BYTES} from '../../carousel/presets.js';
import {hueToHex} from '../../carousel/cards.js';
import {createStudioControls} from '../../../studio-controls.js';
import {createLighting, loadPresets} from './lighting.js?v=2112f';
import {createLightSession, photoGroups} from './light-session.js?v=2112f';
import {mirrorWled} from './wled.js';
import {bindHold} from './hold.js?v=1812h';
import {createFurniture} from './arrangement.js?v=2112j';
import {screenImages, wallpaperEditor} from './wallpapers.js?v=2312a';
import {createAmbient} from './ambient.js';
import {DEFAULT_BOARD, DEFAULT_WLED, DEFAULT_TV_BRIDGE, DEFAULT_WORKSTATION, GROUP_BOARD_IDS, mapEvent, sendPaths, fetchBoardState, fetchMonitorsState, hexToRgb, rgbToHex, irBindingKey, keepPrevBinds, lustreOfflineFromStatus} from './live.js?v=2112h';

const doorStyles = document.createElement('link');
doorStyles.rel = 'stylesheet'; doorStyles.href = new URL('./door-controls.css', import.meta.url);
document.head.append(doorStyles);
const liveParams = new URLSearchParams(location.search);
// Живой режим: сайт открыт по LAN-адресу (basement :8197 или станция :8099).
// Локальные пробы на 127.0.0.1/localhost и публичное демо на GitHub Pages (*.github.io)
// всегда работают в безопасном режиме предпросмотра (без запросов к локальным IP), ?live=1 форсит, ?preview=1 глушит.
const isGithubPages = /(^|\.)github\.io$/i.test(location.hostname);
const liveOn = liveParams.get('preview') !== '1' &&
  (liveParams.get('live') === '1' || (!/^(127\.0\.0\.1|localhost)$/i.test(location.hostname) && !isGithubPages));
const boardBase = liveParams.get('board') || DEFAULT_BOARD;
const workstationBase = liveParams.get('workstation') || DEFAULT_WORKSTATION;
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => Object.assign(document.createElement(tag), {className:cls, textContent:text ?? ''});
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS(svg.namespaceURI, 'use');
  svg.setAttribute('aria-hidden', 'true'); use.setAttribute('href', '#'+id); svg.append(use);
  return svg;
}
function button(text, click, cls = '') {
  const b = el('button', cls, text); b.type = 'button';
  if (click) b.addEventListener('click', click);
  return b;
}
function powerButton(label, action, isOn) {
  let b;
  function sync() {
    if (isOn) b.setAttribute('aria-pressed', String(isOn()));
  }
  b = button('', () => { action(); sync(); }, 'power-key');
  b.dataset.key = 'power'; b.setAttribute('aria-label', label); b.append(icon('power'));
  sync(); return b;
}
function row(id, title, caption, glyph, open) {
  const b = button('', open, 'nav-row'); b.dataset.open = id;
  const body = el('span', 'row-text'); body.append(el('strong', '', title));
  if (caption) body.append(el('small', '', caption));
  b.append(icon(glyph), body, icon('chevron')); return b;
}
const names = {home:'Моя студия', arrangement:'Расстановка', lighting:'Освещение', devices:'Приборы', philips:'Philips', toshiba:'Toshiba', rpi:'Экран Raspberry Pi', carrier:'Кондиционер'};
const subtitles = {lighting:'Весь свет студии', devices:'Полные пульты', philips:'Пульт телевизора', toshiba:'Пульт телевизора', rpi:'Raspberry Pi · HDMI', carrier:'Carrier'};
const transportSlug = {[TRANSPORT.RADIO]:'miboxer', [TRANSPORT.WLED]:'wled', [TRANSPORT.LU]:'lustre', [TRANSPORT.IR]:'ir'};
const storageKey = 'studio-app.presets.v1';
const nightStatus = {normal:'Свет включён', off:'Свет выключен', night:'Ночник WLED'};
const captions = {philips:'Тап: сброс таймера · удержание: вкл. / выкл.', toshiba:'Удержание: вкл. / выкл.', carrier:'Тап: вкл. / выкл. · удержание: климат'};
const intro = {philips:'Команды ИК не подтверждают состояние телевизора.', toshiba:'Команды ИК не подтверждают состояние телевизора.', carrier:'Это заданная температура, не показание датчика.'};
const bakedUrl = new URL('./baked/', import.meta.url);
const irColors = [
  ['red','Красный','#ff0000'], ['green','Зелёный','#00ff00'],
  ['blue','Синий','#3563ff'], ['purple','Фиолетовый','#a855f7'],
  ['cyan','Голубой','#00e5ff'], ['orange','Оранжевый','#ff8800'],
  ['white','Белый','#ffffff'],
];
// Реальная 4x5 матрица (20 кнопок) с фотографий двух родных ИК-пультов студии (remote-colors.html, 13.09):
// IR1 = Пульт 1 (потолок / зона TV), IR2 = Пульт 2 (бас-ловушки у входа).
// 🪤 Владелец 19.12: на Пульте 1 правая колонка (c08, c12, c16, c20) — не цвета, а режимы
// (strobe/flash/…). Четвёртый элемент true = режим: не красит 3D и не шлёт hue.
const IR_REMOTE_GRIDS = {
  IR1: [
    ['c01','Тёмный красный','#7E0A0C'],['c02','Тёмно-зелёный','#0E4F29'],['c03','Синий','#1544D8'],['c04','Белый','#F4F4F0'],
    ['c05','Ярко-красный','#FC3602'],['c06','Зелёный','#017530'],['c07','Голубой','#0882E8'],['c08','Режим 1','',true],
    ['c09','Алый','#FF4D04'],['c10','Бирюзовый','#028F9D'],['c11','Тёмно-фиолетовый','#2D2150'],['c12','Режим 2','',true],
    ['c13','Оранжево-красный','#FF7401'],['c14','Сине-бирюзовый','#036989'],['c15','Фиолетово-синий','#3C2169'],['c16','Режим 3','',true],
    ['c17','Жёлтый','#FDFE08'],['c18','Тёмный бирюзовый','#075B58'],['c19','Пурпурный','#822077'],['c20','Режим 4','',true],
  ],
  IR2: [
    ['c01','Тёмный красный','#B21F20'],['c02','Зелёный','#0C753F'],['c03','Синий','#1646DE'],['c04','Белый','#E8E8E8'],
    ['c05','Красный','#E52B18'],['c06','Ярко-зелёный','#1CA23C'],['c07','Голубой','#0E88E8'],['c08','Розовый','#EA9ECC'],
    ['c09','Красно-оранжевый','#E64115'],['c10','Голубой','#15C4E9'],['c11','Тёмно-фиолетовый','#401549'],['c12','Розовый светлый','#EA9FCC'],
    ['c13','Оранжевый','#E98417'],['c14','Тёмный голубой','#057FA7'],['c15','Фиолетовый','#6D1967'],['c16','Светло-голубой','#59DCFC'],
    ['c17','Жёлтый','#F0E520'],['c18','Сине-зелёный','#0C4264'],['c19','Малиново-пурпурный','#C33B81'],['c20','Cyan светлый','#59D9FC'],
  ],
};
const encoder = new TextEncoder();

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(`${response.status} · ${response.url}`);
  return response.json();
}
function storedPresets() {
  try { return loadPresets(localStorage.getItem(storageKey)); } catch { return []; }
}


// В 3D-модели (state/panels.json и baked/group-N.png):
//   слой 1 = бас-ловушки у окна (M1),
//   слой 2 = левая стена зоны прослушивания (M3 «Левая в зоне»),
//   слой 3 = две потолочные панели над столом/прослушкой (M2 «Панели над прослушкой»),
//   слой 4 = правая стена зоны прослушивания (M4 «Правая»).
// Поэтому группа платы M2 соответствует 3D-слою 3, а M3 — 3D-слою 2.
// (Владелец 19.12 просил убрать НЕ этот маппинг, а красный центр `centreAccent` у ИК Зоны TV!)
const BOARD_TO_3D = {1: 1, 2: 3, 3: 2, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8};
const THREE_D_TO_BOARD = {1: 1, 2: 3, 3: 2, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8};
const to3dGroup = n => BOARD_TO_3D[n] ?? n;
const toBoardGroup = n => THREE_D_TO_BOARD[n] ?? n;

// Выбранная зона MiBoxer на экране «Освещение»: 0 - «Все», 1..4 - M1..M4.
let miboxerZone = 0;
// Список пресетов WLED из /presets.json: один запрос на сессию, при сбое - повтор при входе.
let wledPresets = null;
let wledPresetsState = 'idle'; // idle | loading | ok | fail

function hexToHue(hex) {
  const c = hexToRgb(hex);
  if (!c) return 0;
  const r = c.r / 255, g = c.g / 255, b = c.b / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.round(((h * 60) % 360 + 360) % 360);
}

async function loadWledPresets() {
  if (!liveOn) {
    wledPresets = [{id: 1, name: 'Студия · Синий'}, {id: 2, name: 'Тёплый вайб'}, {id: 3, name: 'Неон · Пурпур'}];
    wledPresetsState = 'ok';
    return;
  }
  if (wledPresetsState === 'loading') return;
  if (wledPresetsState === 'ok') return;
  wledPresetsState = 'loading';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(`${DEFAULT_WLED}/presets.json`, {cache: 'no-store', signal: ctrl.signal});
    if (!res.ok) throw Error(String(res.status));
    const data = await res.json();
    const entries = Array.isArray(data) ? data.map((v, i) => [i, v]) : Object.entries(data || {});
    const out = [];
    for (const [k, v] of entries) {
      const id = Number(k);
      if (!Number.isInteger(id) || id < 1 || id > 250) continue;
      const name = v && typeof v.n === 'string' ? v.n.trim() : '';
      if (!name) continue;
      out.push({id, name});
    }
    out.sort((a, b) => a.id - b.id);
    wledPresets = out;
    wledPresetsState = 'ok';
  } catch {
    wledPresets = null;
    wledPresetsState = 'fail';
  } finally {
    clearTimeout(timer);
  }
}

// Touch feedback only. Native click and bindHold remain the sole activation paths.
let touchedButton;
function clearTouch(event) {
  if (!touchedButton || (event.pointerId != null && event.pointerId !== touchedButton.id)) return;
  delete touchedButton.button.dataset.touchPressed;
  touchedButton = null;
}
document.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch' || !event.isPrimary) return;
  const button = event.target.closest('button:enabled:not(.quick-key)');
  if (!button) return;
  touchedButton = {button, id:event.pointerId};
  button.dataset.touchPressed = 'true';
}, {passive:true});
for (const type of ['pointerup','pointercancel','lostpointercapture'])
  document.addEventListener(type, clearTouch, {capture:true, passive:true});
window.addEventListener('blur', clearTouch);
document.addEventListener('contextmenu', event => {
  if (event.target.closest('button') && (event.pointerType === 'touch' || (!event.pointerType && navigator.maxTouchPoints)))
    event.preventDefault();
});

const stateBaseUrl = new URL('../../../../state/', import.meta.url);
function stateAssetUrl(path) {
  let clean = String(path || '');
  if (clean.startsWith('/')) clean = clean.slice(1);
  if (clean.startsWith('state/')) clean = clean.slice(6);
  return new URL(clean, stateBaseUrl);
}
async function start() {
  const profile = profileForViewport(innerWidth, innerHeight);
  const [geometry, shots, baked] = await Promise.all([
    json(stateAssetUrl('panels.json')), json(stateAssetUrl(flightUrl(profile))), json(new URL('index.json', bakedUrl)),
  ]);
  const world = validateGeometry(geometry);
  // Door-zone membership must match the light atlases, not the legacy editor snapshot.
  world.traps = world.traps.map(trap => ({...trap,g:baked.trap_groups[trap.c]}));
  const ring = buildRing(parseFlight(shots), world.room);
  if (!ring.ok) throw Error('не удалось загрузить ракурсы');
  world.lustre.on = false;
  world.monitors = {asus: true, benq: true, rpi: true};
  const lastStateKey = 'studio-app.last-light.v1';
  const workingStateKey = 'studio-app.working-light.v1';
  let initialGroups = photoGroups(baked.groups);
  if (liveOn) {
    try {
      const cached = JSON.parse(localStorage.getItem(lastStateKey) || 'null');
      if (cached && Array.isArray(cached.groups) && cached.groups.length === 7) {
        const byN = new Map(cached.groups.map(g => [Number(g.n), g]));
        initialGroups = initialGroups.map(g => {
          const c = byN.get(g.n);
          return c ? {...g, on: c.on ? 1 : 0, br: Number(c.br ?? g.br), c: /^#[0-9a-f]{6}$/i.test(c.c || '') ? c.c : g.c} : g;
        });
        if (cached.lustre && typeof cached.lustre === 'object') {
          Object.assign(world.lustre, cached.lustre);
          if (world.lustre.mode === 'rgb') {
            if (!world.lustre.rgbC && world.lustre.c && !/^#f[0-9a-f]{5}$/i.test(world.lustre.c)) world.lustre.rgbC = world.lustre.c;
            if (!world.lustre.rgbBr && Number(world.lustre.br) > 0) world.lustre.rgbBr = world.lustre.br;
          }
        }
      }
    } catch {}
  }
  const light = createLighting(world, initialGroups);
  if (liveOn) {
    try {
      const savedWorking = JSON.parse(localStorage.getItem(workingStateKey) || 'null');
      if (savedWorking) light.loadStored(savedWorking);
    } catch {}
  }
  function saveLastLight() {
    if (!liveOn) return;
    try {
      localStorage.setItem(lastStateKey, JSON.stringify({
        groups: light.groups.map(({n, on, c, br}) => ({n, on: on ? 1 : 0, c, br: Math.round(br ?? 0)})),
        lustre: {
          on: world.lustre.on !== false,
          br: world.lustre.br ?? 100,
          mode: world.lustre.mode || 'white',
          temp: world.lustre.temp ?? 100,
          c: world.lustre.c || '#fff6e6',
          rgbC: world.lustre.rgbC || (world.lustre.mode === 'rgb' && world.lustre.c ? world.lustre.c : undefined),
          rgbBr: world.lustre.rgbBr ?? (world.lustre.mode === 'rgb' ? world.lustre.br : undefined),
        },
      }));
      const st = light.stored();
      if (st) localStorage.setItem(workingStateKey, JSON.stringify(st));
    } catch {}
  }
  const ledger = [];
  const session = createLightSession(world, light.groups, undefined, light.mode);
  // Выбранный владельцем вариант отображения потолочного света снаружи: мягкий прозрачный «Свет» (mode 2).
  session.ceilingMode = 2;
  session.furniture = createFurniture(world.room, () => session.update());
  session.monitors = world.monitors;
  const tvs = new Map(['toshiba','philips'].map(slug => {
    const tv = world.devices.find(d => deviceOf(d)?.remote === slug);
    tv.on = true;
    return [slug,tv];
  }));
  const carrier = world.devices.find(d => deviceOf(d)?.remote === 'carrier');
  Object.assign(carrier, {temperature:24, powered:true, led:true});
  session.screenImages = screenImages();
  const camera = await createCamera(session, ring, undefined, bakedUrl, {transparent:true,directionalCutaway:true});
  let screen = 'home', zone = null, presets = storedPresets(), controls;
  const trail = [];
  // Кнопка «Расстановка» убрана с 3D-сцены и перенесена в раздел «Приборы» (18.12).
  const stage = camera.stage({browse:false, yaw:0, scale:.84, zoom:true,inspectDetails:true,
    overviewInset:() => 0,
    canPlaceOperator:() => screen==='home',
    canPan:() => screen==='arrangement',
    onPlaceOperator:() => { $('back-button').hidden=false; },
  });
  stage.querySelector('canvas').setAttribute('aria-label','Модель студии. На главной тап по полу ставит камеру на уровне глаз. Вращение одним пальцем или стрелками, приближение и отдаление двумя пальцами или клавишами плюс и минус.');
  $('scene-view').replaceChildren(stage);
  /* Интерфейс - второй пульт той же сцены: цвета зон, выбранная зона и яркость
     ведут фон, поверхности и подсветку. Снимок читает только текущее состояние
     предпросмотра, без обращений к устройствам. */
  const atmo = {mode: light.mode(), level: 1, glow: 1, colors: [], selected: null, accentRgb: [183, 194, 255]};
  const clamp01 = value => Math.min(1, Math.max(0, Number(value) || 0));
  const parseRgb = value => {
    const match = /^#?([0-9a-f]{6})$/i.exec(String(value || ''));
    if (!match) return null;
    const n = parseInt(match[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const rgbHex = color => '#' + color.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
  const mixRgb = (a, b, amount) => a.map((v, i) => v + (b[i] - v) * amount);
  function presetLight(snapshot) {
    if (snapshot && snapshot.night === true) return ['#f4cc8a', '#b9824c'];
    const groups = Array.isArray(snapshot?.groups) ? snapshot.groups : [];
    const active = groups.filter(g => g && g.on && Number(g.br) > 0 && parseRgb(g.c))
      .sort((a, b) => Number(b.br) - Number(a.br)).slice(0, 4).map(g => g.c);
    const lustre = snapshot?.lustre;
    if (lustre && lustre.on !== false && parseRgb(lustre.c || '#ffebc6')) active.push(lustre.c || '#ffebc6');
    if (!active.length) return null;
    return active.slice(0, 4);
  }
  function presetGradient(snapshot) {
    const colors = presetLight(snapshot);
    if (!colors) return 'linear-gradient(180deg, #34384a, #222633)';
    if (colors.length === 1) return colors[0];
    return `linear-gradient(180deg, ${colors.join(', ')})`;
  }
  function applyAtmosphere() {
    const app = $('app'), mode = app.dataset.light || light.mode() || 'normal';
    const lampGroups = session.groups || [];
    const sourceGroups = light.groups || [];
    const liveGroups = lampGroups.map((lamp, i) => {
      const src = sourceGroups[i] || lamp;
      return {n: src.n, on: Boolean(src.on), c: src.c || lamp.c, br: Number(lamp.br ?? src.br ?? 0)};
    });
    const luSrc = world.lustre || {};
    const luLamp = session.world?.lustre || luSrc;
    const luOn = luSrc.on !== false;
    const lu = {c: luSrc.c || luLamp.c || '#ffebc6', on: luOn, br: luOn ? Number(luLamp.br ?? luSrc.br ?? 100) : 0, mode: luSrc.mode || luLamp.mode};
    const active = [];
    for (const g of liveGroups) {
      if (!g.on || g.br <= 0.5) continue;
      const color = parseRgb(g.c) || [160, 170, 200];
      const lum = (0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2]) / 255;
      active.push({n: g.n, rgb: color, br: g.br, energy: clamp01(g.br / 255) * (0.35 + 0.65 * Math.max(lum, 0.25))});
    }
    if (lu.on && lu.br > 0.5) {
      const color = parseRgb(lu.c) || [255, 235, 198];
      const energy = clamp01(lu.br / 100) * (lu.mode === 'rgb' ? 0.45 : 0.7);
      active.push({n: 8, rgb: color, br: lu.br, energy});
    }
    let selected = null;
    if (screen === 'zone' && zone) {
      if (Number(zone.n) === 8) {
        const color = parseRgb(lu.c) || [255, 235, 198];
        selected = {rgb: color, energy: lu.on ? Math.max(0.25, clamp01(lu.br / 100) * 0.85) : 0.14};
      } else {
        const g = liveGroups.find(x => Number(x.n) === Number(zone.n));
        const color = parseRgb(g?.c);
        if (color) selected = {rgb: color, energy: g.on ? Math.max(0.3, clamp01(g.br / 255)) : 0.14};
      }
    }
    // Кнопки и навигация держат прежний синий (#abc9ff); свет зон живёт в фоне,
    // ореолах, карточках зон и полосках пресетов, а не перекрашивает акценты в лиловый.
    let wash, accent, ink, stageBg, surface, instrument, line, level, glow;
    if (mode === 'off') {
      wash = [145, 151, 170]; accent = [162, 169, 186]; ink = [14, 18, 28];
      stageBg = [6, 7, 9]; surface = [13, 14, 19]; instrument = [22, 24, 31]; line = [39, 42, 54];
      level = 0.12; glow = 0.12;
    } else if (mode === 'night') {
      // Ночник светит янтарём, но клавиши и навигация остаются прежним синим:
      // кнопка, меняющая цвет от режима, читается как ошибка. Янтарь живёт в фоне.
      wash = [244, 204, 138]; accent = [171, 201, 255]; ink = [17, 39, 70];
      stageBg = [9, 7, 5]; surface = [20, 16, 11]; instrument = [32, 25, 17]; line = [58, 45, 30];
      level = 0.38; glow = 0.42;
    } else {
      let energy = 0, sum = [0, 0, 0];
      for (const item of active) {
        energy += item.energy;
        for (let i = 0; i < 3; i++) sum[i] += item.rgb[i] * item.energy;
      }
      let head = energy > 0 ? sum.map(v => v / energy) : [150, 157, 180];
      if (selected) head = selected.rgb;
      const lit = energy > 0 || Boolean(selected);
      wash = head; accent = [171, 201, 255]; ink = [17, 39, 70];
      stageBg = [7, 8, 12];
      surface = mixRgb([11, 12, 17], head, lit ? 0.035 : 0.02);
      instrument = mixRgb([20, 22, 30], head, lit ? 0.07 : 0.03);
      line = mixRgb(instrument, [150, 170, 208], 0.2);
      const peak = active.length ? Math.max(...active.map(item => clamp01(item.br / 255))) : 0;
      level = selected ? Math.max(peak, selected.energy) : peak;
      if (peak <= 0.01 && !selected) level = 0.1;
      glow = 0.14 + 0.86 * clamp01(level);
    }
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--stage-bg', rgbHex(stageBg));
    rootStyle.setProperty('--surface', rgbHex(surface));
    rootStyle.setProperty('--instrument', rgbHex(instrument));
    rootStyle.setProperty('--line', rgbHex(line));
    rootStyle.setProperty('--accent', rgbHex(accent));
    rootStyle.setProperty('--accent-rgb', accent.map(Math.round).join(','));
    rootStyle.setProperty('--wash-rgb', wash.map(Math.round).join(','));
    rootStyle.setProperty('--power-ink', rgbHex(ink));
    rootStyle.setProperty('--glow', glow.toFixed(3));
    atmo.mode = mode; atmo.level = level; atmo.glow = glow; atmo.accentRgb = wash;
    atmo.colors = mode === 'night'
      ? [{rgb: [244, 204, 138], energy: 0.85}, {rgb: [201, 139, 74], energy: 0.45}]
      : mode === 'off'
        ? [{rgb: [145, 151, 170], energy: 0.4}, {rgb: [90, 94, 110], energy: 0.3}]
        : active.length
          ? active.slice().sort((a, b) => b.energy - a.energy).slice(0, 4).map(item => ({rgb: item.rgb, energy: item.energy}))
          : [{rgb: wash, energy: 0.5}];
    atmo.selected = mode === 'normal' ? selected : null;
    for (const rowEl of document.querySelectorAll('.zones .nav-row[data-zone]')) {
      const n = Number(rowEl.dataset.zone);
      let color, power;
      if (n === 8) {
        color = parseRgb(lu.c) || [255, 235, 198];
        power = lu.on ? clamp01(lu.br / 100) : 0;
      } else {
        const g = liveGroups.find(x => Number(x.n) === n);
        color = parseRgb(g?.c) || [130, 136, 155];
        power = g?.on ? clamp01(g.br / 255) : 0;
      }
      rowEl.style.setProperty('--zone-light-rgb', color.join(','));
      rowEl.style.setProperty('--zone-power', String(power.toFixed(2)));
      rowEl.classList.toggle('active-zone', screen === 'zone' && Boolean(zone) && Number(zone.n) === n);
    }
    ambient?.refresh?.();
  }
  const ambient = createAmbient($('scene'), {source: () => atmo});
  const stopAtmosphere = session.on(applyAtmosphere);
  if (liveOn) mirrorWled(session);

  const live = { online:false, error:'', groups:null, ac:{on:0,t:24,mode:3,fan:0,sleep:0,follow:0,min:0},
    binds:[], irKeys:[], bindsKnown:false, status:'', wled:null, tv:null, clapOn:true, wledSavedBri:190, lustreKnown:false, lustreOffline:false, lastSend:null, sending:false };
  let liveTimer = null, liveBusy = false, liveQueue = [];
  const wledBriKey = 'studio-app.wled.bri';
  try {
    const saved = Number(localStorage.getItem(wledBriKey));
    if (Number.isFinite(saved) && saved > 40 && saved <= 255) live.wledSavedBri = Math.round(saved);
  } catch {}
  function rememberWledBri(bri) {
    const v = Math.round(Number(bri));
    if (!Number.isFinite(v) || v <= 40 || v > 255) return;
    live.wledSavedBri = v;
    try { localStorage.setItem(wledBriKey, String(v)); } catch {}
  }
  const commands = event => {
    ledger.push(event); if (ledger.length > 100) ledger.shift();
    if (liveOn) pushLive(event);
  };
  let toshibaPowerHoldUntil = 0;
  function press(slug, key, label, extra) {
    if (slug === 'carrier') {
      if (key === 'power') {
        carrier.powered = !carrier.powered;
        live.ac.on = carrier.powered ? 1 : 0;
        session.update();
      } else if (key === 'on' || key === 'off') {
        carrier.powered = key === 'on';
        live.ac.on = carrier.powered ? 1 : 0;
        session.update();
      } else if (key === 'led') {
        carrier.led = !carrier.led;
        session.update();
      } else if (key === 'sleep') {
        live.ac.sleep = live.ac.sleep ? 0 : 1;
      } else if (key === 'follow_me') {
        live.ac.follow = live.ac.follow ? 0 : carrier.temperature;
      }
    }
    const tv = tvs.get(slug);
    if (tv && (key === 'power' || key === 'power-off')) {
      tv.on = key === 'power' && !tv.on;
      if (slug === 'toshiba') {
        // VIDAA при засыпании отдаёт fake_sleep_0 в MQTT с задержкой 4..10 с:
        // удерживаем локальный статус ТВ 14 с и делаем повторную сверку с мостом :8100.
        toshibaPowerHoldUntil = Date.now() + 14000;
        if (liveOn) {
          setTimeout(() => { if (!document.hidden && !liveBusy && !liveQueue.length) refreshLiveState(false, true); }, 5000);
          setTimeout(() => { if (!document.hidden && !liveBusy && !liveQueue.length) refreshLiveState(false, true); }, 11000);
        }
      }
      session.update();
    }
    commands({slug, key, label, ...(extra || {})});
    refreshDevices();
  }
  function refreshDevices() {
    for (const [id,tv] of tvs) {
      const quick=$('quick').querySelector(`[data-quick="${id}"]`);
      if (quick) {
        quick.setAttribute('aria-pressed',String(tv.on));
        quick.dataset.mode=tv.on?'normal':'off';
      }
      if (screen===id) $('detail').querySelector('.sc-power')?.setAttribute('aria-pressed',String(tv.on));
    }
    const carrierKey = $('quick').querySelector('[data-quick=carrier]');
    if (carrierKey) {
      carrierKey.setAttribute('aria-pressed',String(carrier.powered));
      carrierKey.dataset.mode = carrier.powered ? 'normal' : 'off';
      carrierKey.setAttribute('aria-label', carrier.powered
        ? 'Carrier. Тап: выключить · удержание: климат'
        : 'Carrier. Тап: включить · удержание: климат');
      const act = carrierKey.querySelector('.quick-action');
      if (act) act.textContent = carrier.powered ? 'Тап · выкл' : 'Тап · вкл';
    }
    if (screen==='carrier') carrierSync?.();
  }
  function showLight(mode, lustreWasOnBeforeOff = world.lustre.on === true) {
    // Реальное состояние ИК-подсветок ДО команды: с платы (live.groups), а не из
    // снимка, который уже мог быть обнулён light.night()/light.off(). Нужно, чтобы
    // при выключении слать ИК-off только горящим зонам (у IR2 одна toggle-кнопка!),
    // а при включении — только тем, что реально погашены.
    const ir1WasOn = live.groups && live.groups.IR1 ? Boolean(live.groups.IR1.on) : undefined;
    const ir2WasOn = live.groups && live.groups.IR2 ? Boolean(live.groups.IR2.on) : undefined;
    const luWasOn = live.lustreKnown
      ? lustreWasOnBeforeOff
      : (live.groups && live.groups.LU ? Boolean(live.groups.LU.on) : false);
    if (mode === 'normal') {
      const wl = light.groups.find(g => g.n === 5);
      if (wl && live.wledSavedBri > 10) wl.br = live.wledSavedBri;
      // Чтобы опрос платы не перетёр только что восстановленный снимок в 3D,
      // сразу обновляем локальный кэш live.groups под восстановленное состояние.
      if (live.groups) {
        for (const g of light.groups) {
          const bId = GROUP_BOARD_IDS[toBoardGroup(g.n)];
          if (bId && live.groups[bId]) {
            live.groups[bId].on = g.on ? 1 : 0;
            if (g.n === 5) live.groups[bId].bri = Math.round(g.br ?? 190);
          }
        }
      }
    } else if (mode === 'night' || mode === 'off') {
      if (live.groups) {
        for (const g of light.groups) {
          const bId = GROUP_BOARD_IDS[toBoardGroup(g.n)];
          if (bId && live.groups[bId]) {
            live.groups[bId].on = (mode === 'night' && g.n === 5) ? 1 : 0;
          }
        }
      }
    }
    const snapshot = light.capture();
    commands({
      slug: 'lighting',
      key: mode,
      lustreWasOn: luWasOn,
      ir1WasOn,
      ir2WasOn,
      snapshotGroups: snapshot.groups,
      ir: snapshot.groups.filter(g => g.n === 6 || g.n === 7).map(g => ({n: g.n, key: g.on ? 'on' : 'off'})),
    });
    session.update(); refreshMaster();
  }
  function quick(id, title, hint, glyph, tap, hold) {
    const b = button('', null, 'quick-key'); b.dataset.quick = id;
    b.setAttribute('aria-label',`${title}. ${hint}`);
    const circle = el('span','quick-icon'); circle.append(icon(glyph));
    const ring = icon('power'); ring.replaceChildren(); ring.setAttribute('class','hold-ring'); ring.setAttribute('viewBox','0 0 48 48');
    const arc = document.createElementNS(ring.namespaceURI,'circle');
    for (const [k,v] of Object.entries({cx:24,cy:24,r:22,pathLength:100})) arc.setAttribute(k,v);
    ring.append(arc); circle.append(ring);
    b.append(circle, el('strong','quick-title',title)); bindHold(b,{tap,hold}); $('quick').append(b); return b;
  }
  // Порядок на главной (18.12): Свет, Люстра, Toshiba, Philips, Carrier.
  // Свет: короткий тап -> ночник (если свет горит) или вернуть свет (если выкл/ночник);
  // удержание -> полное выключение всего света.
  const lightKey = quick('light','Свет','Тап: ночник / вкл. · удержание: выкл. всё','bulb',
    () => {
      if (light.mode() === 'normal') {
        const lWas = world.lustre.on === true;
        light.night();
        showLight('night', lWas);
      } else {
        showLight(light.on());
      }
    },
    () => {
      const lWas = world.lustre.on === true;
      light.off();
      showLight('off', lWas);
    });
  /* Люстра висит над комнатой, а не в остановке кольца: у неё своя быстрая клавиша.
     Тап переключает её как выключатель - включённая гаснет, погасшая зажигается цветом
     (как она висит по умолчанию); удержание даёт яркий рабочий белый. */
  const isWhiteHex = hex => { const c = hexToRgb(hex); return !!c && c.r === c.g && c.g === c.b; };
  function rememberLustreRgb(c, br) {
    if (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) && !isWhiteHex(c)) world.lustre.rgbC = c;
    const b = Math.round(Number(br));
    if (Number.isFinite(b) && b >= 1 && b <= 100) world.lustre.rgbBr = b;
  }
  function lustre(patch, key) {
    const wasOff = world.lustre.on === false;
    Object.assign(world.lustre, {on:true}, patch);
    if (world.lustre.mode === 'rgb' && world.lustre.on !== false) rememberLustreRgb(world.lustre.c, world.lustre.br);
    if (live.groups && live.groups.LU) live.groups.LU.on = world.lustre.on ? 1 : 0;
    light.changed(); session.update(); refreshMaster();
    commands({slug:'lustre', key, value:world.lustre.br, mode:world.lustre.mode, temp:world.lustre.temp, c:world.lustre.c, wasOff});
  }
  const lustreOn = () => world.lustre.on !== false;
  const lustreKey = quick('lustre','Люстра','Тап: цветной свет / выкл. · удержание: яркий белый','lustre',
    () => {
      if (lustreOn()) {
        lustre({on:false}, 'off');
        return;
      }
      // Короткий тап при выключенной люстре ВСЕГДА включает цветной режим (RGB) в последнем выбранном цвете/яркости
      // (даже если до выключения зажатием включали белый свет!). Удержание всегда включает яркий белый.
      const col = (world.lustre.rgbC && !isWhiteHex(world.lustre.rgbC))
        ? world.lustre.rgbC
        : ((world.lustre.mode === 'rgb' && world.lustre.c && !isWhiteHex(world.lustre.c)) ? world.lustre.c : hueToHex(210));
      const savedRgbBri = Math.max(15, Math.min(100, Number(world.lustre.rgbBr ?? (world.lustre.mode === 'rgb' ? world.lustre.br : 70)) || 70));
      lustre({mode:'rgb', c:col, br:savedRgbBri}, 'color');
    },
    () => lustre({mode:'white', c:'#ffffff', temp:100, br:100}, 'bright'));
  quick('toshiba','Toshiba',captions.toshiba,'tv',null,() => press('toshiba','power','Toshiba · вкл. / выкл.'));
  quick('philips','Philips',captions.philips,'play',() => press('philips','voldown','Philips · сброс таймера'),
    () => press('philips','power','Philips · вкл. / выкл.'));
  quick('carrier','Carrier',captions.carrier,'fan',
    () => press('carrier', 'power', 'Carrier · вкл. / выкл.', {value: !carrier.powered}),
    () => navigate('carrier'));
  for (const [id,label] of [['light','Тап · ночник'],['lustre','Тап · цвет'],['toshiba','Удержать · питание'],['philips','Тап · таймер'],['carrier','Тап · вкл']]) {
    $('quick').querySelector(`[data-quick="${id}"]`).append(el('small','quick-action',label));
  }
  const lightAction = $('quick').querySelector('[data-quick="light"] .quick-action');
  const lustreAction = $('quick').querySelector('[data-quick="lustre"] .quick-action');

  const rpiScreen = { on: true, known: false, busy: false, error: '' };
  let rpiRowSync = null;
  async function syncRpiScreen(power = null) {
    if (!liveOn) {
      if (power === 0 || power === 1) rpiScreen.on = Boolean(power);
      else if (power === 'toggle') rpiScreen.on = !rpiScreen.on;
      rpiScreen.known = true; rpiScreen.error = '';
      world.monitors.rpi = rpiScreen.on;
      session.update();
      rpiRowSync?.();
      return rpiScreen;
    }
    if (power !== null) {
      if (power === 0 || power === 1) rpiScreen.on = Boolean(power);
      else if (power === 'toggle') rpiScreen.on = !rpiScreen.on;
      world.monitors.rpi = rpiScreen.on;
      session.update();
    }
    rpiScreen.busy = true;
    rpiRowSync?.();
    const qs = power == null ? '' : `?power=${encodeURIComponent(String(power))}`;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5500);
      try {
        const res = await fetch(`/api/rpi-monitor${qs}`, { cache: 'no-store', signal: ctrl.signal });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && data.ok) {
          rpiScreen.on = Boolean(data.on);
          rpiScreen.known = true;
          rpiScreen.error = '';
          world.monitors.rpi = rpiScreen.on;
          session.update();
        } else {
          rpiScreen.error = (data && data.error) ? String(data.error) : `HTTP ${res.status}`;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      rpiScreen.error = String(err && err.name === 'AbortError' ? 'таймаут ответа Pi' : err);
    } finally {
      rpiScreen.busy = false;
      rpiRowSync?.();
    }
    return rpiScreen;
  }

  // Канонический умный тумблер «Экран Raspberry Pi» на Главной над «Освещением» (без скролла).
  const rpiRow = el('label','nav-row toggle-row rpi-toggle-row');
  rpiRow.dataset.device = 'rpi';
  const rpiText = el('span','row-text');
  const rpiHint = el('small','','Проверяю состояние…');
  rpiText.append(el('strong','','Экран Raspberry Pi'), rpiHint);
  const rpiSwitch = el('input','switch-input');
  rpiSwitch.type = 'checkbox';
  rpiSwitch.id = 'rpi-monitor-toggle';
  rpiSwitch.checked = Boolean(rpiScreen.on);
  rpiSwitch.setAttribute('aria-label','Экран Raspberry Pi');
  const rpiTrack = el('span','switch-track');
  rpiTrack.setAttribute('aria-hidden','true');
  rpiSwitch.addEventListener('change', () => {
    if (rpiScreen.busy) {
      rpiSwitch.checked = Boolean(rpiScreen.on);
      return;
    }
    syncRpiScreen(rpiSwitch.checked ? 1 : 0);
  });
  rpiRow.append(icon('tv'), rpiText, rpiSwitch, rpiTrack);
  rpiRowSync = () => {
    rpiSwitch.checked = Boolean(rpiScreen.on);
    rpiSwitch.disabled = rpiScreen.busy;
    rpiRow.classList.toggle('is-busy', rpiScreen.busy);
    if (rpiScreen.busy) rpiHint.textContent = 'Переключаю HDMI…';
    else if (rpiScreen.error) rpiHint.textContent = `Нет связи · ${rpiScreen.error}`;
    else if (rpiScreen.known) rpiHint.textContent = rpiScreen.on ? 'Включён · камеры' : 'Погашен · камеры';
    else rpiHint.textContent = 'Проверяю состояние…';
  };
  rpiRowSync();
  if (!liveOn) syncRpiScreen(null);

  const lightRow = row('lighting','Освещение','Яркость, пресеты и зоны','bulb',() => navigate('lighting'));
  const devicesRow = row('devices','Приборы','Полные пульты и климат','remote',() => navigate('devices'));
  // Тумблер хлопков снизу под «Приборами» (с иконкой, в одном стиле со строками).
  const clapRow = el('label','nav-row toggle-row');
  const clapText = el('span','row-text');
  const clapHint = el('small','','2 хлопка - ночник · 3 - выкл.');
  clapText.append(el('strong','','Хлопки'), clapHint);
  const clapSwitch = el('input','switch-input');
  clapSwitch.type = 'checkbox'; clapSwitch.id = 'clap-toggle'; clapSwitch.checked = live.clapOn;
  clapSwitch.setAttribute('aria-label','Реагировать на хлопки');
  const clapTrack = el('span','switch-track'); clapTrack.setAttribute('aria-hidden','true');
  clapSwitch.addEventListener('change', () => {
    live.clapOn = clapSwitch.checked;
    commands({slug:'clap', key: live.clapOn ? 'on' : 'off'});
  });
  clapRow.append(icon('mic'), clapText, clapSwitch, clapTrack);
  $('sections').append(rpiRow, lightRow, devicesRow, clapRow);

  function lightStatus() {
    const mode = light.mode();
    if (mode !== 'normal' || light.master().value !== 0) return nightStatus[mode];
    return 'Свет приглушён до нуля';
  }
  function refreshMaster() {
    const mode = light.mode();
    $('app').dataset.light = mode;
    if (screen==='home') $('subtitle').textContent=lightStatus();
    lightKey.dataset.mode = mode;
    lightKey.querySelector('use').setAttribute('href',mode==='night'?'#moon':'#bulb');
    lightKey.setAttribute('aria-pressed',String(mode!=='off'));
    if (lightAction) lightAction.textContent = mode === 'normal' ? 'Тап · ночник' : 'Тап · вкл';
    const luOn = world.lustre.on !== false;
    lustreKey.dataset.mode = luOn ? 'normal' : 'off';
    lustreKey.setAttribute('aria-pressed',String(luOn));
    lustreKey.setAttribute('aria-label', luOn
      ? 'Люстра. Тап: выключить · удержание: яркий белый'
      : 'Люстра. Тап: цветной свет · удержание: яркий белый');
    lustreAction.textContent = luOn ? 'Тап · выкл' : 'Тап · цвет';
    // Красная точка на кнопке люстры, когда плата сообщила «люстра: не ответила».
    lustreKey.classList.toggle('device-offline', Boolean(live.lustreOffline));
    if (live.lustreOffline) lustreKey.setAttribute('data-offline', 'true');
    else lustreKey.removeAttribute('data-offline');
    applyAtmosphere();
    const input=$('master-level');
    if (input) {
      const {value,enabled}=light.master(); input.disabled=!enabled; input.value=value;
      input.style.setProperty('--value',`${value}%`);
      const out=$('master-value'); if (out) out.textContent=enabled?`${value}%`:'—';
      const note=$('master-note');
      if (note) note.textContent=mode==='night'?'Ночник использует тусклую WLED. Выключите и снова включите свет, чтобы вернуть рабочую яркость.':'';
    }
    const state=$('light-state'); if (state) state.textContent=lightStatus();
    $('detail').querySelector('.master .power-key')?.setAttribute('aria-pressed',String(mode!=='off'));
    $('detail').querySelector('.master .master-night')?.setAttribute('aria-pressed',String(mode==='night'));
    saveLastLight();
    lightingSync?.();
  }
  let lightingSync = null;
  const STUDIO_HUE_NAMES = [
    [14, 'Алый'], [32, 'Янтарный'], [56, 'Золотой'], [88, 'Лайм'],
    [145, 'Изумруд'], [188, 'Бирюза'], [216, 'Лазурь'], [246, 'Кобальт'],
    [282, 'Индиго'], [316, 'Пурпур'], [345, 'Малиновый'], [360, 'Алый'],
  ];
  const hueTitle = h => {
    const deg = ((Math.round(Number(h) || 0) % 360) + 360) % 360;
    return STUDIO_HUE_NAMES.find(([lim]) => deg <= lim)?.[1] || 'Алый';
  };
  function colorPreviewWindow(quickHues, onPickHue) {
    const box = el('div', 'color-window');
    const lens = el('div', 'color-lens');
    const badge = el('div', 'color-lens-meta');
    const textWrap = el('div', 'color-lens-text');
    const nameEl = el('strong', '', 'Белый');
    const codeEl = el('small', '', '#FFFFFF');
    textWrap.append(nameEl, codeEl);
    badge.append(textWrap);
    const chips = el('div', 'color-quick');
    const chipBtns = [];
    for (const [h, lbl] of quickHues) {
      const sw = button('', () => onPickHue(h), 'color-qchip');
      sw.dataset.pick = String(h);
      sw.style.setProperty('--qc', h === 'white' ? '#f5f7ff' : hueToHex(h));
      sw.title = lbl;
      sw.setAttribute('aria-label', lbl);
      chips.append(sw);
      chipBtns.push({h, sw});
    }
    box.append(lens, chips);
    lens.append(badge);
    return {
      box,
      paint({hex = '#ffffff', hue = 0, isWhite = false, label = ''} = {}) {
        const cleanHex = (isWhite ? (hex || '#f4f7ff') : hueToHex(hue)).toUpperCase();
        const deg = ((Math.round(Number(hue) || 0) % 360) + 360) % 360;
        box.style.setProperty('--cw-color', cleanHex);
        box.dataset.white = String(Boolean(isWhite));
        nameEl.textContent = label || (isWhite ? 'Чистый белый' : `${hueTitle(deg)} · ${deg}°`);
        codeEl.textContent = cleanHex;
        for (const item of chipBtns) {
          const active = item.h === 'white'
            ? Boolean(isWhite)
            : (!isWhite && Math.min(Math.abs(deg - item.h), 360 - Math.abs(deg - item.h)) <= 8);
          item.sw.setAttribute('aria-pressed', String(active));
        }
      },
    };
  }
  function rangeField(title, {min = 0, max = 100, cls = ''} = {}) {
    const wrap = el('label', `lb-range ${cls}`.trim());
    const cap = el('span', '', title); const out = el('strong', '', '');
    const input = el('input', ''); input.type = 'range'; input.min = String(min); input.max = String(max); input.step = '1';
    input.setAttribute('aria-label', title);
    wrap.append(cap, out, input);
    return {wrap, input, out};
  }
  function paintRange(field, value, text) {
    const min = Number(field.input.min) || 0, max = Number(field.input.max) || 100;
    const v = Math.max(min, Math.min(max, Math.round(Number(value) || 0)));
    if (field.input === document.activeElement) return v;
    field.input.value = String(v);
    field.input.style.setProperty('--value', `${Math.round((v - min) * 100 / (max - min))}%`);
    field.out.textContent = text;
    return v;
  }
  function lightingPanel(root) {
    const power = powerButton('Включить или выключить весь свет', () => {
      if (light.mode() === 'off') showLight(light.on());
      else { const lWas = world.lustre.on === true; showLight(light.off(), lWas); }
    }, () => light.mode() !== 'off');
    const state = el('span','state'); state.id='light-state';
    const nightBtn = button('Ночник', () => {
      if (light.mode() === 'night') showLight(light.on());
      else { const lWas = world.lustre.on === true; light.night(); showLight('night', lWas); }
    }, 'lb-btn master-night');
    nightBtn.prepend(icon('moon'));
    const bar = el('div','master');
    const powerRow = el('div','power-row');
    powerRow.append(power, state, nightBtn);
    bar.append(powerRow);
    root.append(bar);

    const groups = light.groups;
    const boardOf = n => live.groups ? live.groups[GROUP_BOARD_IDS[n]] : null;

    // Внешние орбитальные ракурсы для Варианта 1 («Умный поворот снаружи без ныряния»):
    // камера остаётся снаружи макета (cutaway=1), плавно поворачиваясь лицом к редактируемой зоне
    // и подсвечивая её контур; сброс контура через 2.8 с, чтобы не мешать общей картине света.
    let focusClearTimer = null;
    const focusExterior = (targetSel, yawTarget, tiltTarget = 0.08, scaleTarget = 0.96) => {
      if (focusClearTimer) { clearTimeout(focusClearTimer); focusClearTimer = null; }
      camera.select(targetSel);
      camera.orbitTo({yaw: yawTarget, tilt: tiltTarget, scale: scaleTarget, ms: 420});
      if (targetSel != null) {
        focusClearTimer = setTimeout(() => {
          if (screen === 'lighting' || screen === 'devices') camera.select(null);
          focusClearTimer = null;
        }, 2800);
      }
    };
    const MIBOXER_ORBITS = {
      0: [null,   0.26,  0.10, 0.98], // Все зоны MiBoxer — диагональный обзор всей студии
      1: [1,     -0.96,  0.04, 0.95], // Зона 1 (M1) — бас-ловушки у окна и перед столом
      2: [3,     -0.25,  0.18, 0.96], // Зона 2 (M2, 3D-слой 3) — потолочные панели над прослушкой
      3: [2,      0.62,  0.06, 0.96], // Зона 3 (M3, 3D-слой 2) — левая стена в зоне прослушивания
      4: [4,     -1.85,  0.06, 0.96], // Зона 4 (M4, 3D-слой 4) — правая стена в зоне прослушивания
    };
    const focusMiboxerZone = z => {
      const [sel, y, t, sc] = MIBOXER_ORBITS[z] || MIBOXER_ORBITS[0];
      focusExterior(sel, y, t, sc);
    };

    // ---- MiBoxer (FUT089): зоны 1..4 и «Все»
    const mb = el('section','lb miboxer'); mb.dataset.block = 'miboxer';
    const mbHead = el('div','lb-head'); const mbSub = el('small','');
    mbHead.append(el('h2','','MiBoxer'), mbSub); mb.append(mbHead);
    const zoneSel = el('div','zone-select'); zoneSel.setAttribute('role','group'); zoneSel.setAttribute('aria-label','Зона MiBoxer');
    const zoneButtons = [];
    for (const [z, text] of [[0,'Все'],[1,'1'],[2,'2'],[3,'3'],[4,'4']]) {
      const b = button(text, () => { miboxerZone = z; syncMiboxer(); focusMiboxerZone(z); }, 'zone-key');
      b.dataset.zoneSelect = String(z);
      zoneSel.append(b); zoneButtons.push(b);
    }
    mb.append(zoneSel);
    const mbZones = () => miboxerZone ? [miboxerZone] : [1,2,3,4];
    const mbEach = fn => { for (const n of mbZones()) { const g = groups.find(x => x.n === to3dGroup(n)); if (g) fn(g, n); } };
    const mbChanged = () => { light.changed(); session.update(); refreshMaster(); };
    const mbSeg = el('div','seg');
    const mbOn = button('Вкл', () => {
      mbEach((g, n) => {
        g.on = 1;
        if (!g.br) g.br = 255;
        const bg = boardOf(n); if (bg) bg.on = 1;
      });
      mbChanged(); commands({slug:'miboxer', key:'on', group:miboxerZone});
    }, 'lb-key');
    const mbOff = button('Выкл', () => {
      mbEach((g, n) => {
        g.on = 0;
        const bg = boardOf(n); if (bg) bg.on = 0;
      });
      mbChanged(); commands({slug:'miboxer', key:'off', group:miboxerZone});
    }, 'lb-key');
    mbOn.dataset.key = 'on'; mbOff.dataset.key = 'off';
    mbSeg.append(mbOn, mbOff); mb.append(mbSeg);
    const mbBri = rangeField('Яркость');
    let mbBriTimer = null;
    const sendMbBri = () => {
      if (mbBriTimer) { clearTimeout(mbBriTimer); mbBriTimer = null; }
      commands({slug:'miboxer', key:'bright', value:Number(mbBri.input.value), group:miboxerZone});
    };
    mbBri.input.addEventListener('input', () => {
      const v = Number(mbBri.input.value);
      mbBri.input.style.setProperty('--value', `${v}%`); mbBri.out.textContent = `${v}%`;
      const br = Math.round(v * 255 / 100);
      mbEach((g, n) => { g.on = 1; g.br = br; const bg = boardOf(n); if (bg) { bg.on = 1; bg.bri = br; } });
      light.changed(); session.update(); applyAtmosphere(); syncMiboxer();
    });
    mbBri.input.addEventListener('change', sendMbBri);
    mb.append(mbBri.wrap);
    const mbHue = rangeField('Оттенок', {min:0, max:359, cls:'hue'});
    let mbHueTimer = null;
    const sendMbHue = () => {
      if (mbHueTimer) { clearTimeout(mbHueTimer); mbHueTimer = null; }
      commands({slug:'miboxer', key:'hue', value:Number(mbHue.input.value), group:miboxerZone});
    };
    mbHue.input.addEventListener('input', () => {
      const v = Number(mbHue.input.value);
      mbHue.out.textContent = `${v}°`;
      const hex = hueToHex(v);
      mbEach((g, n) => { g.on = 1; g.c = hex; const bg = boardOf(n); if (bg) { bg.on = 1; bg.hue = v; } });
      light.changed(); session.update(); applyAtmosphere(); syncMiboxer();
    });
    mbHue.input.addEventListener('change', sendMbHue);
    mbBri.input.addEventListener('pointerdown', () => focusMiboxerZone(miboxerZone), {passive:true});
    mbHue.input.addEventListener('pointerdown', () => focusMiboxerZone(miboxerZone), {passive:true});
    const mbWhite = button('Белый', () => {
      mbEach((g, n) => { g.on = 1; g.c = '#ffffff'; const bg = boardOf(n); if (bg) { bg.on = 1; bg.hue = 0; } });
      mbChanged(); commands({slug:'miboxer', key:'white', group:miboxerZone});
    }, 'lb-btn');
    mbWhite.dataset.key = 'white';
    const mbColorWin = colorPreviewWindow(
      [[22, 'Тёплый янтарь'], [195, 'Бирюза'], [225, 'Кобальт'], [278, 'Фиолет'], [328, 'Неон'], ['white', 'Белый']],
      pick => {
        focusMiboxerZone(miboxerZone);
        if (document.activeElement === mbHue.input || document.activeElement === mbBri.input) document.activeElement.blur();
        if (pick === 'white') {
          mbEach((g, n) => {
            g.on = 1; if (!g.br) g.br = 255; g.c = '#ffffff';
            const bg = boardOf(n); if (bg) { bg.on = 1; bg.hue = 0; }
          });
          mbChanged(); syncMiboxer();
          commands({slug:'miboxer', key:'on', group:miboxerZone});
          commands({slug:'miboxer', key:'white', group:miboxerZone});
        } else {
          const hex = hueToHex(pick);
          mbHue.input.value = String(pick);
          mbEach((g, n) => {
            g.on = 1; if (!g.br) g.br = 255; g.c = hex;
            const bg = boardOf(n); if (bg) { bg.on = 1; bg.hue = pick; }
          });
          mbChanged(); syncMiboxer();
          commands({slug:'miboxer', key:'on', group:miboxerZone});
          commands({slug:'miboxer', key:'hue', value:pick, group:miboxerZone});
        }
      }
    );
    const mbHueRow = el('div','lb-row'); mbHueRow.append(mbHue.wrap, mbWhite); mb.append(mbColorWin.box, mbHueRow);
    function syncMiboxer() {
      for (const b of zoneButtons) b.setAttribute('aria-pressed', String(Number(b.dataset.zoneSelect) === miboxerZone));
      const zone = GROUPS.find(g => g.n === (miboxerZone || 1));
      mbSub.textContent = miboxerZone ? (zone ? zone.title : `Зона ${miboxerZone}`) : 'Все зоны';
      const zs = mbZones();
      const rows = zs.map(n => {
        const bg = boardOf(n); const g = groups.find(x => x.n === to3dGroup(n));
        return {on: Boolean(bg ? bg.on : g?.on), bri: Number(bg ? bg.bri : (g?.br ?? 0)), hue: bg ? bg.hue : hexToHue(g?.c || '#ffffff'), g};
      });
      const anyOn = rows.some(r => r.on), allOn = rows.every(r => r.on);
      mbOn.setAttribute('aria-pressed', String(allOn));
      mbOff.setAttribute('aria-pressed', String(!anyOn));
      const briAvg = rows.length ? Math.round(rows.reduce((a, r) => a + r.bri, 0) / rows.length) : 0;
      const pct = Math.round(briAvg * 100 / 255);
      const briShown = paintRange(mbBri, pct, `${pct}%`);
      if (mbBri.input !== document.activeElement) mbBri.out.textContent = `${briShown}%`;
      const hue = rows.length ? rows[0].hue : 0;
      const hueShown = paintRange(mbHue, hue, `${hue}°`);
      if (mbHue.input !== document.activeElement) mbHue.out.textContent = `${hueShown}°`;
      const isMbWhite = rows.length > 0 && rows.every(r => isWhiteHex(r.g?.c));
      mbWhite.setAttribute('aria-pressed', String(isMbWhite));
      mbColorWin.paint({hue: hueShown, isWhite: isMbWhite, hex: isMbWhite ? '#f5f8ff' : hueToHex(hueShown)});
    }
    // При переключении зоны MiBoxer сбрасываем фокус с ползунков, чтобы syncMiboxer
    // не застревал на значении предыдущей зоны.
    for (const b of zoneButtons) {
      b.addEventListener('click', () => {
        if (document.activeElement === mbBri.input || document.activeElement === mbHue.input) {
          document.activeElement.blur();
          syncMiboxer();
        }
      });
    }
    root.append(mb);

    // ---- WLED: вкл/выкл, яркость, пресеты с /presets.json
    const wl = el('section','lb wled'); wl.dataset.block = 'wled';
    const wlHead = el('div','lb-head'); const wlSub = el('small','');
    wlHead.append(el('h2','','WLED'), wlSub); wl.append(wlHead);
    const wledGroup = groups.find(g => g.n === 5);
    const wlPower = el('div','seg wled-power');
    const focusWled = () => focusExterior(5, 0.72, 0.05, 0.96);
    const wlOn = button('Вкл', () => {
      if (wledGroup) wledGroup.on = 1;
      if (live.wled) live.wled.on = true;
      light.changed(); session.update(); refreshMaster(); focusWled();
      commands({slug:'wled', key:'on'});
    }, 'lb-key');
    const wlOff = button('Выкл', () => {
      if (wledGroup) wledGroup.on = 0;
      if (live.wled) live.wled.on = false;
      light.changed(); session.update(); refreshMaster(); focusWled();
      commands({slug:'wled', key:'off'});
    }, 'lb-key');
    wlOn.dataset.key = 'on'; wlOff.dataset.key = 'off';
    wlPower.append(wlOn, wlOff);
    const wlBri = rangeField('Яркость');
    wlBri.input.addEventListener('pointerdown', focusWled, {passive:true});
    wlBri.input.addEventListener('input', () => {
      const v = Number(wlBri.input.value);
      wlBri.input.style.setProperty('--value', `${v}%`); wlBri.out.textContent = `${v}%`;
      const br = Math.round(v * 255 / 100);
      if (wledGroup) { wledGroup.br = br; wledGroup.on = br > 0 ? 1 : 0; }
      if (live.wled) { live.wled.bri = br; live.wled.on = br > 0; }
      const bg = boardOf(5);
      if (bg) { bg.bri = br; bg.on = br > 0 ? 1 : 0; }
      light.changed(); session.update(); applyAtmosphere(); syncWled();
    });
    wlBri.input.addEventListener('change', () => {
      const v = Number(wlBri.input.value);
      const br = Math.round(v * 255 / 100);
      if (wledGroup) { wledGroup.br = br; wledGroup.on = br > 0 ? 1 : 0; }
      if (live.wled) { live.wled.bri = br; live.wled.on = br > 0; }
      const bg = boardOf(5);
      if (bg) { bg.bri = br; bg.on = br > 0 ? 1 : 0; }
      rememberWledBri(br);
      refreshMaster();
      commands({slug:'wled', key:'bright', value:v});
    });
    const wlTop = el('div','wled-top'); wlTop.append(wlPower, wlBri.wrap); wl.append(wlTop);
    const wlPresets = el('div','wled-presets'); wlPresets.setAttribute('role','group'); wlPresets.setAttribute('aria-label','Пресеты WLED');
    let wlChips = [];
    function buildWledPresets() {
      wlPresets.replaceChildren(); wlChips = [];
      if (wledPresetsState === 'fail') { wlPresets.append(el('p','subtle wled-note','Список пресетов не пришёл')); return; }
      if (wledPresetsState !== 'ok' || !wledPresets) { wlPresets.append(el('p','subtle wled-note','Загружаю пресеты…')); return; }
      if (!wledPresets.length) { wlPresets.append(el('p','subtle wled-note','Пресеты не заданы')); return; }
      for (const p of wledPresets) {
        const chip = button(p.name, () => {
          if (live.wled) live.wled.ps = p.id;
          commands({slug:'wled', key:'preset', value:p.id});
          syncWled();
        }, 'wchip');
        chip.dataset.preset = String(p.id);
        wlPresets.append(chip); wlChips.push(chip);
      }
    }
    function syncWled() {
      const on = live.wled ? live.wled.on : Boolean(wledGroup?.on);
      const bri = live.wled ? live.wled.bri : Number(wledGroup?.br ?? 0);
      const ps = live.wled ? live.wled.ps : 0;
      wlOn.setAttribute('aria-pressed', String(on));
      wlOff.setAttribute('aria-pressed', String(!on));
      const pct = Math.round(Math.max(0, Math.min(255, bri)) * 100 / 255);
      const briShown = paintRange(wlBri, pct, `${pct}%`);
      if (wlBri.input !== document.activeElement) wlBri.out.textContent = `${briShown}%`;
      wlSub.textContent = `${live.wled ? '' : '— '}${pct}%`;
      for (const chip of wlChips) chip.setAttribute('aria-pressed', String(Number(chip.dataset.preset) === ps));
    }
    wl.append(wlPresets);
    root.append(wl);
    buildWledPresets();
    if (wledPresetsState === 'idle') {
      loadWledPresets().then(() => {
        if (screen !== 'lighting') return;
        buildWledPresets(); syncWled();
      });
    }

    // ---- ИК-подсветки: IR1 «Зона TV», IR2 «Бассловушки у входа» (чистый фронт без режима обучения)
    const ir = el('section','lb ir'); ir.dataset.block = 'ir';
    const irHead = el('div','lb-head');
    irHead.append(el('h2','','ИК-подсветки'));
    ir.append(irHead);

    const irGrid = el('div','ir-grid');
    const irBlocks = [];
    for (const n of [6, 7]) {
      const g = GROUPS.find(x => x.n === n); const lg = groups.find(x => x.n === n);
      if (!g) continue;
      const remotePalette = IR_REMOTE_GRIDS[g.id] || irColors;
      const block = el('div','ir-sub'); block.dataset.ir = g.id;
      const subHead = el('div','ir-sub-head');
      const focusBtn = button('В 3D →', () => navigate('zone', g), 'ir-focus');
      subHead.append(el('h3','', g.title), focusBtn);
      block.append(subHead);
      const irPress = (key, label, hexColor = null, isMode = false) => {
        if (key === 'on' || key === 'off') {
          const wantOn = key === 'on' ? 1 : 0;
          if (lg) lg.on = wantOn;
          const bg = boardOf(n);
          if (bg) bg.on = wantOn;
        } else if (isMode) {
          // Режим (strobe/flash/…) — не цвет: цвет в 3D не меняем.
          if (lg) lg.on = 1;
          const bg = boardOf(n);
          if (bg) bg.on = 1;
        } else if (hexColor && lg) {
          lg.c = hexColor;
          lg.on = 1;
          const bg = boardOf(n);
          if (bg) bg.on = 1;
        } else {
          const col = irColors.find(c => c[0] === key);
          if (col && lg) { lg.c = col[2]; lg.on = 1; }
        }
        light.changed(); session.update(); refreshMaster();
        focusExterior(n, n === 7 ? 1.38 : -1.55, n === 7 ? 0.08 : 0.14, 0.96);
        press(g.id, key, `${g.title} · ${label}`);
        // Для IR2 с одной кнопкой toggle (on_off) явно фиксируем целевой статус в памяти платы,
        // чтобы опрос не переворачивал кнопку обратно. На IR1 второй HTTP-запрос /group/sync НЕ шлём,
        // чтобы входящий TCP-пакет не дёргал Wi-Fi стек ESP8266 во время фоновых дострелов irCeilingTick()!
        if (!isMode && g.id === 'IR2') {
          commands({slug:'sync', id:g.id, on:Boolean(lg?.on), bri:Math.round(lg?.br ?? 255), hue:hexToHue(lg?.c || '#ffffff')});
        }
      };
      const controlsRow = el('div','ir-controls-row');
      const onB = button('Вкл', () => irPress('on', 'Вкл.'), 'lb-key'); onB.dataset.key = 'on';
      const offB = button('Выкл', () => irPress('off', 'Выкл.'), 'lb-key'); offB.dataset.key = 'off';
      const upB = button('Ярче', () => irPress('brighter', 'Ярче'), 'lb-key'); upB.dataset.key = 'brighter';
      const dnB = button('Тусклее', () => irPress('dimmer', 'Тусклее'), 'lb-key'); dnB.dataset.key = 'dimmer';
      controlsRow.append(onB, offB, upB, dnB);
      const dots = el('div','ir-dots');
      const dotMap = {};
      for (const [key, label, color] of irColors) {
        const d = button('', () => irPress(key, label, color), 'ir-dot'); d.dataset.key = key;
        d.setAttribute('aria-label', label); d.style.setProperty('--swatch', color);
        dots.append(d); dotMap[key] = d;
      }
      // Раскрывающаяся 4x5 сетка (20 кнопок) с фотографии физического ИК-пульта
      const fullRemote = el('details','ir-remote-matrix');
      const fullSum = el('summary','ir-matrix-sum');
      const countSpan = el('small','ir-matrix-count','');
      fullSum.append(el('span','', `Палитра пульта (${g.id === 'IR1' ? 'Пульт 1' : 'Пульт 2'})`), countSpan, icon('chevron'));
      const matrixGrid = el('div','ir-matrix-grid');
      const matrixBtns = [];
      for (const [slotKey, slotLabel, slotHex, isMode] of remotePalette) {
        const cell = button('', () => irPress(slotKey, slotLabel, slotHex, Boolean(isMode)), 'ir-cell' + (isMode ? ' ir-mode-cell' : ''));
        cell.dataset.key = slotKey;
        cell.dataset.hex = slotHex;
        cell.setAttribute('aria-label', `${slotLabel} (${isMode ? 'режим' : slotHex})`);
        if (!isMode) cell.style.setProperty('--swatch', slotHex);
        const sw = el('span','ir-cell-swatch', isMode ? 'R' : '');
        const nm = el('small','ir-cell-name', slotLabel);
        cell.append(sw, nm);
        matrixGrid.append(cell);
        matrixBtns.push(cell);
      }
      fullRemote.append(fullSum, matrixGrid);
      block.append(controlsRow, dots, fullRemote);
      irGrid.append(block); irBlocks.push({g, lg, onB, offB, upB, dnB, dotMap, matrixBtns, countSpan, fullRemote});
    }
    ir.append(irGrid); root.append(ir);
    function syncIr() {
      for (const b of irBlocks) {
        const buttons = [b.onB, b.offB, b.upB, b.dnB, ...Object.values(b.dotMap), ...b.matrixBtns];
        let recordedInMatrix = 0;
        let colorCells = 0;
        for (const btn of buttons) {
          const bound = Boolean(irBindingKey(live.binds, b.g.id, btn.dataset.key));
          const modeCell = btn.classList.contains('ir-mode-cell');
          if (btn.classList.contains('ir-cell') && !modeCell) colorCells++;
          if (bound && btn.classList.contains('ir-cell') && !modeCell) recordedInMatrix++;
          btn.disabled = !bound;
          btn.classList.toggle('ir-unbound', !bound);
          btn.classList.toggle('ir-bound', bound);
          if (bound) btn.removeAttribute('title');
          else btn.title = modeCell ? 'режим пульта не записан' : 'кнопка не записана';
        }
        b.countSpan.textContent = `${recordedInMatrix}/${colorCells}`;
        const on = Boolean(b.lg?.on);
        b.onB.setAttribute('aria-pressed', String(on));
        b.offB.setAttribute('aria-pressed', String(!on));
        for (const [key, dot] of Object.entries(b.dotMap)) {
          const col = irColors.find(c => c[0] === key)?.[2];
          dot.classList.toggle('swatch-applied', Boolean(col && b.lg?.c?.toLowerCase() === col.toLowerCase()));
        }
        for (const cell of b.matrixBtns) {
          cell.classList.toggle('swatch-applied', Boolean(cell.dataset.hex && b.lg?.c?.toLowerCase() === cell.dataset.hex.toLowerCase()));
        }
      }
    }

    // ---- Люстра: вкл/выкл, яркость (от 1%), температура белого (тёплый-холодный), оттенок RGB и белый
    const lu = el('section','lb lustre'); lu.dataset.block = 'lustre';
    const luHead = el('div','lb-head'); const luSub = el('small','');
    luHead.append(el('h2','','Люстра'), luSub); lu.append(luHead);
    const luSeg = el('div','seg');
    const focusLustre = () => focusExterior({kind:'lustre', index:0}, 0.18, 0.24, 0.95);
    const luOn = button('Вкл', () => {
      world.lustre.on = true; if (world.lustre.br == null || world.lustre.br < 15) world.lustre.br = 100;
      if (live.groups && live.groups.LU) live.groups.LU.on = 1;
      light.changed(); session.update(); refreshMaster(); focusLustre();
      commands({slug:'lustre', key:'on', value:world.lustre.br, mode:world.lustre.mode, temp:world.lustre.temp ?? 100, c:world.lustre.c});
    }, 'lb-key');
    const luOff = button('Выкл', () => {
      world.lustre.on = false;
      if (live.groups && live.groups.LU) live.groups.LU.on = 0;
      light.changed(); session.update(); refreshMaster(); focusLustre();
      commands({slug:'lustre', key:'off'});
    }, 'lb-key');
    luOn.dataset.key = 'on'; luOff.dataset.key = 'off';
    luSeg.append(luOn, luOff); lu.append(luSeg);
    const luBri = rangeField('Яркость', {min:1, max:100});
    luBri.input.addEventListener('pointerdown', focusLustre, {passive:true});
    let luBriTimer = null;
    const sendLuBri = () => {
      if (luBriTimer) { clearTimeout(luBriTimer); luBriTimer = null; }
      const v = Math.max(1, Number(luBri.input.value));
      commands({slug:'lustre', key:'bri', value:v, mode:world.lustre.mode, temp:world.lustre.temp ?? 100, c:world.lustre.c});
    };
    luBri.input.addEventListener('input', () => {
      const v = Math.max(1, Number(luBri.input.value));
      luBri.input.style.setProperty('--value', `${Math.round((v - 1) * 100 / 99)}%`); luBri.out.textContent = `${v}%`;
      world.lustre.on = true; world.lustre.br = v;
      if (world.lustre.mode === 'rgb') rememberLustreRgb(world.lustre.c, v);
      light.changed(); session.update(); applyAtmosphere(); syncLustre();
    });
    luBri.input.addEventListener('change', sendLuBri);
    lu.append(luBri.wrap);
    const luTemp = rangeField('Температура белого', {min:0, max:100});
    let luTempTimer = null;
    const sendLuTemp = () => {
      if (luTempTimer) { clearTimeout(luTempTimer); luTempTimer = null; }
      const t = Number(luTemp.input.value);
      commands({slug:'lustre', key:'temp', value:t, mode:'white'});
    };
    luTemp.input.addEventListener('input', () => {
      const t = Number(luTemp.input.value);
      luTemp.input.style.setProperty('--value', `${t}%`);
      luTemp.out.textContent = t < 35 ? 'тёплый' : t > 65 ? 'холодный' : 'нейтральный';
      world.lustre.on = true; world.lustre.mode = 'white'; world.lustre.temp = t;
      world.lustre.c = t < 35 ? '#ffd9a0' : t > 65 ? '#f0f6ff' : '#ffffff';
      light.changed(); session.update(); applyAtmosphere(); syncLustre();
    });
    luTemp.input.addEventListener('change', sendLuTemp);
    lu.append(luTemp.wrap);
    const luHue = rangeField('Цвет (RGB)', {min:0, max:359, cls:'hue'});
    let luHueTimer = null;
    const sendLuHue = () => {
      if (luHueTimer) { clearTimeout(luHueTimer); luHueTimer = null; }
      const v = Number(luHue.input.value);
      commands({slug:'lustre', key:'hue', value:v, mode:'rgb', c:hueToHex(v)});
    };
    luHue.input.addEventListener('input', () => {
      const v = Number(luHue.input.value);
      luHue.out.textContent = `${v}°`;
      world.lustre.on = true; world.lustre.mode = 'rgb'; world.lustre.c = hueToHex(v);
      rememberLustreRgb(world.lustre.c, world.lustre.br);
      light.changed(); session.update(); applyAtmosphere(); syncLustre();
    });
    luTemp.input.addEventListener('pointerdown', focusLustre, {passive:true});
    luHue.input.addEventListener('pointerdown', focusLustre, {passive:true});
    luHue.input.addEventListener('change', sendLuHue);
    const luWhite = button('Белый', () => {
      world.lustre.on = true; world.lustre.mode = 'white'; world.lustre.temp = 100; world.lustre.c = '#ffffff';
      if (!world.lustre.br || world.lustre.br < 15) world.lustre.br = 100;
      light.changed(); session.update(); refreshMaster(); focusLustre();
      commands({slug:'lustre', key:'white', value:world.lustre.br, mode:'white', temp:100, c:'#ffffff'});
    }, 'lb-btn');
    luWhite.dataset.key = 'white';
    const luColorWin = colorPreviewWindow(
      [[24, 'Янтарь'], [190, 'Циан'], [222, 'Кобальт'], [275, 'Индиго'], [330, 'Пурпур'], ['white', 'Белый']],
      pick => {
        focusLustre();
        if (document.activeElement === luHue.input || document.activeElement === luTemp.input) document.activeElement.blur();
        if (pick === 'white') {
          world.lustre.on = true; world.lustre.mode = 'white'; world.lustre.temp = 100; world.lustre.c = '#ffffff';
          if (!world.lustre.br || world.lustre.br < 15) world.lustre.br = 100;
          if (live.groups && live.groups.LU) live.groups.LU.on = 1;
          light.changed(); session.update(); refreshMaster(); syncLustre();
          commands({slug:'lustre', key:'white', value:world.lustre.br, mode:'white', temp:100, c:'#ffffff'});
        } else {
          const hex = hueToHex(pick);
          luHue.input.value = String(pick);
          world.lustre.on = true; world.lustre.mode = 'rgb'; world.lustre.c = hex;
          if (!world.lustre.br || world.lustre.br < 15) world.lustre.br = 75;
          rememberLustreRgb(hex, world.lustre.br);
          if (live.groups && live.groups.LU) live.groups.LU.on = 1;
          light.changed(); session.update(); refreshMaster(); syncLustre();
          commands({slug:'lustre', key:'hue', value:pick, mode:'rgb', c:hex});
        }
      }
    );
    const luHueRow = el('div','lb-row'); luHueRow.append(luHue.wrap, luWhite); lu.append(luColorWin.box, luHueRow);
    function syncLustre() {
      const on = world.lustre.on !== false;
      const br = Math.round(Math.max(1, Math.min(100, Number(world.lustre.br ?? 100))));
      const mode = world.lustre.mode === 'rgb' ? 'rgb' : 'white';
      const temp = Math.round(Math.max(0, Math.min(100, Number(world.lustre.temp ?? 100))));
      const hue = mode === 'rgb' ? hexToHue(world.lustre.c || '#ffffff') : 0;
      luOn.setAttribute('aria-pressed', String(on));
      luOff.setAttribute('aria-pressed', String(!on));
      paintRange(luBri, br, on ? `${br}%` : 'выкл');
      if (luBri.input !== document.activeElement) luBri.out.textContent = on ? `${br}%` : 'выкл';
      const tWord = temp < 35 ? 'тёплый' : temp > 65 ? 'холодный' : 'нейтральный';
      paintRange(luTemp, temp, mode === 'white' ? tWord : 'цвет');
      if (luTemp.input !== document.activeElement) luTemp.out.textContent = mode === 'white' ? tWord : 'цвет';
      paintRange(luHue, hue, mode === 'rgb' ? `${hue}°` : 'белый');
      if (luHue.input !== document.activeElement) luHue.out.textContent = mode === 'rgb' ? `${hue}°` : 'белый';
      luWhite.setAttribute('aria-pressed', String(mode === 'white'));
      luColorWin.paint({
        hue,
        isWhite: mode === 'white',
        hex: mode === 'white' ? (temp < 35 ? '#ffd9a0' : temp > 65 ? '#eef5ff' : '#ffffff') : hueToHex(hue),
        label: mode === 'white' ? `Белый · ${tWord}` : `${hueTitle(hue)} · ${hue}°`,
      });
      luSub.textContent = live.lustreKnown ? (on ? `${br}%` : 'выкл') : '—';
    }
    root.append(lu);

    // Применение сохранённого пользовательского пресета к живому железу:
    // шлём зоны MiBoxer строго по очереди (M1 -> M2 -> M3 -> M4) с визуальной индикацией шага,
    // чтобы однопоточный ESP8266 гарантированно отстрелял каждую радиопачку без склейки и потерь.
    const cascadeBar = el('div', 'preset-cascade'); cascadeBar.hidden = true;
    let presetCascadeRunId = 0;
    async function applyPresetLive(snapshot) {
      if (!snapshot || !Array.isArray(snapshot.groups)) return;
      const runId = ++presetCascadeRunId;
      const wait = ms => new Promise(r => setTimeout(r, ms));
      const zoneSteps = [];
      for (const boardN of [1, 2, 3, 4]) {
        const g = snapshot.groups.find(x => toBoardGroup(x.n) === boardN);
        if (!g) continue;
        const meta = GROUPS.find(x => x.n === boardN);
        const pill = el('span', 'cascade-pill', `${boardN} · ${meta ? meta.title.split(' ')[0] : 'M' + boardN}`);
        pill.dataset.state = 'pending';
        zoneSteps.push({boardN, g, pill});
      }
      if (zoneSteps.length) {
        cascadeBar.replaceChildren(...zoneSteps.map(s => s.pill));
        cascadeBar.hidden = false;
      }
      // 1. Быстрые сетевые/ИК группы запускаем аккуратно без блокировки радиоочереди:
      const wl = snapshot.groups.find(x => toBoardGroup(x.n) === 5);
      if (wl) {
        if (wl.on) {
          const pct = Math.round(Math.max(0, Math.min(255, Number(wl.br) || 0)) * 100 / 255);
          commands({slug:'wled', key:'bright', value:Math.max(1, pct)});
        } else {
          commands({slug:'wled', key:'off'});
        }
      }
      if (snapshot.lustre) {
        if (snapshot.lustre.on === false) commands({slug:'lustre', key:'off'});
        else if (snapshot.lustre.on === true) {
          commands({slug:'lustre', key:'on', value:snapshot.lustre.br ?? 100, mode:snapshot.lustre.mode, c:snapshot.lustre.c});
        }
      }
      // 2. Последовательный радиокаскад MiBoxer M1 -> M2 -> M3 -> M4:
      for (const step of zoneSteps) {
        if (runId !== presetCascadeRunId) return;
        step.pill.dataset.state = 'sending';
        const {boardN, g} = step;
        if (g.on) {
          const pct = Math.max(1, Math.round(Math.max(0, Math.min(255, Number(g.br) || 0)) * 100 / 255));
          commands({slug:'miboxer', key:'on', group:boardN});
          if (isWhiteHex(g.c)) commands({slug:'miboxer', key:'white', group:boardN});
          else commands({slug:'miboxer', key:'hue', value:hexToHue(g.c), group:boardN});
          commands({slug:'miboxer', key:'bright', value:pct, group:boardN});
        } else {
          commands({slug:'miboxer', key:'off', group:boardN});
        }
        await wait(liveOn ? 180 : 90);
        if (runId !== presetCascadeRunId) return;
        step.pill.dataset.state = 'done';
      }
      // 3. ИК-зоны (в конце, чтобы не задерживать радиокаскад):
      for (const boardN of [6, 7]) {
        const g = snapshot.groups.find(x => toBoardGroup(x.n) === boardN);
        if (g) commands({slug:GROUP_BOARD_IDS[boardN], key:g.on ? 'on' : 'off'});
      }
      setTimeout(() => {
        if (runId === presetCascadeRunId) cascadeBar.hidden = true;
      }, 1600);
    }
    const shelf=el('section','lb presets-card'); shelf.setAttribute('aria-labelledby','preset-list-title');
    const h=el('h2','','Пресеты'); h.id='preset-list-title'; const add=button('',openPreset,'add-preset');
    add.append(icon('plus'), 'Сохранить свет');
    const head=el('div','lb-head preset-head'); head.append(h,add); shelf.append(head);
    if (!presets.length) shelf.append(el('p','subtle preset-empty','Настрой свет ниже и нажми «+ Сохранить свет» — вернёшь сцену одним тапом.'));
    else {
      const list=el('div','preset-list');
      for (let idx = 0; idx < presets.length; idx++) {
        const p = presets[idx];
        const wrap = el('div','preset-pill');
        const chip=button(p.name,()=>{
          if (light.apply(p.snapshot)) {
            session.update(); refreshMaster();
            if (p.snapshot.night) commands({slug:'lighting', key:'night'});
            else applyPresetLive(p.snapshot);
          }
        },'preset-key');
        const strip=el('span','preset-light'); strip.setAttribute('aria-hidden','true');
        strip.style.setProperty('--preset-light', presetGradient(p.snapshot));
        chip.prepend(strip);
        const del = button('×', () => {
          presets = presets.filter((_, i) => i !== idx);
          try { localStorage.setItem(storageKey, JSON.stringify(presets)); } catch {}
          render(false);
        }, 'preset-del');
        del.setAttribute('aria-label', `Удалить пресет ${p.name}`);
        wrap.append(chip, del);
        list.append(wrap);
      }
      shelf.append(list);
    }
    shelf.append(cascadeBar);
    // Порядок на вкладке «Освещение» сверху вниз:
    // 1. Общий свет + ночник (bar)
    // 2. Пресеты с позонным радиокаскадом (shelf)
    // 3. MiBoxer (mb) -> 4. Люстра (lu) -> 5. WLED (wl) -> 6. ИК-подсветки с 20-цветной сеткой (ir)
    root.replaceChildren(bar, shelf, mb, lu, wl, ir);
    lightingSync = () => { syncMiboxer(); syncWled(); syncIr(); syncLustre(); };
    refreshMaster();
    if (liveOn && !live.groups) scheduleLiveRefresh(0);
  }
  function openPreset() {
    $('preset-name').value=''; $('preset-error').textContent=''; $('preset-dialog').showModal();
  }
  $('cancel-preset').addEventListener('click',()=>$('preset-dialog').close());
  $('preset-form').addEventListener('submit',event=>{
    event.preventDefault();
    const name=$('preset-name').value.trim(); const error=$('preset-error');
    const existing=presets.findIndex(p=>p.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'));
    if (!name || encoder.encode(name).length>NAME_MAX_BYTES) { error.textContent='Введите имя до 23 байт (до 11 русских букв).'; return; }
    if (existing>=0) { error.textContent='Это имя уже занято.'; return; }
    if (presets.length>=PRESET_MAX) { error.textContent='Список пресетов заполнен.'; return; }
    const next=[...presets,{name,snapshot:light.capture()}];
    try { localStorage.setItem(storageKey,JSON.stringify(next)); } catch { error.textContent='Браузер не сохранил пресет.'; return; }
    presets=next; $('preset-dialog').close(); render(false);
    $('detail').querySelector('.add-preset')?.focus();
  });
  const remoteStyles = document.createElement('link');
  remoteStyles.rel='stylesheet'; remoteStyles.href=new URL('./remotes.css?v=2112j',import.meta.url);
  document.head.append(remoteStyles);
  const climate = {mode:'cool', fan:'auto'};
  try {
    const savedAc = JSON.parse(localStorage.getItem('studio-app.ac.v1') || 'null');
    if (savedAc && Number.isInteger(savedAc.t) && savedAc.t >= 17 && savedAc.t <= 30) {
      carrier.temperature = savedAc.t;
      live.ac.t = savedAc.t;
      if (['cool','dry','auto','heat','fan'].includes(savedAc.mode)) {
        climate.mode = savedAc.mode;
        live.ac.mode = ['cool','dry','auto','heat','fan'].indexOf(savedAc.mode);
      }
      if (['auto','low','med','high'].includes(savedAc.fan)) {
        climate.fan = savedAc.fan;
        live.ac.fan = ['auto','low','med','high'].indexOf(savedAc.fan);
      }
    }
  } catch {}
  function devicesPanel(root) {
    const list = el('div','remote-list');
    // Верхний телевизор Toshiba идёт первым, нижний Philips — вторым (тумблер «Экран Raspberry Pi» вынесен на Главную над «Освещением»).
    list.append(el('h2','','Экраны и ТВ'));
    for (const [id,title,hint,glyph] of [
      ['toshiba','Toshiba','Каналы и приложения','tv'],
      ['philips','Philips','Сброс таймера и входы','play'],
    ]) {
      list.append(row(id,title,hint,glyph,()=>navigate(id)));
    }
    list.append(el('h2','','Климат'));
    list.append(row('carrier','Carrier','Температура и обдув','fan',()=>navigate('carrier')));
    list.append(el('h2','','Студия'));
    const arrangeRow = row('arrangement','Расстановка','Мебель и обои в 3D','cube',()=>navigate('arrangement'));
    arrangeRow.dataset.open = 'arrangement';
    list.append(arrangeRow);
    root.append(list);
  }

  // Reuse the canonical keys and their local handlers, not a second IR map.
  function remotePanel(root, id) {
    const bank = el('div','');
    controls = createStudioControls(bank,{world,groups:light.groups,
      onChange:({slug,key,label})=>press(slug,key,`${names[id]} · ${label}`)});
    controls.open({slug:id,title:names[id]},{centerPower:true});
    const key = code => bank.querySelector(`button[data-key="${code}"]`);
    const group = (cls,...items) => {
      const block = el('div',cls);
      block.append(...items.map(item=>typeof item==='string'?key(item):item));
      return block;
    };
    const panel = el('div','remote '+id);
    const more = bank.querySelector('details');
    if (id==='carrier') carrierPanel(panel);
    else {
      const philips = id==='philips';
      const top = group('remote-top',philips?'source':'input','power','menu');
      const pad = group('remote-pad');
      pad.setAttribute('role','group'); pad.setAttribute('aria-label','Навигация');
      for (const dir of ['up','left','ok','right','down']) {
        const arrow = key(philips || dir==='ok'?dir:'nav_'+dir);
        if (dir!=='ok') arrow.replaceChildren(icon('chevron'));
        pad.append(arrow);
      }
      const rocker = (title,up,down)=>group('remote-rock',up,el('span','',title),down);
      const volume = philips?rocker('Звук','volup','voldown'):rocker('Звук','vol_up','vol_down');
      const channel = philips?rocker('Канал','chplus','chminus'):rocker('Канал','ch_up','ch_down');
      key('back').style.gridArea='';
      key('back').textContent='Назад';
      panel.append(top,group('remote-nav',volume,pad,channel),group('remote-trio','back',philips?'options':'home','mute'));
      if (philips) {
        const reset = button('Не дать уснуть',()=>press(id,'voldown','Philips · сброс таймера'),'remote-reset');
        reset.dataset.key='voldown';
        panel.append(group('remote-shortcuts',reset,'pc','av'));
      } else {
        panel.append(group('remote-shortcuts','app_youtube','app_ivi','play_pause'));
      }
      const digits = more.querySelector('.sc-grid');
      digits.classList.add('remote-digits');
      const colors = more.lastElementChild;
      colors.classList.add('remote-colors');
      [...colors.children].forEach((b,i)=>{
        b.setAttribute('aria-label',b.textContent); b.textContent='';
        b.style.setProperty('--dot',['#f1847b','#89cf9e','#edcc7a','#89b8ff'][i]);
      });
      panel.append(more, el('p','remote-note', intro[id]));
    }
    if (id === 'carrier') {
      const extra = el('details', 'sc-details');
      const sum = el('summary', '', 'Таймер и датчик Follow Me');
      const g = el('div', 'sc-grid');
      const followBtn = button('Follow Me (датчик 3 мин)', () => press('carrier', 'follow_me', 'Carrier · Follow Me'), 'sc-key');
      followBtn.dataset.key = 'follow_me';
      g.append(followBtn);
      // Шаги таймера RG56N/BGEF (§3.2): 0.5ч, 1ч, 2ч, 4ч, 8ч, Отмена (0.0h)
      for (const [min, lbl] of [[60,'Выкл через 1 ч'], [120,'Выкл через 2 ч'], [240,'Выкл через 4 ч'], [480,'Выкл через 8 ч'], [0,'Снять таймер']]) {
        const b = button(lbl, () => commands({slug:'carrier', key:'timer_off', value:min, label:`Carrier · ${lbl}`}), 'sc-key');
        b.dataset.key = 'timer_off';
        g.append(b);
      }
      extra.append(sum, g);
      panel.append(extra, el('p','remote-note','RG56N/BGEF · Температура шлётся одним пакетом после набора'));
    }
    root.append(panel);
  }

  const acLocalKey = 'studio-app.ac.v1';
  const acMyLocalKey = 'studio-app.ac.my.v1';
  let acMyPreset = { t: 26, mode: 'auto', fan: 'auto' };
  try {
    const savedMy = JSON.parse(localStorage.getItem(acMyLocalKey) || 'null');
    if (savedMy && Number.isInteger(savedMy.t) && savedMy.t >= 17 && savedMy.t <= 30) {
      acMyPreset = {
        t: savedMy.t,
        mode: ['cool','dry','auto','heat','fan'].includes(savedMy.mode) ? savedMy.mode : 'auto',
        fan: ['auto','low','med','high'].includes(savedMy.fan) ? savedMy.fan : 'auto',
      };
    }
  } catch {}
  function saveLocalAc() {
    try {
      localStorage.setItem(acLocalKey, JSON.stringify({
        t: carrier.temperature,
        mode: climate.mode,
        fan: climate.fan,
      }));
    } catch {}
  }

  let carrierSync = null;
  let acCommitTimer = null;
  let acTxFlashTimer = null;
  function clearAcCommit() {
    if (acCommitTimer) { clearTimeout(acCommitTimer); acCommitTimer = null; }
  }
  function carrierPanel(panel) {
    clearAcCommit();
    const MODE_LIST = [
      [0, 'cool', 'COOL', 'Охлаждение'],
      [3, 'heat', 'HEAT', 'Обогрев'],
      [2, 'auto', 'AUTO', 'Авто'],
      [1, 'dry',  'DRY',  'Осушение'],
      [4, 'fan',  'FAN',  'Вентиляция'],
    ];
    const FAN_LIST = [
      [0, 'auto', 'AUTO', 'Авто'],
      [1, 'low',  'LOW',  'Тихий'],
      [2, 'med',  'MED',  'Средний'],
      [3, 'high', 'HIGH', 'Сильный'],
    ];
    const modeIdxOf = name => MODE_LIST.find(m => m[1] === name)?.[0] ?? 0;
    const fanIdxOf = name => FAN_LIST.find(f => f[1] === name)?.[0] ?? 0;

    // 1. LCD-дисплей пульта RG56N/BGEF 1-в-1 (режимы слева, SET TEMP по центру, FAN справа, нижние иконки)
    const lcd = el('div', 'ac-lcd');
    const lcdModes = el('div', 'ac-lcd-col ac-lcd-modes');
    const lcdModeEls = {};
    for (const key of ['auto', 'cool', 'dry', 'heat']) {
      const item = el('span', 'ac-lcd-item', key.toUpperCase());
      lcdModeEls[key] = item;
      lcdModes.append(item);
    }
    const lcdCenter = el('div', 'ac-lcd-center');
    const lcdTopRow = el('div', 'ac-lcd-top');
    const lcdCap = el('span', 'ac-lcd-cap', 'SET TEMP');
    const lcdTx = el('span', 'ac-lcd-tx', '▲');
    lcdTx.title = 'Передача ИК-пакета';
    lcdTopRow.append(lcdCap, lcdTx);
    const value = el('output', 'remote-temp ac-lcd-digits');
    value.setAttribute('aria-live', 'polite');
    const lcdFoot = el('div', 'ac-lcd-badges');
    const bPwr = el('span', 'ac-lcd-badge', 'ON');
    const bFanOnly = el('span', 'ac-lcd-badge', 'FAN ONLY');
    const bSleep = el('span', 'ac-lcd-badge', '☾ SLEEP');
    const bFollow = el('span', 'ac-lcd-badge', 'FOLLOW ME');
    lcdFoot.append(bPwr, bFanOnly, bSleep, bFollow);
    lcdCenter.append(lcdTopRow, value, lcdFoot);

    const lcdFans = el('div', 'ac-lcd-col ac-lcd-fans');
    const lcdFanHead = el('span', 'ac-lcd-fan-head', 'FAN');
    lcdFans.append(lcdFanHead);
    const lcdFanEls = {};
    for (const [key, lbl] of [['auto','AUTO'],['high','HIGH'],['med','MED'],['low','LOW']]) {
      const item = el('span', 'ac-lcd-item', lbl);
      lcdFanEls[key] = item;
      lcdFans.append(item);
    }
    lcd.append(lcdModes, lcdCenter, lcdFans);

    function flashTx() {
      lcd.classList.add('is-tx');
      if (acTxFlashTimer) clearTimeout(acTxFlashTimer);
      acTxFlashTimer = setTimeout(() => lcd.classList.remove('is-tx'), 360);
    }

    // Отправка состояния экранчика пульта единым пакетом (как в оригинальном RG56N/BGEF:
    // при наборе градусов +/- ждёт 650 мс тишины и шлёт ОДИН итоговый пакет состояния = 1 писк, без бурста!).
    function scheduleStateSend({ immediate = false } = {}) {
      clearAcCommit();
      live.ac.t = carrier.temperature;
      live.ac.mode = modeIdxOf(climate.mode);
      live.ac.fan = fanIdxOf(climate.fan);
      saveLocalAc();
      const fire = () => {
        acCommitTimer = null;
        if (carrier.powered) {
          flashTx();
          commands({
            slug: 'carrier',
            key: 'temperature',
            value: carrier.temperature,
            t: carrier.temperature,
            mode: climate.mode,
            fan: climate.fan,
          });
        } else {
          // Как на выключенном физическом RG56N/BGEF: меняем уставку на экране и сохраняем на плате БЕЗ ИК-сигнала,
          // чтобы при нажатии On/Off кондей включился сразу с этими настройками с экрана!
          commands({
            slug: 'carrier',
            key: 'stage',
            value: carrier.temperature,
            t: carrier.temperature,
            mode: climate.mode,
            fan: climate.fan,
          });
        }
      };
      // В режиме предпросмотра (!liveOn) пишем в локальный ledger сразу для синхронных тестов,
      // а в бою на живой плате выдерживаем паузу набора 650 мс, чтобы серия нажатий +/- ушла ОДНИМ сигналом!
      if (!liveOn || immediate) fire();
      else {
        lcd.classList.add('is-pending');
        acCommitTimer = setTimeout(() => {
          lcd.classList.remove('is-pending');
          fire();
        }, 650);
      }
    }

    // 2. Питание On/Off + явные Выкл/Вкл (при включении отправляет всё состояние с экранчика!)
    const pwrRow = el('div', 'ac-power-row');
    const sendExplicitOn = () => {
      clearAcCommit(); lcd.classList.remove('is-pending');
      carrier.powered = true;
      live.ac.on = 1;
      live.ac.t = carrier.temperature;
      live.ac.mode = modeIdxOf(climate.mode);
      live.ac.fan = fanIdxOf(climate.fan);
      saveLocalAc();
      flashTx();
      session.update(); refreshDevices();
      commands({slug:'carrier', key:'on', value:true, t:carrier.temperature, mode:climate.mode, fan:climate.fan});
    };
    const sendExplicitOff = () => {
      clearAcCommit(); lcd.classList.remove('is-pending');
      carrier.powered = false;
      live.ac.on = 0;
      flashTx();
      session.update(); refreshDevices();
      commands({slug:'carrier', key:'off', value:false});
    };
    const pwrBtn = powerButton('Питание кондиционера', () => {
      clearAcCommit(); lcd.classList.remove('is-pending');
      const nextOn = !carrier.powered;
      live.ac.t = carrier.temperature;
      live.ac.mode = modeIdxOf(climate.mode);
      live.ac.fan = fanIdxOf(climate.fan);
      saveLocalAc();
      flashTx();
      press('carrier', 'power', 'Carrier · вкл. / выкл.', {value: nextOn, t: carrier.temperature, mode: climate.mode, fan: climate.fan});
    }, () => carrier.powered);
    const forceOn = button('Вкл', sendExplicitOn, 'ac-force');
    forceOn.dataset.key = 'on';
    const forceOff = button('Выкл', sendExplicitOff, 'ac-force');
    forceOff.dataset.key = 'off';
    pwrRow.append(forceOff, pwrBtn, forceOn);

    // 3. Кнопки TEMP ▼ / ▲ + быстрые пресеты градусов (18 / 20 / 22 / 24 / 26° — одним тапом сразу нужное число!)
    const setTemp = (targetTemp, { immediate = false } = {}) => {
      if (climate.mode === 'fan') return; // По мануалу RG56N §2.1: в режиме FAN температура не задаётся
      const next = Math.max(17, Math.min(30, Math.round(targetTemp)));
      if (next === carrier.temperature && !immediate) return;
      carrier.temperature = next;
      sync(); session.update(); refreshDevices();
      scheduleStateSend({ immediate });
    };
    const minus = button('−', () => setTemp(carrier.temperature - 1, { immediate: false }));
    const plus  = button('+', () => setTemp(carrier.temperature + 1, { immediate: false }));
    minus.setAttribute('aria-label', 'Понизить температуру');
    plus.setAttribute('aria-label', 'Повысить температуру');
    const tempPresets = el('div', 'ac-temp-presets');
    const presetBtns = [];
    for (const deg of [18, 20, 22, 24, 26]) {
      const b = button(`${deg}°`, () => setTemp(deg, { immediate: true }), 'ac-deg');
      b.dataset.deg = String(deg);
      tempPresets.append(b);
      presetBtns.push(b);
    }
    const dial = el('div', 'ac-temp-bar');
    dial.append(minus, tempPresets, plus);

    // 4. Режим (Mode): AUTO / COOL / DRY / HEAT / FAN
    const modeChips = el('div', 'ac-chips');
    modeChips.setAttribute('role', 'group'); modeChips.setAttribute('aria-label', 'Режим');
    const modeBtns = [];
    for (const [idx, val, code, text] of MODE_LIST) {
      const b = button(text, () => {
        climate.mode = val;
        // По мануалу RG56N §3.1: в AUTO и DRY скорость вентилятора фиксирована автоматом
        if (val === 'auto' || val === 'dry') climate.fan = 'auto';
        live.ac.mode = idx;
        live.ac.fan = fanIdxOf(climate.fan);
        sync(); session.update(); refreshDevices();
        scheduleStateSend({ immediate: true });
      }, 'ac-chip');
      b.dataset.modeVal = val;
      b.title = code;
      modeChips.append(b); modeBtns.push(b);
    }

    // 5. Скорость обдува (Fan): AUTO / LOW / MED / HIGH (заблокирована в AUTO и DRY, как в оригинальном RG56N)
    const fanChips = el('div', 'ac-chips ac-chips-4');
    fanChips.setAttribute('role', 'group'); fanChips.setAttribute('aria-label', 'Обдув');
    const fanBtns = [];
    for (const [idx, val, code, text] of FAN_LIST) {
      const b = button(text, () => {
        if (climate.mode === 'auto' || climate.mode === 'dry') return;
        climate.fan = val;
        live.ac.fan = idx;
        sync(); session.update(); refreshDevices();
        scheduleStateSend({ immediate: true });
      }, 'ac-chip');
      b.dataset.fanVal = val;
      b.title = code;
      fanChips.append(b); fanBtns.push(b);
    }

    // 6. Нижние клавиши физического пульта RG56N/BGEF:
    //    Direct (шаг шторки 6°), Swing (автокачание), Sleep, Turbo, LED, My Mode (тап=вспомнить, удержание=запомнить)
    const quickRow = el('div', 'ac-quick-grid');
    const fnBtns = {};
    for (const [k, text, sub] of [
      ['swing_vertical',   'Direct · 6°',  'Шаг жалюзи'],
      ['swing_horizontal', 'Swing',        'Авто-качание'],
      ['sleep',            'Sleep',        'Ночной режим'],
      ['turbo',            'Turbo',        'Макс. мощность'],
      ['led',              'LED',          'Дисплей блока'],
    ]) {
      const b = button('', () => { flashTx(); press('carrier', k, `Carrier · ${text}`); }, 'ac-fn');
      b.append(el('strong', '', text), el('small', '', sub));
      b.dataset.key = k;
      fnBtns[k] = b;
      quickRow.append(b);
    }
    // Кнопка My Mode 1-в-1 по мануалу RG56N (§4): тап = вызвать любимый режим, удержание = запомнить текущий экран!
    const myBtn = button('', null, 'ac-fn ac-my-btn');
    myBtn.dataset.key = 'my_mode';
    const mySub = el('small', '', `${acMyPreset.t}° · ${acMyPreset.mode.toUpperCase()}`);
    myBtn.append(el('strong', '', 'My Mode'), mySub);
    bindHold(myBtn, {
      tap: () => {
        clearAcCommit(); lcd.classList.remove('is-pending');
        carrier.temperature = acMyPreset.t;
        climate.mode = acMyPreset.mode;
        climate.fan = (acMyPreset.mode === 'auto' || acMyPreset.mode === 'dry') ? 'auto' : acMyPreset.fan;
        carrier.powered = true;
        live.ac.on = 1;
        live.ac.t = carrier.temperature;
        live.ac.mode = modeIdxOf(climate.mode);
        live.ac.fan = fanIdxOf(climate.fan);
        saveLocalAc();
        flashTx();
        sync(); session.update(); refreshDevices();
        commands({slug:'carrier', key:'my_mode_recall'});
      },
      hold: () => {
        acMyPreset = { t: carrier.temperature, mode: climate.mode, fan: climate.fan };
        try { localStorage.setItem(acMyLocalKey, JSON.stringify(acMyPreset)); } catch {}
        mySub.textContent = `Сохр: ${acMyPreset.t}° ${acMyPreset.mode.toUpperCase()}`;
        commands({slug:'carrier', key:'my_mode_save'});
      },
    });
    fnBtns.my_mode = myBtn;
    quickRow.append(myBtn);

    function sync() {
      const temp = carrier.temperature;
      const isFanOnly = climate.mode === 'fan';
      const fanLocked = climate.mode === 'auto' || climate.mode === 'dry';
      lcd.dataset.powered = String(carrier.powered);
      value.textContent = isFanOnly ? '--' : `${temp}°`;
      lcdCap.textContent = carrier.powered ? (isFanOnly ? 'FAN MODE' : 'SET TEMP') : 'ЭКРАН ПУЛЬТА (ВЫКЛ)';
      bPwr.textContent = carrier.powered ? '● ON' : '○ STANDBY';
      bPwr.classList.toggle('on', carrier.powered);
      bFanOnly.hidden = !isFanOnly;
      bSleep.hidden = !live.ac.sleep;
      bFollow.hidden = !live.ac.follow;
      for (const [k, item] of Object.entries(lcdModeEls)) item.classList.toggle('on', climate.mode === k);
      const dispFan = fanLocked ? 'auto' : climate.fan;
      for (const [k, item] of Object.entries(lcdFanEls)) item.classList.toggle('on', !fanLocked && dispFan === k);
      lcdFanHead.textContent = fanLocked ? 'FAN AUTO' : 'FAN';

      minus.disabled = isFanOnly || temp <= 17;
      plus.disabled = isFanOnly || temp >= 30;
      for (const b of presetBtns) {
        b.disabled = isFanOnly;
        b.setAttribute('aria-pressed', String(!isFanOnly && Number(b.dataset.deg) === temp));
      }
      pwrBtn.setAttribute('aria-pressed', String(carrier.powered));
      forceOn.setAttribute('aria-pressed', String(carrier.powered));
      forceOff.setAttribute('aria-pressed', String(!carrier.powered));
      for (const b of modeBtns) b.setAttribute('aria-pressed', String(b.dataset.modeVal === climate.mode));
      for (const b of fanBtns) {
        b.disabled = fanLocked;
        b.setAttribute('aria-pressed', String((fanLocked ? 'auto' : climate.fan) === b.dataset.fanVal));
      }
      if (fnBtns.sleep) fnBtns.sleep.setAttribute('aria-pressed', String(Boolean(live.ac.sleep)));
      if (fnBtns.led) fnBtns.led.setAttribute('aria-pressed', String(Boolean(carrier.led)));
      mySub.textContent = `${acMyPreset.t}° · ${acMyPreset.mode.toUpperCase()}`;
    }
    carrierSync = sync;
    sync();

    const modeBlock = el('div', 'ac-section');
    modeBlock.append(el('span', 'ac-cap', 'Режим (Mode)'), modeChips);
    const fanBlock = el('div', 'ac-section');
    fanBlock.append(el('span', 'ac-cap', 'Вентилятор (Fan)'), fanChips);
    const fnBlock = el('div', 'ac-section');
    fnBlock.append(el('span', 'ac-cap', 'Клавиши RG56N · My Mode (тап / удерж. 2с)'), quickRow);

    panel.append(lcd, pwrRow, dial, modeBlock, fanBlock, fnBlock);
  }
  // Relative IR commands cannot read brightness back. Only the preview advances.
  function irSteps(target, overview=false) {
    const g=light.groups.find(g=>g.n===target.n);
    const keys=el('div',overview?'door-steps':'ir-keys');
    keys.setAttribute('role','group');
    const title=overview?'Бас-ловушки у входа':target.title;
    keys.setAttribute('aria-label',title);
    if (overview) keys.append(el('span','door-title',title));
    for (const [key,label,delta] of [['dimmer','Тусклее',-24],['brighter','Ярче',24]]) {
      keys.append(button(label,()=>{
        if (g.on) { g.br=Math.max(0,Math.min(255,g.br+delta)); light.changed(); }
        session.update(); refreshMaster(); press(target.id,key,`${target.title} · ${label}`);
      },'secondary'));
    }
    return keys;
  }
  function zonePanel(root) {
    if (zone.transport===TRANSPORT.IR) {
      const g=light.groups.find(g=>g.n===zone.n);
      function changed(key,label) {
        light.changed(); session.update(); refreshMaster(); press(zone.id,key,`${zone.title} · ${label}`);
      }
      root.append(powerButton('Питание зоны «'+zone.title+'»',()=>{
        g.on=Number(!g.on);
        changed(g.on?'on':'off',g.on?'Вкл.':'Выкл.');
      },()=>Boolean(g.on)),el('p','subtle ir-note','Только команды ИК · без показаний яркости'));
      const keys=irSteps(zone);
      const palette=el('div','ir-colors'); palette.setAttribute('role','group'); palette.setAttribute('aria-label','Цвет ИК-света');
      for (const [key,label,color] of irColors) {
        const btn=button('',()=>{
          g.c=color;
          for (const b of palette.children) b.classList.toggle('swatch-applied',b===btn);
          changed(key,label);
        },'ir-swatch');
        btn.setAttribute('aria-label',label);
        btn.style.setProperty('--swatch',color); btn.classList.toggle('swatch-applied',g.c===color); palette.append(btn);
      }
      root.append(keys,palette); return;
    }
    const panel=el('div','instrument'); root.append(panel);
    controls=createStudioControls(panel,{world,groups:light.groups,onChange:event=>{light.changed();session.update();refreshMaster();commands(event);}});
    controls.open({slug:transportSlug[zone.transport],group:zone.n,title:zone.title},{fixedGroup:true,centerPower:true});
  }
  // ---------------------------------------------------------------- живая плата
  function setLiveLabel(text, cls) {
    const el = $('live-state');
    if (!el) return;
    el.textContent = text;
    el.className = 'preview-label' + (cls ? ' ' + cls : '');
  }
  const AC_MODE_NAMES = ['cool', 'dry', 'auto', 'heat', 'fan'];
  const AC_FAN_NAMES = ['auto', 'low', 'med', 'high'];
  function liveContext(event) {
    const groupN = event && Number.isInteger(Number(event.group)) && Number(event.group) >= 1 && Number(event.group) <= 8
      ? Number(event.group) : 0;
    const g = groupN ? light.groups.find(x => x.n === groupN) : null;
    return {
      ac: live.ac,
      lustre: {
        on: world.lustre.on !== false,
        mode: world.lustre.mode,
        c: world.lustre.c,
        br: world.lustre.br ?? 100,
        temp: world.lustre.temp ?? 100,
      },
      bindings: live.binds,
      group: groupN,
      groupOn: g ? Boolean(g.on) : undefined,
      wledMinBright: 40,
      wledRestoreBright: live.wledSavedBri,
    };
  }
  function masterBrightnessPaths() {
    const paths = [];
    for (const g of light.groups) {
      if (g.n >= 1 && g.n <= 5 && g.on) paths.push(`/group/set?id=${GROUP_BOARD_IDS[g.n]}&bri=${Math.round(g.br)}`);
    }
    if (world.lustre.on !== false) {
      const bri = Math.round(world.lustre.br ?? 100);
      if (world.lustre.mode === 'rgb' && /^#[0-9a-f]{6}$/i.test(world.lustre.c || '')) {
        const c = hexToRgb(world.lustre.c);
        paths.push(`/chandelier/set?mode=rgb&r=${c.r}&g=${c.g}&b=${c.b}&bri=${bri}`);
      } else {
        paths.push(`/chandelier/set?mode=white&temp=50&bri=${bri}`);
      }
    }
    return paths;
  }
  const CONTINUOUS_KEYS = new Set(['bright', 'bri', 'hue', 'temp', 'brightness', 'temperature', 'stage', 'state']);
  function coalesceKey(ev) {
    if (!ev) return null;
    if (ev.slug === 'carrier' && (ev.key === 'temperature' || ev.key === 'mode' || ev.key === 'fan' || ev.key === 'stage' || ev.key === 'state')) {
      return 'carrier::state';
    }
    // Склеиваем как ползунки, так и быстрые повторные тапы вкл/выкл одной и той же зоны на 3D-сцене:
    // если пользователь тапнул по зоне несколько раз подряд, в эфир уходит актуальное состояние, а не хвост!
    if (CONTINUOUS_KEYS.has(ev.key)) return `${ev.slug || ''}:${ev.group ?? ''}:${ev.key}`;
    if (ev.key === 'power' || ev.key === 'on' || ev.key === 'off') {
      return `${ev.slug || ''}:${ev.group ?? ''}:power`;
    }
    return null;
  }
  let liveMutatedAt = 0;
  let livePollingPromise = null;
  async function pushLive(event) {
    if (!liveOn) return;
    liveMutatedAt = Date.now();
    if (liveTimer) { clearTimeout(liveTimer); liveTimer = null; }
    // Склеиваем промежуточные значения ползунков (яркость/цвет/температура):
    // если в очереди уже ждёт такой же ползунок той же зоны — заменяем на свежее значение,
    // чтобы не копить хвост устарев��их HTTP-запросов на несколько секунд.
    const ck = coalesceKey(event);
    if (ck) {
      const idx = liveQueue.findIndex(item => coalesceKey(item) === ck);
      if (idx >= 0) liveQueue[idx] = event;
      else liveQueue.push(event);
    } else {
      liveQueue.push(event);
    }
    if (liveBusy) return;
    liveBusy = true; live.sending = true;
    try {
      // ESP8266 — однопоточный веб-сервер под PIO_FRAMEWORK_ARDUINO_LWIP2_LOW_MEMORY:
      // два одновременных TCP-соединения к плате бьют по lwIP pbuf и режут пакеты!
      // Поэтому если прямо сейчас в полёте фоновый опрос, дожидаемся его (~40..90 мс)
      // и только потом шлём команды в чистый канал.
      if (livePollingPromise) {
        try { await livePollingPromise; } catch {}
      }
      while (liveQueue.length) {
        const ev = liveQueue.shift();
        let paths = [];
        try {
          if (ev && ev.slug === 'lighting' && ev.key === 'brightness') paths = masterBrightnessPaths();
          else paths = mapEvent(ev, liveContext(ev));
        } catch (err) { paths = []; }
        if (!paths.length) { live.lastSend = { paths: [], ok: false, text: 'нет команды для платы' }; continue; }
        const res = await sendPaths(boardBase, paths);
        live.lastSend = { paths, ok: res.ok, text: res.results.map(r => r.text).filter(Boolean).join(' | ').slice(0, 160) };
        liveMutatedAt = Date.now();
      }
    } finally {
      live.sending = false; liveBusy = false;
    }
    scheduleLiveRefresh(2300);
  }
  let lastRefreshAt = 0;
  function scheduleLiveRefresh(delay = 0) {
    if (!liveOn) return;
    if (liveTimer) clearTimeout(liveTimer);
    liveTimer = setTimeout(() => { liveTimer = null; refreshLiveState(false, false); }, delay);
  }
  function applyLiveState(st) {
    // Защита от гонки: если пользователь только что отправил команду, не откатываем UI устаревшим опросом.
    if (liveBusy || liveQueue.length) return;
    live.online = Boolean(st.ok);
    live.error = st.error || '';
    live.groups = st.groups || null;
    live.ac = st.ac || live.ac;
    live.binds = keepPrevBinds(live.binds, st);
    if (st.bindsOk === true) live.bindsKnown = true;
    live.irKeys = (st.irKeysOk !== false && Array.isArray(st.irKeys)) ? st.irKeys : live.irKeys;
    live.status = st.status || '';
    live.wled = st.wled || null;
    live.tv = st.tv || null;
    live.lustreKnown = Boolean(st.lustre && st.lustre.known);
    live.lustreOffline = lustreOfflineFromStatus(st.status);
    if (live.status) {
      if (/хлопки:\s*слушаю/i.test(live.status)) live.clapOn = true;
      else if (/хлопки:\s*выключены/i.test(live.status)) live.clapOn = false;
      const cb = $('clap-toggle');
      if (cb && cb !== document.activeElement) cb.checked = live.clapOn;
    }
    if (st.tv && typeof st.tv.on === 'boolean') {
      const toshiba = tvs.get('toshiba');
      if (toshiba && (Date.now() >= toshibaPowerHoldUntil || st.tv.on === toshiba.on)) {
        if (st.tv.on === toshiba.on) toshibaPowerHoldUntil = 0;
        toshiba.on = st.tv.on;
      }
    }
    if (!st.ok) { setLiveLabel('Плата не отвечает', 'offline'); return; }
    setLiveLabel('Пульт на связи', 'online');
    // Кондиционер: состояние с платы (последнее отправленное прошивкой).
    const ac = st.ac;
    if (ac && !acCommitTimer) {
      carrier.powered = Boolean(ac.on);
      carrier.temperature = ac.t;
      climate.mode = AC_MODE_NAMES[ac.mode] || 'cool';
      climate.fan = AC_FAN_NAMES[ac.fan] || 'auto';
      saveLocalAc();
      carrierSync?.();
    }
    // Группы света: состояние с платы (радио/WLED/ИК/люстра).
    // Для MiBoxer 1-4 переводим номер группы платы в слой 3D (M2 <-> слой 3, M3 <-> слой 2).
    if (st.groups) {
      for (const g of light.groups) {
        const boardN = toBoardGroup(g.n);
        if (boardN < 1 || boardN > 7) continue;
        const bg = st.groups[GROUP_BOARD_IDS[boardN]];
        if (!bg) continue;
        g.on = bg.on ? 1 : 0;
        if (boardN === 5) {
          const wledBri = st.wled && Number.isFinite(st.wled.bri) ? st.wled.bri : bg.bri;
          g.br = Math.max(0, Math.min(255, wledBri));
          if (st.wled) g.on = st.wled.on ? 1 : 0;
          if (g.on && g.br > 40) rememberWledBri(g.br);
        } else if (boardN <= 4) {
          g.br = bg.bri;
          g.c = hueToHex(bg.hue);
        }
      }
      // Также синхронизируем статус люстры из groups.LU, когда полного опроса /chandelier.json не было
      // (например, при lightOnly-опросе после хлопков!).
      if ((!st.lustre || !st.lustre.known) && st.groups.LU) {
        world.lustre.on = Boolean(st.groups.LU.on);
      }
    }
    if (st.lustre && st.lustre.known) {
      world.lustre.on = st.lustre.on;
      // Когда люстра выключена (r=g=b=ww=cw=0), прошивка возвращает mode='unknown', bri=null:
      // НЕ затираем сохранённый цвет/режим/яркость владельца в world.lustre, чтобы при следующем
      // включении с главной или вкладки «Освещение» вернулся именно его цвет!
      if (st.lustre.mode === 'rgb' || st.lustre.mode === 'white') {
        world.lustre.mode = st.lustre.mode;
        if (Number.isFinite(st.lustre.temp)) world.lustre.temp = st.lustre.temp;
        if (st.lustre.mode === 'rgb') world.lustre.c = rgbToHex(st.lustre.r, st.lustre.g, st.lustre.b);
        else world.lustre.c = (world.lustre.temp ?? 100) < 35 ? '#ffd9a0' : (world.lustre.temp ?? 100) > 65 ? '#f0f6ff' : '#ffffff';
        if (Number.isFinite(st.lustre.bri) && st.lustre.bri > 0) world.lustre.br = Math.max(1, st.lustre.bri);
        if (st.lustre.mode === 'rgb') rememberLustreRgb(world.lustre.c, world.lustre.br);
      }
    }
    // Пересчитываем режим экрана (off / night / normal) по реальному состоянию с платы:
    // так хлопки (2 хлопка -> ночник, 2 хлопка -> свет, 3 хлопка -> всё выкл) сразу меняют 3D-сцену и кнопки!
    const allOff = light.groups.every(g => !g.on) && world.lustre.on === false;
    const onlyNightWled = light.groups.every(g => g.n === 5 ? (g.on && g.br <= 45) : !g.on) && world.lustre.on === false;
    if (allOff) {
      if (light.mode() !== 'off') light.off();
    } else if (onlyNightWled) {
      if (light.mode() !== 'night') light.night();
    } else {
      light.changed();
    }
    saveLastLight();
    session.update();
    refreshMaster();
    refreshDevices();
    controls?.refresh?.();
  }
  async function refreshLiveState(includeChandelier = false, full = true) {
    if (!liveOn || liveBusy || liveQueue.length || livePollingPromise) return;
    const startedAt = Date.now();
    const run = (async () => {
      try {
        // После обычных команд света опрашиваем ТОЛЬКО /groups.json + WLED (20 мс вместо 7 ручек на 500 мс),
        // чтобы не забивать однопоточный веб-сервер ESP8266 перед следующим нажатием владельца!
        const useLightPoll = !full && !includeChandelier && (live.bindsKnown || live.binds.length > 0);
        const st = await fetchBoardState(boardBase, {
          includeChandelier,
          includeIrKeys: false,
          lightOnly: useLightPoll,
          tvBridgeBase: useLightPoll ? '' : DEFAULT_TV_BRIDGE,
        });
        if (liveMutatedAt > startedAt) return;
        if (useLightPoll) {
          st.ac = live.ac;
          st.binds = live.binds;
          st.irKeys = live.irKeys;
          st.status = live.status;
          st.tv = live.tv;
        } else {
          lastRefreshAt = Date.now();
        }
        applyLiveState(st);
      } catch (err) {
        live.online = false; live.error = String(err); setLiveLabel('Плата не отвечает', 'offline');
      }
    })();
    livePollingPromise = run;
    try { await run; } finally { if (livePollingPromise === run) livePollingPromise = null; }
  }
  function initLive() {
    if (!liveOn) {
      setLiveLabel('Демо', '');
      $('wled-link')?.setAttribute('hidden', '');
      $('settings-link')?.setAttribute('hidden', '');
      syncRpiScreen(null);
      return;
    }
    setLiveLabel('Ищу плату…', '');
    // Сначала быстро читаем /groups.json и /bind/list (по очереди, плата однопоточная:
    // параллельные запросы её веб-сервер ставит в очередь с паузой до 2 с),
    // чтобы 3D-комната и ИК-подсветки ожили сразу, не дожидаясь /chandelier.json (~2.8 с).
    // Полный опрос запускаем ТОЛЬКО после этого быстрого шага — без двух одновременных запросов.
    const quick = path => fetch(`${boardBase}${path}`, {cache: 'no-store'})
      .then(r => r.ok ? r.json() : null)
      .catch(() => null);
    let quickRows = null;
    const bootPoll = quick('/groups.json').then(rows => {
      quickRows = rows;
      return quick('/bind/list');
    }).then(list => {
      if (Array.isArray(list) && !live.bindsKnown) {
        live.binds = list.filter(r => r && typeof r.key === 'string' && typeof r.target === 'string').map(r => ({key: r.key, target: r.target}));
        live.bindsKnown = true;
      }
      if (Array.isArray(quickRows) && !live.groups) {
        const map = {};
        for (const r of quickRows) if (r && r.id) map[r.id] = r;
        applyLiveState({ok: true, groups: map, ac: live.ac, binds: live.binds, irKeys: live.irKeys, status: live.status, wled: live.wled, tv: live.tv, lustre: {known: false}});
      }
      lightingSync?.();
    }).catch(() => {}).finally(() => {
      if (livePollingPromise === bootPoll) livePollingPromise = null;
    });
    livePollingPromise = bootPoll;
    bootPoll.then(() => {
      lastRefreshAt = Date.now();
      // На первом старте один раз опрашиваем и /chandelier.json (includeChandelier=true),
      // чтобы плата обновила chandelierLast и кнопка люстры сразу показала реальное состояние!
      refreshLiveState(true, true);
    });
    // Лёгкий опрос (/groups.json + WLED, ~25 мс) каждые 4 с, чтобы изменения от хлопков
    // отображались в 3D-пульте почти сразу, а полный опрос (/status/fast + мост ТВ) — раз в 28 с.
    // Параллельный опрос ПК (:8099/api/monitors) отключён по решению владельца:
    // мониторы ASUS и BenQ в 3D остаются включёнными.
    // На старте читаем живой статус HDMI-экрана камер на Raspberry Pi и подгружаем живой скриншот (с автообновлением каждые 2 часа)!
    syncRpiScreen(null);
    const refreshRpiWallpaper = () => {
      try {
        if (localStorage.getItem('studio-app.wall.rpi')) return; // пользовательские обои не затираем
      } catch {}
      camera.wallpaper('rpi', `/api/rpi-screenshot.webp?t=${Date.now()}`).catch(() => {});
    };
    refreshRpiWallpaper();
    setInterval(() => {
      if (!document.hidden) refreshRpiWallpaper();
    }, 2 * 3600 * 1000);
    setInterval(() => {
      // Не дёргаем плату фоновым HTTP-опросом первые 2.2 с после отправки команды,
      // чтобы 2-я и 3-я пачки IR1 в irCeilingTick() уходили в 100% радиотишине без входящих TCP-пакетов!
      if (!document.hidden && !liveBusy && !liveQueue.length && (Date.now() - liveMutatedAt > 2200)) {
        const dueFull = Date.now() - lastRefreshAt > 28000;
        refreshLiveState(false, dueFull);
        if (dueFull && !rpiScreen.busy) syncRpiScreen(null);
      }
    }, 4000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !liveBusy && !liveQueue.length) refreshLiveState(false, false);
    });
  }

  function render(focus=true) {
    if (screen==='home') {
      const h = Math.round($('scene').getBoundingClientRect().height);
      if (h >= 130) $('app').style.setProperty('--home-scene-h', `${h}px`);
    }
    controls?.close(); controls=null; lightingSync=null; carrierSync=null; clearAcCommit();
    $('app').dataset.screen=screen; $('home').hidden=screen!=='home'; $('detail').hidden=screen==='home';
    $('back-button').hidden=screen==='home';
    $('back-button').setAttribute('aria-label',({devices:'К приборам',lighting:'К освещению'})[trail.at(-1)?.screen] ?? 'К общему виду');
    $('title').textContent=screen==='zone'?zone.title:names[screen]; $('subtitle').textContent=screen==='zone'?'Зона света':subtitles[screen]??'';
    const root=$('detail'); root.replaceChildren();
    root.scrollTop = 0; $('home').scrollTop = 0;
    if (screen==='arrangement') {
      session.furniture.edit(root,stage.querySelector('canvas'),camera,back);
      wallpaperEditor(root,camera);
    }
    else if (screen==='lighting') lightingPanel(root);
    else if (screen==='devices') devicesPanel(root);
    else if (screen==='zone') zonePanel(root);
    else if (['philips','toshiba','carrier'].includes(screen)) remotePanel(root,screen);
    refreshMaster(); refreshDevices(); if (focus) $('title').focus({preventScroll:true});
  }
  function frame() {
    const canvas=stage.querySelector('canvas'), aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
    if (screen==='zone') {
      const lamp=zone.transport===TRANSPORT.LU;
      camera.select(lamp ? {kind:'lustre',index:0} : zone.n);
      camera.go(lamp ? 0 : stopOfGroup(zone.n),zonePose(world,zone.n,aspect));
      return;
    }
    const index=world.devices.findIndex(d=>deviceOf(d)?.remote===screen);
    if (index>=0) {
      camera.select({kind:'device',index});
      camera.go(STOPS.findIndex(s=>s.key===(screen==='carrier'?'konditsioner':'televizory')),devicePose(world.devices[index],world.room,aspect));
      return;
    }
    camera.select(null);
    if (screen==='lighting') {
      // Мягкий внешний доворот для обзора света (потолочные панели, WLED и бас-ловушки):
      camera.orbitTo({yaw: 0.26, tilt: 0.10, scale: 0.98, ms: 440});
    } else if (screen==='devices') {
      // Внешний разворот к левой стене с Toshiba/Philips, Carrier и монитором DEXP над дверью:
      camera.orbitTo({yaw: 0.84, tilt: 0.05, scale: 0.96, ms: 440});
    } else if (screen==='arrangement') {
      camera.orbitTo({yaw: 0.12, tilt: 0.20, scale: 1.0, ms: 440});
    } else {
      camera.home();
    }
  }
  function navigate(next, group) {
    const trigger=group?`[data-open="zone-${group.n}"]`:screen==='home' && next==='carrier'?'[data-quick="carrier"]':`[data-open="${next}"]`;
    trail.push({screen,trigger,scrollTop:$('detail').scrollTop});
    screen=next; zone=group ?? null; render(); frame();
    $('detail').scrollTop = 0; window.scrollTo(0,0);
  }
  function back() {
    if (screen==='home' && camera.hasOperator) {
      camera.home(); $('back-button').hidden=true;
      stage.querySelector('canvas').focus({preventScroll:true});
      return;
    }
    const previous=trail.pop(); if (!previous) return;
    if (screen==='arrangement') session.furniture.close();
    screen=previous.screen; zone=null; render(false); frame();
    $('detail').scrollTop = previous.scrollTop ?? 0;
    document.querySelector(previous.trigger)?.focus({preventScroll:true});
  }
  addEventListener('resize', () => {
    if (screen === 'home') {
      const h = Math.round($('scene').getBoundingClientRect().height);
      if (h >= 130) $('app').style.setProperty('--home-scene-h', `${h}px`);
    }
  }, {passive: true});
  $('back-button').addEventListener('click',back);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('preset-dialog').open) back();});
  render(false);
  requestAnimationFrame(() => {
    if (screen === 'home') {
      const h = Math.round($('scene').getBoundingClientRect().height);
      if (h >= 130) $('app').style.setProperty('--home-scene-h', `${h}px`);
    }
  });
  initLive();
  $('app').setAttribute('aria-busy','false');
  window.__studioApp = {diagnostics:()=>({screen,profile,live:{on:liveOn,online:live.online,error:live.error,lastSend:live.lastSend},tvPower:Object.fromEntries([...tvs].map(([slug,tv])=>[slug,tv.on])),mode:light.mode(), lights:light.capture(), atmosphere:{mode:atmo.mode,level:atmo.level,glow:atmo.glow,accent:atmo.accentRgb}, camera:camera.diagnostics(), ledger:structuredClone(ledger)})};
  window.addEventListener('pagehide',event=>{if(!event.persisted) { stopAtmosphere(); ambient.dispose(); camera.dispose(); }});
}
start().catch(error=>{
  $('app').setAttribute('aria-busy','false');
  $('scene-view').replaceChildren(el('p','subtle','Не удалось открыть 3D-студию. Перезагрузите страницу.'));
  console.error(error);
});
