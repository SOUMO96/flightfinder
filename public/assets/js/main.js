// FlightFinder: wires the globe, the search form, results and booking together.
// Nothing here is stored on the device. The search lives in the address bar's
// #fragment, which browsers never send to any server.

import { Globe } from './globe.js';
import { loadAirports, airport, lights, placeName } from './data.js';
import { AirportField, valueFromAirport } from './autocomplete.js';
import { DatePicker } from './calendar.js';
import { Travellers, CABINS } from './travellers.js';
import { Results } from './results.js';
import { Booking } from './booking.js';
import { startPrivacyMeter } from './privacy.js';
import { api, filesOnly } from './api.js';
import { distanceKm } from './geo.js';
import { dayLabel, todayISO, addDays, html } from './format.js';
import { transition, reduced, EASE } from './motion.js';
import { icon } from './icons.js';

const $ = (s, r = document) => r.querySelector(s);
const wide = () => window.matchMedia('(min-width: 900px)').matches;

for (const el of document.querySelectorAll('[data-icon]')) el.outerHTML = icon(el.dataset.icon, el.className);

const hero = $('#hero');
const form = $('#search');
const resultsEl = $('#results');
const errorEl = $('#form-error');
const anchor = $('.globe-anchor');

const state = { trip: 'oneway', currency: 'INR', searched: false, query: null, stage: null, outbound: null, outboundData: null, source: null };
const memo = new Map();
let searchCtl = null;

// ---------- privacy meter ----------

startPrivacyMeter($('#meter'));
{
  const btn = $('#meter .meter-btn'), pop = $('#meter-pop');
  btn.addEventListener('click', () => { pop.hidden = !pop.hidden; btn.setAttribute('aria-expanded', String(!pop.hidden)); });
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !$('#meter').contains(e.target)) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { pop.hidden = true; btn.focus(); } });
}

// ---------- globe ----------

const globe = new Globe($('#globe'), { reducedMotion: reduced() });
// data files sit next to the code, so the site works from a domain root or a subfolder
const asset = name => new URL(`../data/${name}`, import.meta.url);
const bin = name => fetch(asset(name)).then(r => {
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return r.arrayBuffer();
}).then(b => new Int16Array(b));

function placeGlobe(instant = false) {
  const h = hero.getBoundingClientRect(), a = anchor.getBoundingClientRect();
  if (!h.width || !h.height || !a.width) return;
  globe.setLayout({
    cx: (a.left + a.width / 2 - h.left) / h.width,
    cy: (a.top + a.height / 2 - h.top) / h.height,
    r: Math.min(a.width, a.height) / 2 / Math.min(h.width, h.height),
    lens: document.body.classList.contains('searched') ? 1 : 0
  }, instant);
}
new ResizeObserver(() => placeGlobe()).observe(hero);

const tip = $('#globe-tip');
globe.onHover = info => {
  if (!info) { tip.hidden = true; return; }
  const p = info.plane;
  const bits = [p.cs || 'No callsign', p.airline, p.type, p.alt ? `${Math.round(p.alt / 100) * 100} ft`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '', p.gs ? `${p.gs} kt` : ''].filter(Boolean);
  tip.textContent = bits.join(' · ');
  tip.hidden = false;
  tip.style.transform = `translate(${Math.round(info.x + 14)}px, ${Math.round(info.y - 14)}px)`;
};

// live aircraft around the departure airport, from the open ADS-B network
let skyTimer = 0, skyCtl = null, skyFor, heroOnScreen = true;
new IntersectionObserver(([e]) => { heroOnScreen = e.isIntersecting; }).observe(hero);

// a files-only copy has no server to relay the aircraft feed, and the page never contacts it directly
if (filesOnly) $('#sky').hidden = true;

function watchSky(v) {
  if (filesOnly) return;
  const key = v ? v.code : null;
  if (key === skyFor) return;
  skyFor = key;
  clearTimeout(skyTimer);
  skyCtl?.abort();
  globe.setPlanes([]);
  if (!v) {
    $('#sky').innerHTML = '<span class="live-dot" aria-hidden="true"></span><span>Choose where you’re flying from to see the aircraft around it, live</span>';
    return;
  }
  $('#sky').replaceChildren();
  const poll = async () => {
    if (skyFor !== key) return;
    if (document.hidden || !heroOnScreen) { skyTimer = setTimeout(poll, 4000); return; }
    skyCtl = new AbortController();
    try {
      const d = await api.aircraft(v.lat, v.lon, skyCtl.signal);
      if (skyFor !== key) return;
      globe.setPlanes(d.aircraft);
      $('#sky').innerHTML = `<span class="live-dot" aria-hidden="true"></span><span><strong>${d.aircraft.length}</strong> aircraft in the air within 460 km of ${html(v.label)} right now</span><span class="sky-src">ADS-B · adsb.lol</span>`;
    } catch (err) {
      if (err.name === 'AbortError') return;
      $('#sky').innerHTML = '<span class="sky-src">Live aircraft are unavailable right now</span>';
    }
    skyTimer = setTimeout(poll, 15000);
  };
  poll();
}

// ---------- form ----------

const point = v => (v ? { lat: v.lat, lon: v.lon, code: v.code } : null);

function onPlaces() {
  clearError();
  globe.setRoute(point(from.value), point(to.value));
  watchSky(from.value);
}

const from = new AirportField($('#from-field'), {
  onChange: (v, advance) => { onPlaces(); if (v && advance && !to.value) to.input.focus(); }
});
const to = new AirportField($('#to-field'), {
  onChange: (v, advance) => { onPlaces(); if (v && advance) dates.toggle('depart'); }
});
const dates = new DatePicker($('#dates'), { onChange: () => clearError() });
const pax = new Travellers($('#pax'));

function setTrip(trip) {
  state.trip = trip;
  for (const b of form.querySelectorAll('[data-trip]')) {
    b.setAttribute('aria-checked', String(b.dataset.trip === trip));
    b.tabIndex = b.dataset.trip === trip ? 0 : -1;
  }
  dates.setMode(trip === 'return' ? 'range' : 'single');
  if (trip === 'return' && !dates.ret) dates.set(dates.depart, addDays(dates.depart, 7));
}
const seg = form.querySelector('.seg');
seg.addEventListener('click', e => { const b = e.target.closest('[data-trip]'); if (b) setTrip(b.dataset.trip); });
seg.addEventListener('keydown', e => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  e.preventDefault();
  setTrip(state.trip === 'return' ? 'oneway' : 'return');
  seg.querySelector(`[data-trip="${state.trip}"]`).focus();
});
// "Add return" on a one-way search switches to a return trip first
$('[data-pick="return"]').addEventListener('click', () => { if (state.trip !== 'return') setTrip('return'); }, { capture: true });

$('#swap').addEventListener('click', () => {
  const a = from.value, b = to.value;
  from.set(b);
  to.set(a);
  if (!reduced()) {
    const axis = wide() ? 'X' : 'Y';
    $('#swap svg').animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(180deg)' }], { duration: 420, easing: EASE });
    for (const [field, d] of [[from, 1], [to, -1]]) {
      field.root.querySelector('.field-body').animate(
        [{ opacity: 0, transform: `translate${axis}(${d * 14}px)` }, { opacity: 1, transform: 'none' }],
        { duration: 360, easing: EASE }
      );
    }
  }
  onPlaces();
});

$('#currency').addEventListener('change', e => {
  state.currency = e.target.value;
  if (state.searched && state.query) {
    const q = { ...state.query, currency: state.currency };
    pushHash(q);
    search(q);
  }
});

function clearError() {
  errorEl.textContent = '';
  for (const el of form.querySelectorAll('.is-invalid')) el.classList.remove('is-invalid');
}

function fail(msg, el) {
  errorEl.textContent = msg;
  el?.closest('.field')?.classList.add('is-invalid');
  el?.focus();
  return null;
}

function buildQuery() {
  const f = from.value, t = to.value;
  if (!f) return fail('Choose where you are flying from', from.input);
  if (!t) return fail('Choose where you are flying to', to.input);
  if (f.codes.split(',').some(c => t.codes.split(',').includes(c))) return fail('Departure and arrival need to be different', to.input);
  if (dates.depart < todayISO(0)) return fail('That departure date has passed, pick another', $('[data-pick="depart"]'));
  if (state.trip === 'return' && !dates.ret) return fail('Choose a return date', $('[data-pick="return"]'));
  const p = pax.value;
  return {
    from: f.codes, to: t.codes,
    depart: dates.depart, ret: state.trip === 'return' ? dates.ret : null,
    adults: p.adults, children: p.children, infantsSeat: p.infantsSeat, infantsLap: p.infantsLap,
    cabin: p.cabin, currency: state.currency,
    // only used to shape sample fares; never personal
    meta: { distanceKm: Math.round(distanceKm(f.lat, f.lon, t.lat, t.lon)), fromCountry: f.country, toCountry: t.country }
  };
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const q = buildQuery();
  if (!q) return;
  document.body.classList.remove('editing');
  $('#search-summary').setAttribute('aria-expanded', 'false');
  pushHash(q);
  search(q);
});

$('#search-summary').addEventListener('click', () => {
  const on = document.body.classList.toggle('editing');
  $('#search-summary').setAttribute('aria-expanded', String(on));
  if (on) from.input.focus();
});

// ---------- address bar state ----------

const KEYS = ['from', 'to', 'depart', 'ret', 'adults', 'children', 'infantsSeat', 'infantsLap', 'cabin'];

function toHash(q) {
  const p = new URLSearchParams();
  for (const k of KEYS) if (q[k] != null && q[k] !== '') p.set(k, q[k]);
  p.set('cur', q.currency);
  return `#/search?${p.toString().replace(/%2C/g, ',')}`;
}

function pushHash(q) {
  const h = toHash(q);
  if (location.hash !== h) history.pushState(null, '', h);
}

function parseHash() {
  if (!location.hash.startsWith('#/search?')) return null;
  const p = new URLSearchParams(location.hash.slice(9));
  const codes = s => (/^[A-Z]{3}(,[A-Z]{3}){0,6}$/.test(s || '') ? s : null);
  const int = (k, d) => { const n = Number(p.get(k)); return Number.isInteger(n) ? n : d; };
  const day = k => (/^\d{4}-\d{2}-\d{2}$/.test(p.get(k) || '') ? p.get(k) : null);
  const q = {
    from: codes(p.get('from')), to: codes(p.get('to')), depart: day('depart'), ret: day('ret'),
    adults: int('adults', 1), children: int('children', 0), infantsSeat: int('infantsSeat', 0), infantsLap: int('infantsLap', 0),
    cabin: int('cabin', 1), currency: p.get('cur') || 'INR'
  };
  return q.from && q.to && q.depart ? q : null;
}

function valueFor(codes) {
  const list = codes.split(',');
  const a = airport(list[0]);
  if (!a) return null;
  if (list.length === 1) return valueFromAirport(a);
  return { codes, code: a.iata, label: placeName(codes), sub: `All airports · ${list.join(', ')}`, lat: a.lat, lon: a.lon, country: a.country };
}

function fillForm(q) {
  from.set(valueFor(q.from));
  to.set(valueFor(q.to));
  setTrip(q.ret ? 'return' : 'oneway');
  dates.set(q.depart, q.ret);
  pax.set({ adults: q.adults, children: q.children, infantsSeat: q.infantsSeat, infantsLap: q.infantsLap, cabin: q.cabin });
  const sel = $('#currency');
  if ([...sel.options].some(o => o.value === q.currency)) { sel.value = q.currency; state.currency = q.currency; }
}

function route() {
  const q = parseHash();
  if (q) {
    if (state.searched && state.query && toHash(state.query) === toHash(q)) return true;
    fillForm(q);
    const built = buildQuery();
    if (built) { search(built); return true; }
    showLanding();
    return false;
  }
  if (!location.hash || location.hash === '#/' || location.hash === '#') showLanding();
  return false;
}
window.addEventListener('popstate', route);
window.addEventListener('hashchange', route);

// in-page links scroll without touching the address bar
document.addEventListener('click', e => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const href = a.getAttribute('href');
  if (href === '#/' ) { e.preventDefault(); history.pushState(null, '', '#/'); route(); return; }
  if (href.startsWith('#/')) return;
  const target = href.length > 1 && document.querySelector(href);
  if (!target) return;
  e.preventDefault();
  target.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
  if (target.tabIndex < 0 || !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
});

// ---------- views ----------

function enterResults() {
  if (state.searched) {
    if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
    return;
  }
  state.searched = true;
  transition(() => {
    document.body.classList.add('searched');
    resultsEl.hidden = false;
    window.scrollTo(0, 0);
    placeGlobe();
  });
}

function showLanding() {
  searchCtl?.abort();
  booking.close();
  if (!state.searched) return;
  state.searched = false;
  state.query = null;
  transition(() => {
    document.body.classList.remove('searched', 'editing');
    resultsEl.hidden = true;
    window.scrollTo(0, 0);
    placeGlobe();
  });
  globe.setRoute(point(from.value), point(to.value));
}

function renderRouteHead(q) {
  const n = q.adults + q.children + q.infantsSeat + q.infantsLap;
  const who = n === 1 ? '1 adult' : `${n} travellers`;
  const km = q.meta?.distanceKm;
  $('#route-title').innerHTML = `<span>${html(placeName(q.from))}</span>${icon('arrow', 'route-arrow')}<span>${html(placeName(q.to))}</span>`;
  $('#route-facts').textContent = [
    q.ret ? `${dayLabel(q.depart)} to ${dayLabel(q.ret)}` : dayLabel(q.depart),
    q.ret ? 'Round trip' : 'One way', who, CABINS[q.cabin - 1],
    km ? `${km.toLocaleString('en')} km` : ''
  ].filter(Boolean).join(' · ');
  const prev = addDays(q.depart, -1), next = addDays(q.depart, 1);
  $('#shift-prev span').textContent = dayLabel(prev);
  $('#shift-next span').textContent = dayLabel(next);
  $('#shift-prev').disabled = prev < todayISO(0);
  $('#search-summary').innerHTML = `<span class="code">${html(q.from.includes(',') ? 'ALL' : q.from)}</span>${icon('arrow')}<span class="code">${html(q.to.includes(',') ? 'ALL' : q.to)}</span>
    <span class="summary-text">${dayLabel(q.depart)}${q.ret ? ` to ${dayLabel(q.ret)}` : ''} · ${who}</span><span class="summary-edit">Edit</span>`;
}

function shiftDate(days) {
  const q = state.query;
  if (!q) return;
  const depart = addDays(q.depart, days);
  if (depart < todayISO(0)) return;
  dates.set(depart, q.ret ? addDays(q.ret, days) : null);
  const next = buildQuery();
  if (!next) return;
  pushHash(next);
  search(next);
}
$('#shift-prev').addEventListener('click', () => shiftDate(-1));
$('#shift-next').addEventListener('click', () => shiftDate(1));

function paintSource(source) {
  state.source = source;
  $('#sample-note').hidden = source !== 'sample';
  if (filesOnly) {
    $('#sample-note span').innerHTML = '<strong>Sample fares, not real prices.</strong> This demo copy of FlightFinder runs without its server, so it can’t fetch live fares and shows generated examples instead. Sellers open their real websites.';
  }
  $('#source-note').innerHTML = source === 'sample'
    ? filesOnly
      ? `${icon('info')}<span>A demo with <strong>sample fares</strong>. It can’t fetch live fares, and sample prices are not real.</span>`
      : `${icon('info')}<span>Showing <strong>sample fares</strong> until a SerpApi key is added. Sample prices are not real.</span>`
    : source === 'live' ? `${icon('shield')}<span>Live fares from Google Flights, fetched by our server, never by your browser</span>` : '';
}

// ---------- search, round trips and booking ----------

async function remember(key, fn) {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.data;
  const data = await fn();
  memo.set(key, { at: Date.now(), data });
  if (memo.size > 30) memo.delete(memo.keys().next().value);
  return data;
}

async function search(q) {
  clearError();
  booking.close();
  state.query = q;
  state.stage = q.ret ? 'outbound' : 'oneway';
  state.outbound = null;
  state.outboundData = null;
  renderRouteHead(q);
  enterResults();
  globe.setRoute(point(from.value), point(to.value));
  const ctx = { stage: state.stage, query: q, currency: q.currency };
  results.loading(ctx);
  searchCtl?.abort();
  const ctl = (searchCtl = new AbortController());
  try {
    const data = await remember(`s:${toHash(q)}`, () => api.search(q, ctl.signal));
    if (ctl.signal.aborted) return;
    state.outboundData = data;
    paintSource(data.source);
    results.show(data, { ...ctx, source: data.source, fetchedAt: data.fetchedAt });
  } catch (err) {
    if (err.name === 'AbortError') return;
    results.error(err, () => search(q));
  }
}

async function chooseOutbound(it) {
  const q = state.query;
  if (!it.departureToken) return;
  state.outbound = it;
  state.stage = 'return';
  globe.setRoute(point(to.value), point(from.value));
  const ctx = { stage: 'return', query: q, currency: q.currency, outbound: it };
  results.loading(ctx);
  $('#results').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
  searchCtl?.abort();
  const ctl = (searchCtl = new AbortController());
  try {
    const data = await remember(`r:${toHash(q)}:${it.id}`, () => api.returns({ ...q, departureToken: it.departureToken }, ctl.signal));
    if (ctl.signal.aborted) return;
    results.show(data, { ...ctx, source: data.source, fetchedAt: data.fetchedAt });
  } catch (err) {
    if (err.name === 'AbortError') return;
    results.error(err, () => chooseOutbound(it));
  }
}

function backToOutbound() {
  searchCtl?.abort();
  state.stage = 'outbound';
  state.outbound = null;
  globe.setRoute(point(from.value), point(to.value));
  const d = state.outboundData;
  if (!d) return search(state.query);
  results.show(d, { stage: 'outbound', query: state.query, currency: state.query.currency, source: d.source, fetchedAt: d.fetchedAt });
  $('#results').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
}

const booking = new Booking($('#drawer'));
const results = new Results(resultsEl, {
  onSelect: it => {
    if (state.stage === 'outbound') return chooseOutbound(it);
    booking.open({
      query: state.query,
      currency: state.query.currency,
      itineraries: state.outbound ? [state.outbound, it] : [it],
      bookingToken: it.bookingToken
    });
  },
  onBack: backToOutbound,
  onShiftDate: shiftDate
});

// ---------- start ----------

api.status().then(s => paintSource(s.source)).catch(() => {});
setTrip('oneway');

Promise.all([loadAirports(), bin('land-1.bin'), bin('land-05.bin')])
  .then(([, coarse, fine]) => {
    globe.setData({ coarse, fine, lights: lights() });
    placeGlobe(true);
    $('#globe').classList.add('is-ready');
    from.refresh();
    to.refresh();
    if (!route()) onPlaces();
  })
  .catch(() => {
    errorEl.textContent = 'The airport list did not load. Refresh the page to try again.';
  });
