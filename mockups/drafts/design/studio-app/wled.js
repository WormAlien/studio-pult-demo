// Only read the configured studio strip. /json/live follows preset changes too.
const endpoint='http://192.168.10.143/json/live';
// Detailed RGB sampling along the strip (64 buckets) so narrow 20-30cm effects
// like "106 aurora" stay crisp along the real 3-panel path (left vertical ->
// center bottom loop -> right vertical).
export const STRIP_SAMPLES = 64;
export function stripSamples(leds, count = STRIP_SAMPLES) {
  if (!Array.isArray(leds) || !leds.length) throw Error('No LEDs');
  const rgb = Array(count * 3).fill(0), counts = Array(count).fill(0);
  leds.forEach((hex, i) => {
    if (!/^[\da-f]{6}$/i.test(hex)) throw Error('Invalid LED');
    const bucket = Math.min(count - 1, Math.floor(i * count / leds.length));
    counts[bucket]++;
    for (let c = 0; c < 3; c++) rgb[bucket * 3 + c] += parseInt(hex.slice(c * 2, c * 2 + 2), 16);
  });
  return rgb.map((v, i) => Math.min(1, v / (255 * (counts[Math.floor(i / 3)] || 1))));
}
export function bands(leds) {
  return stripSamples(leds, 3);
}
// Approximate Aurora #10 only when the live feed is unavailable (narrow red accent).
export function offline(ms) {
  return [0,2,4].flatMap(phase=>{
    const red=(.5+.5*Math.sin(ms/2400+phase))**3;
    return [.03+.97*red,0,1-.93*red];
  });
}
export function offlineSamples(ms, count = STRIP_SAMPLES) {
  const pos = (0.5 + 0.42 * Math.sin(ms / 2400)) * (count - 1);
  const out = [];
  for (let i = 0; i < count; i++) {
    const d = (i - pos) / 2.2;
    const red = Math.exp(-d * d);
    out.push(0.03 + 0.97 * red, 0, Math.max(0.07, 1 - 0.93 * red));
  }
  return out;
}
export function mirrorWled(session) {
  const strip=session.groups.find(g=>g.n===5);
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let frame=offline(0), detail=offlineSamples(0), target, targetDetail, retry=0, busy=false, stopped=false, timer;
  async function sample() {
    busy=true;
    try {
      const response=await fetch(endpoint,{credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(1800)});
      if(!response.ok) throw Error('WLED unavailable');
      const leds=(await response.json()).leds;
      target=bands(leds);
      targetDetail=stripSamples(leds, STRIP_SAMPLES);
      retry=performance.now()+220;
    } catch { target=null; targetDetail=null; retry=performance.now()+15000; }
    finally { busy=false; }
  }
  function tick() {
    if(stopped) return;
    const active=!document.hidden && strip.br>0;
    if(active) {
      const now=performance.now();
      if(!busy && now>=retry) sample();
      const next=target??offline(reduced.matches?0:now);
      const nextDetail=targetDetail??offlineSamples(reduced.matches?0:now, STRIP_SAMPLES);
      frame=next.map((v,i)=>reduced.matches?v:frame[i]+.32*(v-frame[i]));
      detail=nextDetail.map((v,i)=>reduced.matches?v:detail[i]+.35*(v-detail[i]));
      strip.bands=frame;
      strip.stripSamples=detail;
      strip.feed=target?'live':'preview';
      session.update();
    }
    timer=setTimeout(tick,!active?500:reduced.matches?2000:80);
  }
  window.addEventListener('pagehide',event=>{if(!event.persisted){ stopped=true;clearTimeout(timer); }});
  tick();
}
