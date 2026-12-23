// Shared camera: one view owns drawing, orbit and flight for the lifetime of an app.
import {createBakedRoomView} from '../../room-baked.js?v=2112g';
import {framedOverview, orbitPose, flightPose} from '../../studio-flight.js?v=1812g';

export async function createCamera(session, ring, pick, bakedUrl, {transparent=false, directionalCutaway=false}={}) {
  const wrap = document.createElement('div');
  const canvas = document.createElement('canvas');
  wrap.className = 'atelier-stage';
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Модель студии. Стрелки вращают, Escape — общий вид.');
  wrap.append(canvas);
  const background = getComputedStyle(document.documentElement).getPropertyValue('--stage-bg').trim() || '#17191c';
  const view = await createBakedRoomView(canvas, {quality:'studio', background, bakedUrl, transparent, directionalCutaway, furniture:session.furniture, screenImages:session.screenImages, monitors:session.monitors ?? session.world?.monitors});
  const {room} = session.world;
  const center = [room.W/2, room.L/2, room.H/2];
  const closest = .28;
  let options = {yaw:0, tilt:0, scale:1, browse:true, zoom:false, canOrbit:() => true, canZoom:() => true, canPan:() => false};
  let yaw = 0, tilt = 0, zoomScale = 1, width = 320, height = 230, stop = -1;
  let raf = 0, inertiaRaf = 0, orbitRaf = 0, drag = null, selection = null, disposed = false;
  let velYaw = 0, velTilt = 0, inertiaPrevAt = 0;
  function stopOrbitAnim() {
    if (orbitRaf) { cancelAnimationFrame(orbitRaf); orbitRaf = 0; }
  }
  function stopInertia() {
    if (inertiaRaf) { cancelAnimationFrame(inertiaRaf); inertiaRaf = 0; }
    velYaw = 0; velTilt = 0; inertiaPrevAt = 0;
  }
  function clampTilt(nextTilt) {
    return operator ? Math.max(-1.5, Math.min(1.5, nextTilt))
                    : Math.max(-.27, Math.min(.61, nextTilt));
  }
  function startInertia(vYaw, vTilt) {
    stopInertia();
    if (disposed || reduced.matches || raf || !editable() || !options.canOrbit()) return;
    const maxYaw = 11.5, maxTilt = 4.2;
    velYaw = Math.max(-maxYaw, Math.min(maxYaw, vYaw));
    velTilt = Math.max(-maxTilt, Math.min(maxTilt, vTilt));
    if (Math.hypot(velYaw, velTilt) < 0.04) { velYaw = 0; velTilt = 0; return; }
    inertiaPrevAt = 0;
    function step(now) {
      if (disposed || raf || drag || pinch || !editable() || !options.canOrbit()) {
        stopInertia();
        return;
      }
      // Первый кадр после отпускания может прийти через большую паузу (GPU/touch commit):
      // не режем скорость на первом тике, а начинаем отсчёт честного dt со следующего кадра!
      if (!inertiaPrevAt) {
        inertiaPrevAt = now;
        inertiaRaf = requestAnimationFrame(step);
        return;
      }
      const dt = Math.min(0.05, Math.max(0.001, (now - inertiaPrevAt) / 1000));
      inertiaPrevAt = now;
      yaw += velYaw * dt;
      const nextTilt = clampTilt(tilt + velTilt * dt);
      if (nextTilt !== tilt + velTilt * dt) velTilt *= 0.25;
      tilt = nextTilt;
      const decayYaw = Math.exp(-2.35 * dt);
      const decayTilt = Math.exp(-3.6 * dt);
      velYaw *= decayYaw;
      velTilt *= decayTilt;
      pose = manualPose();
      draw();
      if (Math.hypot(velYaw, velTilt) < 0.012) {
        stopInertia();
        return;
      }
      inertiaRaf = requestAnimationFrame(step);
    }
    inertiaRaf = requestAnimationFrame(step);
  }
  const touches = new Map();
  let pinch = null;
  let pan = [0,0,0];

  let anchor = null;
  let operator = null;
  const editable = () => stop < 0 || options.inspectDetails;
  const canZoom = () => options.zoom && editable() && !raf && options.canOrbit() && options.canZoom();
  const canPan = () => editable() && !raf && options.canOrbit() && options.canPan();
  const dimensions = [room.W,room.L,room.H];
  const ray = (az,el) => [Math.cos(az)*Math.cos(el),Math.sin(az)*Math.cos(el),Math.sin(el)];
  function clearance(point,dir) {
    return Math.min(...dir.map((n,i) => Math.abs(n)<1e-8 ? Infinity : ((n>0 ? dimensions[i]-1 : 1)-point[i])/n));
  }
  function baseManualPose() {
    if (operator) return {...operator, az:operator.az+yaw, el:-tilt, fov:78*zoomScale};
    if (stop<0 || !anchor) return overview();
    const {target,pivot,radius}=anchor;
    const az=target.az+yaw, el=Math.max(-1.54,Math.min(1.54,target.el+tilt));
    const outward=ray(az,el).map(n=>-n);
    const distance=Math.min(radius*zoomScale,clearance(pivot,outward));
    return {...target,az,el,eye:pivot.map((n,i)=>n+distance*outward[i])};
  }
  function manualPose() {
    const base=baseManualPose();
    return {...base,eye:base.eye.map((v,i)=>v+pan[i])};
  }
  function touchCenter() {
    const [a,b]=touches.values();
    return {x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  }
  function movePair() {
    const next=touchCenter();
    if (canPan()) {
      const dx=next.x-pinch.center.x, dy=next.y-pinch.center.y;
      pan=pinch.pan.map((v,i)=>Math.max(-dimensions[i]/2,Math.min(dimensions[i]/2,
        v+pinch.unit*(dx*pinch.right[i]+dy*pinch.up[i]))));
    }
    if (canZoom()) zoomTo(pinch.scale*pinch.distance/Math.max(1,touchDistance()));
    pose=manualPose(); invalidate();
  }
  function beginPair() {
    // Freeze screen axes and scale for the gesture. Pointer events arrive one
    // finger at a time; incremental conversion would drift on symmetric pinch.
    const distance=anchor?.radius ?? Math.hypot(...pose.eye.map((v,i)=>v-center[i]-pan[i]));
    const {az,el}=pose, ca=Math.cos(az),sa=Math.sin(az),se=Math.sin(el),ce=Math.cos(el);
    return {distance:Math.max(1,touchDistance()),scale:zoomScale,center:touchCenter(),pan:pan.slice(),
      unit:2*distance*Math.tan(pose.fov*Math.PI/360)/height,
      right:[-sa,ca,0],up:[-ca*se,-sa*se,ce]};
  }
  function touchDistance() {
    const [a,b] = touches.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // Centre the projected room, keeping the actual orbit pivot and radius fixed.
  // The renderer mirrors X, so positive azimuth points screen-right.
  function compose(orbit) {
    if (!options.overviewInset) return orbit;
    const inset = Math.min(height * .16, options.overviewInset());
    const focal = height / (2*Math.tan(orbit.fov*Math.PI/360));
    let {az,el}=orbit;
    for (let pass=0;pass<4;pass++) {
      const ca=Math.cos(az),sa=Math.sin(az),ce=Math.cos(el),se=Math.sin(el);
      let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
      for (const x of [0,room.W]) for (const y of [0,room.L]) for (const z of [0,room.H]) {
        const dx=x-orbit.eye[0],dy=y-orbit.eye[1],dz=z-orbit.eye[2];
        const along=dx*ca+dy*sa, scale=focal/(along*ce+dz*se);
        const u=(dy*ca-dx*sa)*scale, v=(along*se-dz*ce)*scale;
        l=Math.min(l,u); r=Math.max(r,u); t=Math.min(t,v); b=Math.max(b,v);
      }
      az+=Math.atan((l+r)/(2*focal))/ce;
      el-=Math.atan((t+b-inset)/(2*focal));
    }
    return {...orbit,az,el};
  }
  function projectedMargins(pose) {
    const inset=options.overviewInset?Math.min(height*.16,options.overviewInset()):0;
    const focal=height/(2*Math.tan(pose.fov*Math.PI/360));
    const dx=Math.cos(pose.az)*Math.cos(pose.el),dy=Math.sin(pose.az)*Math.cos(pose.el),dz=Math.sin(pose.el);
    const flat=Math.hypot(dx,dy);
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
    for (const x of [0,room.W]) for (const y of [0,room.L]) for (const z of [0,room.H]) {
      const px=x-pose.eye[0],py=y-pose.eye[1],pz=z-pose.eye[2];
      const depth=px*dx+py*dy+pz*dz;
      const u=width/2+focal*(dx*py-dy*px)/flat/depth;
      const v=height/2-focal*(flat*pz-dz*(px*dx+py*dy)/flat)/depth;
      l=Math.min(l,u);r=Math.max(r,u);t=Math.min(t,v);b=Math.max(b,v);
    }
    return [l,width-r,t-inset,height-b];
  }
  // Keep the room as large as a fixed orbit radius allows: fit the projected
  // box across all headings and tilt limits once per layout, never per drag
  // frame, so an orbit never changes the zoom distance.
  let fitted = null;
  function cornerExtent(pose) {
    const norm=Math.hypot(...pose.eye.map((v,i)=>v-center[i]));
    const out=pose.eye.map((v,i)=>(v-center[i])/norm);
    const az=Math.atan2(out[1],out[0]),right=[-Math.sin(az),Math.cos(az),0];
    const up=[-out[2]*Math.cos(az),-out[2]*Math.sin(az),Math.hypot(out[0],out[1])];
    const tan=Math.tan(pose.fov*Math.PI/360),aspect=width/height;
    const dot=(a,b)=>a.reduce((sum,n,i)=>sum+n*b[i],0);
    let worst=0;
    for (const x of [0,room.W]) for (const y of [0,room.L]) for (const z of [0,room.H]) {
      const v=[x-pose.eye[0],y-pose.eye[1],z-pose.eye[2]];
      worst=Math.max(worst,Math.max(Math.abs(dot(v,right))/aspect,Math.abs(dot(v,up)))/(-dot(v,out)*tan));
    }
    return worst;
  }
  function fitScale(base,offset) {
    const inset = options.overviewInset ? Math.min(height*.16,options.overviewInset()) : 0;
    const key = [width,height,room.W,room.L,room.H,inset].join(':');
    if (fitted?.key === key) return fitted.value;
    let lo=.15,hi=3;
    for (let pass=0;pass<14;pass++) {
      const rs=(lo+hi)/2;
      const scaled={...base,eye:offset.map((v,i)=>center[i]+v*rs)};
      let ok=true;
      for (let step=0;step<24 && ok;step++) for (const t of [-.27,0,.3,.61]) {
        const raw=orbitPose(scaled,room,step*Math.PI/12,t,.5);
        const pose=compose(raw);
        if (Math.min(...projectedMargins(pose))<3 || cornerExtent(raw)>.995) { ok=false; break; }
      }
      if (ok) hi=rs;else lo=rs;
    }
    fitted={key,value:hi};
    return hi;
  }
  function overview() {
    const base = framedOverview(room, width / height);
    const offset = base.eye.map((v,i) => v - center[i]);
    const radiusScale = directionalCutaway ? fitScale(base,offset) : options.scale;
    base.eye = offset.map((v,i) => center[i] + v * radiusScale * Math.max(1,zoomScale));
    const orbit = orbitPose(base, room, yaw, tilt, .5);
    const framed=compose(orbit);
    if (!options.zoom || zoomScale >= 1) return framed;
    // Same heading through the dolly, ending in an eye-level orbit inside the shell.
    const depth = (1 - zoomScale) / (1 - closest);
    const heading = orbit.az + Math.PI;
    const radius = Math.hypot(...orbit.eye.map((v,i) => v-center[i]));
    const roomRadius = Math.min(room.W,room.L) * .29;
    const distance = radius + (roomRadius-radius) * depth;
    const t = depth * depth * (3 - 2 * depth);
    const pitch = -orbit.el + (.08 + tilt*.35 + orbit.el) * t;
    const eye = [center[0]+distance*Math.cos(pitch)*Math.cos(heading),
      center[1]+distance*Math.cos(pitch)*Math.sin(heading),center[2]+distance*Math.sin(pitch)];
    // Ближние стены НЕ должны закрывать кадр, пока камера ещё снаружи: cutaway стен
    // остаётся 1 до реального входа внутрь комнаты (margin > 0). А потолок получает
    // отдельный ранний roofCutaway, чтобы плавно проявляться уже на подлёте.
    const margin = Math.min(eye[0],room.W-eye[0],eye[1],room.L-eye[1],eye[2],room.H-eye[2]);
    const reveal = Math.max(0,Math.min(1,margin/42));
    const roofReveal = Math.max(0, Math.min(1, (margin + 155) / 185));
    return {...orbit, eye, az:orbit.az+(framed.az-orbit.az)*(1-t),
      el:-pitch+(framed.el-orbit.el)*(1-t), fov:58+20*t,
      cutaway:1-reveal*reveal*(3-2*reveal),
      roofCutaway:1-roofReveal*roofReveal*(3-2*roofReveal)};
  }
  let pose = overview(), aim = null, paint = 0;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  // Keep input state synchronous but submit only the last pose before paint.
  // A pending paint must never lock gestures or compete with a flight tick.
  function invalidate() {
    if (!disposed && !paint && !raf) paint = requestAnimationFrame(draw);
  }
  function draw() {
    cancelAnimationFrame(paint); paint = 0;
    if (!disposed) view.render({...pose, mode:pose.cutaway === 1 ? 'perspective-overview' : 'inside'});
  }
  function zoomTo(scale) {
    const next = Math.max(closest, Math.min(1.25, scale));
    if (next === zoomScale) return;
    zoomScale = next; pose = manualPose(); invalidate();
  }
  function resize() {
    const rect = wrap.getBoundingClientRect();
    if (disposed || rect.width < 2 || rect.height < 2) return;
    width = rect.width; height = rect.height; view.resize(width,height);
    if (stop === -1 && !raf) pose = manualPose();
    draw();
  }
  const remove = session.on(() => {
    view.update({...session.world, monitors:session.monitors ?? session.world?.monitors, groups:session.groups, ceilingMode:session.ceilingMode ?? 2, selected:selection, fisheye:0});
    invalidate();
  });
  const observer = new ResizeObserver(resize);
  observer.observe(wrap);

  function orbitTo({yaw:targetYaw = options.yaw, tilt:targetTilt = options.tilt, scale:targetScale = 1, ms = 440} = {}) {
    if (disposed) return false;
    stopInertia();
    stopOrbitAnim();
    if (stop !== -1 || operator) {
      // Если камера была внутри у пульта или на полу — сначала вылетаем наружу сразу в целевой ракурс:
      cancelAnimationFrame(paint); paint = 0;
      cancelAnimationFrame(raf); raf = 0; drag = null; pinch = null; touches.clear();
      operator = null; stop = -1; anchor = null; pan = [0, 0, 0];
      yaw = targetYaw; tilt = clampTilt(targetTilt); zoomScale = Math.max(closest, Math.min(1.25, targetScale));
      const target = manualPose(), from = pose;
      if (reduced.matches) { pose = target; session.update(); draw(); return true; }
      const start = performance.now(), duration = Math.max(320, ms + 120);
      function flyOut(now) {
        const t = Math.max(0, Math.min(1, (now - start) / duration));
        if (t === 1 || reduced.matches) { raf = 0; aim = null; pose = manualPose(); session.update(); draw(); return; }
        pose = flightPose(from, target, t, room);
        draw(); raf = requestAnimationFrame(flyOut);
      }
      raf = requestAnimationFrame(flyOut); session.update(); return true;
    }
    const startYaw = yaw, startTilt = tilt, startScale = zoomScale;
    const dYaw = Math.atan2(Math.sin(targetYaw - startYaw), Math.cos(targetYaw - startYaw));
    const endTilt = clampTilt(targetTilt);
    const endScale = Math.max(closest, Math.min(1.25, targetScale));
    if (reduced.matches || (Math.abs(dYaw) < 1e-4 && Math.abs(endTilt - startTilt) < 1e-4 && Math.abs(endScale - startScale) < 1e-4)) {
      yaw = startYaw + dYaw; tilt = endTilt; zoomScale = endScale;
      pose = manualPose(); draw(); return true;
    }
    const t0 = performance.now();
    const dur = Math.max(240, Math.min(620, ms * (0.65 + 0.35 * Math.min(1, Math.abs(dYaw) / 1.4))));
    function step(now) {
      if (disposed || raf || drag || pinch) { stopOrbitAnim(); return; }
      const p = Math.max(0, Math.min(1, (now - t0) / dur));
      const ease = 1 - Math.pow(1 - p, 3);
      yaw = startYaw + dYaw * ease;
      tilt = startTilt + (endTilt - startTilt) * ease;
      zoomScale = startScale + (endScale - startScale) * ease;
      pose = manualPose();
      draw();
      if (p >= 1) { stopOrbitAnim(); return; }
      orbitRaf = requestAnimationFrame(step);
    }
    orbitRaf = requestAnimationFrame(step);
    return true;
  }

  function go(index, detailPose) {
    if (disposed || (index !== -1 && (!Number.isInteger(index) || !ring.stops[index]))) return false;
    stopInertia();
    stopOrbitAnim();
    cancelAnimationFrame(paint); paint = 0;
    cancelAnimationFrame(raf); raf = 0; drag = null; pinch = null; touches.clear();
    operator = index === -1 ? detailPose ?? null : null;
    pan=[0,0,0];
    if (index === -1) { yaw = operator ? 0 : options.yaw; tilt = operator ? 0 : options.tilt; zoomScale = 1; }
    stop = index;
    anchor=null;
    const shot = detailPose ?? ring.stops[index];
    const target = index < 0 ? manualPose() : {eye:shot.eye.slice(), az:shot.az, el:shot.el, fov:shot.fov ?? 78, cutaway:0};
    const from = pose;
    if(index>=0 && options.inspectDetails) {
      yaw=0; tilt=0; zoomScale=1;
      const forward=ray(target.az,target.el);
      const radius=Math.min(90,clearance(target.eye,forward)*.9);
      anchor={target,radius,pivot:target.eye.map((n,i)=>n+radius*forward[i])};
    }
    function finish() {
      raf = 0; aim = null;
      pose = index < 0 ? manualPose() : target;
      session.update(); draw();
    }
    // A quick reversal should not spend a full shot duration barely moving.
    const travel = Math.hypot(...target.eye.map((v,i) => v-from.eye[i]));
    const turn = Math.abs(Math.atan2(Math.sin(target.az-from.az), Math.cos(target.az-from.az)));
    const span = Math.max(travel/Math.hypot(...center), turn/Math.PI,
      Math.abs(target.el-from.el), Math.abs(target.fov-from.fov)/30, Math.abs(target.cutaway-from.cutaway));
    if (reduced.matches || span < 1e-6 || ring.ms <= 0) { finish(); return true; }
    const duration = ring.ms * Math.min(1, .25 + .75*Math.sqrt(span));
    // Preserve the actual point of regard across interruptions: cutaway can
    // reach one mid-flight, even when the lens isn't aimed at the centre yet.
    const focus = p => {
      const distance=p.cutaway===1 ? Math.hypot(...p.eye.map((v,i)=>v-center[i])) : 80;
      return ray(p.az,p.el).map((n,i)=>p.eye[i]+distance*n);
    };
    const track = directionalCutaway && (aim || from.cutaway === 1 || target.cutaway === 1);
    const a = aim ?? focus(from), b = focus(target);
    const start = performance.now();
    function tick(now) {
      const t = Math.max(0, Math.min(1,(now-start)/duration));
      if (t === 1 || reduced.matches) { finish(); return; }
      pose = flightPose(from,target,t,room);
      if (track) {
        const s = t*t*t*(t*(6*t-15)+10);
        // Acquire the whole room before leaving its shell; reverse that timing
        // on entry so the destination detail takes over near the end.
        // Once outside, keep the centre in frame even on a narrow detail lens.
        const outside = Math.max(0,...pose.eye.map((v,i)=>Math.max(-v,v-2*center[i])));
        const u = Math.min(1,outside/60), shellBlend = u*u*(3-2*u);
        const aimT = target.cutaway === 1 ? 1-(1-s)**3*(1-shellBlend) : s**3*(1-shellBlend);
        aim = a.map((v,i) => v+(b[i]-v)*aimT);
        const d = aim.map((v,i) => v-pose.eye[i]);
        pose.az = Math.atan2(d[1],d[0]); pose.el = Math.atan2(d[2],Math.hypot(d[0],d[1]));
      }
      draw(); raf = requestAnimationFrame(tick);
    }
    raf = requestAnimationFrame(tick); session.update(); return true;
  }
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    stopInertia();
    stopOrbitAnim();
    const orbitTouch = e.pointerType === 'touch' && (options.zoom || canPan()) && editable() && !raf && options.canOrbit();
    if (e.pointerType === 'touch' && (orbitTouch || touches.size)) {
      touches.set(e.pointerId, {x:e.clientX, y:e.clientY});
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      if (touches.size > 1) {
        drag = null;
        pinch = touches.size === 2 && (canZoom() || canPan()) ? beginPair() : null;
        return;
      }
    }
    if (!e.isPrimary || raf || (!options.browse && !options.canOrbit())) return;
    const now = performance.now();
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY, yaw, tilt, moved:false, samples:[{t:now, yaw, tilt}]};
    if (!touches.has(e.pointerId)) { try { canvas.setPointerCapture(e.pointerId); } catch {} }
  });
  canvas.addEventListener('pointermove', e => {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId, {x:e.clientX, y:e.clientY});
      if (pinch && touches.size===2) movePair();
    }
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx,dy)>7) drag.moved = true;
    if (editable() && drag.moved && options.canOrbit()) {
      yaw = drag.yaw + dx*.008;
      tilt = clampTilt(drag.tilt + dy*(operator ? .008 : .004));
      const now = performance.now();
      drag.samples.push({t:now, yaw, tilt});
      while (drag.samples.length > 8 && now - drag.samples[0].t > 110) drag.samples.shift();
      pose = manualPose(); invalidate();
    }
  });
  function endTouch(id) {
    if (touches.delete(id)) pinch = null;
  }
  canvas.addEventListener('pointerup', e => {
    // An interrupted pinch never turns its surviving finger into a tap or orbit.
    endTouch(e.pointerId);
    if (drag?.id !== e.pointerId) return;
    const d = drag; drag = null;
    const includeFloor = stop === -1 && options.canPlaceOperator?.() === true;
    if (!d.moved && Math.hypot(e.clientX-d.x,e.clientY-d.y)<=7 && (pick || includeFloor)) {
      const rect = canvas.getBoundingClientRect();
      const hit = view.pick(e.clientX-rect.left,e.clientY-rect.top,{includeFloor});
      if (includeFloor && (hit?.kind==='floor' || (hit?.kind==='furniture' && hit.id.startsWith('rug')))) {
        const [x,y] = hit.point;
        const az = Math.atan2(center[1]-y,center[0]-x);
        go(-1,{eye:[x,y,165],az,cutaway:0});
        options.onPlaceOperator?.();
      } else if (hit) pick?.(hit);
    } else if (options.browse && d.moved && stop>=0 && Math.abs(e.clientX-d.x)>55) {
      go((stop+(e.clientX<d.x?1:-1)+ring.stops.length)%ring.stops.length);
    } else if (d.moved && editable() && options.canOrbit() && touches.size === 0 && d.samples?.length >= 2) {
      const now = performance.now();
      const last = d.samples[d.samples.length - 1];
      // Если палец задержался на месте перед отпусканием (>85 мс без движения) — инерцию не запускаем!
      if (now - last.t <= 85) {
        let base = d.samples[0];
        for (let i = d.samples.length - 2; i >= 0; i--) {
          base = d.samples[i];
          if (last.t - base.t >= 32) break;
        }
        const dt = (last.t - base.t) / 1000;
        if (dt >= 0.008) {
          startInertia((last.yaw - base.yaw) / dt, (last.tilt - base.tilt) / dt);
        }
      }
    }
  });
  for (const name of ['pointercancel','lostpointercapture']) canvas.addEventListener(name, e => {
    endTouch(e.pointerId);
    if (drag?.id === e.pointerId) drag = null;
  });
  canvas.addEventListener('wheel', e => {
    if (!e.ctrlKey || !canZoom()) return;
    e.preventDefault(); stopOrbitAnim();
    const step = Math.max(-1, Math.min(1, e.deltaY * (e.deltaMode === 1 ? .12 : .008)));
    zoomTo(zoomScale * Math.exp(step));
    if (paint) draw();
  }, {passive:false});
  canvas.addEventListener('keydown', e => {
    if (e.key==='Escape' && options.browse) { e.preventDefault(); stopOrbitAnim(); go(-1); return; }
    if (canZoom() && !e.ctrlKey && !e.metaKey && !e.altKey && ['+','=','-'].includes(e.key)) {
      e.preventDefault(); stopInertia(); stopOrbitAnim(); pinch=null; zoomTo(e.key==='-' ? zoomScale*1.12 : zoomScale/1.12);
      if (!e.repeat && paint) draw();
      return;
    }
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    const dir = e.key==='ArrowLeft' ? -1 : 1;
    if (editable() && options.canOrbit() && !raf) {
      e.preventDefault(); stopInertia(); stopOrbitAnim(); yaw+=dir*.16; pose=manualPose();
      if (e.repeat) invalidate(); else draw();
    } else if (stop>=0 && options.browse) {
      e.preventDefault(); go((stop+dir+ring.stops.length)%ring.stops.length);
    }
  });
  return {
    stage(overrides={}) {
      stopInertia();
      stopOrbitAnim();
      operator=null;
      options={...options,...overrides}; yaw=options.yaw; tilt=options.tilt; zoomScale=1; pan=[0,0,0]; pinch=null; drag=null; touches.clear(); pose=overview();
      requestAnimationFrame(resize); return wrap;
    },
    go, orbitTo, home:() => orbitTo({yaw:options.yaw, tilt:options.tilt, scale:1, ms:420}), get stop() { return stop; },
    get hasOperator() { return !!operator; },
    pick:view.pick, surfacePoint:view.surfacePoint, project:view.project,
    async wallpaper(id,url) { await view.setScreen(id,url); invalidate(); },
    select(target) {
      selection=typeof target === 'number' ? {kind:'group',group:target} : target;
      session.update();
    },
    setCeilingMode(mode) {
      view.update({...session.world, monitors:session.monitors ?? session.world?.monitors, groups:session.groups, ceilingMode:mode, selected:selection, fisheye:0});
      draw();
    },
    diagnostics:() => ({...view.diagnostics(),stop,flying:!!(raf||orbitRaf),spinning:!!inertiaRaf,yaw,tilt,pan:pan.slice(),zoomScale}),
    dispose() { disposed=true; stopInertia(); stopOrbitAnim(); cancelAnimationFrame(paint); cancelAnimationFrame(raf); observer.disconnect(); remove(); view.dispose(); },
  };
}
