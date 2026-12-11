// FlightFinder local server: static site + API, no dependencies.
//   node server.js            (reads .env if present)
//
// Privacy: this server never logs, stores or forwards IP addresses, sets no
// cookies, and its Content-Security-Policy stops the page from contacting any
// other company. Fare sources only ever see this server.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { handle, routeNames } from './lib/handlers.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');

// ---- .env (KEY=value lines) ----
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
} catch { /* no .env, fine */ }

export const SECURITY_HEADERS = {
  'content-security-policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join('; '),
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=(), interest-cohort=()'
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.bin', '.txt']);

function badRequest(res) {
  res.statusCode = 400;
  res.setHeader('content-type', 'text/plain; charset=utf-8');
  res.end('Bad request');
}

function serveStatic(req, res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { return badRequest(res); }
  if (rel.includes('\0')) return badRequest(res);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.statusCode = 403; return res.end('Forbidden'); }

  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.statusCode = 404;
      res.setHeader('content-type', 'text/plain; charset=utf-8');
      return res.end('Not found');
    }
    const ext = path.extname(file).toLowerCase();
    res.setHeader('content-type', MIME[ext] || 'application/octet-stream');
    // code revalidates on every load so a deploy is picked up at once; fonts and data can be kept
    res.setHeader('cache-control', ['.html', '.js', '.css'].includes(ext) ? 'no-cache' : 'public, max-age=86400');
    const stream = fs.createReadStream(file);
    stream.on('error', () => res.destroy());
    if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      res.setHeader('content-encoding', 'gzip');
      res.setHeader('vary', 'accept-encoding');
      stream.pipe(zlib.createGzip({ level: 6 })).pipe(res);
    } else {
      res.setHeader('content-length', st.size);
      stream.pipe(res);
    }
  });
}

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  // a malformed request gets a 400; nothing a visitor sends may stop the server
  try {
    let pathname;
    try { pathname = new URL(req.url, 'http://local').pathname; } catch { return badRequest(res); }

    const api = /^\/api\/([a-z]+)$/.exec(pathname);
    if (api) {
      if (!routeNames.includes(api[1])) { res.statusCode = 404; return res.end(); }
      return await handle(api[1], req, res);
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; return res.end(); }
    serveStatic(req, res, pathname);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  }
});

const portArg = process.argv.find(a => a.startsWith('--port='));
const port = Number(portArg?.slice(7)) || Number(process.env.PORT) || 8080;
server.listen(port, () => {
  const live = process.env.SERPAPI_KEY && process.env.FARE_SOURCE !== 'sample';
  console.log(`FlightFinder on http://localhost:${port}  (fares: ${live ? 'live' : 'sample, add SERPAPI_KEY to .env for live fares'})`);
});
