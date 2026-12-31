/** Let the user park a map panel, independently of the object underneath.
 * Double-clicking the grip restores automatic placement. */
export function movable(panel: HTMLElement, header: HTMLElement, reset?: () => void) {
  let parked: { x: number; y: number } | undefined;
  let drag: { id: number; dx: number; dy: number } | undefined;
  let tx = 0,
    ty = 0;
  const grip = document.createElement('span');
  grip.className = 'bt-panel-grip';
  grip.setAttribute('aria-hidden', 'true');
  header.prepend(grip);
  header.classList.add('bt-movable');
  function place() {
    if (!parked || !header.isConnected || !panel.offsetWidth) return false;
    const rect = panel.getBoundingClientRect();
    const x = Math.max(0, Math.min(innerWidth - rect.width, parked.x));
    const y = Math.max(0, Math.min(innerHeight - rect.height, parked.y));
    // Keep the CSS anchor (including the docked height) intact.
    const nextX = Math.round(tx + x - rect.left);
    const nextY = Math.round(ty + y - rect.top);
    if (tx !== nextX || ty !== nextY) {
      tx = nextX;
      ty = nextY;
      panel.style.translate = `${tx}px ${ty}px`;
    }
    return true;
  }
  header.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary || (e.target as Element).closest('button,input,textarea,select,a,[contenteditable]')) return;
    const rect = panel.getBoundingClientRect();
    drag = { id: e.pointerId, dx: e.clientX - rect.left, dy: e.clientY - rect.top };
    header.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  });
  header.addEventListener('pointermove', e => {
    if (e.pointerId !== drag?.id) return;
    parked = { x: e.clientX - drag.dx, y: e.clientY - drag.dy };
    place();
  });
  header.addEventListener('lostpointercapture', () => {
    drag = undefined;
  });
  header.addEventListener('dblclick', e => {
    if (e.target !== grip && e.target !== header) return;
    parked = undefined;
    tx = ty = 0;
    panel.style.translate = '';
    reset?.();
  });
  window.addEventListener('resize', place);
  new ResizeObserver(place).observe(panel);
  return place;
}
