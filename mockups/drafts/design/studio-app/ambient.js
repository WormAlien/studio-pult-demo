/** Low-resolution stage light spill; no device I/O or scene-coordinate changes. */
const rgb = hex => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const FALLBACK = {
  normal: {strength: 0.95, colors: [[101, 68, 255], [0, 64, 255], [8, 0, 255], [255, 0, 0]]},
  night: {strength: 0.55, colors: [[244, 204, 138], [201, 139, 74]]},
  off: {strength: 0.18, colors: [[120, 124, 140], [90, 94, 110]]},
};
export function createAmbient(scene, options = {}) {
  if (!scene?.ownerDocument) throw new TypeError('createAmbient requires a scene element');
  const doc = scene.ownerDocument, win = doc.defaultView, app = scene.closest('#app') || doc.querySelector('#app');
  scene.__ambient?.dispose();
  const canvas = doc.createElement('canvas');
  canvas.className = 'ambient-backdrop';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.pointerEvents = 'none';
  const ctx = canvas.getContext('2d', {alpha: true});
  if (!ctx) return {dispose(){}, diagnostics: () => ({mode: app?.dataset.light || 'normal', frames: 0, drawMs: 0, width: 1, height: 1, particles: 0, running: false, disposed: true}), refresh(){}};
  const motion = win.matchMedia('(prefers-reduced-motion: reduce)');
  const source = typeof options.source === 'function' ? options.source : null;
  let disposed = false, raf = 0, last = -Infinity, elapsed = 0, frames = 0, drawMs = 0, mode = app?.dataset.light || 'normal';
  // Sparse dust lives only at the edge so the stage silhouette stays calm.
  const particles = Array.from({length: 10}, (_, i) => ({x: (i * 0.61803398875 + 0.12) % 1, y: (i * 0.381966 + 0.08) % 1, r: i % 5 === 0 ? 1 : 0.55}));
  scene.prepend(canvas);

  function liveState() {
    try { return source?.() ?? null; } catch { return null; }
  }
  function sceneState() {
    const palette = FALLBACK[mode] || FALLBACK.normal;
    const live = liveState();
    const valid = live && live.mode === mode;
    const colors = valid && Array.isArray(live.colors) && live.colors.length
      ? live.colors.map(c => ({rgb: Array.isArray(c.rgb) ? c.rgb : (rgb(c) || [160, 170, 200]), energy: Number(c.energy ?? 1)}))
      : palette.colors.map(color => ({rgb: color, energy: 1}));
    const level = valid ? Math.max(0, Math.min(1, Number(live.level ?? 1))) : (mode === 'normal' ? 1 : mode === 'night' ? 0.42 : 0.18);
    const glow = valid ? Math.max(0, Number(live.glow ?? 1)) : palette.strength;
    const selected = valid && live.selected && Array.isArray(live.selected.rgb)
      ? {rgb: live.selected.rgb, energy: Math.max(0, Math.min(1, Number(live.selected.energy ?? 0.5)))}
      : null;
    return {colors, level, glow, selected};
  }
  function glow(x, y, radius, stretch, color, alpha, turn = 0) {
    const [r, g, b] = color;
    ctx.save(); ctx.translate(x, y); ctx.rotate(turn); ctx.scale(1, stretch);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    gradient.addColorStop(0, `rgba(${r},${g},${b},${alpha})`);
    gradient.addColorStop(0.42, `rgba(${r},${g},${b},${alpha * 0.62})`);
    gradient.addColorStop(0.72, `rgba(${r},${g},${b},${alpha * 0.2})`);
    gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = gradient; ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  function paint(time) {
    if (!ctx || disposed) return;
    const started = win.performance.now(), w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const state = sceneState(), R = Math.max(w, h), t = time / 1000;
    const colors = state.colors, s = state.glow * (0.55 + 0.45 * state.level);
    const sway = (period, phase, amount = 0.018) => Math.sin(t / period + phase) * amount;
    const breath = (period, phase, amount = 0.04) => 1 + Math.sin(t / period + phase) * amount;
    const pick = i => colors[i % colors.length].rgb;
    ctx.globalCompositeOperation = 'lighter';
    const [c0, c1, c2, c3] = [pick(0), pick(1), pick(2), pick(3)];
    // Light pools follow the active zones instead of fixed warm/gray wallpaper.
    glow(w * (0.16 + sway(37, 0.4)), h * (0.24 + sway(31, 1.1)), R * 0.5 * breath(29, 0), 0.78, c0, 0.24 * s, -0.18);
    glow(w * (0.86 + sway(41, 2.2)), h * (0.18 + sway(35, 2.7)), R * 0.46 * breath(27, 1.4), 0.76, c1, 0.18 * s, 0.22);
    glow(w * (0.13 + sway(33, 3.1)), h * (0.86 + sway(39, 4.2)), R * 0.54 * breath(31, 2.2), 0.66, c2, 0.22 * s, 0.12);
    glow(w * (0.87 + sway(39, 1.7)), h * (0.82 + sway(29, 3.6)), R * 0.5 * breath(35, 0.4), 0.7, c3, 0.18 * s, -0.14);
    glow(w * (0.5 + sway(47, 0.9)), h * (0.48 + sway(43, 2.9)), R * 0.34 * breath(41, 1.7), 0.72, c0, 0.1 * s, 0);
    if (state.selected) {
      const sel = state.selected, alpha = 0.26 * s * (0.4 + 0.6 * sel.energy);
      glow(w * 0.5, h * 0.9, R * 0.62 * breath(39, 2.1), 0.62, sel.rgb, alpha, 0);
      glow(w * 0.5, h * 0.16, R * 0.46, 0.7, sel.rgb, alpha * 0.6, 0);
    }
    ctx.fillStyle = `rgba(${c0[0]},${c0[1]},${c0[2]},${0.18 * state.level})`;
    for (const p of particles) {
      const x = (p.x + Math.sin(time / 56000 + p.y * 6) * 0.024) * w;
      const y = (p.y + Math.cos(time / 67000 + p.x * 6) * 0.017) * h;
      if (Math.pow((x / w - 0.5) / 0.38, 2) + Math.pow((y / h - 0.52) / 0.34, 2) < 1) continue;
      ctx.beginPath(); ctx.arc(x, y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    // Dissolve the rectangle edge into the page; never a visible box.
    // The mask is an ellipse inscribed in the canvas, so its alpha is exactly zero at
    // all four edges: a circle reached the bottom edge at partial alpha and left the
    // hard band the owner saw under the room.
    ctx.globalCompositeOperation = 'destination-in';
    const cx = w * 0.5, cy = h * 0.5;
    ctx.save(); ctx.translate(cx, cy); ctx.scale(w * 0.5, h * 0.5);
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fade.addColorStop(0, 'rgba(0,0,0,.9)');
    fade.addColorStop(0.5, 'rgba(0,0,0,.86)');
    fade.addColorStop(0.78, 'rgba(0,0,0,.46)');
    fade.addColorStop(0.92, 'rgba(0,0,0,.14)');
    fade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fade; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
    ctx.globalCompositeOperation = 'source-over';
    frames++; drawMs = win.performance.now() - started;
  }
  function running() { return ctx && !disposed && !doc.hidden && !motion.matches && (!app?.dataset.screen || app.dataset.screen === 'home'); }
  function tick(time) {
    raf = 0; if (!running()) return;
    if (time - last >= 1000 / 24) { elapsed += last === -Infinity ? 0 : Math.min(100, time - last); last = time; paint(elapsed); }
    raf = win.requestAnimationFrame(tick);
  }
  function sync() {
    if (disposed) return;
    mode = app?.dataset.light || 'normal';
    if (raf) win.cancelAnimationFrame(raf); raf = 0; last = -Infinity;
    if (!doc.hidden) paint(elapsed);
    if (running()) raf = win.requestAnimationFrame(tick);
  }
  function resize() {
    if (disposed) return;
    const box = scene.getBoundingClientRect();
    // Max 345,600 pixels independent of DPR; no blur or extra WebGL context.
    const scale = Math.min(1, 720 / Math.max(1, box.width), 480 / Math.max(1, box.height));
    canvas.width = Math.max(1, Math.round(box.width * scale)); canvas.height = Math.max(1, Math.round(box.height * scale));
    sync();
  }
  const sizeObserver = win.ResizeObserver ? new win.ResizeObserver(resize) : null;
  const stateObserver = win.MutationObserver ? new win.MutationObserver(sync) : null;
  sizeObserver?.observe(scene);
  if (app) stateObserver?.observe(app, {attributes: true, attributeFilter: ['data-light', 'data-screen']});
  doc.addEventListener('visibilitychange', sync); motion.addEventListener('change', sync);
  if (!sizeObserver) win.addEventListener('resize', resize);
  function dispose() {
    if (disposed) return;
    disposed = true; if (raf) win.cancelAnimationFrame(raf); raf = 0; sizeObserver?.disconnect(); stateObserver?.disconnect();
    doc.removeEventListener('visibilitychange', sync); motion.removeEventListener('change', sync);
    if (!sizeObserver) win.removeEventListener('resize', resize);
    canvas.remove(); canvas.width = canvas.height = 1; if (scene.__ambient === api) delete scene.__ambient;
  }
  const api = {dispose, refresh: sync,
    diagnostics: () => ({mode, frames, drawMs, width: canvas.width, height: canvas.height, particles: particles.length, running: !!raf, disposed})};
  scene.__ambient = api; resize(); return api;
}
