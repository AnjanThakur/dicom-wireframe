export const terminal = new Set(['Complete', 'Failed', 'Cancelled']);
export const pollDelay = { precheck: 1000, stage_a: 2000, stage_b: 3000, stage_v: 1000 };

export function createJobPoller({ request, owns, onJob, onTerminal, onConnection, onError, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const tasks = new Map();
  function stop() {
    for (const task of tasks.values()) { task.stopped = true; clearTimer(task.timer); }
    tasks.clear();
    onConnection(false);
  }
  function watch(job, context) {
    if (tasks.has(job.job_id) || !owns(context)) return;
    const task = { stopped: false, failures: 0, timer: null, job, terminalPending: false };
    tasks.set(job.job_id, task);
    const valid = () => !task.stopped && tasks.get(job.job_id) === task && owns(context);
    const schedule = delay => { task.timer = setTimer(tick, delay); };
    async function tick() {
      task.timer = null;
      if (!valid()) return;
      try {
        if (!task.terminalPending) {
          const fresh = await request(`/jobs/${encodeURIComponent(job.job_id)}`);
          if (!valid()) return;
          if (fresh.case_id !== context.caseId || fresh.analysis_version !== job.analysis_version
            || fresh.job_id !== job.job_id) throw new Error('Job ownership response mismatch.');
          task.job = fresh;
          await onJob(fresh, context);
          if (!valid()) return;
          task.terminalPending = terminal.has(fresh.status);
        }
        if (task.terminalPending) {
          await onTerminal(task.job, context);
          if (!valid()) return;
          tasks.delete(job.job_id);
          onConnection([...tasks.values()].some(t => t.failures > 0));
          return;
        }
        task.failures = 0;
        onConnection([...tasks.values()].some(t => t.failures > 0));
        schedule(pollDelay[job.type] || 2000);
      } catch (error) {
        if (!valid()) return;
        // Only GET/status reconciliation is retried, never a mutation.
        if (error.status && ![408, 429, 500, 502, 503, 504].includes(error.status)) {
          tasks.delete(job.job_id);
          onConnection([...tasks.values()].some(t => t.failures > 0));
          onError(error); return;
        }
        task.failures += 1;
        onConnection(true, error);
        schedule(Math.min(1000 * 2 ** Math.min(task.failures - 1, 4), 15000));
      }
    }
    schedule(pollDelay[job.type] || 1000);
  }
  return { watch, stop };
}
