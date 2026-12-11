// Builds the app's static datasets from public-domain sources.
//
//   node scripts/build-data.mjs <airports.csv> <ne_50m_land.geojson> <out-dir>
//
// airports.csv        OurAirports (public domain)  https://ourairports.com/data/
// ne_50m_land.geojson Natural Earth (public domain) https://www.naturalearthdata.com/
//
// Outputs into <out-dir>:
//   airports.json  every airport with an IATA code and scheduled passenger service
//   land-1.bin     land dots on a ~1 degree equal-area grid   (Int16 lat*100, lon*100 pairs)
//   land-05.bin    land dots on a ~0.5 degree equal-area grid

import fs from 'node:fs';
import path from 'node:path';

const [csvPath, landPath, outDir] = process.argv.slice(2);
if (!csvPath || !landPath || !outDir) {
  console.error('usage: node scripts/build-data.mjs <airports.csv> <land.geojson> <out-dir>');
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

// ---------- CSV (RFC 4180) ----------
function parseCSV(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// ---------- airports ----------
const rows = parseCSV(fs.readFileSync(csvPath, 'utf8'));
const head = rows.shift();
const col = Object.fromEntries(head.map((h, i) => [h, i]));
const RANK = { large_airport: 3, medium_airport: 2, small_airport: 1, seaplane_base: 1 };

const seen = new Map();
for (const r of rows) {
  const iata = (r[col.iata_code] || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(iata)) continue;
  if (r[col.scheduled_service] !== 'yes') continue;
  const rank = RANK[r[col.type]];
  if (!rank) continue;

  const lat = Number(r[col.latitude_deg]);
  const lon = Number(r[col.longitude_deg]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

  // short alternate names people actually type: "Bombay", "NYC", "Londres"
  const kw = (r[col.keywords] || '')
    .split(',')
    .map(s => s.trim())
    .filter(s => s && s.length <= 24 && !/^[A-Z0-9]{4}$/.test(s) && s.toUpperCase() !== iata)
    .slice(0, 4)
    .join(', ');

  const entry = [
    iata,
    r[col.name].trim(),
    (r[col.municipality] || '').trim(),
    r[col.iso_country],
    Math.round(lat * 1e4) / 1e4,
    Math.round(lon * 1e4) / 1e4,
    rank,
    kw
  ];
  // duplicate IATA codes: keep the bigger airport
  const prev = seen.get(iata);
  if (!prev || prev[6] < rank) seen.set(iata, entry);
}

const airports = [...seen.values()].sort((a, b) => b[6] - a[6] || a[0].localeCompare(b[0]));
fs.writeFileSync(
  path.join(outDir, 'airports.json'),
  JSON.stringify({
    source: 'OurAirports (public domain), airports with an IATA code and scheduled service',
    fields: ['iata', 'name', 'city', 'country', 'lat', 'lon', 'rank', 'keywords'],
    airports
  })
);
console.log(`airports.json  ${airports.length} airports`);

// ---------- land dots ----------
const land = JSON.parse(fs.readFileSync(landPath, 'utf8'));
const polys = [];
for (const f of land.features) {
  const g = f.geometry;
  const list = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  for (const rings of list) {
    let minX = 180, maxX = -180, minY = 90, maxY = -90;
    for (const [x, y] of rings[0]) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    polys.push({ rings, minX, maxX, minY, maxY });
  }
}

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function onLand(lon, lat) {
  for (const p of polys) {
    if (lon < p.minX || lon > p.maxX || lat < p.minY || lat > p.maxY) continue;
    if (!inRing(lon, lat, p.rings[0])) continue;
    let hole = false;
    for (let h = 1; h < p.rings.length; h++) if (inRing(lon, lat, p.rings[h])) { hole = true; break; }
    if (!hole) return true;
  }
  return false;
}

// equal-area grid: every row keeps the same spacing in kilometres
function grid(step, minLat = -60) {
  const pts = [];
  for (let lat = 90 - step / 2; lat > minLat; lat -= step) {
    const n = Math.max(1, Math.round((360 / step) * Math.cos((lat * Math.PI) / 180)));
    const dLon = 360 / n;
    for (let i = 0; i < n; i++) {
      const lon = -180 + dLon * (i + 0.5);
      if (onLand(lon, lat)) pts.push(Math.round(lat * 100), Math.round(lon * 100));
    }
  }
  return Int16Array.from(pts);
}

for (const [step, name] of [[1, 'land-1.bin'], [0.5, 'land-05.bin']]) {
  const t = Date.now();
  const arr = grid(step);
  fs.writeFileSync(path.join(outDir, name), Buffer.from(arr.buffer));
  console.log(`${name}  ${arr.length / 2} dots  ${(Date.now() - t) / 1000}s`);
}
