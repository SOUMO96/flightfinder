// Validates a search before it reaches any fare source.

import { HttpError } from './http.js';

export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY'];

const CODES = /^[A-Z]{3}(,[A-Z]{3}){0,6}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function int(v, min, max, name) {
  const n = Number(v ?? min);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${name} must be a whole number from ${min} to ${max}`, 'bad_request');
  return n;
}

function day(v, name) {
  if (!DATE.test(String(v || ''))) throw new HttpError(400, `${name} must be a date like 2026-12-31`, 'bad_request');
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new HttpError(400, `${name} is not a real date`, 'bad_request');
  return d;
}

export function validateSearch(body) {
  const from = String(body.from || '').toUpperCase().replace(/\s/g, '');
  const to = String(body.to || '').toUpperCase().replace(/\s/g, '');
  if (!CODES.test(from)) throw new HttpError(400, 'Choose a departure airport', 'bad_request');
  if (!CODES.test(to)) throw new HttpError(400, 'Choose an arrival airport', 'bad_request');
  if (from.split(',').some(c => to.split(',').includes(c))) throw new HttpError(400, 'Departure and arrival need to be different', 'bad_request');

  const depart = day(body.depart, 'Departure date');
  // allow "yesterday" in UTC so travellers east of Greenwich can search today
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  if (depart < new Date(today.getTime() - 86400_000)) throw new HttpError(400, 'Departure date is in the past', 'bad_request');
  if (depart > new Date(today.getTime() + 360 * 86400_000)) throw new HttpError(400, 'Fares are published about 11 months ahead, pick an earlier date', 'bad_request');

  let ret = null;
  if (body.ret) {
    const r = day(body.ret, 'Return date');
    if (r < depart) throw new HttpError(400, 'Return date is before the departure date', 'bad_request');
    ret = body.ret;
  }

  const adults = int(body.adults, 1, 9, 'Adults');
  const children = int(body.children, 0, 8, 'Children');
  const infantsSeat = int(body.infantsSeat, 0, 8, 'Infants in seat');
  const infantsLap = int(body.infantsLap, 0, adults, 'Infants on lap');
  if (adults + children + infantsSeat + infantsLap > 9) throw new HttpError(400, 'Up to 9 travellers per booking', 'bad_request');

  const cabin = int(body.cabin, 1, 4, 'Cabin');
  const currency = String(body.currency || 'INR').toUpperCase();
  if (!CURRENCIES.includes(currency)) throw new HttpError(400, 'Unsupported currency', 'bad_request');

  // hints used only by sample mode, never sent anywhere
  const meta = {
    distanceKm: Math.max(50, Math.min(20000, Number(body.meta?.distanceKm) || 1000)),
    fromCountry: String(body.meta?.fromCountry || '').slice(0, 2).toUpperCase(),
    toCountry: String(body.meta?.toCountry || '').slice(0, 2).toUpperCase()
  };

  return { from, to, depart: body.depart, ret, adults, children, infantsSeat, infantsLap, cabin, currency, meta };
}

export function validateToken(v, name) {
  const s = String(v || '');
  if (!s || s.length > 8000 || !/^[\w\-=+/.:%]+$/.test(s)) throw new HttpError(400, `${name} is missing or malformed`, 'bad_request');
  return s;
}
