// Gateway identity and CSRF live only in this closure. No clinical state or tokens
// cross tabs, URLs, DOM attributes, logs or browser storage.
import { StaleOperation } from './session.mjs';

export function createAuthentication({ fetcher = fetch, onEnd, onIdentity, onNotice,
  onGate, now = () => Date.now(), channel = globalThis.BroadcastChannel
    ? new BroadcastChannel('cathlab-session') : null } = {}) {
  let enabled = false, ready = false, generation = 0, token = '', identity = null;
  let request, activityPending = false, lastActivity = -Infinity, verifying = null;
  let revalidationTimer;
  let logoutPending = false;
  const signedOutMessage = 'Signed out of this workstation. Provider sign-out may be unavailable; verify the operator on your next sign-in.';
  const controllers = new Set();
  const capture = () => generation;
  const owns = value => value === generation;
  function end(message, broadcast = false) {
    generation++; ready = false; token = ''; identity = null;
    clearTimeout(revalidationTimer);
    for (const controller of controllers) controller.abort();
    controllers.clear();
    onGate?.('closed', message);
    onIdentity?.(null);
    onEnd?.();
    if (broadcast) channel?.postMessage({ type: 'signed-out' });
  }
  async function read(path, epoch) {
    const controller = new AbortController(); controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetcher(path, { credentials: 'same-origin', redirect: 'error',
        cache: 'no-store', signal: controller.signal });
      if (!owns(epoch)) throw new StaleOperation();
      if (!response.ok) throw Object.assign(new Error('Session verification failed.'), { status: response.status });
      const body = await response.json();
      if (!owns(epoch)) throw new StaleOperation();
      return body;
    } finally { clearTimeout(timer); controllers.delete(controller); }
  }
  async function verify(initial = false) {
    if (!enabled) return true;
    if (verifying) return verifying;
    const epoch = generation;
    verifying = (async () => {
      try {
        // Identity must be accepted before any protected clinical request starts.
        const user = await read('/api/v1/me', epoch);
        const bootstrap = await read('/bootstrap', epoch);
        if (!owns(epoch)) throw new StaleOperation();
        if (typeof user?.user_id !== 'string' || !user.user_id || typeof user.display_name !== 'string'
          || !Array.isArray(user.roles) || !user.roles.length
          || user.roles.some(role => !['operator', 'admin'].includes(role))
          || bootstrap?.auth_mode !== 'oidc' || bootstrap.sign_in_url !== '/auth/login'
          || !/^[A-Za-z0-9_-]{43}$/.test(bootstrap.csrf_token)) throw new Error('Invalid bootstrap.');
        if (identity && (identity.user_id !== user.user_id || token !== bootstrap.csrf_token)) {
          end('The signed-in session changed. Reload to verify the current operator.');
          return false;
        }
        token = bootstrap.csrf_token; identity = Object.freeze(user); ready = true;
        onIdentity?.(identity); onGate?.('ready');
        clearTimeout(revalidationTimer);
        if (globalThis.document) revalidationTimer = setTimeout(() => {
          if (!document.hidden && ready) void verify();
        }, 30000);
        return true;
      } catch (error) {
        if (!owns(epoch) || error instanceof StaleOperation) return false;
        if (error.status === 401) end(logoutPending ? signedOutMessage : initial ? '' : 'Your session has ended. Sign in to continue.', logoutPending);
        else if (initial) end('Session verification is unavailable. Reload to try again.');
        else end('Session verification was interrupted. Reload to verify before continuing.');
        return false;
      } finally { verifying = null; }
    })();
    return verifying;
  }
  async function activity(event) {
    if (!enabled || !ready || !event.isTrusted || !['pointerdown', 'keydown', 'input', 'wheel'].includes(event.type)
      || globalThis.document?.hidden || activityPending || now() - lastActivity < 60000) return;
    lastActivity = now(); activityPending = true;
    try { await request('/auth/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }, ''); }
    catch (error) { if (!(error instanceof StaleOperation) && ready) onNotice?.('Activity could not be confirmed. The server session expiry still applies.'); }
    finally { activityPending = false; }
  }
  async function logout() {
    if (!ready || logoutPending) return;
    logoutPending = true;
    try {
      const result = await request('/auth/logout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }, '');
      if (result?.status !== 'signed_out') throw new Error('Unconfirmed logout.');
      end(signedOutMessage, true);
    } catch (error) {
      if (ready) onNotice?.('Sign-out was not confirmed. Try again. If the connection was interrupted, the server may already have revoked this session.');
    } finally { logoutPending = false; }
  }
  if (channel) channel.onmessage = event => {
    if (enabled && ['signed-out', 'sign-in'].includes(event.data?.type)) end('The session changed in another tab. Sign in or reload to continue.');
  };
  return { capture, owns, activity, logout, verify,
    get enabled() { return enabled; }, get ready() { return ready; },
    setRequest(value) { request = value; },
    async start(config) {
      enabled = config.auth_mode === 'oidc';
      if (!enabled) { ready = true; onGate?.('ready'); return true; }
      return verify(true);
    },
    prepare(url, method, headers) {
      if (!enabled) return;
      headers.delete('X-CSRF-Token');
      if (!ready) throw new StaleOperation();
      if (url === '/practice/frame.png' && method === 'GET') return;
      const dicomFrame = method === 'POST' && /^\/practice\/dicom\/\d{1,3}$/.test(url);
      const practiceWorkspace = ['GET', 'POST'].includes(method)
        && /^\/practice\/archive\/case-[A-Za-z0-9_-]+\/practice-dicom-[a-f0-9]{32}\/workspace(\?frame=\d{1,3})?$/.test(url);
      const practiceQuality = method === 'GET'
        && /^\/practice\/archive\/case-[A-Za-z0-9_-]+\/practice-dicom-[a-f0-9]{32}\/quality$/.test(url);
      const practiceCaseManagement = method === 'POST'
        && /^\/practice\/archive\/case-[A-Za-z0-9_-]+\/manage$/.test(url);
      const patients = ['GET', 'POST'].includes(method) && url === '/practice/archive/patients'
        || method === 'POST' && /^\/practice\/archive\/patients\/patient-[a-f0-9]{32}(\/studies)?$/.test(url)
        || method === 'GET' && /^\/practice\/archive\/patients\/patient-[a-f0-9]{32}\/studies\?(?:limit=\d+&offset=\d+&include_archived=(?:true|false))$/.test(url);
      if (!dicomFrame && !practiceWorkspace && !practiceQuality && !practiceCaseManagement && !patients && !url.startsWith('/api/v1/') && !['/auth/activity', '/auth/logout'].includes(url)) throw new Error('Unsupported authenticated request.');
      if (!['GET', 'HEAD'].includes(method)) headers.set('X-CSRF-Token', token);
    },
    unauthorized(error) {
      if (logoutPending) { end(signedOutMessage, true); return; }
      const supplied = [error?.payload?.message, error?.payload?.remediation]
        .filter(value => typeof value === 'string' && value.trim()).join(' ');
      end(supplied || 'Your session has ended. Sign in to continue.', true);
    },
    signIn() {
      // Restore the selected acquisition using validated fields on the same-origin gateway.
      channel?.postMessage({ type: 'sign-in' });
      const target = new URL('/', location.origin);
      const current = new URL(location.href).searchParams;
      const caseId = current.get('case');
      if (caseId) {
        target.searchParams.set('case', caseId);
        const series = current.get('series') || '';
        const frame = current.get('frame') || '';
        if (/^[A-Za-z0-9._~-]{1,100}$/.test(series) && /^[1-9][0-9]{0,2}$/.test(frame) && Number(frame) <= 300) {
          target.searchParams.set('series', series);
          target.searchParams.set('frame', frame);
        }
        if (current.get('view') === 'review') target.searchParams.set('view', 'review');
      }
      location.assign('/auth/login?return_to=' + encodeURIComponent(target.pathname + target.search));
    },
    suspend() { if (enabled) end('Verifying session. Reload to continue.'); },
    close() { clearTimeout(revalidationTimer); channel?.close(); for (const controller of controllers) controller.abort(); controllers.clear(); },
  };
}
