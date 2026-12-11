// Live fares from Google Flights data through SerpApi (https://serpapi.com/google-flights-api).
// The request leaves from this server with an API key; the traveller's device,
// IP address and cookies are never part of it.

import { fetchWithTimeout, HttpError } from './http.js';

const ENDPOINT = 'https://serpapi.com/search.json';

function baseParams(q, cfg) {
  const p = new URLSearchParams({
    engine: 'google_flights',
    departure_id: q.from,
    arrival_id: q.to,
    outbound_date: q.depart,
    type: q.ret ? '1' : '2',
    travel_class: String(q.cabin),
    adults: String(q.adults),
    children: String(q.children),
    infants_in_seat: String(q.infantsSeat),
    infants_on_lap: String(q.infantsLap),
    currency: q.currency,
    hl: cfg.hl,
    gl: cfg.gl,
    api_key: cfg.key
  });
  if (q.ret) p.set('return_date', q.ret);
  if (cfg.deepSearch) p.set('deep_search', 'true');
  p.set('show_hidden', 'true');
  return p;
}

async function call(params) {
  const res = await fetchWithTimeout(`${ENDPOINT}?${params}`, {}, 45000);
  let json;
  try { json = await res.json(); }
  catch { throw new HttpError(502, 'The fare source sent an unreadable answer', 'upstream'); }

  if (json.error) {
    const msg = String(json.error);
    if (/hasn.t returned any results|no results/i.test(msg)) return { empty: true };
    if (/invalid api key/i.test(msg)) throw new HttpError(500, 'The live fare key is not valid, check SERPAPI_KEY', 'config');
    if (/run out of searches|plan|limit/i.test(msg)) throw new HttpError(429, 'Live fare searches are used up for now, try again later', 'quota');
    throw new HttpError(502, `The fare source could not answer: ${msg}`, 'upstream');
  }
  if (!res.ok) throw new HttpError(502, `The fare source answered with ${res.status}`, 'upstream');
  return json;
}

export function searchFlights(q, cfg) {
  return call(baseParams(q, cfg));
}

export function searchReturns(q, departureToken, cfg) {
  const p = baseParams(q, cfg);
  p.set('departure_token', departureToken);
  return call(p);
}

export function bookingOptions(q, bookingToken, cfg) {
  const p = baseParams(q, cfg);
  p.set('booking_token', bookingToken);
  p.delete('show_hidden');
  return call(p);
}
