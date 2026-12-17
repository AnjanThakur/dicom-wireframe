import { json } from "./api-client.mjs";

export function createPracticeWorkspaceArchive(request, onStatus) {
  const records = new Map();
  const pathFor = (caseId, seriesId) => `/practice/archive/${encodeURIComponent(caseId)}/${encodeURIComponent(seriesId)}/workspace`;
  const key = (path, frame) => `${path}?frame=${frame}`;
  let disposed = false;

  async function latest(caseId, seriesId, signal) {
    const path = pathFor(caseId, seriesId);
    const sameAngiogram = [...records.values()].filter(record => record.path === path);
    await Promise.all(sameAngiogram.map(record => record.sending));
    return request(path, { signal }, "");
  }

  async function open(caseId, seriesId, frame, signal) {
    const path = pathFor(caseId, seriesId);
    const cached = records.get(key(path, frame));
    await cached?.sending;
    if (cached?.pending) return cached;
    const saved = await request(key(path, frame), { signal }, "");
    const record = { path, frame, saved: saved.state, revision: saved.revision, pending: null, sending: null, error: null };
    records.set(key(path, frame), record);
    return record;
  }

  function flush(record) {
    if (disposed || record.sending || !record.pending) return;
    record.error = null;
    record.sending = (async () => {
      while (record.pending && !disposed) {
        const snapshot = record.pending;
        onStatus(record, "Saving…");
        try {
          const result = await request(record.path, json({ frame:record.frame, revision:record.revision, state:snapshot }), "");
          if (disposed) return;
          record.revision = result.revision;
          record.saved = snapshot;
          if (record.pending === snapshot) record.pending = null;
        } catch (error) {
          if (!disposed) {
            record.error = error;
            onStatus(record, error.status === 409 ? "Saved work changed elsewhere" : "Changes pending · save failed");
          }
          return;
        }
      }
      if (!disposed) onStatus(record, "Saved");
    })().finally(() => { record.sending = null; });
  }

  return {
    open, latest,
    save(record, snapshot) {
      record.pending = snapshot;
      if (record.error?.status !== 409) flush(record);
    },
    retry: flush,
    dispose() { disposed = true; records.clear(); request.dispose(); },
  };
}
