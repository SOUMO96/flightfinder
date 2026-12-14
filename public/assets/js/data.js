// Airport index and search, built from OurAirports data shipped with the site.

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
export const countryName = iso => { try { return regionNames.of(iso) || iso; } catch { return iso; } };

const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = s => fold(s).split(/[^a-z0-9]+/).filter(Boolean);

let airports = [];
const byCode = new Map();

// OurAirports files many airports under the suburb they stand in, or under the local spelling
// ("Spata-Artemida" for Athens, "Ferno (VA)" for Milan Malpensa). Show the place people search for.
const CITY = {
  ACE: 'Lanzarote', ADB: 'Izmir', ANU: 'Antigua', ATH: 'Athens', AVV: 'Melbourne', BGY: 'Bergamo', BJX: 'León',
  BNX: 'Banja Luka', BRU: 'Brussels', BVC: 'Boa Vista', CAY: 'Cayenne', CFU: 'Corfu', CGN: 'Cologne', CHQ: 'Chania',
  CRK: 'Clark', DJE: 'Djerba', DJJ: 'Jayapura', DPS: 'Denpasar', DXN: 'Noida', EDI: 'Edinburgh', EFL: 'Kefalonia',
  EIS: 'Tortola', EMA: 'East Midlands', FKB: 'Karlsruhe/Baden-Baden', FLR: 'Florence', FMO: 'Münster/Osnabrück',
  FSZ: 'Shizuoka', FUE: 'Fuerteventura', GOA: 'Genoa', GOI: 'Goa', GOX: 'Goa', IAD: 'Washington', IAR: 'Yaroslavl',
  IBR: 'Ibaraki', ILO: 'Iloilo', IOM: 'Isle of Man', ISB: 'Islamabad', IXB: 'Bagdogra', JRO: 'Kilimanjaro',
  KCZ: 'Kōchi', KMQ: 'Komatsu', KNO: 'Medan', KRK: 'Kraków', KSF: 'Kassel', KUL: 'Kuala Lumpur', KUT: 'Kutaisi',
  LEJ: 'Leipzig', LIL: 'Lille', LIN: 'Milan', LJU: 'Ljubljana', LLW: 'Lilongwe', LOP: 'Lombok', LXA: 'Lhasa',
  LYS: 'Lyon', MAH: 'Menorca', MFM: 'Macau', MRS: 'Marseille', MRU: 'Mauritius', MVD: 'Montevideo', MXP: 'Milan',
  MZG: 'Penghu', NAP: 'Naples', NGO: 'Nagoya', NOC: 'Knock', NRT: 'Tokyo', NTL: 'Newcastle', OSR: 'Ostrava',
  OTP: 'Bucharest', OVD: 'Asturias', PAD: 'Paderborn', RMU: 'Murcia', RUN: 'Réunion', SAG: 'Shirdi', SAW: 'Istanbul',
  SCR: 'Sälen', SDJ: 'Sendai', SFS: 'Subic Bay', SID: 'Sal', SKP: 'Skopje', SZB: 'Kuala Lumpur', TIA: 'Tirana',
  TPE: 'Taipei', TRN: 'Turin', TZL: 'Tuzla', USM: 'Koh Samui', VCE: 'Venice', VRA: 'Varadero', VRN: 'Verona',
  VVO: 'Vladivostok', WMI: 'Warsaw', XNN: 'Xining', ZAG: 'Zagreb'
};
// otherwise drop qualifiers: "Paris (Roissy-en-France, Val-d'Oise)" → Paris, "London, Essex" → London
const tidy = c => String(c || '').replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\(.*$/, '').replace(/,.*$/, '').replace(/\s+/g, ' ').trim();

// Metro areas with airports in other towns, searched together like Google Flights does.
// The first code is the main airport: it names the area and anchors the route on the globe.
const METROS = [
  ['London', 'LHR LGW STN LTN LCY SEN'], ['New York', 'JFK EWR LGA'], ['Paris', 'CDG ORY BVA'],
  ['Milan', 'MXP LIN BGY'], ['Washington', 'IAD DCA BWI'], ['Los Angeles', 'LAX BUR LGB SNA ONT'],
  ['San Francisco', 'SFO OAK SJC'], ['Dallas', 'DFW DAL'], ['Stockholm', 'ARN BMA NYO'], ['Oslo', 'OSL TRF'],
  ['Brussels', 'BRU CRL'], ['Venice', 'VCE TSF'], ['Osaka', 'KIX ITM UKB'], ['São Paulo', 'GRU CGH VCP'],
  ['Mumbai', 'BOM NMI']
].map(([name, codes]) => ({ name, codes: codes.split(' ') }));
const metroOf = new Map();

export const airportsLoaded = () => airports.length > 0;

export async function loadAirports() {
  const res = await fetch(new URL('../data/airports.json', import.meta.url));
  if (!res.ok) throw new Error(`airports.json: ${res.status}`);
  const json = await res.json();
  airports = json.airports.map(([iata, name, city, country, lat, lon, rank, kw]) => {
    const shown = CITY[iata] || tidy(city) || name;
    const a = { iata, name, city: shown, country, countryName: countryName(country), lat, lon, rank, kw };
    a._city = fold(shown);
    a._name = fold(name);
    a._cityWords = words(`${shown} ${city}`);
    a._nameWords = words(name);
    a._kw = words(kw);
    a._country = fold(a.countryName);
    byCode.set(iata, a);
    return a;
  });
  for (const m of METROS) {
    m.airports = m.codes.map(c => byCode.get(c)).filter(Boolean);
    for (const a of m.airports) metroOf.set(a.iata, m);
  }
  return airports;
}

/** The name for a search field value: a metro's name for several airports, else the airport's city. */
export function placeName(codes) {
  const list = String(codes || '').split(',');
  const m = list.length > 1 ? metroOf.get(list[0]) : null;
  return m ? m.name : byCode.get(list[0])?.city || list[0];
}

export const airport = code => byCode.get(String(code || '').split(',')[0].toUpperCase()) || null;
export const allAirports = () => airports;

/** Airports busy enough to show as lights on the night side of the globe. */
export const lights = () => airports.filter(a => a.rank >= 2).map(a => [a.lat, a.lon]);

const POPULAR = ['DEL', 'BOM', 'BLR', 'HYD', 'MAA', 'CCU', 'GOI', 'DXB', 'SIN', 'LHR'];

function score(a, q, qWords) {
  let s = 0;
  // "goa" means Goa, not Genoa's airport code
  if (a._city === q) s = 1100;
  else if (a.iata.toLowerCase() === q) s = 1000;
  else if (a._city.startsWith(q)) s = 620;
  else if (a._cityWords.some(w => w.startsWith(q))) s = 470;
  else if (a._name.startsWith(q)) s = 420;
  else if (qWords.every(qw => a._nameWords.some(w => w.startsWith(qw)) || a._cityWords.some(w => w.startsWith(qw)))) s = 330;
  else if (a._kw.some(w => w.startsWith(q))) s = 300;
  else if (q.length >= 3 && a._country.startsWith(q)) s = 140;
  else if (q.length >= 3 && (a._city.includes(q) || a._name.includes(q))) s = 110;
  return s ? s + a.rank * 40 : 0;
}

/**
 * Ranked suggestions for a query. A city with several airports also gets an
 * "all airports" row, which searches them together.
 */
export function searchAirports(query, limit = 8) {
  const q = fold(query).trim();
  if (!q) return POPULAR.map(c => byCode.get(c)).filter(Boolean).map(a => ({ type: 'airport', airport: a }));
  const qWords = words(q);
  const hits = [];
  for (const a of airports) {
    const s = score(a, q, qWords);
    if (s) hits.push([s, a]);
  }
  hits.sort((x, y) => y[0] - x[0] || y[1].rank - x[1].rank);
  const top = hits.slice(0, limit).map(([, a]) => a);

  const rows = [];
  const groups = new Map();
  const keyOf = a => (metroOf.has(a.iata) ? `metro|${metroOf.get(a.iata).name}` : `${a._city}|${a.country}`);
  for (const a of top) {
    const k = keyOf(a);
    if (groups.has(k)) continue;
    const m = metroOf.get(a.iata);
    groups.set(k, m
      ? { city: m.name, airports: m.airports }
      : { city: a.city, airports: airports.filter(b => b._city === a._city && b.country === a.country && b.rank >= 2 && !metroOf.has(b.iata)).sort((x, y) => y.rank - x.rank).slice(0, 6) });
  }
  const done = new Set();
  for (const a of top) {
    const k = keyOf(a);
    const g = groups.get(k);
    if (g.airports.length >= 2 && !done.has(k)) {
      done.add(k);
      rows.push({ type: 'city', city: g.city, country: a.countryName, airports: g.airports, codes: g.airports.map(x => x.iata).join(',') });
    }
    rows.push({ type: 'airport', airport: a });
  }
  return rows.slice(0, limit + 1);
}
