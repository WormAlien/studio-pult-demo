/* One perspective-camera path; the existing room and saved shots remain unchanged. */
import { shortestAngle } from './drafts/carousel/poses.js';
const mix = (a, b, t) => a + (b - a) * t;
export function overviewPose(room, aspect = 1) {
  const { W, L, H } = room;
  const distance = Math.max(W, L) * (aspect < 0.8 ? 1.7 : 1.25);
  const eye = [W / 2 + distance * 0.78, L / 2 + distance, H / 2 + distance * 0.9];
  const target = [W / 2, L / 2, H * 0.38];
  const d = target.map((v, i) => v - eye[i]);
  return { eye, az: Math.atan2(d[1], d[0]), el: Math.atan2(d[2], Math.hypot(d[0], d[1])), fov: 58, cutaway: 1 };
}
export function framedOverview(room, aspect = 1) {
  const { W, L, H } = room;
  const target = [W / 2, L / 2, H / 2];
  const az = 0.66, el = 0.49, fov = 58;
  const out = [Math.cos(az)*Math.cos(el), Math.sin(az)*Math.cos(el), Math.sin(el)];
  const right = [-Math.sin(az), Math.cos(az), 0];
  const up = [-Math.cos(az)*Math.sin(el), -Math.sin(az)*Math.sin(el), Math.cos(el)];
  const dot = (a,b) => a.reduce((sum,n,i) => sum+n*b[i],0);
  const aperture = Math.tan(fov*Math.PI/360)*0.85;
  let distance = 0;
  for (const x of [-W/2,W/2]) for (const y of [-L/2,L/2]) for (const z of [-H/2,H/2]) {
    const corner=[x,y,z];
    distance=Math.max(distance,dot(corner,out)+Math.max(Math.abs(dot(corner,right))/aspect,Math.abs(dot(corner,up)))/aperture);
  }
  return { eye: target.map((n,i)=>n+distance*out[i]), az:az-Math.PI, el:-el, fov, cutaway:1 };
}
export function flightPose(from, to, progress, room) {
  const t = Math.max(0, Math.min(1, progress));
  if (t === 0) return { ...from, eye: from.eye.slice() };
  if (t === 1) return { ...to, eye: to.eye.slice() };
  const s = t * t * t * (t * (t * 6 - 15) + 10);
  // Ease the eye, direction and lens together, never exchange camera objects.
  const eye = from.eye.map((v, i) => mix(v, to.eye[i], s));
  const margin = Math.min(room.W - eye[0], room.L - eye[1], room.H - eye[2], eye[0], eye[1]);
  const cover = Math.max(0, Math.min(1, 1 - margin / 65));
  const hide = mix(from.cutaway || 0, to.cutaway || 0, s);
  const cutaway = Math.max(cover * Math.min(1, 8 * s, 8 * (1 - s)), hide);
  // Потолок при подлёте внутрь проявляется раньше стен, но стены остаются
  // на исходном cutaway=1 ��ока камера снаружи, не перекрывая обзор.
  const entering = (from.cutaway || 0) > (to.cutaway || 0);
  const roofCover = entering
    ? Math.max(0, Math.min(1, (-margin) / 160))
    : cover;
  const roofHide = entering
    ? mix(from.cutaway || 0, to.cutaway || 0, Math.min(1, s * 1.35))
    : hide;
  const roofCutaway = Math.max(roofCover * Math.min(1, 8 * s, 8 * (1 - s)), roofHide);
  return {
    eye, az: from.az + shortestAngle(from.az, to.az) * s,
    el: mix(from.el, to.el, s), fov: mix(from.fov || 78, to.fov || 78, s),
    cutaway,
    roofCutaway,
  };
}

export function orbitPose(base, room, yaw, tilt, focusHeight = 0.38) {
  const center = [room.W / 2, room.L / 2, room.H * focusHeight];
  const delta = base.eye.map((v, i) => v - center[i]);
  const radius = Math.hypot(...delta);
  const az = Math.atan2(delta[1], delta[0]) + yaw;
  const el = Math.max(0.2, Math.min(1.15, Math.atan2(delta[2], Math.hypot(delta[0], delta[1])) + tilt));
  const eye = [center[0] + radius * Math.cos(el) * Math.cos(az), center[1] + radius * Math.cos(el) * Math.sin(az), center[2] + radius * Math.sin(el)];
  return { ...base, eye, az: az - Math.PI, el: -el };
}
