// Sample fares, used only when no live fare key is configured.
// The output has exactly the shape of the live source, so the whole app runs
// the same code path, and every response is labelled source: "sample" so the
// page can say clearly that these are not real prices.

import { AIRLINES } from './airlines.js';

function seeded(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RATE = { INR: 1, USD: 0.0118, EUR: 0.0101, GBP: 0.0088, AED: 0.0433, SGD: 0.0152, AUD: 0.0178, CAD: 0.0163, JPY: 1.74 };
const HUB = { EK: 'DXB', QR: 'DOH', EY: 'AUH', SQ: 'SIN', LH: 'FRA', BA: 'LHR', TK: 'IST', AI: 'DEL', '6E': 'BOM' };
const HUB_NAME = {
  DXB: 'Dubai International Airport', DOH: 'Hamad International Airport', AUH: 'Zayed International Airport',
  SIN: 'Singapore Changi Airport', FRA: 'Frankfurt Airport', LHR: 'London Heathrow Airport', IST: 'Istanbul Airport',
  DEL: 'Indira Gandhi International Airport', BOM: 'Chhatrapati Shivaji Maharaj International Airport',
  BLR: 'Kempegowda International Airport', HYD: 'Rajiv Gandhi International Airport'
};
const PRICE_FACTOR = { '6E': 1, AI: 1.08, IX: 0.95, SG: 0.97, QP: 0.98, EK: 1.22, QR: 1.2, EY: 1.12, SQ: 1.26, LH: 1.18, BA: 1.2, TK: 1.05 };

const pad = n => String(n).padStart(2, '0');
function stamp(dateStr, minutes) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCMinutes(d.getUTCMinutes() + minutes);
  return `${d.toISOString().slice(0, 10)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
// base64url without Buffer, so this file also runs in a browser (the files-only copy)
function toBase64url(text) {
  let bin = '';
  for (const byte of new TextEncoder().encode(text)) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
const encode = obj => 'sample.' + toBase64url(JSON.stringify(obj));
export const decodeToken = tok => JSON.parse(fromBase64url(String(tok).slice(7)));
export const isSampleToken = tok => String(tok).startsWith('sample.');

function money(inr, currency) {
  const v = inr * (RATE[currency] || 1);
  return currency === 'INR' || currency === 'JPY' ? Math.round(v / 10) * 10 : Math.round(v);
}

function build(q, from, to, date, rnd, opts = {}) {
  const domestic = q.meta.fromCountry === 'IN' && q.meta.toCountry === 'IN';
  const dist = q.meta.distanceKm;
  const pool = domestic ? ['6E', '6E', '6E', 'AI', 'AI', 'IX', 'SG', 'QP'] : ['AI', '6E', 'EK', 'QR', 'EY', 'SQ', 'LH', 'BA', 'TK'];
  const fleet = dist < 600 ? ['ATR 72', 'Airbus A320neo'] : dist < 3500 ? ['Airbus A320neo', 'Airbus A321neo', 'Boeing 737 MAX 8'] : ['Boeing 787-9', 'Airbus A350-900', 'Boeing 777-300ER'];
  const cabinMul = [1, 1.55, 3.1, 5.2][q.cabin - 1];
  const paxMul = q.adults + q.children * 0.92 + q.infantsSeat * 0.92 + q.infantsLap * 0.12;
  const baseInr = (domestic ? 1500 + dist * 3.1 : 6000 + dist * 4.2) * cabinMul;
  const cabinName = ['Economy', 'Premium economy', 'Business', 'First'][q.cabin - 1];

  const raws = [];
  const count = 12 + Math.floor(rnd() * 5);
  for (let i = 0; i < count; i++) {
    const code = pool[Math.floor(rnd() * pool.length)];
    const airline = AIRLINES[code].name;
    const depMin = 300 + Math.floor(rnd() * 64) * 17; // 05:00 to about 23:00
    let hub = domestic ? ['DEL', 'BOM', 'BLR', 'HYD'][Math.floor(rnd() * 4)] : HUB[code];
    const nonstop = hub === from || hub === to || (domestic ? rnd() < 0.7 : dist < 4500 && rnd() < 0.5);
    if (nonstop) hub = null;
    const num = () => `${code} ${100 + Math.floor(rnd() * 8900)}`;
    const flyMin = d => Math.round((d / 780) * 60 + 28);
    const flights = [];
    const layovers = [];
    if (!hub) {
      const m = flyMin(dist);
      flights.push({ dep: depMin, arr: depMin + m, m, from, to, fromName: opts.names?.[from], toName: opts.names?.[to] });
    } else {
      const m1 = flyMin(dist * 0.52);
      const lay = 70 + Math.floor(rnd() * 150);
      const m2 = flyMin(dist * 0.63);
      flights.push({ dep: depMin, arr: depMin + m1, m: m1, from, to: hub, fromName: opts.names?.[from], toName: HUB_NAME[hub] });
      flights.push({ dep: depMin + m1 + lay, arr: depMin + m1 + lay + m2, m: m2, from: hub, to, fromName: HUB_NAME[hub], toName: opts.names?.[to] });
      layovers.push({ duration: lay, name: HUB_NAME[hub] || hub, id: hub, overnight: Math.floor((depMin + m1) / 1440) !== Math.floor((depMin + m1 + lay) / 1440) });
    }
    const hour = Math.floor(depMin / 60);
    const todFactor = hour < 7 || hour >= 22 ? 0.92 : (hour >= 7 && hour < 10) || (hour >= 17 && hour < 21) ? 1.1 : 1;
    const priceInr = baseInr * (PRICE_FACTOR[code] || 1) * todFactor * (hub ? 0.88 : 1) * (0.9 + rnd() * 0.2) * paxMul * (opts.priceMul || 1);
    const total = flights.reduce((t, f) => t + f.m, 0) + layovers.reduce((t, l) => t + l.duration, 0);
    // grams of CO2 per passenger, roughly 90 g per passenger-km for a narrowbody
    const grams = Math.round(dist * (hub ? 104 : 90) * (q.cabin > 2 ? 2.4 : 1) * (0.92 + rnd() * 0.16));
    const typical = Math.round(dist * 95 * (q.cabin > 2 ? 2.4 : 1));
    const id = `${code}${i}${depMin}`;
    const price = money(priceInr, q.currency);
    const logo = `https://www.gstatic.com/flights/airline_logos/70px/${code}.png`;
    raws.push({
      airline_logo: logo,
      flights: flights.map(f => ({
        departure_airport: { name: f.fromName || f.from, id: f.from, time: stamp(date, f.dep) },
        arrival_airport: { name: f.toName || f.to, id: f.to, time: stamp(date, f.arr) },
        duration: f.m,
        airplane: fleet[Math.floor(rnd() * fleet.length)],
        airline,
        airline_logo: logo,
        travel_class: cabinName,
        flight_number: num(),
        legroom: q.cabin > 2 ? '78 in' : `${28 + Math.floor(rnd() * 4)} in`,
        extensions: ['In-seat USB outlet'],
        often_delayed_by_over_30_min: rnd() < 0.12 ? true : undefined
      })),
      layovers,
      total_duration: total,
      carbon_emissions: { this_flight: grams, typical_for_this_route: typical, difference_percent: Math.round((grams / typical - 1) * 100) },
      price,
      type: q.ret ? 'Round trip' : 'One way',
      extensions: ['6E', 'IX', 'SG', 'QP'].includes(code) ? ['Checked baggage for a fee'] : [],
      [opts.outbound ? 'departure_token' : 'booking_token']: encode({ id, price, code, airline, cur: q.currency })
    });
  }

  // "best" = a blend of price and duration, the way search engines rank
  const minP = Math.min(...raws.map(r => r.price));
  const minD = Math.min(...raws.map(r => r.total_duration));
  const score = r => r.price / minP + (r.total_duration / minD) * 0.7;
  raws.sort((a, b) => score(a) - score(b));

  const lowest = minP;
  const base = money(baseInr * paxMul * (opts.priceMul || 1), q.currency);
  const typicalRange = [Math.round(base * 0.95), Math.round(base * 1.3)];
  const history = [];
  const now = Math.floor(Date.now() / 86400_000) * 86400;
  let v = base * 1.02;
  for (let d = 59; d >= 0; d--) {
    v = v * (0.985 + rnd() * 0.03) + (base * 1.08 - v) * 0.05;
    history.push([now - d * 86400, Math.round(v)]);
  }
  history[history.length - 1][1] = lowest;

  return {
    best_flights: raws.slice(0, 3),
    other_flights: raws.slice(3),
    price_insights: {
      lowest_price: lowest,
      price_level: lowest < typicalRange[0] ? 'low' : lowest > typicalRange[1] ? 'high' : 'typical',
      typical_price_range: typicalRange,
      price_history: history
    }
  };
}

export function sampleSearch(q) {
  const rnd = seeded(`${q.from}-${q.to}-${q.depart}-${q.ret}-${q.cabin}`);
  // like Google Flights, a round trip lists each outbound at the cheapest round-trip total it can be part of
  return build(q, q.from.split(',')[0], q.to.split(',')[0], q.depart, rnd, { outbound: Boolean(q.ret), priceMul: q.ret ? 1.85 : 1 });
}

export function sampleReturns(q, token) {
  const out = decodeToken(token);
  const rnd = seeded(`${q.to}-${q.from}-${q.ret}-${out.id}`);
  const raw = build(q, q.to.split(',')[0], q.from.split(',')[0], q.ret, rnd, {});
  // so the cheapest return costs exactly the total the outbound showed, and the others cost more
  const all = [...raw.best_flights, ...raw.other_flights];
  const min = Math.min(...all.map(r => r.price));
  const step = v => (q.currency === 'INR' || q.currency === 'JPY' ? Math.round(v / 10) * 10 : Math.round(v));
  for (const r of all) {
    r.price = step(out.price + (r.price - min) * 0.8);
    r.booking_token = encode({ ...decodeToken(r.booking_token), price: r.price });
  }
  delete raw.price_insights;
  return raw;
}

export function sampleBooking(token) {
  const t = decodeToken(token);
  const p = t.price;
  const lcc = ['6E', 'IX', 'SG', 'QP'].includes(t.code);
  const step = x => (t.cur === 'INR' || t.cur === 'JPY' ? Math.round(x / 10) * 10 : Math.round(x));
  const bag = lcc ? ['1 free carry-on (7 kg)', '1st checked bag: for a fee'] : ['1 free carry-on (7 kg)', '1 checked bag (15 kg) included'];
  return {
    booking_options: [
      { separate_tickets: false, together: { book_with: t.airline, airline: true, price: p, option_title: lcc ? 'Saver' : 'Economy Value', extensions: ['Cancellation fee applies', 'Seat selection for a fee'], baggage_prices: bag } },
      { separate_tickets: false, together: { book_with: t.airline, airline: true, price: step(p * 1.18), option_title: 'Flexi', extensions: ['Free date change', 'Free seat selection'], baggage_prices: bag } },
      { separate_tickets: false, together: { book_with: 'MakeMyTrip', airline: false, price: step(p * 1.03), option_title: '', extensions: [], baggage_prices: bag } },
      { separate_tickets: false, together: { book_with: 'Cleartrip', airline: false, price: step(p * 1.015), option_title: '', extensions: [], baggage_prices: bag } },
      { separate_tickets: false, together: { book_with: 'ixigo', airline: false, price: step(p * 1.01), option_title: '', extensions: [], baggage_prices: bag } },
      { separate_tickets: false, together: { book_with: 'Unlisted agency', airline: false, price: step(p * 0.96), option_title: '', extensions: [], baggage_prices: [] } }
    ]
  };
}
