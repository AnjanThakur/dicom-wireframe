// UI operation ownership, not a replacement for authoritative backend state.
export class StaleOperation extends Error {}

export function createSession(state) {
  let generation = 0;
  let disposed = false;
  const controllers = new Set();
  const associations = new Map();
  const capture = () => Object.freeze({ epoch: state.epoch, generation,
    caseId: state.case?.case_id ?? null, seriesId: state.series?.series_id ?? null,
    version: state.case?.analysis_version ?? null, archived: Boolean(state.case?.archived) });
  const owns = context => !disposed && Object.entries(context).every(([k, v]) => capture()[k] === v);
  function invalidate() {
    generation += 1;
    for (const controller of controllers) controller.abort();
    controllers.clear();
  }
  return { capture, owns, invalidate,
    assert(context) { if (!owns(context)) throw new StaleOperation(); },
    controller() { const controller = new AbortController(); controllers.add(controller); return controller; },
    release(controller) { controllers.delete(controller); },
    bind(job, context) { associations.set(`${job.case_id}/${job.analysis_version}/${job.job_id}`, context.seriesId); },
    associated(job, seriesId = state.series?.series_id) {
      return Boolean(seriesId) && associations.get(`${job.case_id}/${job.analysis_version}/${job.job_id}`) === seriesId;
    },
    dispose() { invalidate(); disposed = true; associations.clear(); },
  };
}
