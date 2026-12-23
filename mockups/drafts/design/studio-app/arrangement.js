import {workstation} from './workstation.js';
import {chairs} from './chairs.js';
import {lounge} from './lounge.js';
import {tvWall} from './tv-wall.js';
import {speaker} from './speakers.js';
import {microphone} from './microphone.js';

// Baseline footprints in centimetres: label, x, y, width, depth. Unmeasured positions are adjustable.
const items = {
  rugDesk:['Ковёр у стола',46,78,228,150], rugSofa:['Ковёр у дивана',54,288,150,228],
  desk:['Рабочий стол',90,34,140,60], sofa:['Диван',190,305,100,200],
  // Upright cushions: seat footprint, not the square fabric dimensions.
  valbjorgA:['IKEA ВАЛЬБЬЁРГ · красная 50×50 · у окна',235,316,30,54],
  mattram:['IKEA MATTRAM · клетка 40×40 · в центре',238,383,27,44],
  valbjorgB:['IKEA ВАЛЬБЬЁРГ · красная 50×50 · у входа',235,440,30,54],
  cougar:['Cougar Speeder Ergonomic',128,124,64,64], tesoro:['Tesoro Zone Balance F710',218,197,64,64],
  lack:['IKEA LACK',2,353,55,90], avaL:['AVA у окна · слева',33.5,39.5,33,41], avaR:['AVA у окна · справа',253.5,39.5,33,41],
  mic:['Neumann TLM 103 · стойка',239,261,44,44],
  krkA:['KRK у окна',6,263,36,34], krkB:['KRK у двери',6,498,36,34],
  dexp:['Экран Raspberry Pi',133,562,54,13]
};
const cushion=id=>id==='mattram'||id==='valbjorgA'||id==='valbjorgB';
const key='studio-app.furniture.v1';
const draftKey=key+'.draft';
// Positive angles turn toward the listening position (for dexp: downward tilt angle in degrees toward the floor).
const angles={avaL:25,avaR:25,krkA:10,krkB:10,cougar:0,tesoro:0,mic:90,dexp:14};
const fullTurn=id=>id==='cougar'||id==='tesoro'||id==='mic';
const angleLimits=id=>id==='dexp'?[-5,35]:fullTurn(id)?[-180,180]:[0,45];
function pose(id,degrees=angles[id]) {
  const [,x,y,w,d]=items[id], cx=x+w/2, cy=y+d/2;
  const turn=(degrees??0)*Math.PI/180*(id==='avaL'||id==='krkB'?-1:1);
  const c=Math.cos(turn), s=Math.sin(turn);
  // AVA: fixed tweeter XY. KRK: fixed tweeter X and cabinet centre Y.
  const px=id.startsWith('ava')?cx+14*s:id.startsWith('krk')?42-15.35*c:cx;
  const py=id.startsWith('ava')?74-14*c:cy;
  const ac=Math.abs(c), as=Math.abs(s);
  return {cx,cy,px,py,c,s,turn,rx:(w*ac+d*as)/2,ry:(d*ac+w*as)/2};
}
export function createFurniture(room, redraw) {
  let saved={}, draft, events, active;
  const parts=[];
  let dirty=true;
  function limits(id,degrees) {
    if (id === 'dexp') {
      // Поперёк вдоль стены двери (±90 см), по высоте от потолка (±25 см; дефолт = 11 см от потолка), наклон (-5°..+35°).
      return [[-90, 90], [-25, 11]];
    }
    const {px,py,rx,ry}=pose(id,degrees);
    if (cushion(id)) {
      const [,x,y,,length]=items.sofa;
      return [[x+rx-px,x+76-px-rx],[y+ry-py,y+length-py-ry]];
    }
    return [[Math.ceil(rx-px),Math.floor(room.W-px-rx)],[Math.ceil(ry-py),Math.floor(room.L-py-ry)]];
  }
  const clamp=(v,[lo,hi])=>Math.max(lo,Math.min(hi,Math.round(v)));
  function placement(id,[x,y,a=angles[id]]) {
    const angle=id in angles?clamp(a,angleLimits(id)):undefined;
    const ranges=limits(id,angle);
    const pair=[clamp(x,ranges[0]),clamp(y,ranges[1])];
    return angle===undefined?pair:[...pair,angle];
  }
  function restore(storageKey) {
    let data;
    try { data=JSON.parse(localStorage.getItem(storageKey)); }
    catch { return; }
    if (!data || typeof data!=='object' || Array.isArray(data)) return;
    const state={};
    for (const id of Object.keys(items)) {
      const pair=data?.[id];
      if (Array.isArray(pair) && [2,3].includes(pair.length) && pair.every(Number.isFinite))
        state[id]=placement(id,pair);
    }
    return state;
  }
  saved=restore(key)??{};
  draft=restore(draftKey); // Also display unfinished changes on the home screen.
  function build({box,bakedBox,flat,addMesh,geometries,THREE,monitor}) {
    parts.length=0;
    tvWall({box,flat,addMesh,geometries,THREE,room});
    dirty=true;
    // One shared soft contact patch, independent of the baked floor UVs.
    const patch=new THREE.PlaneGeometry(1,1);
    geometries.add(patch);
    const shadow=new THREE.ShaderMaterial({
      transparent:true, depthWrite:false,
      vertexShader:`varying vec2 v; void main(){v=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 v; void main(){vec2 p=abs(v); float d=length(max(p-.52,0.));
        gl_FragColor=vec4(.025,.018,.04,.42*(1.-smoothstep(.05,.48,d)));}`
    });
    patch.addEventListener('dispose',()=>shadow.dispose());
    const cylinder=new THREE.CylinderGeometry(1,1,1,48);
    const shapes=new Map();
    // Sample the fillet densely, leaving planar spans as single quads.
    function shell(width,depth,height,r,curve) {
      const key=[width,depth,height,r,curve].join(':');
      if (shapes.has(key)) return shapes.get(key);
      const n=curve?13:5, g=new THREE.BoxGeometry(2,2,2,n,n,n);
      const p=g.attributes.position, v=new THREE.Vector3(), core=new THREE.Vector3();
      const half=new THREE.Vector3(width/2,depth/2,height/2);
      for (let i=0;i<p.count;i++) {
        v.fromBufferAttribute(p,i);
        for (const k of ['x','y','z']) {
          const a=Math.abs(v[k]), h=half[k];
          const edge=curve ? .68 : 1/n;
          core[k]=Math.sign(v[k])*(h-r)*Math.min(1,a/edge);
          v[k]=Math.sign(v[k])*Math.max(0,(a-edge)/(1-edge));
        }
        v.normalize();
        g.attributes.normal.setXYZ(i,v.x,v.y,v.z);
        v.multiplyScalar(r).add(core);
        const u=v.x/half.x, z=v.z/half.z;
        if (curve==='back') {
          v.y+=1.8*z-3.4*u*u-1.3*Math.exp(-((z+.55)**2)*10);
          v.x*=.87+.12*Math.cos(3*z)-.07*z;
        } else if (curve==='seat') {
          v.z+=1.7*u*u-.8*(1-u*u)*Math.cos(v.y/half.y*1.5);
          v.x*=1-.09*(v.y/half.y)**2;
        }
        p.setXYZ(i,v.x,v.y,v.z);
      }
      if (curve) g.computeVertexNormals();
      shapes.set(key,g); geometries.add(g); return g;
    }
    geometries.add(cylinder);
    const dark='#24252e', black='#14141a';
    for (const [id,[,x,y,w,d]] of Object.entries(items)) {
      const hit={kind:'furniture',id};
      if (!id.startsWith('rug') && !cushion(id) && id !== 'dexp') {
        const foot=addMesh(patch,shadow);
        foot.scale.set(w*1.27,d*1.27,1);
        foot.position.set(x+w/2,y+d/2,.88);
        foot.raycast=()=>{};
        keep(foot);
      }
      function keep(mesh,extra={}) { parts.push({id,mesh,origin:mesh.position.clone(),rotX:mesh.rotation.x,rotation:mesh.rotation.z,material:mesh.material,...extra}); }
      function block(a,b,z,width,depth,h,color=dark,curve='') {
        const mesh=box([x+a,x+a+width,y+b,y+b+depth,z,z+h],flat(color),hit);
        const min=Math.min(width,depth,h);
        if (min>=1) {
          const soft=id==='tesoro'||id==='cougar'||id==='sofa';
          const radius=Math.min(min*.46,soft?5:1.45);
          mesh.geometry=shell(width,depth,h,radius,curve);
          mesh.scale.setScalar(1);
        }
        keep(mesh);
        return mesh;
      }
      function round(a,b,z,r,h,color,front=false) {
        const mesh=addMesh(cylinder,flat(color),hit);
        mesh.position.set(x+a,y+b,z); mesh.scale.set(r,h,r);
        // Apply yaw in world space so vertical cylinders remain upright.
        mesh.rotation.order='ZXY';
        if (!front) mesh.rotation.x=Math.PI/2;
        else if (id.startsWith('krk')) mesh.rotation.z=Math.PI/2;
        keep(mesh);
        return mesh;
      }
      if (cushion(id) || id.startsWith('rug') || id==='sofa' || id==='lack') {
        lounge({id,block,round,w,d,black,dark,keep,bakedBox,box,flat,THREE,geometries,hit,x,y});
      } else if (id==='cougar'||id==='tesoro') {
        chairs({id,x,y,w,d,THREE,geometries,addMesh,flat,keep,hit});
      } else if (id==='desk') {
        workstation({x,y,THREE,geometries,addMesh,flat,keep,hit,block,round,w,d,black,dark,monitor:(mesh,width,height,kind)=>{
          monitor(mesh,width,height,kind); parts.at(-1).material=mesh.material;
        },top:()=>block(0,0,65.5,w,d,3.5,'#55565a')});
      } else if (id==='mic') {
        microphone({THREE,addMesh,flat,keep,geometries,hit,x,y,w,d});
      } else if (id==='dexp') {
        // DEXP DF24N1T (54×32 см) над дверью посередине (x=133..187, центр 160 см),
        // отступ от потолка 11 см (верх z = H - 11 = 239, низ z = 207, центр шарнира z = 223),
        // задняя стенка на кронштейне в 10 см от стены двери (wallB y=575 -> задняя стенка y=565, лицевая панель y=562),
        // перевёрнут вверх ногами (серый нижний бортик #a3a7ae шириной 2.1 см находится СВЕРХУ у потолка!),
        // наклонён вниз в сторону пола (регулируется ползунком «Наклон» в расстановке).
        const topZ = room.H - 11, monH = 32, pivotZ = topZ - monH / 2, backY = room.L - 10;
        // Настенный кронштейн (база на стене y=575 + штанга 10 см + шарнир VESA):
        const wallPlate = box([x + w/2 - 7, x + w/2 + 7, room.L - 1.4, room.L - 0.1, pivotZ - 5.5, pivotZ + 5.5], flat('#1c1e26'), hit);
        keep(wallPlate, {mountFixed:true});
        const arm = box([x + w/2 - 2.1, x + w/2 + 2.1, backY, room.L - 1.2, pivotZ - 2.0, pivotZ + 2.0], flat('#252833'), hit);
        keep(arm, {mountFixed:true});
        const vesa = box([x + w/2 - 5.5, x + w/2 + 5.5, backY - 0.3, backY + 0.9, pivotZ - 5.0, pivotZ + 5.0], flat('#20232d'), hit);
        keep(vesa, {mountFixed:true});

        // Основной корпус и экран (лицевая грань смотрит в комнату -Y -> faceSlot = 3, рамка 0.8 см):
        const body = box([x, x + w, backY - 3, backY, topZ - monH, topZ], flat(black), hit);
        monitor(body, w, monH, 'rpi', 3, 'rpi', 0.8);
        keep(body, {tilts:true, pivotY:backY - 1.5, pivotZ});

        // Перевёрнутый серый алюминиевый бортик DEXP DF24N1T сверху у потолка (толщина 2.15 см по Z, чуть выступает вперёд):
        const greyChin = box([x - 0.08, x + w + 0.08, backY - 3.22, backY - 2.65, topZ - 2.15, topZ + 0.06], flat('#a4a8b0'), hit);
        keep(greyChin, {tilts:true, pivotY:backY - 1.5, pivotZ});
        // Тёмный логотип-штрих DEXP по центру серого бортика + мини-индикатор питания:
        const logoMark = box([x + w/2 - 2.6, x + w/2 + 2.6, backY - 3.28, backY - 3.20, topZ - 1.32, topZ - 0.82], flat('#353842'), hit);
        keep(logoMark, {tilts:true, pivotY:backY - 1.5, pivotZ});
      } else {
        const ava=id.startsWith('ava');
        if (ava) block(0,0,0,w,d,1.5,'#bbb6ac');
        speaker({ava,block,round,black,flat,addMesh,keep,THREE,geometries,hit,x,y,w,d});
      }
    }
    for (const part of parts) {
      part.rotX=part.mesh.rotation.x;
      part.rotation=part.mesh.rotation.z;
      part.origin.copy(part.mesh.position);
      part.tint=part.material===shadow?shadow:flat('#8faaff');
    }
  }
  function apply() {
    if (!dirty) return;
    dirty=false;
    const poses={}, layout=draft??saved;
    const [sx,sy]=layout.sofa??[0,0];
    for (const part of parts) {
      const {id,mesh,origin,rotX,rotation,material,tint}=part;
      const [dx,dy,a]=layout[id]??[0,0];
      if (id === 'dexp') {
        // dx = сдвиг поперёк вдоль стены двери (см), dy = сдвиг по высоте Z (см), a = наклон вниз к полу (°)
        const tiltDeg = a ?? angles.dexp;
        const rad = -tiltDeg * Math.PI / 180; // вокруг оси X: верхний край наклоняется в комнату (-Y) и вниз (-Z)
        if (part.tilts) {
          const uy = origin.y - part.pivotY, uz = origin.z - part.pivotZ;
          const cy = Math.cos(rad), sy2 = Math.sin(rad);
          mesh.position.set(origin.x + dx, part.pivotY + uy * cy - uz * sy2, part.pivotZ + dy + uy * sy2 + uz * cy);
          mesh.rotation.set(rotX + rad, 0, rotation);
        } else {
          mesh.position.set(origin.x + dx, origin.y, origin.z + dy);
          mesh.rotation.set(rotX, 0, rotation);
        }
        mesh.material = id === active ? tint : material;
        continue;
      }
      const {cx,cy,px,py,c,s,turn}=poses[id]??=pose(id,a);
      const u=origin.x-cx, v=origin.y-cy;
      mesh.position.set(px+dx+c*u-s*v,py+dy+s*u+c*v,origin.z);
      if (cushion(id)) { mesh.position.x+=sx; mesh.position.y+=sy; }
      mesh.rotation.z=rotation+turn;
      mesh.material=id===active?tint:material;
    }
  }
  function close() {
    events?.abort();
    try { localStorage.removeItem(draftKey); } catch { /* Storage disabled. */ }
    draft=active=null; dirty=true; redraw();
  }
  function edit(root,canvas,camera,back) {
    events=new AbortController(); draft??=structuredClone(saved);
    root.innerHTML=`<div class="placement">
      <select id="item" aria-label="Предмет"></select>
      <label><span>Поперёк</span> <input id="place-x" type="range"><output></output></label>
      <label><span>Вдоль</span> <input id="place-y" type="range"><output></output></label>
      <label><span>Внутрь</span><input id="place-angle" type="range" step="1"><output></output></label>
      <div><button type="button" id="place-reset">Сбросить предмет</button><button type="button" id="place-save">Сохранить</button></div>
      <p role="status">Черновик остаётся после обновления. «Назад» отменяет изменения расстановки.</p></div>`;
    const select=root.querySelector('select'), sliders=[...root.querySelectorAll('input:not(#place-angle)')];
    const angle=root.querySelector('#place-angle'), status=root.querySelector('p');
    let pending=false, error='';
    try { pending=localStorage.getItem(draftKey)!==null; } catch { /* Storage disabled. */ }
    for (const [id,[label]] of Object.entries(items)) select.add(new Option(label,id));
    function refresh() {
      dirty=true;
      active=select.value;
      status.textContent=error ? error : pending
        ? 'Черновик сохранён в браузере. После обновления он останется; «Сохранить» закрепит его, «Назад» отменит.'
        : 'Положения сохранены в браузере и остаются после обновления страницы.';
      angle.parentElement.hidden=!(active in angles);
      angle.previousElementSibling.textContent=active==='dexp'?'Наклон':fullTurn(active)?'Поворот':'Внутрь';
      sliders[1].previousElementSibling.textContent=active==='dexp'?'Высота':'Вдоль';
      [angle.min,angle.max]=angleLimits(active);
      angle.value=draft[active]?.[2]??angles[active]??0;
      angle.nextElementSibling.value=angle.value+'°';
      angle.setAttribute('aria-valuetext',angle.value+'°');
      const ranges=limits(active,angle.valueAsNumber);
      sliders.forEach((input,i)=>{
        [input.min,input.max]=ranges[i]; input.value=draft[active]?.[i]??0;
        input.nextElementSibling.value=input.value+' см';
      });
      redraw();
    }
    function changed() {
      error='';
      try { localStorage.setItem(draftKey,JSON.stringify(draft)); pending=true; }
      catch { error='Не удалось сохранить черновик в браузере.'; }
      refresh();
    }
    select.onchange=refresh;
    const inputs=[...sliders,angle];
    for (const input of inputs) input.oninput=()=>{ draft[active]=placement(active,inputs.map(s=>s.valueAsNumber)); changed(); };
    root.querySelector('#place-reset').onclick=()=>{ delete draft[active]; changed(); };
    root.querySelector('#place-save').onclick=()=>{
      try { localStorage.setItem(key,JSON.stringify(draft)); }
      catch { status.textContent='Браузер запретил сохранение расстановки.'; return; }
      saved=draft; pending=false; back();
    };
    // Selection observes gestures; it must never intercept the camera's orbit
    // or displace furniture. Placement is owned exclusively by the sliders.
    const pointers=new Map();
    let multi=false;
    canvas.addEventListener('pointerdown',e=>{
      if (e.button!==0) return;
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,moved:false});
      if (pointers.size>1) multi=true;
    },{signal:events.signal});
    canvas.addEventListener('pointermove',e=>{
      const pointer=pointers.get(e.pointerId);
      if (pointer && Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)>7) pointer.moved=true;
    },{signal:events.signal});
    function end(e,canceled=false) {
      const pointer=pointers.get(e.pointerId);
      if (!canceled && !multi && pointer && !pointer.moved &&
          Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)<=7) {
        const rect=canvas.getBoundingClientRect();
        const hit=camera.pick(e.clientX-rect.left,e.clientY-rect.top);
        if (hit?.kind==='furniture' && hit.id in items) { select.value=hit.id; refresh(); }
      }
      pointers.delete(e.pointerId);
      if (!pointers.size) multi=false;
    }
    canvas.addEventListener('pointerup',e=>end(e),{signal:events.signal});
    for (const type of ['pointercancel','lostpointercapture'])
      canvas.addEventListener(type,e=>end(e,true),{signal:events.signal});
    refresh();
  }
  return {build,apply,edit,close};
}
