// Every request goes to this site's own server. Search details travel in the
// request body, never in a URL, so they don't end up in logs or history.
//
// A copy built with scripts/build-pages.mjs is served as plain files (GitHub
// Pages), with no server to ask. It runs the server's sample-fare engine in the
// browser instead, and the page says so wherever prices appear.

export class ApiError extends Error {
  constructor(message, code, status) { super(message); this.code = code; this.status = status; }
}

export const filesOnly = document.querySelector('meta[name="ff-mode"]')?.content === 'files';

// the site's root, worked out from this file, so a subfolder works as well as a domain
const ROOT = new URL('../../', import.meta.url);

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(new URL(path, ROOT), { credentials: 'omit', cache: 'no-store', ...options });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError('No connection to the server', 'offline', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new ApiError(data?.error?.message || `Server answered ${res.status}`, data?.error?.code || 'error', res.status);
  return data;
}

function post(body, signal) {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal };
}

const server = {
  status: () => request('api/status'),
  search: (body, signal) => request('api/search', post(body, signal)),
  returns: (body, signal) => request('api/returns', post(body, signal)),
  booking: (body, signal) => request('api/booking', post(body, signal)),
  book: body => request('api/book', post(body)),
  aircraft: (lat, lon, signal) => request(`api/aircraft?lat=${lat.toFixed(1)}&lon=${lon.toFixed(1)}`, { signal })
};

let engine;
function local(name) {
  return async (...args) => {
    engine ||= import('./local-api.js').then(m => m.createLocalApi());
    const signal = args.find(a => a instanceof AbortSignal);
    try {
      const out = (await engine)[name](...args);
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return out;
    } catch (err) {
      if (err.name === 'AbortError' || err instanceof ApiError) throw err;
      throw new ApiError(err.message || 'Something went wrong', err.code || 'error', err.status || 500);
    }
  };
}

export const api = filesOnly
  ? Object.fromEntries(Object.keys(server).map(name => [name, local(name)]))
  : server;
