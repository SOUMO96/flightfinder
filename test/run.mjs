// FlightFinder tests: npm test (Node's built-in runner, nothing to install)
//
// The unit tests cover the rules that protect a traveller: which sellers may be
// linked and in what order, which searches, tokens and logos are accepted, and
// that sample fares add up. The server tests start server.js on a spare port in
// sample mode. No test sends a request outside this computer.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateSearch, validateToken } from '../lib/validate.js';
import { verifySeller, onSellerSite, TRUSTED_AGENCIES } from '../lib/sellers.js';
import { refreshTarget } from '../lib/http.js';
import { AIRLINES } from '../lib/airlines.js';
import { normalizeResults, normalizeBooking, proxiedLogo } from '../lib/normalize.js';
import { sampleSearch, sampleReturns, sampleBooking, decodeToken } from '../lib/sample.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const day = n => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);
const META = { distanceKm: 1137, fromCountry: 'IN', toCountry: 'IN' };
const search = over => ({ from: 'DEL', to: 'BOM', depart: day(30), adults: 1, cabin: 1, currency: 'INR', ...over });
const all = raw => [...(raw.best_flights || []), ...(raw.other_flights || [])];

function rejects(body, pattern) {
  assert.throws(() => validateSearch(body), err => err.status === 400 && pattern.test(err.message));
}

// ---------------------------------------------------------------- searches

describe('search validation', () => {
  test('accepts a normal search and tidies the codes', () => {
    const q = validateSearch(search({ from: ' del ', to: 'bom, nmi' }));
    assert.equal(q.from, 'DEL');
    assert.equal(q.to, 'BOM,NMI');
    assert.equal(q.adults, 1);
    assert.equal(q.ret, null);
  });

  test('accepts a city with up to seven airports, not eight', () => {
    assert.equal(validateSearch(search({ to: 'LHR,LGW,STN,LTN,LCY,SEN,BQH' })).to.split(',').length, 7);
    rejects(search({ to: 'LHR,LGW,STN,LTN,LCY,SEN,BQH,OXF' }), /arrival/);
  });

  test('rejects codes that are not airports', () => {
    rejects(search({ from: 'DE' }), /departure/);
    rejects(search({ from: 'DEL1' }), /departure/);
    rejects(search({ to: 'BOM;DROP' }), /arrival/);
  });

  test('rejects the same airport at both ends', () => {
    rejects(search({ from: 'LHR', to: 'LGW,LHR' }), /different/);
  });

  test('rejects past, unreal and too-distant dates', () => {
    rejects(search({ depart: day(-3) }), /past/);
    rejects(search({ depart: '2027-02-30' }), /real date/);
    rejects(search({ depart: '30/12/2026' }), /date like/);
    rejects(search({ depart: day(400) }), /11 months/);
  });

  test('a return may be the same day but not earlier', () => {
    rejects(search({ depart: day(20), ret: day(10) }), /before/);
    assert.equal(validateSearch(search({ depart: day(20), ret: day(20) })).ret, day(20));
  });

  test('keeps travellers within what airlines sell', () => {
    rejects(search({ adults: 0 }), /Adults/);
    rejects(search({ adults: 1.5 }), /whole number/);
    rejects(search({ adults: 2, infantsLap: 3 }), /lap/);
    rejects(search({ adults: 5, children: 5 }), /9 travellers/);
  });

  test('rejects currencies it cannot price', () => {
    rejects(search({ currency: 'BTC' }), /currency/);
  });

  test('booking tokens must look like tokens', () => {
    assert.equal(validateToken('WyJDaEF-_=', 'Booking token'), 'WyJDaEF-_=');
    for (const bad of ['', 'a'.repeat(8001), '<script>', 'abc def', 'x"y']) {
      assert.throws(() => validateToken(bad, 'Booking token'), /missing or malformed/, JSON.stringify(bad));
    }
  });
});

// ---------------------------------------------------------------- sellers

describe('who may sell a ticket', () => {
  test('the airline itself, with its own website', () => {
    assert.deepEqual(verifySeller('IndiGo', true), { kind: 'airline', site: 'https://www.goindigo.in' });
  });

  test('a seller named like an airline on this trip counts as that airline', () => {
    assert.equal(verifySeller('Air India', false, ['Air India']).kind, 'airline');
  });

  test('long-established agencies, whatever the spacing or case', () => {
    assert.deepEqual(verifySeller('Make My Trip', false), { kind: 'agency', site: 'https://www.makemytrip.com' });
    assert.equal(verifySeller('IXIGO', false).kind, 'agency');
  });

  test('everyone else is unverified and gets no link', () => {
    for (const name of ['Unlisted agency', 'MakeMyTrip Deals', 'Cheap-Fares-24x7', 'goindigo.in.bookings', 'Emirates', '']) {
      assert.deepEqual(verifySeller(name, false, ['IndiGo', '']), { kind: 'unverified', site: null }, name);
    }
  });

  test('a booking link must land on that seller’s own website', () => {
    const site = 'https://www.goindigo.in';
    for (const ok of ['https://www.goindigo.in/booking?x=1', 'https://book.goindigo.in/', 'https://goindigo.in/']) {
      assert.equal(onSellerSite(ok, site), true, ok);
    }
    for (const bad of ['http://www.goindigo.in/', 'https://www.goindigo.in.scam.net/', 'https://goindigo-deals.in/',
      'https://evilgoindigo.in/', 'https://www.goindigo.in@scam.net/', 'javascript:alert(1)', 'not a url']) {
      assert.equal(onSellerSite(bad, site), false, bad);
    }
  });

  test('every listed seller has an https website with a real domain of its own', () => {
    const sites = [...Object.values(AIRLINES), ...Object.values(TRUSTED_AGENCIES)].map(a => a.site);
    assert.ok(sites.length > 50);
    for (const s of sites) {
      const u = new URL(s);
      assert.equal(u.protocol, 'https:', s);
      assert.ok(u.hostname.replace(/^www\./, '').split('.').length >= 2, s);
      assert.ok(onSellerSite(`${s}/flights`, s), s);
    }
  });
});

describe('booking options', () => {
  const opt = (book_with, price, airline = false, extra = {}) => ({ together: { book_with, price, airline, ...extra } });
  const clk = { url: 'https://www.google.com/travel/clk/f', post_data: 'u=abc' };
  const { options } = normalizeBooking({
    booking_options: [
      opt('Unlisted agency', 9000),
      opt('MakeMyTrip', 10300),
      opt('IndiGo', 10500, true, { option_title: 'Flexi' }),
      opt('ixigo', 10100),
      opt('IndiGo', 10000, true, { option_title: 'Saver', booking_request: clk })
    ]
  }, ['IndiGo'], '6E');

  test('airline first, then agencies, then unverified, each cheapest first', () => {
    assert.deepEqual(options.map(o => `${o.kind}:${o.seller}:${o.price}`), [
      'airline:IndiGo:10000',
      'airline:IndiGo:10500',
      'agency:ixigo:10100',
      'agency:MakeMyTrip:10300',
      'unverified:Unlisted agency:9000'
    ]);
  });

  test('a cheaper unverified seller still gets no link', () => {
    assert.equal(options.at(-1).site, null);
  });

  test('the booking request is kept for the server to resolve', () => {
    assert.deepEqual(options[0].request, { url: clk.url, postData: clk.post_data });
  });

  test('an airline sale under an unknown name falls back to the airline flying the trip', () => {
    const [o] = normalizeBooking({ booking_options: [opt('IndiGo Airlines Ltd', 5000, true)] }, [], '6E').options;
    assert.equal(o.kind, 'airline');
    assert.equal(o.site, 'https://www.goindigo.in');
  });

  test('an unverified seller never borrows the airline website', () => {
    const [o] = normalizeBooking({ booking_options: [opt('Fly Cheap 24', 5000)] }, [], '6E').options;
    assert.equal(o.kind, 'unverified');
    assert.equal(o.site, null);
  });

  test('separate tickets add up and are only as trusted as the weaker seller', () => {
    const [o] = normalizeBooking({
      booking_options: [{
        separate_tickets: true,
        departing: { book_with: 'IndiGo', airline: true, price: 4000 },
        returning: { book_with: 'Fly Cheap 24', airline: false, price: 3500 }
      }]
    }, ['IndiGo'], '6E').options;
    assert.equal(o.price, 7500);
    assert.equal(o.kind, 'unverified');
    assert.equal(o.legs[1].site, null);
  });

  test('no options from the source means none shown', () => {
    assert.deepEqual(normalizeBooking({ empty: true }), { options: [] });
    assert.deepEqual(normalizeBooking({}), { options: [] });
  });
});

// ---------------------------------------------------------------- results

describe('flight results', () => {
  const logo = 'https://www.gstatic.com/flights/airline_logos/70px/6E.png';
  const seg = (num, from, to, dep, arr) => ({
    flight_number: num, airline: 'IndiGo', duration: 120, airline_logo: logo,
    departure_airport: { id: from, name: from, time: dep },
    arrival_airport: { id: to, name: to, time: arr }
  });
  const nonstop = { flights: [seg('6E 2011', 'DEL', 'BOM', '2026-12-26 06:00', '2026-12-26 08:00')], total_duration: 120, price: 4190, booking_token: 't1' };
  const onestop = {
    flights: [seg('6E 101', 'DEL', 'HYD', '2026-12-26 09:00', '2026-12-26 11:00'), seg('6E 202', 'HYD', 'BOM', '2026-12-26 12:30', '2026-12-26 14:30')],
    layovers: [{ id: 'HYD', name: 'Rajiv Gandhi International Airport', duration: 90 }],
    total_duration: 330, price: 3900, booking_token: 't2'
  };

  test('the same flight listed twice is shown once', () => {
    const { itineraries } = normalizeResults({ best_flights: [nonstop], other_flights: [nonstop, onestop] });
    assert.equal(itineraries.length, 2);
    assert.deepEqual(itineraries.map(i => i.isBest), [true, false]);
  });

  test('stops, codes, layovers and logos come from the segments', () => {
    const [it] = normalizeResults({ other_flights: [onestop] }).itineraries;
    assert.equal(it.stops, 1);
    assert.equal(it.totalMinutes, 330);
    assert.deepEqual(it.codes, ['6E']);
    assert.equal(it.layovers[0].code, 'HYD');
    assert.equal(it.logo, `api/logo?src=${encodeURIComponent(logo)}`);
  });

  test('journey time is worked out when the source leaves it out', () => {
    const [it] = normalizeResults({ other_flights: [{ ...onestop, total_duration: undefined }] }).itineraries;
    assert.equal(it.totalMinutes, 120 + 90 + 120);
  });

  test('a result without flights is dropped', () => {
    assert.equal(normalizeResults({ best_flights: [{ price: 1 }] }).itineraries.length, 0);
  });

  test('price history keeps only well-formed points', () => {
    const { insights } = normalizeResults({
      price_insights: { lowest_price: 4190, price_level: 'low', typical_price_range: [4700, 6500], price_history: [[1, 5000], [2, 'x'], null, [3, 4800]] }
    });
    assert.deepEqual(insights.history, [[1, 5000], [3, 4800]]);
    assert.deepEqual(insights.typical, [4700, 6500]);
    assert.equal(normalizeResults({ price_insights: { price_level: 'low' } }).insights, null);
  });

  test('only Google’s airline logo folder is ever proxied', () => {
    for (const bad of [
      'http://www.gstatic.com/flights/airline_logos/70px/6E.png',
      'https://www.gstatic.com.evil.example/flights/airline_logos/x.png',
      'https://evil.example/flights/airline_logos/x.png',
      'https://www.gstatic.com/flights/airline_logos/../../images/x.png',
      'javascript:alert(1)', '', undefined
    ]) assert.equal(proxiedLogo(bad), null, String(bad));
  });
});

// ---------------------------------------------------------------- sample fares

describe('sample fares', () => {
  const roundTrip = validateSearch(search({ ret: day(37), meta: META }));
  const oneWay = validateSearch(search({ meta: META }));

  test('are the same every time for the same search', () => {
    assert.deepEqual(all(sampleSearch(oneWay)).map(f => f.price), all(sampleSearch(oneWay)).map(f => f.price));
  });

  test('a one-way search lists flights you can book directly', () => {
    assert.ok(all(sampleSearch(oneWay)).every(f => f.booking_token && !f.departure_token));
  });

  test('the cheapest return costs exactly the round-trip total the outbound showed', () => {
    const outbounds = all(sampleSearch(roundTrip));
    assert.ok(outbounds.every(f => f.departure_token && !f.booking_token));
    for (const o of outbounds.slice(0, 5)) {
      const back = sampleReturns(roundTrip, o.departure_token);
      const prices = all(back).map(r => r.price);
      assert.equal(Math.min(...prices), o.price);
      assert.ok(prices.every(p => p >= o.price));
      assert.equal(back.price_insights, undefined);
      for (const r of all(back)) assert.equal(decodeToken(r.booking_token).price, r.price);
    }
  });

  test('booking options start with the airline at the listed price and hide the unlisted seller', () => {
    const f = sampleSearch(oneWay).best_flights[0];
    const code = f.flights[0].flight_number.slice(0, 2);
    const { options } = normalizeBooking(sampleBooking(f.booking_token), [f.flights[0].airline], code);
    assert.equal(options[0].kind, 'airline');
    assert.equal(options[0].price, f.price);
    assert.ok(options[0].site);
    assert.equal(options.at(-1).kind, 'unverified');
    assert.equal(options.at(-1).site, null);
  });
});

// ---------------------------------------------------------------- following booking links

describe('following Google’s booking links', () => {
  const deep = 'https://www.goindigo.in/flight-select-redirection.html?cid=metasearch|googleflights&fareType=R&flightNumber=651#bom/del/20270104/INR/100';
  const escaped = deep.replace(/&/g, '&amp;');

  test('reads the redirect the way Google writes it: content first, address in inner quotes', () => {
    assert.equal(refreshTarget(`<html><head><meta content="0;url='${escaped}'" http-equiv="refresh"></head></html>`), deep);
    assert.equal(refreshTarget(`<meta content="0;url=&#39;${escaped}&#39;" http-equiv="refresh">`), deep);
  });

  test('reads the other common forms', () => {
    assert.equal(refreshTarget(`<meta http-equiv="refresh" content="0; url=${escaped}">`), deep);
    assert.equal(refreshTarget(`<META HTTP-EQUIV=refresh CONTENT='0;URL="${escaped}"'>`), deep);
  });

  test('ignores pages without a redirect', () => {
    assert.equal(refreshTarget('<meta name="description" content="0;url=https://x.example">'), null);
    assert.equal(refreshTarget('<meta http-equiv="refresh" content="30">'), null);
    assert.equal(refreshTarget(''), null);
  });

  test('POST /api/book answers with the exact flight page, and refuses a redirect off the seller’s site', async () => {
    const { handle } = await import('../lib/handlers.js');
    const realFetch = globalThis.fetch;
    const book = async target => {
      globalThis.fetch = async () => new Response(`<meta content="0;url='${target}'" http-equiv="refresh">`, { status: 200 });
      const res = { statusCode: 0, setHeader() {}, end(s) { this.body = JSON.parse(s); } };
      const body = { site: 'https://www.goindigo.in', request: { url: 'https://www.google.com/travel/clk/f', postData: 'u=x' } };
      await handle('book', { method: 'POST', url: '/api/book', headers: {}, body }, res);
      return res.body;
    };
    try {
      assert.deepEqual(await book(escaped), { url: deep, direct: true });
      assert.deepEqual(await book('https://goindigo.in.cheap.example/'), { url: 'https://www.goindigo.in', direct: false });
    } finally { globalThis.fetch = realFetch; }
  });
});

// ---------------------------------------------------------------- live aircraft

describe('live aircraft', () => {
  test('GET /api/aircraft passes on each aircraft’s own category, so the map can draw the right shape', async () => {
    const { handle } = await import('../lib/handlers.js');
    const realFetch = globalThis.fetch;
    const ac = [
      { lat: 51.5, lon: -0.4, track: 90, gs: 420, alt_baro: 35000, flight: 'BAW123 ', t: 'B77W', category: 'A5' },
      { lat: 51.4, lon: -0.2, track: 10, gs: 110, alt_baro: 1500, flight: 'HLE27', t: 'A139', category: 'A7' },
      { lat: 51.6, lon: -0.3, track: 45, gs: 300, alt_baro: 20000, flight: 'EZY9', t: 'A20N' },
      { lat: 51.47, lon: -0.45, track: 0, gs: 5, alt_baro: 'ground', flight: 'TAXI1', t: 'A320', category: 'A3' }
    ];
    globalThis.fetch = async () => new Response(JSON.stringify({ ac }), { status: 200 });
    const res = { statusCode: 0, setHeader() {}, end(b) { this.body = JSON.parse(b); } };
    try {
      await handle('aircraft', { method: 'GET', url: '/api/aircraft?lat=51.5&lon=-0.5', headers: {} }, res);
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.body.aircraft.map(a => [a[5], a[6], a[8]]), [['BAW123', 'B77W', 'A5'], ['HLE27', 'A139', 'A7'], ['EZY9', 'A20N', '']]);
    } finally { globalThis.fetch = realFetch; }
  });
});

// ---------------------------------------------------------------- the GitHub Pages copy

describe('files-only copy for GitHub Pages', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-pages-'));
  after(() => fs.rmSync(out, { recursive: true, force: true }));
  const read = rel => fs.readFileSync(path.join(out, rel), 'utf8');

  test('builds, and marks the page so it uses the in-browser engine', () => {
    const r = spawnSync(process.execPath, ['scripts/build-pages.mjs', out], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(read('index.html'), /<meta name="ff-mode" content="files">/);
    assert.match(read('index.html'), /http-equiv="Content-Security-Policy"/);
  });

  test('says it is a demo, and keeps no line that only the server version makes true', () => {
    const html = read('index.html');
    assert.match(html, /<title>FlightFinder demo · Flights, searched privately<\/title>/);
    assert.match(html, /<h1 class="hero-title">Flights, searched privately<\/h1>/);
    assert.match(html, /This demo runs in your browser and shows sample fares, not real prices\./);
    assert.match(html, /GitHub logs visitors’ IP addresses for security/);
    for (const line of ['Real fares, searched privately', 'Compare real flight fares', 'how this site keeps',
      'are all fetched by our server', 'Our hosting network', 'Live fares:']) {
      assert.ok(!html.includes(line), `still in the demo: ${line}`);
    }
    // the full version keeps its own wording
    assert.match(fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'), /<h1 class="hero-title">Real fares, searched privately<\/h1>/);
  });

  test('every module the in-browser engine loads is in the copy, with its own imports', () => {
    const names = [...read('assets/js/local-api.js').matchAll(/'(\w+)'/g)].map(m => m[1])
      .filter(n => fs.existsSync(path.join(ROOT, 'lib', `${n}.js`)));
    assert.ok(names.length >= 6, names.join());
    const queue = names.map(n => `${n}.js`), seen = new Set();
    while (queue.length) {
      const file = queue.shift();
      if (seen.has(file)) continue;
      seen.add(file);
      const src = read(`assets/lib/${file}`);
      for (const [, dep] of src.matchAll(/from '\.\/([\w-]+\.js)'/g)) queue.push(dep);
    }
    assert.ok(seen.has('http.js') && seen.has('airlines.js'));
  });

  test('nothing points at the domain root, so it works from a subfolder', () => {
    const files = ['index.html', 'assets/css/app.css', ...fs.readdirSync(path.join(out, 'assets/js')).map(f => `assets/js/${f}`)];
    for (const f of files) {
      assert.doesNotMatch(read(f), /["'(`]\/(assets|api)\/|url\(\//, f);
    }
  });
});

// ---------------------------------------------------------------- the server

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
  s.on('error', reject);
});

// a request with the path exactly as written, since fetch would tidy it first
function rawStatus(base, rawPath) {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname, port, path: rawPath }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.end();
  });
}

describe('server', () => {
  let child, base, crashed = '';

  before(async () => {
    const port = await freePort();
    child = spawn(process.execPath, ['server.js', `--port=${port}`], {
      cwd: ROOT,
      // an empty key also keeps a real key in .env from being used
      env: { ...process.env, SERPAPI_KEY: '', FARE_SOURCE: 'sample' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child.stderr.on('data', d => { crashed += d; });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 10_000);
      child.stdout.on('data', d => { if (String(d).includes('FlightFinder on')) { clearTimeout(timer); resolve(); } });
      child.on('exit', code => { clearTimeout(timer); reject(new Error(`server exited with ${code}: ${crashed}`)); });
    });
    base = `http://127.0.0.1:${port}`;
  });

  after(() => child?.kill());

  const post = (route, body) => fetch(`${base}/api/${route}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });

  test('the page is served with a strict security policy and no cookies', async () => {
    const r = await fetch(base + '/');
    assert.equal(r.status, 200);
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /connect-src 'self'/);
    assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|\*/);
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(r.headers.get('set-cookie'), null);
  });

  test('the Vercel deploy sends the same security headers as the local server', async () => {
    const r = await fetch(base + '/');
    const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
    const headers = vercel.headers.find(h => h.source === '/(.*)').headers;
    assert.ok(headers.length >= 6);
    for (const { key, value } of headers) assert.equal(r.headers.get(key), value, key);
  });

  test('files outside the public folder cannot be read', async () => {
    for (const p of ['/%2e%2e/server.js', '/..%2fserver.js', '/assets/..%2f..%2f.env.example', '/..%5cserver.js']) {
      const status = await rawStatus(base, p);
      assert.ok(status === 403 || status === 404, `${p} gave ${status}`);
    }
  });

  test('malformed requests get a 400 and the server keeps running', async () => {
    for (const p of ['/%E0%A4%A', '/%00', '//']) assert.equal(await rawStatus(base, p), 400, p);
    assert.equal((await fetch(base + '/')).status, 200);
    assert.equal(child.exitCode, null);
  });

  test('status reports sample mode', async () => {
    const j = await (await fetch(`${base}/api/status`)).json();
    assert.equal(j.source, 'sample');
    assert.ok(j.currencies.includes('INR'));
  });

  test('a sample search is labelled, then answered from the short-term cache', async () => {
    const body = search({ meta: META });
    const r1 = await post('search', body);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('set-cookie'), null);
    const j1 = await r1.json();
    assert.equal(j1.source, 'sample');
    assert.ok(j1.itineraries.length >= 12);
    assert.equal(j1.cached, undefined);
    const j2 = await (await post('search', body)).json();
    assert.equal(j2.cached, true);
    assert.deepEqual(j2.itineraries.map(i => i.price), j1.itineraries.map(i => i.price));
  });

  test('returns for a sample outbound start at its round-trip total', async () => {
    const body = search({ ret: day(37), meta: META });
    const out = await (await post('search', body)).json();
    const first = out.itineraries[0];
    const back = await (await post('returns', { ...body, departureToken: first.departureToken })).json();
    assert.equal(Math.min(...back.itineraries.map(i => i.price)), first.price);
  });

  test('booking options for a sample flight come back ordered, unverified sellers unlinked', async () => {
    const body = search({ meta: META });
    const it = (await (await post('search', body)).json()).itineraries[0];
    const r = await (await post('booking', { ...body, bookingToken: it.bookingToken, airlines: it.airlines, code: it.codes[0] })).json();
    assert.equal(r.source, 'sample');
    assert.equal(r.options[0].kind, 'airline');
    const kinds = r.options.map(o => o.kind);
    assert.deepEqual(kinds, [...kinds].sort((a, b) => ['airline', 'agency', 'unverified'].indexOf(a) - ['airline', 'agency', 'unverified'].indexOf(b)));
    assert.ok(r.options.filter(o => o.kind === 'unverified').every(o => o.site === null));
  });

  test('bad requests get a plain explanation', async () => {
    const r = await post('search', search({ from: 'XX' }));
    assert.equal(r.status, 400);
    assert.deepEqual(await r.json(), { error: { code: 'bad_request', message: 'Choose a departure airport' } });
    assert.equal((await post('search', 'null')).status, 400);
    assert.equal((await post('search', '[]')).status, 400);
    assert.equal((await post('search', '{oops')).status, 400);
    assert.equal((await post('book', 'null')).status, 400);
    assert.equal((await fetch(`${base}/api/search`)).status, 405);
    assert.equal((await fetch(`${base}/api/nothing`)).status, 404);
  });

  test('the booking hop only ever opens airline and approved agency websites', async () => {
    const book = async body => {
      const r = await post('book', body);
      return [r.status, (await r.json()).url ?? null];
    };
    assert.deepEqual(await book({ site: 'https://www.goindigo.in' }), [200, 'https://www.goindigo.in']);
    assert.deepEqual(await book({ site: 'https://www.ixigo.com' }), [200, 'https://www.ixigo.com']);
    for (const body of [
      { site: 'https://www.goindigo.in.evil.example' },
      { site: 'https://cheap-fares-24x7.example' },
      { site: 'javascript:alert(1)' },
      { request: { url: 'https://www.google.com.evil.example/travel/clk?x=1' } },
      { request: { url: 'http://www.google.com/travel/clk?x=1' } },
      { request: { url: 'https://evil.example/travel/clk' } },
      {}
    ]) assert.deepEqual(await book(body), [502, null], JSON.stringify(body));
  });

  test('logo and aircraft requests are checked before anything leaves the server', async () => {
    assert.equal((await fetch(`${base}/api/logo?src=${encodeURIComponent('https://evil.example/x.png')}`)).status, 400);
    for (const q of ['', '?lat=&lon=', '?lat=22.6', '?lat=95&lon=10', '?lat=abc&lon=10']) {
      assert.equal((await fetch(`${base}/api/aircraft${q}`)).status, 400, q);
    }
  });
});
