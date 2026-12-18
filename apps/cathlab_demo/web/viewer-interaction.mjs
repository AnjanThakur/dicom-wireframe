import { constrainPan, maximumZoom, viewportTransform, zoomAround } from "./viewport-transform.mjs";
import { pixelPoint } from "./extraction-display.mjs";

const fitted = () => ({ zoom: 1, panX: 0, panY: 0 });

export function attachViewer({ canvas, surface, pane, dialog, controls, onDisplay, onFrameKey, onInteractionChange, onTransform = () => {} }) {
  const origin = pane.parentElement;
  const anchor = pane.nextElementSibling;
  const events = new AbortController();
  const { signal } = events;
  const { tools, zoomIn, zoomOut, zoomValue, brightness, contrast, reset, expand } = controls;
  let view = fitted(), mode = "select", drag = null, focus = null;

  function metrics() {
    const rect = surface.getBoundingClientRect();
    return { width: rect.width, height: rect.height, imageWidth: canvas.width, imageHeight: canvas.height, rect };
  }

  function displayView(size) {
    if (!focus) return constrainPan(size, view);
    const centered = { ...fitted(), zoom: 4 };
    const point = viewportTransform(size, centered)?.toViewport(focus.x_px, focus.y_px);
    return point ? constrainPan(size, { ...centered,
      panX: size.width / 2 - point.x, panY: size.height / 2 - point.y }) : centered;
  }

  function sync() {
    const { panX, panY, zoom } = displayView(metrics());
    canvas.style.transform = zoom === 1 ? "" : `translate(${panX}px, ${panY}px) scale(${zoom})`;
    zoomValue.textContent = `${Math.round(zoom * 100)}%`;
    zoomIn.disabled = Boolean(focus) || zoom >= maximumZoom;
    zoomOut.disabled = Boolean(focus) || zoom <= 1;
    onTransform();
  }

  function zoomBy(factor, clientX, clientY) {
    if (focus) return;
    onInteractionChange();
    const size = metrics();
    const current = constrainPan(size, view);
    view = constrainPan(size, zoomAround(size, current, current.zoom * factor,
      clientX === undefined ? undefined : clientX - size.rect.left,
      clientY === undefined ? undefined : clientY - size.rect.top));
    sync();
  }

  function setMode(next) {
    onInteractionChange();
    endDrag();
    mode = next;
    surface.dataset.tool = mode;
    for (const button of tools) button.setAttribute("aria-pressed", String(button.dataset.viewerTool === next));
  }

  function endDrag(event) {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const { id } = drag;
    drag = null;
    if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id);
    surface.classList.remove("dragging");
  }

  function resetDisplay() {
    onInteractionChange();
    view = fitted();
    brightness.value = contrast.value = 100;
    sync();
    onDisplay();
  }

  function restorePane(focus) {
    if (pane.parentElement !== dialog) return;
    onInteractionChange();
    origin.insertBefore(pane, anchor);
    expand.textContent = "Expand";
    expand.setAttribute("aria-expanded", "false");
    endDrag();
    sync();
    if (focus && pane.isConnected && pane.getClientRects().length) expand.focus();
  }

  for (const button of tools) button.addEventListener("click", () => setMode(button.dataset.viewerTool), { signal });
  zoomIn.addEventListener("click", () => zoomBy(1.25), { signal });
  zoomOut.addEventListener("click", () => zoomBy(0.8), { signal });
  reset.addEventListener("click", resetDisplay, { signal });
  for (const input of [brightness, contrast]) input.addEventListener("input", onDisplay, { signal });
  expand.addEventListener("click", () => {
    if (dialog.open) { dialog.close(); return; }
    onInteractionChange();
    endDrag();
    dialog.append(pane);
    expand.textContent = "Exit expanded view";
    expand.setAttribute("aria-expanded", "true");
    dialog.showModal();
    expand.focus();
    sync();
  }, { signal });
  dialog.addEventListener("close", () => restorePane(true), { signal });
  surface.addEventListener("wheel", event => {
    if (mode !== "zoom") return;
    event.preventDefault();
    if (event.deltaY) zoomBy(event.deltaY < 0 ? 1.125 : 1 / 1.125, event.clientX, event.clientY);
  }, { passive: false, signal });
  surface.addEventListener("pointerdown", event => {
    if (mode !== "pan" || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, view: constrainPan(metrics(), view) };
    surface.setPointerCapture(event.pointerId);
    surface.classList.add("dragging");
  }, { signal });
  surface.addEventListener("pointermove", event => {
    if (!drag || drag.id !== event.pointerId) return;
    view = constrainPan(metrics(), { ...drag.view, panX: drag.view.panX + event.clientX - drag.x,
      panY: drag.view.panY + event.clientY - drag.y });
    sync();
  }, { signal });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) surface.addEventListener(type, endDrag, { signal });
  surface.addEventListener("keydown", event => {
    if (focus || event.target !== surface || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey && event.key !== "+") return;
    if (["ArrowLeft", "ArrowRight", " "].includes(event.key)) onFrameKey(event.key);
    else if (event.key === "+" || event.key === "=") zoomBy(1.25);
    else if (event.key === "-") zoomBy(0.8);
    else if (event.key === "0") resetDisplay();
    else return;
    event.preventDefault();
  }, { signal });

  const observer = new ResizeObserver(() => { onInteractionChange(); sync(); });
  observer.observe(surface);
  setMode(mode);

  return {
    get mode() { return mode; },
    focusOn(point) {
      focus = point;
      sync();
    },
    setMode(next) { if (["select", "inspect", "pan", "zoom"].includes(next)) setMode(next); },
    sourcePoint(clientX, clientY) {
      if (!["select", "inspect"].includes(mode)) return null;
      const size = metrics();
      const x = clientX - size.rect.left, y = clientY - size.rect.top;
      if (x < 0 || y < 0 || x >= size.width || y >= size.height) return null;
      return viewportTransform(size, displayView(size))?.toSource(x, y) || null;
    },
    screenPoint(point) {
      const size = metrics();
      const transform = viewportTransform(size, displayView(size));
      if (!transform) return null;
      const pointInViewport = transform.toViewport(point.x_px, point.y_px);
      return { x: pointInViewport.x + size.rect.left, y: pointInViewport.y + size.rect.top, scale: transform.scale };
    },
    containsSource: point => pixelPoint(point, canvas.width, canvas.height),
    get display() { return { brightness: brightness.valueAsNumber, contrast: contrast.valueAsNumber }; },
    reset() {
      if (dialog.open) dialog.close();
      restorePane(false);
      focus = null;
      setMode("select");
      resetDisplay();
    },
    dispose() {
      events.abort();
      observer.disconnect();
      if (dialog.open) dialog.close();
      restorePane(false);
      endDrag();
    },
  };
}
