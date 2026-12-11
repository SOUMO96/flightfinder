// Spherical geometry and the sun's position, written from first principles.

export const DEG = Math.PI / 180;
const EARTH_KM = 6371.0088;

export function toVec(lat, lon) {
  const p = lat * DEG, l = lon * DEG, c = Math.cos(p);
  return [c * Math.cos(l), c * Math.sin(l), Math.sin(p)];
}

export function toLatLon([x, y, z]) {
  return [Math.atan2(z, Math.hypot(x, y)) / DEG, Math.atan2(y, x) / DEG];
}

/** Great-circle distance in km (haversine). */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const dp = (lat2 - lat1) * DEG, dl = (lon2 - lon1) * DEG;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * DEG) * Math.cos(lat2 * DEG) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Angle between two points in radians. */
export function centralAngle(lat1, lon1, lat2, lon2) {
  return distanceKm(lat1, lon1, lat2, lon2) / EARTH_KM;
}

/** n+1 points along the great circle from a to b, as unit vectors. */
export function greatCircle(a, b, n = 96) {
  const va = toVec(a[0], a[1]), vb = toVec(b[0], b[1]);
  const dot = Math.max(-1, Math.min(1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
  const w = Math.acos(dot);
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (w < 1e-6) { out.push(va); continue; }
    const s1 = Math.sin((1 - t) * w) / Math.sin(w), s2 = Math.sin(t * w) / Math.sin(w);
    out.push([va[0] * s1 + vb[0] * s2, va[1] * s1 + vb[1] * s2, va[2] * s1 + vb[2] * s2]);
  }
  return out;
}

/** Midpoint of the great circle, as [lat, lon]. */
export function midpoint(a, b) {
  const pts = greatCircle(a, b, 2);
  return toLatLon(pts[1]);
}

/** Where you end up after travelling km along a bearing (degrees from north). */
export function destination(lat, lon, bearingDeg, km) {
  const d = km / EARTH_KM, b = bearingDeg * DEG, p1 = lat * DEG, l1 = lon * DEG;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return [p2 / DEG, ((l2 / DEG + 540) % 360) - 180];
}

/**
 * The point on Earth where the sun is directly overhead right now.
 * Low-precision solar coordinates (Astronomical Almanac), good to about 0.01 degrees.
 */
export function subsolarPoint(date = new Date()) {
  const d = (date.getTime() - Date.UTC(2000, 0, 1, 12)) / 86400000;
  const g = (357.529 + 0.98560028 * d) * DEG;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const e = (23.439 - 0.00000036 * d) * DEG;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / DEG / 15; // hours
  const dec = Math.asin(Math.sin(e) * Math.sin(L)) / DEG;
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const lon = ((((ra - gmst) * 15) % 360) + 540) % 360 - 180;
  return [dec, lon];
}
