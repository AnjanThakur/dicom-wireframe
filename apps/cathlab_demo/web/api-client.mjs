import { StaleOperation } from './session.mjs';

export class RequestError extends Error {
  constructor(response, body) {
    super(body.error?.message || `Request failed (${response.status}).`);
    this.status = response.status;
    this.payload = body.error;
  }
}

export const json = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body) });

export function createApiClient(session, onUnauthorized, fetcher = fetch) {
  // Retain in-flight mutations across navigation. Never replay a failed mutation.
  const mutations = new Map();
  return async function request(path, options = {}, prefix = '/api/v1') {
    const context = session.capture();
    session.assert(context);
    const method = options.method || 'GET';
    const mutation = method !== 'GET' && method !== 'HEAD';
    const key = `${prefix}${path}/${context.version}/${method}/${typeof options.body === 'string' ? options.body : ''}`;
    const controller = session.controller();
    const timer = setTimeout(() => controller.abort(), 15000);
    async function perform() {
      const response = await fetcher(prefix + path, { ...options, credentials: 'same-origin',
        redirect: 'error', signal: controller.signal });
      const body = response.status === 204 ? null : await response.json().catch(() => ({}));
      if (!response.ok) throw new RequestError(response, body ?? {});
      if (response.status !== 204 && !response.headers.get('content-type')?.includes('application/json')) {
        throw new Error('The Cine Physiology gateway returned an unexpected response.');
      }
      return body;
    }
    try {
      // Mutation requests are not aborted on context change: their outcome may be unknown.
      if (mutation) session.release(controller);
      let pending = mutation && mutations.get(key);
      if (!pending) {
        pending = perform();
        if (mutation) {
          mutations.set(key, pending);
          const release = () => { if (mutations.get(key) === pending) mutations.delete(key); };
          pending.then(release, release);
        }
      }
      const result = await pending;
      session.assert(context);
      return result;
    } catch (error) {
      if (!session.owns(context)) throw new StaleOperation();
      if (error.status === 401) onUnauthorized();
      throw error;
    } finally {
      clearTimeout(timer);
      session.release(controller);

    }
  };
}
