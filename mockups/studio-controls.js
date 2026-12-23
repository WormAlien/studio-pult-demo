// Local preview only. The shell owns the title, close button and room redraw.
import { GROUPS, TRANSPORT } from './drafts/carousel/presets.js';
import { hexToHue, hueToHex } from './drafts/carousel/cards.js';
import { createLustreModel } from './drafts/carousel/lustre.js';

const radios = GROUPS.filter(g => g.transport === TRANSPORT.RADIO);
const ALL = 'Все группы MiBoxer';
const mixed = Symbol('mixed');
// Preserve the inactive scale within this preview session, not in room snapshots.
const lustreModels = new WeakMap();
let temperatureByColor;
function temperatureOf(color) {
  if (!temperatureByColor) {
    const model = createLustreModel();
    temperatureByColor = new Map(Array.from({length:101}, (_, temp) => {
      model.set({mode:'white',temp});
      return [model.hex(),temp];
    }));
  }
  return temperatureByColor.get(color);
}
function common(rows, read) {
  const first = rows.length ? read(rows[0]) : null;
  return rows.every(g => read(g) === first) ? first : mixed;
}
function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function row(label, ...children) {
  const el = node('div', 'sc-row');
  el.append(node('span', 'sc-label', label), ...children);
  return el;
}
function strip(...children) {
  const el = node('div', 'sc-strip'); el.append(...children); return el;
}
function grid(...children) {
  const el = node('div', 'sc-grid'); el.append(...children); return el;
}
function disclosure(label, ...children) {
  const details = node('details', 'sc-details'); details.append(node('summary','',label), ...children); return details;
}
// Physical key IDs are kept intact (remote + key). The two TVs do not use the same IDs.
const tvKeys = {
  toshiba: {
    input:'input', volume:['vol_down','vol_up'], channel:['ch_down','ch_up'], prefix:'nav_', digit:'num_',
    extras:[['Меню и каналы',[['home','Главная'],['exit','Выход'],['guide','Телегид'],['ch_list','Список каналов'],
      ['mic','Микрофон'],['subtitle','Субтитры'],['text','Телетекст'],['play_pause','Пуск / пауза']]],
      ['Приложения',[['app_free','FREE'],['app_sports','SPORTS'],['app_ytmusic','YouTube Music'],['app_netflix','Netflix'],
        ['app_prime','Prime Video'],['app_youtube','YouTube'],['app_ivi','Иви'],['app_okko','Okko'],['app_megogo','MEGOGO']]]],
    colorPrefix:'color_',
  },
  philips: {
    input:'source', volume:['voldown','volup'], channel:['chminus','chplus'], prefix:'', digit:'num',
    extras:[['Меню и входы',[['options','Опции'],['find','Поиск'],['adjust','Настройка'],['exit','Выход'],
      ['pc','Вход ПК'],['av','Вход AV'],['format','Формат экрана'],['info','Информация'],['subtitle','Субтитры'],['text','Телетекст']]],
      ['Воспроизведение',[['rew','Перемотка назад'],['play','Пуск'],['pause','Пауза'],['stop','Стоп'],['ffwd','Перемотка вперёд']]]],
    colorPrefix:'',
  },
};

/** open({slug,group?,title}, {centerPower?}); group=0 or omitted selects all MiBoxer groups.
 * onSelect(target) reports a user group selection, not a command. onChange fires
 * after a local edit with {slug,group?,key,value,label,patch?}; no I/O or readback.
 */
export function createStudioControls(root, {world, groups, onChange, onSelect, irBindings = {rows:null}}) {
  root.classList.add('studio-controls');
  let target, lifetime, refresh = [];
  function listen(el, event, fn) { el.addEventListener(event, fn, {signal:lifetime.signal}); }
  function bind(fn) { refresh.push(fn); fn(); }
  function changed(key, value, label, patch) {
    const event = {...target, key, value, label};
    if (patch) event.patch = {...patch};
    refresh.forEach(fn => fn());
    onChange?.(event);
  }
  function button(key, label, activate, selected) {
    const b = node('button', 'sc-key', label); b.type = 'button'; b.dataset.key = key;
    listen(b, 'click', activate);
    if (selected) bind(() => b.setAttribute('aria-pressed', String(selected())));
    return b;
  }
  function command(key, label, face = label) {
    const b = button(key, face, () => changed(key,null,label));
    if (face !== label) b.setAttribute('aria-label', label);
    return b;
  }
  function powerButton(activate, read) {
    const b = button('power', null, activate);
    b.classList.add('sc-power');
    b.setAttribute('aria-label','Питание');
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns,'svg'), path = document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
    path.setAttribute('d','M12 3v8m4.9-5.2a8 8 0 1 1-9.8 0'); svg.append(path); b.append(svg);
    if (read) bind(() => {
      const value = read();
      if (typeof value === 'boolean') b.setAttribute('aria-pressed',String(value));
      else b.removeAttribute('aria-pressed');
    });
    return b;
  }
  function range(key, label, max, read, write, describe, {fallback = 0, commitUnset = false} = {}) {
    const wrap = node('label', 'sc-range');
    const info = node('span', 'sc-range-head');
    const out = node('span', 'sc-value'); info.append(node('span', 'sc-label', label), out);
    const input = node('input'); input.type = 'range'; input.min = 0; input.max = max;
    input.dataset.key = key; input.setAttribute('aria-label', label);
    bind(() => {
      const value = read();
      const text = value === mixed ? 'Разные' : value == null ? 'Не задано' : describe(value);
      input.value = value == null || value === mixed ? fallback : value;
      input.setAttribute('aria-valuetext', text);
      input.dataset.known = String(value != null && value !== mixed);
      input.style.setProperty('--sc-pos', `${Number(input.value) / max * 100}%`);
      out.textContent = text;
    });
    const commit = () => write(Number(input.value));
    listen(input, 'input', commit);
    if (commitUnset) {
      // A native range emits no input when the user selects its existing fallback position.
      const unset = () => input.dataset.known === 'false';
      listen(input, 'click', () => { if (unset()) commit(); });
      const signal = lifetime.signal;
      listen(input, 'pointerup', event => {
        // Chromium touch may suppress click. Let the native range handle touch end first.
        if (event.pointerType === 'touch' && unset()) setTimeout(() => {
          if (!signal.aborted && unset()) commit();
        },0);
      });
      listen(input, 'keydown', event => {
        if (unset() && ((event.key === 'Home' && input.value === input.min) ||
                       (event.key === 'End' && input.value === input.max))) commit();
      });
    }
    wrap.append(info, input); return wrap;
  }
  function power(read, write, centered) {
    if (centered) return powerButton(() => {
      // A mixed group or the untouched, lit baked chandelier can be switched off.
      const on = read() === false;
      write(on ? 'on' : 'off',on,on ? 'Вкл.' : 'Выкл.');
    },read);
    return row('Питание', strip(...[[true,'on','Вкл.'],[false,'off','Выкл.']].map(([v,key,label]) =>
      button(key, label, () => write(key, v, label), () => read() === v))));
  }
  function groupPicker() {
    const sel = node('select', 'sc-select'); sel.setAttribute('aria-label','Группа MiBoxer');
    for (const [n, title] of [[0,ALL], ...radios.map(r => [r.n,r.title])]) {
      const opt = node('option', '', title); opt.value = n; sel.append(opt);
    }
    sel.value = target.group ?? 0;
    listen(sel,'change',() => {
      target = {...target, group:Number(sel.value), title:sel.selectedOptions[0].textContent};
      refresh.forEach(fn => fn()); onSelect?.({...target});
    });
    root.append(row('Группа', sel));
  }
  function renderGroup(radio, fixedGroup, centerPower) {
    if (radio && !fixedGroup) groupPicker();
    const ids = GROUPS.filter(g => g.transport === (radio ? TRANSPORT.RADIO : TRANSPORT.WLED)).map(g => g.n);
    const rows = () => groups.filter(g => ids.includes(g.n) && (!target.group || g.n === target.group));
    function set(key, value, label, patch) {
      rows().forEach(g => Object.assign(g,patch)); changed(key,value,label,patch);
    }
    root.append(power(() => common(rows(),g => Number(g.on) > 0), (k,v,l) => set(k,v,l,{on:Number(v)}),centerPower));
    root.append(range('bright','Яркость',100,() => common(rows(),g => Math.round((g.br ?? 255) / 255 * 100)),
      v => set('bright',v,'Яркость',{br:Math.round(v * 255 / 100)}), v => `${v}%`));
    if (!radio) {
      // WLED_PRESET_WORK / WLED_PRESET_VIBE in src/config.h. The scene has no preset data.
      root.append(row('Пресет ленты',strip(...[['preset-work','Рабочий'],['preset-vibe','Вайб']].map(([k,l]) =>
        button(k,l,() => changed(k,null,l))))));
      return;
    }
    const color = () => common(rows(),g => g.c?.toLowerCase());
    const hue = () => { const c = color(); return c === mixed || c == null ? c : /^#(..)\1\1$/.test(c) ? null : hexToHue(c); };
    root.append(range('hue','Оттенок',359,hue,v => set('hue',v,'Оттенок',{c:hueToHex(v)}), v => `${v}°`,{commitUnset:true}),
      button('white','Белый свет',() => set('white',true,'Белый свет',{c:'#ffffff'}),() => color() === '#ffffff'));
  }
  function renderLustre(centerPower) {
    const light = world.lustre;
    if (!lustreModels.has(light)) lustreModels.set(light,createLustreModel());
    const lamp = lustreModels.get(light);
    // The renderer treats the untouched baked chandelier as white.
    const mode = () => light.mode ?? 'white';
    bind(() => {
      const c = light.c?.toLowerCase();
      if (!c || (mode() === lamp.state().mode && c === lamp.hex())) return;
      if (mode() === 'rgb') lamp.set({mode:'rgb',hue:hexToHue(c) % 360});
      else {
        const temp = temperatureOf(c);
        if (temp != null) lamp.set({mode:'white',temp});
      }
    });
    const apply = (k,v,l,patch) => { Object.assign(light,patch); changed(k,v,l,patch); };
    const tone = (key,value,label,mode) => {
      lamp.set(key === 'hue' || key === 'temp' ? {mode,[key]:value} : {mode});
      apply(key,value,label,{mode,c:lamp.hex()});
    };
    root.append(power(() => light.on, (k,v,l) => apply(k,v,l,{on:v}),centerPower),
      range('bri','Яркость',100,() => light.br, v => apply('bri',v,'Яркость',{br:v}),v => `${v}%`,{fallback:100,commitUnset:true}),
      row('Режим',strip(...[['white','Белый'],['rgb','Цвет']].map(([k,l]) =>
        button(k,l,() => tone(k,k,l,k),() => mode() === k)))));
    const temp = range('temp','Температура света',100,() => mode() === 'white' && light.c ? lamp.state().temp : null,
      v => tone('temp',v,'Температура света','white'),v => lamp.tempWord(v),{fallback:lamp.state().temp,commitUnset:true});
    const hue = range('hue','Оттенок',359,() => mode() === 'rgb' && light.c ? lamp.state().hue : null,
      v => tone('hue',v,'Оттенок','rgb'),v => `${v}°`,{fallback:lamp.state().hue,commitUnset:true});
    bind(() => { temp.hidden = mode() !== 'white'; hue.hidden = mode() !== 'rgb'; });
    root.append(temp,hue);
  }
  function tvPower() { return powerButton(() => changed('power',null,'Питание')); }
  function renderTV(spec, centerPower) {
    if (centerPower) root.append(tvPower());
    const top = centerPower ? [] : [command('power','Питание')];
    root.append(strip(...top,command(spec.input,'Источник'),command('menu','Меню')));
    const pad = node('div','sc-pad'); pad.setAttribute('role','group'); pad.setAttribute('aria-label','Навигация');
    for (const [position,label,face] of [['up','Вверх','↑'],['left','Влево','←'],['ok','ОК','ОК'],['right','Вправо','→'],['down','Вниз','↓']]) {
      const b = command(position === 'ok' ? position : spec.prefix + position,label,face);
      b.style.gridArea = position; pad.append(b);
    }
    const back = command('back','Назад','↶'); back.style.gridArea = 'back'; pad.append(back);
    const side = node('div','sc-rockers');
    for (const [name,ids] of [['Громкость',spec.volume],['Канал',spec.channel]]) {
      const block = node('div','sc-rocker'); block.append(node('span','sc-label',name),
        strip(command(ids[0],name+' −','−'),command(ids[1],name+' +','+'))); side.append(block);
    }
    const nav = node('div','sc-tv-nav'); nav.append(pad,side); root.append(nav);
    const more = disclosure('Другие клавиши');
    const addSet = (title,keys) => more.append(node('p','sc-caption',title),grid(...keys.map(([k,l]) => command(k,l))));
    addSet('Каналы',[...Array.from({length:10},(_,i) => { const d = String((i+1)%10); return [spec.digit+d,d]; })]);
    for (const [title,keys] of spec.extras) addSet(title,keys);
    addSet('Функции',[['mute','Без звука'], ...[['red','Красная'],['green','Зелёная'],['yellow','Жёлтая'],['blue','Синяя']].map(([k,l]) => [spec.colorPrefix+k,l])]);
    root.append(more);
  }
  function renderCarrier() {
    root.append(row('Питание',command('power','Вкл. / выкл.')),
      row('Температура',strip(command('temp_down','Понизить температуру','−'),command('temp_up','Повысить температуру','+'))));
    // A choice is an intent, not the last measured (or last transmitted) AC state.
    const choice = (key,label,values) => {
      const select = node('select','sc-select'); select.dataset.key = key; select.setAttribute('aria-label',label);
      for (const [v,l] of [['','Выбрать'], ...values]) { const opt = node('option','',l); opt.value = v; select.append(opt); }
      listen(select,'change',() => {
        if (!select.value) return;
        const v = select.value, name = select.selectedOptions[0].textContent; select.value = '';
        changed(key,v,label+': '+name);
      });
      root.append(row(label,select));
    };
    choice('mode','Режим',[['auto','Авто'],['cool','Охлаждение'],['dry','Осушение'],['heat','Обогрев'],['fan','Вентиляция']]);
    choice('fan','Скорость обдува',[['auto','Авто'],['low','Низкая'],['med','Средняя'],['high','Высокая']]);
    const keys = [['swing_vertical','Качание жалюзи'],['swing_horizontal','Горизонтальное качание'],
      ['sleep','Сон'],['turbo','Турбо'],['led','Подсветка дисплея'],
      ['timer_on','Таймер включения'],['timer_off','Таймер выключения'],['follow_me','Датчик пульта'],
      ['my_mode','Мой режим']];
    root.append(disclosure('Другие клавиши',grid(...keys.map(([k,l]) => command(k,l)))));
  }
  function renderIRGroup() {
    const group=GROUPS.find(g=>g.n===target.group && g.transport===TRANSPORT.IR);
    const keys=irBindings.rows?.filter(r=>r.target===group?.id);
    if(keys?.length) root.append(grid(...keys.map(r=>command(r.key,r.key))));
    else root.append(node('p','sc-empty',keys?'У этой ИК-группы нет привязанных кнопок.':'ИК-кнопки группы не загружены.'));
    const file=node('input'); file.type='file'; file.accept='.json,application/json';
    const picker=node('label','sc-import','Открыть список привязок');picker.append(file);
    const hint=node('p','sc-caption','Локальный JSON из /bind/list. Ничего не отправляется на плату.');
    root.append(picker,hint);
    const signal=lifetime.signal;
    listen(file,'change',async()=>{
      const selected=file.files[0];if(!selected)return;
      try {
        if(selected.size>16384)throw Error();
        const rows=JSON.parse(await selected.text());
        if(!Array.isArray(rows)||rows.length>16||rows.some(r=>typeof r?.key!=='string'||!r.key.trim()||typeof r.target!=='string'))throw Error();
        if(signal.aborted)return;
        irBindings.rows=rows;open(target,{compact:root.dataset.compact==='true'});
      }catch{if(!signal.aborted){hint.textContent='Не удалось прочитать привязки. Нужен JSON-массив из /bind/list.';file.value='';}}
    });
  }
  function close() {
    lifetime?.abort(); refresh = []; target = null; root.replaceChildren();
  }
  function open(next,{compact=false,fixedGroup=false,centerPower=false}={}) {
    close(); target = {...next}; lifetime = new AbortController();
    root.dataset.compact=String(compact);
    if(compact && target.slug==='philips') {
      if (centerPower) root.append(tvPower());
      const top = centerPower ? [] : [command('power','Вкл. / выкл.')];
      root.append(grid(...top,command(tvKeys.philips.volume[0],'Не дать уснуть')));
    } else if(compact && (Object.hasOwn(tvKeys,target.slug)||target.slug==='carrier')) {
      const ac=target.slug==='carrier';const keys=ac?['temp_down','temp_up']:tvKeys[target.slug].volume;
      if (centerPower && !ac) root.append(tvPower());
      const top = centerPower && !ac ? [] : [command('power','Питание','⏻')];
      root.append(strip(...top,command(keys[0],ac?'Понизить температуру':'Громкость −','−'),
        node('span','sc-quick-label',ac?'Температура':'Громкость'),command(keys[1],ac?'Повысить температуру':'Громкость +','+')));
    } else if (target.slug === 'miboxer' && (target.group == null || target.group === 0 || radios.some(r => r.n === target.group))) {
      target.group ??= 0; renderGroup(true,fixedGroup,centerPower);
    } else if (target.slug === 'wled') {
      target.group = GROUPS.find(g => g.transport === TRANSPORT.WLED).n; renderGroup(false,false,centerPower);
    } else if (target.slug === 'lustre') renderLustre(centerPower);
    else if (target.slug === 'carrier') renderCarrier();
    else if (Object.hasOwn(tvKeys,target.slug)) renderTV(tvKeys[target.slug],centerPower);
    else if (target.slug === 'ir') renderIRGroup();
  }
  return {open, close, refresh:()=>refresh.forEach(fn=>fn())};
}
