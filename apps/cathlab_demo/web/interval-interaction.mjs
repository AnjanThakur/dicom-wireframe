import { validInterval } from "./result-integrity.mjs";

export function movedBoundary(interval, key, value, axis) {
  const next = { ...interval, [key]: value };
  return validInterval(next, axis) ? next : null;
}

// These controls share the application's explicit Plotly margins and x range.
// They do not read private Plotly axis transforms or enable shape editing.
export function attachIntervalHandles({ chart, buttons, configuration, preview, release, cancel, signal }) {
  let gesture = null;
  function stop(restore = true) {
    if (!gesture) return;
    const previous = gesture;
    gesture = null;
    if (previous.button.hasPointerCapture(previous.id)) previous.button.releasePointerCapture(previous.id);
    if (restore) cancel(previous.interval);
  }
  function sync() {
    const config = configuration();
    for (const button of buttons) {
      button.hidden = !config;
      if (!config) continue;
      const box = chart.getBoundingClientRect();
      const boundary = button.dataset.boundary;
      const value = config.interval[config.keys?.[boundary] ?? boundary];
      const axis = config.viewAxis ?? config.axis;
      button.hidden = value < axis[0] || value > axis.at(-1);
      if (button.hidden) continue;
      button.style.left = (config.left + (value - axis[0]) / (axis.at(-1) - axis[0])
        * (box.width - config.left - config.right)) + "px";
      button.style.top = config.top + "px";
      button.style.height = Math.max(20, box.height - config.top - config.bottom) + "px";
      const label = boundary === "proximal_arc_mm" ? "Proximal" : "Distal";
      const display = config.unit ? value.toFixed(1) : value;
      button.setAttribute("aria-label", label + " boundary · " + display + " " + (config.unit ?? "mm"));
    }
  }
  for (const button of buttons) {
    button.addEventListener("pointerdown", event => {
      const config = configuration();
      if (!config || gesture || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      event.stopPropagation();
      gesture = { id: event.pointerId, button, interval: { ...config.interval }, config,
        owner: config.owner, start: event.clientX, valid: true, changed: false };
      button.setPointerCapture(event.pointerId);
    }, { signal });
    button.addEventListener("pointermove", event => {
      if (gesture?.id !== event.pointerId || gesture.button !== button) return;
      const current = configuration();
      if (!current || current.owner !== gesture.owner) { stop(); return; }
      const { config } = gesture, box = chart.getBoundingClientRect();
      const axis = config.viewAxis ?? config.axis;
      const delta = (event.clientX - gesture.start) / (box.width - config.left - config.right)
        * (axis.at(-1) - axis[0]);
      const key = config.keys?.[button.dataset.boundary] ?? button.dataset.boundary;
      const move = config.move ?? movedBoundary;
      const candidate = gesture.interval[key] + delta;
      const value = config.viewAxis ? Math.min(axis.at(-1), Math.max(axis[0], candidate)) : candidate;
      const next = move(gesture.interval, key, value, config.axis);
      gesture.valid = Boolean(next);
      if (next && delta !== 0) {
        gesture.changed = true;
        preview(next);
      }
    }, { signal });
    button.addEventListener("pointerup", event => {
      if (gesture?.id !== event.pointerId || gesture.button !== button) return;
      const { changed, valid } = gesture;
      if (!valid) { stop(); return; }
      stop(false);
      if (changed) release();
    }, { signal });
    for (const type of ["pointercancel", "lostpointercapture"]) button.addEventListener(type, event => {
      if (gesture?.id === event.pointerId) stop();
    }, { signal });
    button.addEventListener("click", event => { event.stopPropagation(); event.preventDefault(); }, { signal });
    button.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      const config = configuration();
      if (!config) return;
      event.preventDefault();
      const key = config.keys?.[button.dataset.boundary] ?? button.dataset.boundary;
      const axis = config.viewAxis ?? config.axis;
      const candidate = event.key === "Home" ? axis[0] : event.key === "End" ? axis.at(-1)
        : config.interval[key] + (event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? 1 : 0.1);
      const value = config.viewAxis ? Math.min(axis.at(-1), Math.max(axis[0], candidate)) : candidate;
      const move = config.move ?? movedBoundary;
      const next = move(config.interval, key, value, config.axis);
      if (next) { preview(next); release(); }
    }, { signal });
  }
  const observer = new ResizeObserver(() => { stop(); sync(); });
  observer.observe(chart);
  signal.addEventListener("abort", () => { stop(false); observer.disconnect(); }, { once: true });
  return { sync, cancel: () => stop(), get dragging() { return Boolean(gesture); } };
}

// Image handles stay in source coordinates while the canvas is zoomed or panned.
export function attachImageHandles({ surface, viewport, configuration, preview, finish, signal }) {
  const buttons = [...surface.querySelectorAll("[data-image-handle]")];
  let gesture = null;
  function place(config) {
    const anchor = config && viewport.screenPoint(config.point);
    if (!anchor) return null;
    const rect = surface.getBoundingClientRect();
    if (anchor.x < rect.left || anchor.x > rect.right || anchor.y < rect.top || anchor.y > rect.bottom) return null;
    const [dx, dy] = config.offset ?? [0, 0];
    const inset = 22;
    const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
    const x = config.offset ? clamp(anchor.x + dx, rect.left + inset, rect.right - inset) : anchor.x;
    const y = config.offset ? clamp(anchor.y + dy, rect.top + inset, rect.bottom - inset) : anchor.y;
    return { x, y, dx: x - anchor.x, dy: y - anchor.y, rect };
  }

  function sync() {
    for (const button of buttons) {
      const config = configuration(button.dataset.imageHandle);
      const position = place(config);
      button.hidden = !position && gesture?.button !== button;
      if (!position) continue;
      const { x, y, dx, dy, rect } = position;
      button.style.left = (x - rect.left) + "px";
      button.style.top = (y - rect.top) + "px";
      if (config.offset) {
        button.style.setProperty("--wall-leader-length", Math.hypot(dx, dy) + "px");
        button.style.setProperty("--wall-leader-angle", Math.atan2(-dy, -dx) + "rad");
      }
      button.setAttribute("aria-label", config.label);
    }
  }
  function stop(commit = false) {
    if (!gesture) return;
    const previous = gesture;
    gesture = null;
    if (previous.button.hasPointerCapture(previous.id)) previous.button.releasePointerCapture(previous.id);
    finish(previous.config, commit && previous.changed);
    sync();
  }
  for (const button of buttons) {
    button.addEventListener("pointerdown", event => {
      const config = configuration(button.dataset.imageHandle);
      const position = place(config);
      if (!position || gesture || event.button !== 0 || !event.isPrimary) return;
      const point = viewport.sourcePoint(event.clientX - position.dx, event.clientY - position.dy);
      if (!point) return;
      event.stopPropagation();
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      gesture = { id: event.pointerId, button, config, changed: false, dx: position.dx, dy: position.dy,
        x: config.point.x_px - point.x_px, y: config.point.y_px - point.y_px };
    }, { signal });
    button.addEventListener("pointermove", event => {
      if (gesture?.id !== event.pointerId || gesture.button !== button) return;
      const current = configuration(button.dataset.imageHandle);
      if (current?.owner !== gesture.config.owner || current?.sample !== gesture.config.sample) { stop(); return; }
      const point = viewport.sourcePoint(event.clientX - gesture.dx, event.clientY - gesture.dy);
      if (point) gesture.changed = preview(gesture.config,
        { x_px: point.x_px + gesture.x, y_px: point.y_px + gesture.y }) || gesture.changed;
    }, { signal });
    button.addEventListener("pointerup", event => {
      if (gesture?.id === event.pointerId)
        stop(Boolean(viewport.sourcePoint(event.clientX - gesture.dx, event.clientY - gesture.dy)));
    }, { signal });
    for (const type of ["pointercancel", "lostpointercapture"]) button.addEventListener(type, event => {
      if (gesture?.id === event.pointerId) stop();
    }, { signal });
    button.addEventListener("click", event => event.stopPropagation(), { signal });
    button.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      const config = configuration(button.dataset.imageHandle);
      if (!config) return;
      event.preventDefault();
      const amount = (event.shiftKey ? 4 : 1) * (["ArrowRight", "ArrowUp"].includes(event.key) ? 1 : -1);
      if (preview(config, null, amount)) finish(config, true);
      sync();
    }, { signal });
  }
  signal.addEventListener("abort", () => stop(), { once: true });
  return { sync, cancel: () => stop(), get dragging() { return Boolean(gesture); } };
}
