export const validFps = value => Number.isFinite(value) && value > 0;

export function createPlayback({ advance, onChange, now = () => performance.now(),
  schedule = requestAnimationFrame, cancel = cancelAnimationFrame }) {
  let playing = false, generation = 0, timer = null;
  let fps, speed, last, anchorFrame, anchorTime, requested;

  function pause() {
    generation += 1;
    if (timer !== null) cancel(timer);
    timer = null;
    if (playing) {
      playing = false;
      onChange();
    }
  }

  function tick() {
    timer = null;
    const token = generation;
    const index = Math.min(last, anchorFrame + Math.floor(Math.max(0, now() - anchorTime) * fps * speed / 1000));
    if (index <= requested) {
      timer = schedule(tick);
      return;
    }
    requested = index;
    // The clock stays anchored during fetch/decode. Once it settles, advance to the current target.
    Promise.resolve().then(() => {
      if (token === generation) return advance(index);
    }).catch(() => {
      if (token === generation) pause();
    }).then(() => {
      if (token !== generation) return;
      if (index === last) pause();
      else timer = schedule(tick);
    });
  }

  function start({ frame, frameCount, frameRate, multiplier }) {
    if (playing || !validFps(frameRate) || !validFps(multiplier) || frame >= frameCount - 1) return;
    fps = frameRate;
    speed = multiplier;
    last = frameCount - 1;
    requested = anchorFrame = frame;
    anchorTime = now();
    playing = true;
    onChange();
    timer = schedule(tick);
  }

  function setSpeed(multiplier) {
    if (!playing || !validFps(multiplier)) return;
    anchorTime = now();
    anchorFrame = requested;
    speed = multiplier;
  }

  return { start, pause, setSpeed, get playing() { return playing; } };
}
