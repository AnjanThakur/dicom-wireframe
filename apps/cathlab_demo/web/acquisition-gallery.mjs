// One supplied reference (or first-frame) preview per acquisition; eight cards and two reads in flight.
export function createAcquisitionGallery({ element, previous, next, caption, load, owns, select, onError, label = item => item.series_id }) {
  let generation = 0, key = '', page = 0, entries = [], context = null, selected = '', active = 0;
  let observer = null, queue = [];
  const urls = new Set();
  function clear() {
    generation++;
    observer?.disconnect();
    observer = null;
    queue = [];
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
    element.replaceChildren();
    key = '';
  }
  function pump() {
    while (active < 2 && queue.length) {
      const task = queue.shift();
      if (task.generation !== generation || !owns(task.context)) continue;
      active++;
      (async () => {
        try {
          const blob = await load(task.item, task.context);
          if (task.generation !== generation || !owns(task.context)) return;
          const url = URL.createObjectURL(blob);
          urls.add(url);
          task.image.src = url;
          task.image.hidden = false;
          task.note.textContent = `Frame ${task.item.preview_frame + 1} preview`;
        } catch (error) {
          if (task.generation === generation && owns(task.context)) {
            task.note.textContent = error.message || 'Preview unavailable';
            onError?.(error, task.context);
          }
        } finally { active--; pump(); }
      })();
    }
  }
  function draw() {
    const savedKey = key;
    clear();
    key = savedKey;
    const currentGeneration = generation;
    previous.disabled = page === 0;
    next.disabled = (page + 1) * 8 >= entries.length;
    previous.hidden = next.hidden = entries.length <= 8;
    caption.hidden = entries.length <= 1;
    caption.textContent = entries.length ? `${page * 8 + 1}–${Math.min(entries.length, (page + 1) * 8)} of ${entries.length}` : 'No acquisitions';
    observer = new IntersectionObserver(records => {
      for (const record of records) if (record.isIntersecting) {
        observer?.unobserve(record.target);
        const task = record.target.previewTask;
        if (task && task.item.n_frames > 0) { queue.push(task); pump(); }
      }
    });
    for (const item of entries.slice(page * 8, (page + 1) * 8)) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'acquisition';
      button.dataset.seriesId = item.series_id;
      button.setAttribute('aria-label', `Open acquisition ${item.label}`);
      button.setAttribute('aria-current', String(item.series_id === selected));
      const image = document.createElement('img');
      image.alt = `${item.label} frame ${item.preview_frame + 1}`; image.hidden = true;
      image.width = image.height = 64;
      const title = document.createElement('strong'); title.textContent = item.label;
      const metadata = document.createElement('span');
      metadata.textContent = `${item.n_frames ?? '—'} frames · ${Number.isFinite(item.fps) ? Number(item.fps.toFixed(2)) + ' fps' : 'fps unavailable'}`;
      const note = document.createElement('small'); note.textContent = item.n_frames > 0 ? 'Preview pending' : 'No frames available';
      button.append(image, title, metadata, note);
      button.addEventListener('click', () => { if (owns(context)) select(item.series_id); });
      button.previewTask = { item, image, note, generation: currentGeneration, context };
      element.append(button); observer.observe(button);
    }
  }
  const goPrevious = () => { if (page > 0) { page--; draw(); } };
  const goNext = () => { if ((page + 1) * 8 < entries.length) { page++; draw(); } };
  previous.addEventListener('click', goPrevious);
  next.addEventListener('click', goNext);
  return {
    render(record, current, captured, reference) {
      selected = current; context = captured;
      const items = record.series.map((item, index) => ({ ...item, label: label(item, index), preview_frame: reference?.series_id === item.series_id
        && Number.isInteger(reference.frame) && reference.frame >= 0 && reference.frame < item.n_frames ? reference.frame : 0 }));
      const nextKey = JSON.stringify([captured, items.map(item => [item.series_id, item.n_frames, item.fps, item.preview_frame])]);
      if (key === nextKey) return;
      const selectedIndex = record.series.findIndex(item => item.series_id === selected);
      page = Math.max(0, Math.floor(selectedIndex / 8)); entries = items; key = nextKey; draw();
    },
    clear,
    dispose() { clear(); entries = []; context = null; selected = ''; caption.textContent = ''; previous.removeEventListener('click', goPrevious); next.removeEventListener('click', goNext); },
  };
}
