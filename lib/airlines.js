// Airlines and their official websites. Used to send travellers to the real
// airline site when a direct booking link can't be resolved, and to label
// live aircraft by their ICAO callsign prefix.
// Note: Vistara merged into Air India in November 2024 and no longer flies.

export const AIRLINES = {
  // India
  '6E': { name: 'IndiGo', site: 'https://www.goindigo.in', icao: 'IGO' },
  AI: { name: 'Air India', site: 'https://www.airindia.com', icao: 'AIC' },
  IX: { name: 'Air India Express', site: 'https://www.airindiaexpress.com', icao: 'AXB' },
  SG: { name: 'SpiceJet', site: 'https://www.spicejet.com', icao: 'SEJ' },
  QP: { name: 'Akasa Air', site: 'https://www.akasaair.com', icao: 'AKJ' },
  '9I': { name: 'Alliance Air', site: 'https://www.allianceair.in', icao: 'LLR' },
  S5: { name: 'Star Air', site: 'https://www.starair.in', icao: 'SDG' },
  // Middle East
  EK: { name: 'Emirates', site: 'https://www.emirates.com', icao: 'UAE' },
  QR: { name: 'Qatar Airways', site: 'https://www.qatarairways.com', icao: 'QTR' },
  EY: { name: 'Etihad Airways', site: 'https://www.etihad.com', icao: 'ETD' },
  FZ: { name: 'flydubai', site: 'https://www.flydubai.com', icao: 'FDB' },
  G9: { name: 'Air Arabia', site: 'https://www.airarabia.com', icao: 'ABY' },
  WY: { name: 'Oman Air', site: 'https://www.omanair.com', icao: 'OMA' },
  GF: { name: 'Gulf Air', site: 'https://www.gulfair.com', icao: 'GFA' },
  SV: { name: 'Saudia', site: 'https://www.saudia.com', icao: 'SVA' },
  XY: { name: 'flynas', site: 'https://www.flynas.com', icao: 'KNE' },
  KU: { name: 'Kuwait Airways', site: 'https://www.kuwaitairways.com', icao: 'KAC' },
  // Asia and Pacific
  SQ: { name: 'Singapore Airlines', site: 'https://www.singaporeair.com', icao: 'SIA' },
  TR: { name: 'Scoot', site: 'https://www.flyscoot.com', icao: 'TGW' },
  TG: { name: 'Thai Airways', site: 'https://www.thaiairways.com', icao: 'THA' },
  MH: { name: 'Malaysia Airlines', site: 'https://www.malaysiaairlines.com', icao: 'MAS' },
  AK: { name: 'AirAsia', site: 'https://www.airasia.com', icao: 'AXM' },
  CX: { name: 'Cathay Pacific', site: 'https://www.cathaypacific.com', icao: 'CPA' },
  UL: { name: 'SriLankan Airlines', site: 'https://www.srilankan.com', icao: 'ALK' },
  BG: { name: 'Biman Bangladesh', site: 'https://www.biman-airlines.com', icao: 'BBC' },
  KB: { name: 'Drukair', site: 'https://www.drukair.com.bt', icao: 'DRK' },
  VN: { name: 'Vietnam Airlines', site: 'https://www.vietnamairlines.com', icao: 'HVN' },
  NH: { name: 'ANA', site: 'https://www.ana.co.jp', icao: 'ANA' },
  JL: { name: 'Japan Airlines', site: 'https://www.jal.co.jp', icao: 'JAL' },
  KE: { name: 'Korean Air', site: 'https://www.koreanair.com', icao: 'KAL' },
  QF: { name: 'Qantas', site: 'https://www.qantas.com', icao: 'QFA' },
  NZ: { name: 'Air New Zealand', site: 'https://www.airnewzealand.com', icao: 'ANZ' },
  // Europe
  LH: { name: 'Lufthansa', site: 'https://www.lufthansa.com', icao: 'DLH' },
  LX: { name: 'Swiss', site: 'https://www.swiss.com', icao: 'SWR' },
  BA: { name: 'British Airways', site: 'https://www.britishairways.com', icao: 'BAW' },
  VS: { name: 'Virgin Atlantic', site: 'https://www.virginatlantic.com', icao: 'VIR' },
  AF: { name: 'Air France', site: 'https://www.airfrance.com', icao: 'AFR' },
  KL: { name: 'KLM', site: 'https://www.klm.com', icao: 'KLM' },
  TK: { name: 'Turkish Airlines', site: 'https://www.turkishairlines.com', icao: 'THY' },
  AY: { name: 'Finnair', site: 'https://www.finnair.com', icao: 'FIN' },
  // Americas and Africa
  UA: { name: 'United Airlines', site: 'https://www.united.com', icao: 'UAL' },
  AA: { name: 'American Airlines', site: 'https://www.aa.com', icao: 'AAL' },
  DL: { name: 'Delta Air Lines', site: 'https://www.delta.com', icao: 'DAL' },
  AC: { name: 'Air Canada', site: 'https://www.aircanada.com', icao: 'ACA' },
  ET: { name: 'Ethiopian Airlines', site: 'https://www.ethiopianairlines.com', icao: 'ETH' },
  MS: { name: 'EgyptAir', site: 'https://www.egyptair.com', icao: 'MSR' }
};

const BY_ICAO = Object.fromEntries(Object.entries(AIRLINES).map(([iata, a]) => [a.icao, { iata, ...a }]));
const BY_NAME = Object.fromEntries(Object.entries(AIRLINES).map(([iata, a]) => [squash(a.name), { iata, ...a }]));

export function squash(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function codeFromFlightNumber(flightNumber) {
  const m = /^([A-Z0-9]{2})\s?\d/.exec(String(flightNumber || '').toUpperCase());
  return m ? m[1] : null;
}

export function airlineByCode(code) {
  return code && AIRLINES[code] ? { iata: code, ...AIRLINES[code] } : null;
}

export function airlineByName(name) {
  return BY_NAME[squash(name)] || null;
}

export function airlineFromCallsign(callsign) {
  const prefix = String(callsign || '').trim().slice(0, 3).toUpperCase();
  return BY_ICAO[prefix] || null;
}
