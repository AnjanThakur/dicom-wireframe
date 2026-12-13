export function attachAnnotationPointer({ surface, viewport, enabled, points, select, preview, move, add, redraw, signal }) {
  const dragThreshold = 3;
  const hitRadius = 10;
  let gesture = null;

  function release() {
    if (!gesture) return;
    const { id } = gesture;
    gesture = null;
    if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
  }

  function cancel() {
    if (!gesture) return;
    release();
    preview(null);
    redraw();
  }

  function destination(event) {
    if (!gesture || !enabled()) return null;
    const point = viewport.sourcePoint(event.clientX, event.clientY);
    if (!point) return null;
    const position = { x_px: point.x_px + gesture.offsetX, y_px: point.y_px + gesture.offsetY };
    return viewport.containsSource(position) ? position : null;
  }

  surface.addEventListener("pointerdown", event => {
    if (gesture || !event.isPrimary || event.button !== 0 || !enabled()) return;
    const source = viewport.sourcePoint(event.clientX, event.clientY);
    if (!source) return;
    let target = null, closest = Infinity;
    // Favor the topmost mark on ties, matching the Canvas paint order.
    for (const point of points().slice().reverse()) {
      const screen = viewport.screenPoint(point);
      if (!screen) continue;
      const distance = Math.hypot(event.clientX - screen.x, event.clientY - screen.y);
      if (distance < closest && distance <= Math.max(hitRadius, 4 * screen.scale + 2)) {
        closest = distance;
        target = point;
      }
    }
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, target, moved: false,
      offsetX: target ? target.x_px - source.x_px : 0, offsetY: target ? target.y_px - source.y_px : 0 };
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (target) { select(target); redraw(); }
  }, { signal });

  function checkMovement(event) {
    gesture.moved ||= Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= dragThreshold;
  }

  surface.addEventListener("pointermove", event => {
    if (gesture?.id !== event.pointerId) return;
    checkMovement(event);
    if (gesture.target && gesture.moved) { preview(destination(event)); redraw(); }
  }, { signal });
  surface.addEventListener("pointerup", event => {
    if (gesture?.id !== event.pointerId) return;
    checkMovement(event);
    const { target, moved } = gesture;
    const position = destination(event);
    release();
    if (target && moved) move(position);
    if (!target && !moved && position) add(position);
  }, { signal });
  for (const eventName of ["pointercancel", "lostpointercapture"]) surface.addEventListener(eventName, event => {
    if (gesture?.id === event.pointerId) cancel();
  }, { signal });
  return cancel;
}
