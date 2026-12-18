import { StaleOperation } from './session.mjs';

export class RequestError extends Error {
  constructor(response, body, path, method) {
    const payload = body?.error;
    const valid = typeof payload?.code === 'string' && typeof payload?.message === 'string'
      && Boolean(payload.code.trim() && payload.message.trim());
    super(valid ? payload.message : 'The service returned an unexpected response.');
    this.status = response.status;
    this.payload = valid ? payload : null;
    this.infrastructure = !valid || response.status >= 500;
    this.path = path;
    this.method = method;
  }
}

export const json = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body) });

export function createApiClient(session, onUnauthorized, fetcher = fetch, authentication = null) {
  // Retain in-flight mutations across navigation. Never replay a failed mutation.
  const mutations = new Map();
  const controllers = new Set();
  async function request(path, options = {}, prefix = '/api/v1', responseType = 'json') {
    const url = prefix + path;
    if (!url.startsWith('/') || url.startsWith('//') || /[\\\r\n#]/.test(url)) throw new Error('API requests must use same-origin paths.');
    const authContext = authentication?.capture();
    const context = session.capture();
    session.assert(context);
    const method = (options.method || 'GET').toUpperCase();
    const headers = new Headers(options.headers);
    authentication?.prepare(url, method, headers);
    // FormData owns its multipart boundary; never supply a JSON content type.
    if (typeof FormData !== 'undefined' && options.body instanceof FormData) headers.delete('Content-Type');
    const mutation = method !== 'GET' && method !== 'HEAD' && responseType !== 'dicom-image';
    const key = `${prefix}${path}/${context.version}/${method}/${typeof options.body === 'string' ? options.body : ''}`;
    const controller = session.controller();
    const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
    controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), 15000);
    async function perform() {
      const response = await fetcher(url, { ...options, method, headers, credentials: 'same-origin',
        redirect: 'error', signal });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new RequestError(response, body, path, method);
      }
      if (response.status === 204) return null;
      const contentType = response.headers.get('content-type') || '';
      if (responseType === 'image' && contentType.includes('image/png')) return response.blob();
      if (responseType === 'dicom-image' && contentType.includes('image/png')) {
        const frameCount = Number(response.headers.get('X-Frame-Count'));
        if (Number.isInteger(frameCount) && frameCount > 0 && frameCount <= 300) {
          let review = null;
          try { review = JSON.parse(response.headers.get('X-DICOM-Review')); } catch { /* Optional metadata. */ }
          return { frameCount, review, blob: await response.blob() };
        }
      }
      if (['json', 'artifact'].includes(responseType) && contentType.includes('application/json')) {
        try {
          if (responseType === 'json') return await response.json();
          const blob = await response.blob();
          const jsonText = new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer());
          return { blob, record: JSON.parse(jsonText) };
        }
        catch { throw new RequestError(response, null, path, method); }
      }
      throw new RequestError(response, null, path, method);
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
      if (authentication && !authentication.owns(authContext)) throw new StaleOperation();
      session.assert(context);
      return result;
    } catch (error) {
      if (authentication && !authentication.owns(authContext)) throw new StaleOperation();
      // A current auth-session 401 is global, including images and stale case reads.
      if (error.status === 401 && (authentication?.enabled || session.owns(context))) onUnauthorized(error);
      if (!session.owns(context)) throw new StaleOperation();
      throw error;
    } finally {
      clearTimeout(timer);
      session.release(controller);
      controllers.delete(controller);

    }
  };
  request.dispose = () => { for (const controller of controllers) controller.abort(); controllers.clear(); mutations.clear(); };
  return request;
}
