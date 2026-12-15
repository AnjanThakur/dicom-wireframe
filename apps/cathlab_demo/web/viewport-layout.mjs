// Measure presentation space only. Clinical data and image coordinates stay in existing owners.
export function attachViewportLayout({ workspace, grid, imageStage, chartStage, profile, companionPanel, onChange, isInteracting = () => false }) {
  const desktop = matchMedia('(min-width: 1000px) and (min-height: 650px)');
  let frame = 0, disposed = false, signature = '';
  let sizes = { main: 286, companion: 260 };
  function measure() {
    frame = 0;
    if (disposed || !workspace.getClientRects().length || document.querySelector('#viewer-dialog').open || isInteracting()) return;
    if (!desktop.matches) {
      workspace.style.removeProperty('--image-column-size');
      const flow = 'flow/' + Math.round(chartStage.clientWidth);
      if (signature !== flow) { signature = flow; sizes = { main: 286, companion: 260 }; onChange(sizes); }
      return;
    }
    const aspect = Number.parseFloat(getComputedStyle(workspace).getPropertyValue('--frame-aspect')) || 1;
    const planning = !document.querySelector('#stent-card').hidden;
    const taskMinimum = planning ? 610 : 390;
    const maximum = grid.clientWidth - taskMinimum - 8;
    // Linked readouts can wrap as width changes. Keep a usable image column to avoid a
    // feedback loop where wrapping shrinks the image and then shrinks the column again.
    const minimum = Math.min(maximum, Math.max(450, grid.clientWidth * .40));
    const width = Math.round(Math.max(minimum, Math.min(maximum, imageStage.clientHeight * aspect + 130)));
    const current = Number.parseFloat(workspace.style.getPropertyValue('--image-column-size'));
    if (width > 200 && (!Number.isFinite(current) || Math.abs(width - current) > 1)) {
      workspace.style.setProperty('--image-column-size', width + 'px');
      schedule();
      return;
    }
    const main = Math.max(120, Math.round(chartStage.clientHeight || 286));
    const companion = Math.max(100, Math.round(companionPanel.clientHeight - (companionPanel.querySelector('h3')?.offsetHeight || 0) - 5));
    const next = `${main}/${companion}/${Math.round(chartStage.clientWidth)}/${Math.round(companionPanel.clientWidth)}`;
    if (next !== signature) { signature = next; sizes = { main, companion }; onChange(sizes); }
  }
  function schedule() { if (!disposed && !frame) frame = requestAnimationFrame(measure); }
  const observer = new ResizeObserver(schedule);
  for (const element of [workspace, grid, imageStage, chartStage, profile, companionPanel]) observer.observe(element);
  desktop.addEventListener('change', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('pointerup', schedule);
  window.addEventListener('pointercancel', schedule);
  schedule();
  return { get sizes() { return sizes; }, refresh: schedule, dispose() { disposed = true; cancelAnimationFrame(frame); observer.disconnect(); desktop.removeEventListener('change', schedule); window.removeEventListener('resize', schedule); window.removeEventListener('pointerup', schedule); window.removeEventListener('pointercancel', schedule); } };
}
