// Turns a fare source response into the small, stable shape the site renders.

import { codeFromFlightNumber, airlineByCode } from './airlines.js';
import { verifySeller } from './sellers.js';

const LOGO_HOST = 'www.gstatic.com';

export function proxiedLogo(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && u.hostname === LOGO_HOST && u.pathname.startsWith('/flights/airline_logos/')) {
      // relative, so it also works when the site lives in a subfolder
      return `api/logo?src=${encodeURIComponent(u.href)}`;
    }
  } catch { /* not a URL */ }
  return null;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

function segment(s) {
  const code = codeFromFlightNumber(s.flight_number);
  return {
    from: { code: s.departure_airport?.id || '', name: s.departure_airport?.name || '', time: s.departure_airport?.time || '' },
    to: { code: s.arrival_airport?.id || '', name: s.arrival_airport?.name || '', time: s.arrival_airport?.time || '' },
    minutes: Number(s.duration) || 0,
    airline: s.airline || (airlineByCode(code)?.name ?? ''),
    code,
    flightNumber: s.flight_number || '',
    aircraft: s.airplane || '',
    cabin: s.travel_class || '',
    legroom: s.legroom || '',
    overnight: Boolean(s.overnight),
    oftenDelayed: Boolean(s.often_delayed_by_over_30_min),
    operatedBy: s.plane_and_crew_by || '',
    alsoSoldBy: Array.isArray(s.ticket_also_sold_by) ? s.ticket_also_sold_by : [],
    extensions: Array.isArray(s.extensions) ? s.extensions : [],
    logo: proxiedLogo(s.airline_logo)
  };
}

export function itinerary(raw, isBest) {
  const segments = (raw.flights || []).map(segment);
  if (!segments.length) return null;
  const layovers = (raw.layovers || []).map(l => ({
    code: l.id || '', name: l.name || '', minutes: Number(l.duration) || 0, overnight: Boolean(l.overnight)
  }));
  const airlines = [...new Set(segments.map(s => s.airline).filter(Boolean))];
  const codes = [...new Set(segments.map(s => s.code).filter(Boolean))];
  const ce = raw.carbon_emissions;
  const id = hash(segments.map(s => `${s.flightNumber}@${s.from.time}`).join('|'));
  return {
    id,
    price: Number.isFinite(raw.price) ? raw.price : null,
    totalMinutes: Number(raw.total_duration) || segments.reduce((t, s) => t + s.minutes, 0) + layovers.reduce((t, l) => t + l.minutes, 0),
    stops: segments.length - 1,
    isBest: Boolean(isBest),
    segments,
    layovers,
    airlines,
    codes,
    logo: proxiedLogo(raw.airline_logo) || segments[0].logo,
    emissions: ce && Number.isFinite(ce.this_flight)
      ? { grams: ce.this_flight, typical: ce.typical_for_this_route ?? null, diff: ce.difference_percent ?? null }
      : null,
    extensions: Array.isArray(raw.extensions) ? raw.extensions : [],
    departureToken: raw.departure_token || null,
    bookingToken: raw.booking_token || null
  };
}

export function insights(pi) {
  if (!pi || !Number.isFinite(pi.lowest_price)) return null;
  const range = Array.isArray(pi.typical_price_range) && pi.typical_price_range.length === 2 ? pi.typical_price_range : null;
  const history = Array.isArray(pi.price_history)
    ? pi.price_history.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    : [];
  return { lowest: pi.lowest_price, level: pi.price_level || null, typical: range, history };
}

export function normalizeResults(raw) {
  if (raw.empty) return { itineraries: [], insights: null };
  const out = [];
  const seen = new Set();
  for (const [list, best] of [[raw.best_flights, true], [raw.other_flights, false]]) {
    for (const r of list || []) {
      const it = itinerary(r, best);
      if (it && !seen.has(it.id)) { seen.add(it.id); out.push(it); }
    }
  }
  return { itineraries: out, insights: insights(raw.price_insights) };
}

function bookingLeg(leg, airlineNames, fallbackCode) {
  const v = verifySeller(leg.book_with, leg.airline === true, airlineNames);
  // only an airline sale may fall back to the airline's own website
  const site = v.site || (v.kind === 'airline' ? airlineByCode(fallbackCode)?.site : null) || null;
  return {
    seller: leg.book_with || 'Unknown seller',
    kind: v.kind,
    price: Number.isFinite(leg.price) ? leg.price : null,
    fareName: leg.option_title || '',
    extensions: Array.isArray(leg.extensions) ? leg.extensions : [],
    baggage: Array.isArray(leg.baggage_prices) ? leg.baggage_prices : [],
    marketedAs: Array.isArray(leg.marketed_as) ? leg.marketed_as : [],
    request: leg.booking_request?.url
      ? { url: leg.booking_request.url, postData: leg.booking_request.post_data || null }
      : null,
    phone: leg.booking_phone || null,
    site
  };
}

export function normalizeBooking(raw, airlineNames = [], primaryCode = null) {
  if (raw.empty) return { options: [] };
  const options = [];
  for (const o of raw.booking_options || []) {
    if (o.separate_tickets && o.departing && o.returning) {
      const legs = [bookingLeg(o.departing, airlineNames, primaryCode), bookingLeg(o.returning, airlineNames, primaryCode)];
      const kinds = legs.map(l => l.kind);
      options.push({
        separate: true,
        seller: legs.map(l => l.seller).join(' + '),
        kind: kinds.includes('unverified') ? 'unverified' : kinds.includes('agency') ? 'agency' : 'airline',
        price: legs.every(l => l.price != null) ? legs[0].price + legs[1].price : null,
        legs
      });
    } else if (o.together) {
      options.push({ separate: false, ...bookingLeg(o.together, airlineNames, primaryCode) });
    }
  }
  const order = { airline: 0, agency: 1, unverified: 2 };
  options.sort((a, b) => order[a.kind] - order[b.kind] || (a.price ?? Infinity) - (b.price ?? Infinity));
  return { options };
}
