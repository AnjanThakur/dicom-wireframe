// Limit decoded frames, independent of acquisition length. Prefer requested frames over speculative ones.
export function createFrameCache({ capacity = 10, concurrency = 3, queueLimit = 96 } = {}) {
  const decoded = new Map();
  const pending = new Map();
  let active = 0, activePrefetch = 0;
  const aborted = () => new DOMException("Frame request superseded.", "AbortError");

  function peek(index) {
    const image = decoded.get(index);
    if (image) {
      decoded.delete(index);
      decoded.set(index, image);
    }
    return image;
  }

  function drain() {
    while (active < concurrency) {
      const queued = [...pending.values()].filter(task => !task.started);
      const task = queued.findLast(candidate => candidate.foreground)
        || (activePrefetch < Math.max(1, concurrency - 1) && queued[0]);
      if (!task) return;
      const prefetch = !task.foreground;
      task.started = true;
      active += 1;
      if (prefetch) activePrefetch += 1;
      Promise.resolve().then(() => {
        if (pending.get(task.index) !== task) throw aborted();
        return task.load();
      }).then(image => {
        if (pending.get(task.index) !== task) throw aborted();
        decoded.set(task.index, image);
        if (decoded.size > capacity) decoded.delete(decoded.keys().next().value);
        task.resolve(image);
      }).catch(task.reject).finally(() => {
        if (pending.get(task.index) === task) pending.delete(task.index);
        active -= 1;
        if (prefetch) activePrefetch -= 1;
        drain();
      });
    }
  }

  function request(index, load, foreground = true) {
    const image = peek(index);
    if (image) return Promise.resolve(image);
    const existing = pending.get(index);
    if (existing) {
      existing.foreground ||= foreground;
      return existing.promise;
    }
    if (pending.size >= queueLimit) {
      const queued = [...pending.values()].find(task => !task.started && !task.foreground)
        || [...pending.values()].find(task => !task.started);
      if (!foreground || !queued) return Promise.reject(aborted());
      pending.delete(queued.index);
      queued.reject(aborted());
    }
    const task = { index, load, foreground, started: false };
    task.promise = new Promise((resolve, reject) => Object.assign(task, { resolve, reject }));
    pending.set(index, task);
    drain();
    return task.promise;
  }

  function retainPrefetch(indices) {
    for (const task of pending.values()) {
      if (!task.started && !task.foreground && !indices.includes(task.index)) {
        pending.delete(task.index);
        task.reject(aborted());
      }
    }
  }

  function clear() {
    for (const task of pending.values()) task.reject(aborted());
    pending.clear();
    decoded.clear();
  }

  return { request, peek, retainPrefetch, clear };
}

export async function decodeFrame(blob, signal) {
  const image = new Image();
  const url = URL.createObjectURL(blob);
  const cancel = () => { image.src = ''; URL.revokeObjectURL(url); };
  try {
    if (signal?.aborted) throw new DOMException('Frame decode superseded.', 'AbortError');
    signal?.addEventListener('abort', cancel, { once: true });
    image.src = url;
    await image.decode();
    if (signal?.aborted) throw new DOMException('Frame decode superseded.', 'AbortError');
    return image;
  } finally {
    signal?.removeEventListener('abort', cancel);
    URL.revokeObjectURL(url);
  }
}
