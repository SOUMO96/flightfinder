// In-memory cache and a global (not per-person) rate limit.
// Nothing here is keyed by IP address: the server never needs to know who asked.

export class TTLCache {
  constructor(max = 500) {
    this.max = max;
    this.map = new Map();
  }
  get(key) {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (hit.expires < Date.now()) { this.map.delete(key); return undefined; }
    // refresh recency
    this.map.delete(key);
    this.map.set(key, hit);
    return hit.value;
  }
  set(key, value, ttlMs) {
    if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value);
    this.map.set(key, { value, expires: Date.now() + ttlMs });
  }
}

// Sliding one-hour window shared by everyone, protecting the fare source quota.
export class HourlyLimit {
  constructor(limit) {
    this.limit = limit;
    this.stamps = [];
  }
  prune() {
    const cutoff = Date.now() - 3600_000;
    while (this.stamps.length && this.stamps[0] < cutoff) this.stamps.shift();
  }
  take() {
    this.prune();
    if (this.stamps.length >= this.limit) return false;
    this.stamps.push(Date.now());
    return true;
  }
  remaining() {
    this.prune();
    return Math.max(0, this.limit - this.stamps.length);
  }
}

export function stableKey(obj) {
  return JSON.stringify(Object.keys(obj).sort().reduce((o, k) => ((o[k] = obj[k]), o), {}));
}
