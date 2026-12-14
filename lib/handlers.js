// Every API route, written once and shared by server.js and the serverless functions.

import { readJSON, sendJSON, sendError, fetchWithTimeout, refreshTarget, HttpError } from './http.js';
import { TTLCache, HourlyLimit, stableKey } from './cache.js';
import { validateSearch, validateToken, CURRENCIES } from './validate.js';
import * as serp from './serpapi.js';
import { sampleSearch, sampleReturns, sampleBooking, isSampleToken } from './sample.js';
import { normalizeResults, normalizeBooking, proxiedLogo } from './normalize.js';
import { AIRLINES, airlineFromCallsign } from './airlines.js';
import { TRUSTED_AGENCIES, onSellerSite } from './sellers.js';

function config() {
  const key = process.env.SERPAPI_KEY || '';
  const forced = (process.env.FARE_SOURCE || '').toLowerCase();
  return {
    key,
    source: forced === 'sample' || !key ? 'sample' : 'live',
    deepSearch: process.env.DEEP_SEARCH !== 'false',
    hl: process.env.SERPAPI_HL || 'en',
    gl: process.env.SERPAPI_GL || 'in'
  };
}

const results = new TTLCache(300);
const logos = new TTLCache(400);
const sky = new TTLCache(100);
let limit;
const quota = () => (limit ||= new HourlyLimit(Number(process.env.SEARCH_LIMIT_PER_HOUR) || 45));

function takeQuota() {
  if (!quota().take()) throw new HttpError(429, 'Too many live searches this hour, try again in a few minutes', 'rate_limited');
}

const ALLOWED_SITES = new Set([
  ...Object.values(AIRLINES).map(a => a.site),
  ...Object.values(TRUSTED_AGENCIES).map(a => a.site)
]);

// ---------- routes ----------

async function status(req, res) {
  const cfg = config();
  sendJSON(res, 200, { source: cfg.source, deepSearch: cfg.deepSearch, remainingThisHour: quota().remaining(), currencies: CURRENCIES });
}

async function search(req, res) {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST', 'method');
  const cfg = config();
  const q = validateSearch(await readJSON(req));
  const key = `s:${cfg.source}:${stableKey({ ...q, meta: cfg.source === 'sample' ? q.meta : null })}`;
  const hit = results.get(key);
  if (hit) return sendJSON(res, 200, { ...hit, cached: true });

  let raw;
  if (cfg.source === 'sample') raw = sampleSearch(q);
  else { takeQuota(); raw = await serp.searchFlights(q, cfg); }

  const payload = { source: cfg.source, currency: q.currency, fetchedAt: new Date().toISOString(), ...normalizeResults(raw) };
  results.set(key, payload, 20 * 60_000);
  sendJSON(res, 200, payload);
}

async function returns(req, res) {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST', 'method');
  const cfg = config();
  const body = await readJSON(req);
  const q = validateSearch(body);
  if (!q.ret) throw new HttpError(400, 'Return flights need a return date', 'bad_request');
  const token = validateToken(body.departureToken, 'Departure token');
  const key = `r:${stableKey({ ...q, token })}`;
  const hit = results.get(key);
  if (hit) return sendJSON(res, 200, { ...hit, cached: true });

  let raw;
  if (isSampleToken(token)) raw = sampleReturns(q, token);
  else { takeQuota(); raw = await serp.searchReturns(q, token, cfg); }

  const payload = { source: isSampleToken(token) ? 'sample' : 'live', currency: q.currency, fetchedAt: new Date().toISOString(), ...normalizeResults(raw) };
  results.set(key, payload, 20 * 60_000);
  sendJSON(res, 200, payload);
}

async function booking(req, res) {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST', 'method');
  const cfg = config();
  const body = await readJSON(req);
  const q = validateSearch(body);
  const token = validateToken(body.bookingToken, 'Booking token');
  const airlines = Array.isArray(body.airlines) ? body.airlines.slice(0, 6).map(String) : [];
  const code = /^[A-Z0-9]{2}$/.test(String(body.code || '')) ? body.code : null;
  const key = `b:${stableKey({ ...q, token })}`;
  const hit = results.get(key);
  if (hit) return sendJSON(res, 200, { ...hit, cached: true });

  let raw;
  if (isSampleToken(token)) raw = sampleBooking(token);
  else { takeQuota(); raw = await serp.bookingOptions(q, token, cfg); }

  const payload = { source: isSampleToken(token) ? 'sample' : 'live', currency: q.currency, ...normalizeBooking(raw, airlines, code) };
  results.set(key, payload, 10 * 60_000);
  sendJSON(res, 200, payload);
}

// Follows the fare source's booking redirect on the server, so the click-tracking
// hop never sees the traveller. Falls back to the seller's own website.
async function book(req, res) {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST', 'method');
  const body = await readJSON(req);
  const request = body.request && typeof body.request === 'object' ? body.request : null;
  const site = typeof body.site === 'string' && ALLOWED_SITES.has(body.site) ? body.site : null;

  if (request?.url) {
    let u = null;
    try { u = new URL(String(request.url)); } catch { /* ignore */ }
    const fromGoogle = u && u.protocol === 'https:' && /(^|\.)google\.com$/.test(u.hostname) && u.pathname.startsWith('/travel/clk');
    if (fromGoogle) {
      try {
        const post = typeof request.postData === 'string' && request.postData.length < 16000 ? request.postData : null;
        const r = await fetchWithTimeout(u.href, {
          method: post ? 'POST' : 'GET',
          body: post || undefined,
          headers: post ? { 'content-type': 'application/x-www-form-urlencoded' } : {},
          redirect: 'manual'
        }, 12000);
        let target = r.headers.get('location');
        if (!target && r.status === 200) {
          const html = await r.text();
          target = refreshTarget(html) || /location\.(?:replace|href)\s*\(?\s*=?\s*["']([^"']+)["']/i.exec(html)?.[1];
        }
        if (target) {
          const t = new URL(target, u);
          // a verified seller's link must land on that seller's own website;
          // only an airline missing from our list (no site) is taken as Google resolved it
          const ok = t.protocol === 'https:' && !/(^|\.)google\.[a-z.]+$/.test(t.hostname) && (site ? onSellerSite(t.href, site) : true);
          if (ok) return sendJSON(res, 200, { url: t.href, direct: true });
        }
      } catch { /* fall through to the seller's site */ }
    }
  }
  if (site) return sendJSON(res, 200, { url: site, direct: false });
  throw new HttpError(502, 'This seller could not be opened, try another one', 'book_failed');
}

async function logo(req, res) {
  const src = new URL(req.url, 'http://local').searchParams.get('src') || '';
  if (!proxiedLogo(src)) throw new HttpError(400, 'Not an airline logo', 'bad_request');
  let img = logos.get(src);
  if (!img) {
    const r = await fetchWithTimeout(src, {}, 8000);
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\//.test(type)) throw new HttpError(404, 'Logo not found', 'not_found');
    img = { type, body: Buffer.from(await r.arrayBuffer()) };
    logos.set(src, img, 7 * 86400_000);
  }
  res.statusCode = 200;
  res.setHeader('content-type', img.type);
  res.setHeader('cache-control', 'public, max-age=604800, immutable');
  res.setHeader('x-content-type-options', 'nosniff');
  res.end(img.body);
}

// Live aircraft from the open adsb.lol network, fetched by the server.
async function aircraft(req, res) {
  const p = new URL(req.url, 'http://local').searchParams;
  const rawLat = (p.get('lat') || '').trim(), rawLon = (p.get('lon') || '').trim();
  const lat = Math.round(Number(rawLat) * 10) / 10;
  const lon = Math.round(Number(rawLon) * 10) / 10;
  // Number('') is 0, so a missing value must be caught before it becomes the Gulf of Guinea
  if (!rawLat || !rawLon || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new HttpError(400, 'lat and lon are required', 'bad_request');
  }
  const key = `${lat},${lon}`;
  let data = sky.get(key);
  if (!data) {
    const r = await fetchWithTimeout(`https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/250`, {}, 10000);
    if (!r.ok) throw new HttpError(502, 'Live aircraft feed is unavailable', 'upstream');
    const j = await r.json();
    const list = (j.ac || [])
      .filter(a => Number.isFinite(a.lat) && Number.isFinite(a.lon) && a.alt_baro !== 'ground' && (a.seen_pos ?? 0) < 60)
      .slice(0, 400)
      .map(a => {
        const callsign = String(a.flight || '').trim();
        const al = airlineFromCallsign(callsign);
        return [
          Math.round(a.lat * 1e4) / 1e4, Math.round(a.lon * 1e4) / 1e4,
          Math.round(a.track ?? a.true_heading ?? 0), Math.round(a.gs ?? 0),
          Number.isFinite(a.alt_baro) ? a.alt_baro : 0,
          callsign, a.t || '', al ? al.name : '',
          a.category || '' // its own size class: A1 light to A5 heavy, A7 helicopter
        ];
      });
    data = { at: Date.now(), radiusNm: 250, aircraft: list };
    sky.set(key, data, 8000);
  }
  res.setHeader('cache-control', 'no-store');
  sendJSON(res, 200, data);
}

const ROUTES = { status, search, returns, booking, book, logo, aircraft };

export async function handle(route, req, res) {
  try {
    const fn = ROUTES[route];
    if (!fn) throw new HttpError(404, 'Not found', 'not_found');
    await fn(req, res);
  } catch (err) {
    sendError(res, err);
  }
}

export const routeNames = Object.keys(ROUTES);
