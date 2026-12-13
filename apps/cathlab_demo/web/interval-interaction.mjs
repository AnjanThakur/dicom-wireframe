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
      button.style.left = (config.left + (value - config.axis[0]) / (config.axis.at(-1) - config.axis[0])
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
      const delta = (event.clientX - gesture.start) / (box.width - config.left - config.right)
        * (config.axis.at(-1) - config.axis[0]);
      const key = config.keys?.[button.dataset.boundary] ?? button.dataset.boundary;
      const move = config.move ?? movedBoundary;
      const next = move(gesture.interval, key, gesture.interval[key] + delta, config.axis);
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
      const value = event.key === "Home" ? config.axis[0] : event.key === "End" ? config.axis.at(-1)
        : config.interval[key] + (event.key === "ArrowRight" ? 1 : -1) * (event.shiftKey ? 1 : 0.1);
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
