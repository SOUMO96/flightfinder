// Small HTTP helpers shared by the local server and the serverless functions.
// Outbound requests carry no cookies and a generic user agent, so a fare source
// only ever sees this server, never the traveller.

export const OUTBOUND_UA = 'FlightFinder/2.0';

export class HttpError extends Error {
  constructor(status, message, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function fetchWithTimeout(url, options = {}, ms = 30000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, {
      ...options,
      signal: ctrl.signal,
      headers: { 'user-agent': OUTBOUND_UA, ...(options.headers || {}) }
    });
  } catch (err) {
    if (err.name === 'AbortError') throw new HttpError(504, 'The fare source took too long to answer', 'timeout');
    throw new HttpError(502, 'Could not reach the fare source', 'upstream');
  } finally {
    clearTimeout(timer);
  }
}

export async function readJSON(req, limit = 32 * 1024) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return parse(req.body);
  if (Buffer.isBuffer(req.body)) return parse(req.body.toString('utf8'));

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Request is too large', 'too_large');
    chunks.push(chunk);
  }
  return parse(Buffer.concat(chunks).toString('utf8'));

  function parse(text) {
    if (!text) return {};
    let v;
    try { v = JSON.parse(text); }
    catch { throw new HttpError(400, 'Request body is not valid JSON', 'bad_json'); }
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new HttpError(400, 'Request body must be a JSON object', 'bad_json');
    return v;
  }
}

const API_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer'
};

export function sendJSON(res, status, data) {
  res.statusCode = status;
  for (const [k, v] of Object.entries(API_HEADERS)) res.setHeader(k, v);
  res.end(JSON.stringify(data));
}

export function sendError(res, err) {
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'internal';
  const message = err instanceof HttpError ? err.message : 'Something went wrong on our side';
  if (!(err instanceof HttpError)) console.error(err);
  sendJSON(res, status, { error: { code, message } });
}

// Where a page's <meta http-equiv="refresh"> tag leads, or null. Its attributes can
// come in either order, and the address is often quoted again inside content="…".
export function refreshTarget(html) {
  for (const [tag] of String(html).matchAll(/<meta\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    if (!/\shttp-equiv\s*=\s*["']?refresh\b/i.test(tag)) continue;
    const content = /\scontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const text = (content?.[1] ?? content?.[2] ?? '')
      .replace(/&quot;|&#34;/g, '"').replace(/&#0?39;|&#x27;|&apos;/gi, "'").replace(/&amp;/g, '&');
    const url = /^\s*[\d.]*\s*[;,]\s*url\s*=\s*(?:"([^"]+)"|'([^']+)'|(\S+))/i.exec(text);
    if (url) return url[1] ?? url[2] ?? url[3];
  }
  return null;
}
