// The API for a copy of FlightFinder served as plain files, where there is no
// server to fetch live fares. It runs the server's own validation, sample fares
// and seller rules in the browser (copied to assets/lib/ by build-pages.mjs), so
// the site works end to end, with every price labelled as a sample.
//
// Nothing here contacts another website: no fares, no logos, no live aircraft.

const lib = name => import(new URL(`../lib/${name}.js`, import.meta.url));

export async function createLocalApi() {
  const [validate, sample, normalize, airlines, sellers, http] = await Promise.all(
    ['validate', 'sample', 'normalize', 'airlines', 'sellers', 'http'].map(lib)
  );
  const { HttpError } = http;
  const allowed = new Set([...Object.values(airlines.AIRLINES), ...Object.values(sellers.TRUSTED_AGENCIES)].map(a => a.site));

  // logos are fetched through the server, which this copy doesn't have
  const withoutLogos = data => {
    for (const it of data.itineraries) {
      it.logo = null;
      for (const s of it.segments) s.logo = null;
    }
    return data;
  };
  const results = (q, raw) => ({ source: 'sample', currency: q.currency, fetchedAt: new Date().toISOString(), ...withoutLogos(normalize.normalizeResults(raw)) });
  const sampleToken = (body, field, name) => {
    const token = validate.validateToken(body[field], name);
    if (!sample.isSampleToken(token)) throw new HttpError(400, `${name} is missing or malformed`, 'bad_request');
    return token;
  };

  return {
    status: () => ({ source: 'sample', filesOnly: true, currencies: validate.CURRENCIES }),

    search(body) {
      const q = validate.validateSearch(body);
      return results(q, sample.sampleSearch(q));
    },

    returns(body) {
      const q = validate.validateSearch(body);
      if (!q.ret) throw new HttpError(400, 'Return flights need a return date', 'bad_request');
      return results(q, sample.sampleReturns(q, sampleToken(body, 'departureToken', 'Departure token')));
    },

    booking(body) {
      const q = validate.validateSearch(body);
      const token = sampleToken(body, 'bookingToken', 'Booking token');
      const names = Array.isArray(body.airlines) ? body.airlines.slice(0, 6).map(String) : [];
      const code = /^[A-Z0-9]{2}$/.test(String(body.code || '')) ? body.code : null;
      return { source: 'sample', currency: q.currency, ...normalize.normalizeBooking(sample.sampleBooking(token), names, code) };
    },

    // the same allow-list as the server: an airline's or approved agency's own website, or nothing
    book(body) {
      const site = typeof body.site === 'string' && allowed.has(body.site) ? body.site : null;
      if (!site) throw new HttpError(502, 'This seller could not be opened, try another one', 'book_failed');
      return { url: site, direct: false };
    },

    aircraft() {
      throw new HttpError(501, 'Live aircraft need the FlightFinder server', 'files_only');
    }
  };
}
