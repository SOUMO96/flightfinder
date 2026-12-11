// Formatting through the browser's own Intl APIs.

const moneyFmt = new Map();
export function money(amount, currency = 'INR') {
  if (amount == null || !Number.isFinite(amount)) return '—';
  if (!moneyFmt.has(currency)) {
    moneyFmt.set(currency, new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en', {
      style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0
    }));
  }
  return moneyFmt.get(currency).format(Math.round(amount));
}

export function duration(min) {
  if (!Number.isFinite(min)) return '';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

/** "2026-12-26 05:30" -> "05:30" */
export const clock = stamp => String(stamp || '').slice(11, 16);
/** minutes after midnight, for filters */
export const minuteOfDay = stamp => { const c = clock(stamp); return Number(c.slice(0, 2)) * 60 + Number(c.slice(3, 5)); };

export function dayDiff(fromStamp, toStamp) {
  const a = Date.parse(String(fromStamp).slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(String(toStamp).slice(0, 10) + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}

const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const longFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const dayLabel = iso => (iso ? dayFmt.format(new Date(`${iso}T00:00:00Z`)) : '');
export const longDay = iso => (iso ? longFmt.format(new Date(`${iso}T00:00:00Z`)) : '');
export const shortDay = iso => (iso ? shortFmt.format(new Date(`${iso}T00:00:00Z`)) : '');

/** today's date in the traveller's own time zone, as YYYY-MM-DD */
export function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function kg(grams) {
  return `${Math.round(grams / 1000)} kg`;
}

const esc = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const html = s => String(s ?? '').replace(/[&<>"']/g, c => esc[c]);

export function plural(n, one, many = one + 's') {
  return `${n} ${n === 1 ? one : many}`;
}
