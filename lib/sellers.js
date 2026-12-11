// Who is allowed to sell you a ticket.
//
// 1. The airline itself (the fare source flags it, and we double-check the name).
// 2. A short list of large, long-established agencies.
// Everyone else is "unverified": hidden by default, shown only if the traveller asks.

import { airlineByName, squash } from './airlines.js';

export const TRUSTED_AGENCIES = {
  makemytrip: { name: 'MakeMyTrip', site: 'https://www.makemytrip.com' },
  goibibo: { name: 'Goibibo', site: 'https://www.goibibo.com' },
  cleartrip: { name: 'Cleartrip', site: 'https://www.cleartrip.com' },
  easemytrip: { name: 'EaseMyTrip', site: 'https://www.easemytrip.com' },
  ixigo: { name: 'ixigo', site: 'https://www.ixigo.com' },
  yatra: { name: 'Yatra', site: 'https://www.yatra.com' },
  akbartravels: { name: 'Akbar Travels', site: 'https://www.akbartravels.com' },
  bookingcom: { name: 'Booking.com', site: 'https://www.booking.com' },
  expedia: { name: 'Expedia', site: 'https://www.expedia.com' },
  tripcom: { name: 'Trip.com', site: 'https://www.trip.com' },
  priceline: { name: 'Priceline', site: 'https://www.priceline.com' }
};

/**
 * @param {string} seller        name shown by the fare source, e.g. "IndiGo" or "MakeMyTrip"
 * @param {boolean} airlineFlag  the fare source says this seller is the airline
 * @param {string[]} airlineNames airlines flying this itinerary
 */
export function verifySeller(seller, airlineFlag, airlineNames = []) {
  const key = squash(seller);
  const flying = airlineNames.map(squash).filter(Boolean);

  if (airlineFlag || (key && flying.includes(key))) {
    const known = airlineByName(seller);
    return { kind: 'airline', site: known ? known.site : null };
  }
  if (TRUSTED_AGENCIES[key]) return { kind: 'agency', site: TRUSTED_AGENCIES[key].site };
  return { kind: 'unverified', site: null };
}

/**
 * True when url is on the seller's own website: the same domain or one of its
 * subdomains, so book.example.com passes for www.example.com but
 * www.example.com.scam.net and example-deals.com do not.
 */
export function onSellerSite(url, site) {
  try {
    const u = new URL(url), s = new URL(site);
    if (u.protocol !== 'https:') return false;
    const base = s.hostname.replace(/^www\./, '');
    return u.hostname === base || u.hostname.endsWith('.' + base);
  } catch {
    return false;
  }
}
