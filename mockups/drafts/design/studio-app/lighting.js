// Preview state, independent of DOM and transport. No command here claims hardware readback.
// All preview light layers participate; this does not invent absolute IR commands.
const adjustable = new Set([1, 2, 3, 4, 5, 6, 7]);
const nightLevel = 42; // Preview nightlight level (~wledMinBright 40).
const lampKeys = ['on', 'br', 'mode', 'c', 'temp'];
const isLevel = (v, max) => Number.isInteger(v) && v >= 0 && v <= max;
const isColor = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const isPower = v => [0, 1, false, true].includes(v);

function validSnapshot(value) {
  if (!value || !Array.isArray(value.groups) || value.groups.length !== 7 || !value.lustre) return false;
  const n = new Set(value.groups.map(g => g?.n));
  if (n.size !== 7 || !value.groups.every(g => g && isLevel(g.n, 7) && g.n > 0 && isLevel(g.br, 255) && isColor(g.c) && isPower(g.on))) return false;
  const l = value.lustre;
  if (value.zeroMix !== undefined) {
    const bases = value.zeroMix;
    if (!bases || typeof bases !== 'object' || Array.isArray(bases)) return false;
    const active = value.groups.filter(g => adjustable.has(g.n) && g.on);
    if (Object.keys(bases).length !== active.length + Number(l.on !== false) ||
        active.some(g => g.br !== 0 || !isLevel(bases[g.n],255)) ||
        (l.on !== false && (l.br !== 0 || !isLevel(bases.lustre,100)))) return false;
  }
  if (value.night !== undefined && (value.night !== true || l.on !== false ||
    !value.groups.every(g => g.n === 5 ? g.on && g.br === nightLevel : !g.on))) return false;
  return [true, false, null].includes(l.on) && (l.br === undefined || isLevel(l.br, 100)) &&
    (l.c === undefined || isColor(l.c)) && (l.mode === undefined || ['white', 'rgb'].includes(l.mode));
}

export function loadPresets(raw) {
  try {
    const entries = JSON.parse(raw);
    if (Array.isArray(entries)) for (const entry of entries) {
      const snapshot = entry?.snapshot;
      if (snapshot?.night !== true || !Array.isArray(snapshot.groups)) continue;
      const strip = snapshot.groups.find(g => g?.n === 5);
      if (strip?.br === 5 || strip?.br === 10) strip.br = nightLevel;
    }
    return Array.isArray(entries) ? entries.filter(p => typeof p?.name === 'string' && p.name.trim() && p.name.length <= 32 && validSnapshot(p.snapshot)).slice(0, 12) : [];
  } catch { return []; }
}

export function createLighting(world, source) {
  const groups = source.map(g => ({...g, br:g.br ?? 255}));
  let state = 'normal', stored, mix = null;
  const capture = () => ({...(state === 'night' ? {night:true} : {}),
    ...(mix?.level === 0 && mix.initial ? {zeroMix:Object.fromEntries(mix.rows.map(r => [r.id,r.base]))} : {}),
    groups:groups.map(({n, on, c, br}) => ({n, on, c, br})),
    lustre:Object.fromEntries(lampKeys.filter(k => Object.hasOwn(world.lustre, k)).map(k => [k, world.lustre[k]]))});
  function restore(snapshot) {
    const source = new Map(snapshot.groups.map(g => [g.n, g]));
    for (const g of groups) Object.assign(g, source.get(g.n));
    for (const k of lampKeys) {
      if (Object.hasOwn(snapshot.lustre, k)) world.lustre[k] = snapshot.lustre[k];
      else delete world.lustre[k];
    }
    mix = null;
    if (snapshot.zeroMix) {
      mix = balance();
      for (const row of mix.rows) row.base = snapshot.zeroMix[row.id];
      mix.initial = Math.round(Math.max(0,...mix.rows.map(r => r.base * 100 / r.max)));
    }
  }
  // Подсветка студии (группы 1..7) и люстра живут раздельно в памяти возврата:
  // включение/выключение одной люстры в темноте или в ночнике НЕ затирает снимок подсветки (ИК, MiBoxer, WLED),
  // а сама люстра возвращается по кнопке «Свет» только если горела в цветном режиме (mode === 'rgb');
  // яркий белый (mode === 'white') гасится ночником/выкл, но обратно общим «Светом» не зажигается!
  const isNightGroupsOnly = () => groups.every(g => g.n === 5 ? (Boolean(g.on) && Number(g.br) <= 45) : !g.on);
  const hasWorkingGroupLight = () => groups.some(g => g.on) && !isNightGroupsOnly();
  const hasGroupLight = () => groups.some(g => g.on);
  const hasLight = () => hasGroupLight() || world.lustre.on !== false;
  function saveWorking() {
    if (!hasWorkingGroupLight()) {
      if (stored && stored.lustre) {
        if (world.lustre.on !== false && world.lustre.mode === 'rgb') {
          stored.lustre = Object.fromEntries(lampKeys.filter(k => Object.hasOwn(world.lustre, k)).map(k => [k, world.lustre[k]]));
        } else {
          stored.lustre.on = false;
        }
      }
      return;
    }
    const snap = capture();
    if (snap.lustre && snap.lustre.mode !== 'rgb') snap.lustre.on = false;
    stored = snap;
  }
  function blackout(mode) {
    if (state === 'normal') saveWorking();
    for (const g of groups) g.on = 0;
    world.lustre.on = false;
    if (mode === 'night') {
      const strip = groups.find(g => g.n === 5);
      Object.assign(strip, {on:1, br:nightLevel});
    } else if (stored) {
      // Full off must not leave the night level as the working level.
      for (const g of groups) g.br = stored.groups.find(v => v.n === g.n).br;
    }
    state = mode;
    mix = null;
  }
  function active() {
    const rows = groups.filter(g => adjustable.has(g.n) && g.on).map(g => ({id:g.n, max:255, object:g}));
    if (world.lustre.on !== false) rows.push({id:'lustre', max:100, object:world.lustre});
    return rows;
  }
  function balance() {
    const rows = active();
    const peak = Math.max(0, ...rows.map(r => (r.object.br ?? r.max) * 100 / r.max));
    return {initial:Math.round(peak), level:Math.round(peak), rows:rows.map(r => ({...r, base:r.object.br ?? r.max}))};
  }
  function setMaster(percent) {
    if (state === 'night' || !Number.isFinite(percent)) return false;
    mix ??= balance();
    if (!mix.rows.length) return false;
    mix.level = Math.min(100, Math.max(0, Math.round(percent)));
    for (const {object, max, base} of mix.rows) {
      // Keep the original ratios even when moving back up from zero.
      object.br = Math.min(max, Math.round(mix.initial ? base * mix.level / mix.initial : max * mix.level / 100));
    }
    return true;
  }
  function apply(value) {
    if (!validSnapshot(value)) return false;
    if (state === 'normal') saveWorking();
    restore(value);
    state = value.night ? 'night' : hasLight() ? 'normal' : 'off';
    if (state === 'normal') saveWorking();
    return true;
  }
  function changed() {
    const wasNight = state === 'night';
    mix = null;
    if (!hasLight()) {
      state = 'off';
    } else if (isNightGroupsOnly() && world.lustre.on === false) {
      state = 'night';
    } else {
      state = 'normal';
      if (!wasNight || hasWorkingGroupLight()) saveWorking();
    }
  }
  function restoreWorking() {
    if (stored) {
      const prevLu = Object.fromEntries(lampKeys.filter(k => Object.hasOwn(world.lustre, k)).map(k => [k, world.lustre[k]]));
      restore(stored);
      // Если лю��тра в снимке не должна зажигаться (была выкл или белая), сохраняем её сохранённые настройки цвета/яркости при on:false.
      if (stored.lustre.on === false || stored.lustre.mode !== 'rgb') {
        Object.assign(world.lustre, prevLu, {on: false});
      }
    } else {
      for (const g of groups) g.on = 1;
      if (world.lustre.mode !== 'rgb') world.lustre.on = false;
    }
    state = 'normal';
  }
  function tap() {
    if (state === 'off' || (state === 'normal' && !hasLight())) {
      restoreWorking();
    } else blackout('off');
    return state;
  }
  function on() {
    restoreWorking();
    return state;
  }
  function off() {
    blackout('off');
    return state;
  }
  if (hasLight()) {
    if (isNightGroupsOnly() && world.lustre.on === false) state = 'night';
    else saveWorking();
  } else state = 'off';
  return {groups, capture, apply, changed, tap, on, off, night:() => blackout('night'), mode:() => state,
    stored:() => stored ? structuredClone(stored) : null,
    loadStored:snap => { if (validSnapshot(snap) && !snap.night) { const cp = structuredClone(snap); if (cp.lustre && cp.lustre.mode !== 'rgb') cp.lustre.on = false; stored = cp; return true; } return false; },
    master:() => ({value:mix?.level ?? balance().level, enabled:state !== 'night' && active().length > 0}), setMaster};
}
