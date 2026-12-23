export const HOLD_MS = 650;
export function gestureResult(elapsed, cancelled, inside) {
  return cancelled || !inside ? null : elapsed >= HOLD_MS ? 'hold' : 'tap';
}

// A hold commits on release. Leaving the target, scrolling, blur and pointercancel do nothing.
export function bindHold(button, {tap, hold}) {
  let press = null;
  let ignoreClick = false;
  const inside = event => {
    const r = button.getBoundingClientRect();
    const pad = 16;
    return event.clientX >= r.left - pad && event.clientX < r.right + pad && event.clientY >= r.top - pad && event.clientY < r.bottom + pad;
  };
  const start = (kind, id, x = 0, y = 0) => {
    if (press) return;
    press = {kind, id, x, y, at:performance.now()};
    button.style.setProperty('--hold-ms', `${HOLD_MS}ms`);
    button.dataset.holding = 'true';
  };
  function finish(cancel, inside = true) {
    if (!press) return;
    const elapsed = performance.now() - press.at;
    delete button.dataset.holding;
    press = null;
    ignoreClick = true;
    setTimeout(() => { ignoreClick = false; }, 0);
    const result = gestureResult(elapsed, cancel, inside);
    if (result === 'hold') hold?.();
    if (result === 'tap') tap?.();
  }
  button.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || press) return;
    start('pointer', event.pointerId, event.clientX, event.clientY);
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener('pointermove', event => {
    if (press?.kind !== 'pointer' || event.pointerId !== press.id) return;
    if (!inside(event) || Math.hypot(event.clientX - press.x, event.clientY - press.y) > 26) finish(true);
  });
  button.addEventListener('pointerup', event => {
    if (press?.kind !== 'pointer' || event.pointerId !== press.id) return;
    finish(false, inside(event));
  });
  for (const name of ['pointercancel', 'lostpointercapture', 'blur']) button.addEventListener(name, () => finish(true));
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('keydown', event => {
    if (event.key === 'Escape') { finish(true); return; }
    if (![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    if (!event.repeat) start('key', event.key);
  });
  button.addEventListener('keyup', event => {
    if (press?.kind !== 'key' || event.key !== press.id) return;
    event.preventDefault();
    finish(false);
  });
  button.addEventListener('click', event => {
    // Synthetic accessibility activation has no pointer/key sequence.
    if (!ignoreClick && event.detail === 0) tap?.();
  });
}
