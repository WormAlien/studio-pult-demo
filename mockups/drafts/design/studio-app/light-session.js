// Approximation of owner views 10 and 28. One colour per controllable zone.
const blue='#0000ff', red='#ff0000';
const palette = [null,'#6544ff',blue,red,blue,'#0800ff',blue,'#0040ff'];
export function photoGroups(source) {
  return source.map(g => ({...g, on:1, c:palette[g.n], ...(Number(g.n)===5 ? {br:190} : {})}));
}

// Keep transient levels out of controls, presets and power decisions. The baked
// view keys geometry on lustre.on, so darkness here is zero energy, not removal.
export function createLightSession(world, groups, clock = {
  now:()=>performance.now(), request:fn=>requestAnimationFrame(fn),
  reduced:()=>matchMedia('(prefers-reduced-motion: reduce)').matches,
}, mode = () => null) {
  let previousMode = mode();
  const subscribers = new Set();
  const sources = [...groups, world.lustre];
  const lamps = sources.map(g => ({...g, on:true}));
  const lamp = lamps.at(-1);
  const levels = () => sources.map(g => g === world.lustre
    ? (g.on === false ? 0 : g.br ?? 100) : (g.on ? g.br ?? 255 : 0));
  let target = levels(), from = target, start = 0, pending = false;
  lamps.forEach((g,i) => { g.br = target[i]; });
  const publish = () => { for (const fn of subscribers) fn(); };
  function paint(t) {
    const k = 0.5 - 0.5 * Math.cos(Math.PI * t);
    lamps.forEach((g,i) => { g.br = from[i] + (target[i] - from[i]) * k; });
    publish();
  }
  function frame(time) {
    const t = clock.reduced() ? 1 : Math.min(1, Math.max(0,(time-start)/360));
    pending = t < 1;
    if (pending) clock.request(frame);
    paint(t);
  }
  return {
    world:{...world,lustre:lamp}, groups:lamps.slice(0,-1),
    on(fn) { subscribers.add(fn); fn(); return () => subscribers.delete(fn); },
    update() {
      const next = levels(), previous = previousMode;
      previousMode = mode();
      lamps.forEach((g,i) => { g.c = sources[i].c; });
      lamp.mode = world.lustre.mode;
      if (next.some((v,i) => v !== target[i])) {
        // Fades for switching and night; direct slider tracking otherwise.
        const fade = next.some((v,i) => (v === 0) !== (target[i] === 0)) ||
          previous !== previousMode;
        from = lamps.map(g => g.br);
        target = next;
        if (!fade || clock.reduced()) { from = target; paint(1); return; }
        start = clock.now();
        if (!pending) clock.request(frame);
        pending = true;
      }
      publish();
    },
  };
}
