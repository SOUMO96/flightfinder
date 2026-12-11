// Price insight: what the cheapest fare for these dates has done over the
// last 60 days, against the usual price range. Plain SVG, drawn by hand.

import { money, shortDay, html } from './format.js';
import { EASE, reduced, countUp } from './motion.js';

const NS = 'http://www.w3.org/2000/svg';

/** Smooth line through points without overshooting (monotone cubic, Fritsch-Carlson). */
function monotone(pts) {
  const n = pts.length;
  if (n < 2) return '';
  const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = dx[i] ? (pts[i + 1][1] - pts[i][1]) / dx[i] : 0;
  }
  const t = new Array(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += `C${(pts[i][0] + h).toFixed(1)},${(pts[i][1] + t[i] * h).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)},${(pts[i + 1][1] - t[i + 1] * h).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

const iso = sec => new Date(sec * 1000).toISOString().slice(0, 10);

const VERDICT = {
  low: 'Prices are low for these dates',
  typical: 'Prices are typical for these dates',
  high: 'Prices are higher than usual'
};

function advice(ins, currency) {
  const [lo, hi] = ins.typical || [];
  if (!lo) return 'Based on the last 60 days of fares for this trip';
  const range = `Usually ${money(lo, currency)} to ${money(hi, currency)}`;
  if (ins.lowest < lo) return `${range}, so this is ${money(lo - ins.lowest, currency)} under the usual low`;
  if (ins.lowest > hi) return `${range}. If your dates can move, try a day either side`;
  return range;
}

export class PriceInsight {
  constructor(el) {
    this.el = el;
    this.data = null;
    this.ro = new ResizeObserver(() => { if (this.data) this.draw(false); });
  }

  render(ins, { currency }) {
    this.data = ins && ins.history?.length > 3 ? { ins, currency } : null;
    if (!ins) { this.el.hidden = true; return; }
    this.el.hidden = false;
    const level = VERDICT[ins.level] ? ins.level : 'typical';
    this.el.innerHTML = `
      <div class="insight-text">
        <p class="insight-level" data-level="${level}"><span class="dot" aria-hidden="true"></span>${VERDICT[level]}</p>
        <p class="insight-price"><span class="insight-num" data-num></span><span class="insight-unit">cheapest right now</span></p>
        <p class="insight-sub">${html(advice(ins, currency))}</p>
      </div>
      ${this.data ? `<figure class="insight-chart">
        <div class="chart-box"></div>
        <figcaption>Cheapest fare for these dates over the last ${ins.history.length} days</figcaption>
      </figure>` : ''}`;
    countUp(this.el.querySelector('[data-num]'), ins.lowest, v => money(v, currency), 900);
    if (this.data) {
      this.ro.disconnect();
      this.ro.observe(this.el.querySelector('.chart-box'));
      this.draw(true);
    }
  }

  draw(animate) {
    const box = this.el.querySelector('.chart-box');
    if (!box) return;
    const { ins, currency } = this.data;
    const W = Math.max(240, Math.round(box.clientWidth));
    const H = 132;
    const pad = { l: 4, r: 64, t: 14, b: 22 };
    const hist = ins.history;
    const prices = hist.map(p => p[1]);
    const [lo, hi] = ins.typical || [Math.min(...prices), Math.max(...prices)];
    const min = Math.min(lo, ...prices) * 0.96;
    const max = Math.max(hi, ...prices) * 1.03;
    const x = i => pad.l + (i / (hist.length - 1)) * (W - pad.l - pad.r);
    const y = v => pad.t + (1 - (v - min) / (max - min)) * (H - pad.t - pad.b);
    const pts = hist.map((p, i) => [x(i), y(p[1])]);
    const last = pts[pts.length - 1];

    const mid = Math.floor((hist.length - 1) / 2);
    const svg = `
      <svg class="chart" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img"
        aria-label="Fare history: from ${money(prices[0], currency)} ${hist.length} days ago to ${money(prices[prices.length - 1], currency)} today">
        <rect class="band" x="${pad.l}" y="${y(hi).toFixed(1)}" width="${W - pad.l - pad.r}" height="${Math.max(1, y(lo) - y(hi)).toFixed(1)}" rx="3"/>
        <line class="band-edge" x1="${pad.l}" x2="${W - pad.r}" y1="${y(hi).toFixed(1)}" y2="${y(hi).toFixed(1)}"/>
        <line class="band-edge" x1="${pad.l}" x2="${W - pad.r}" y1="${y(lo).toFixed(1)}" y2="${y(lo).toFixed(1)}"/>
        <text class="axis" x="${W - pad.r + 8}" y="${(y(hi) + 4).toFixed(1)}">${money(hi, currency)}</text>
        <text class="axis" x="${W - pad.r + 8}" y="${(y(lo) + 4).toFixed(1)}">${money(lo, currency)}</text>
        <path class="line" d="${monotone(pts)}"/>
        <line class="cursor" x1="0" x2="0" y1="${pad.t}" y2="${H - pad.b}" visibility="hidden"/>
        <circle class="cursor-dot" r="3.5" cx="0" cy="0" visibility="hidden"/>
        <circle class="now-ring" r="7" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}"/>
        <circle class="now" r="3.5" cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}"/>
        <text class="axis" x="${pad.l}" y="${H - 4}">${shortDay(iso(hist[0][0]))}</text>
        <text class="axis" x="${x(mid).toFixed(1)}" y="${H - 4}" text-anchor="middle">${shortDay(iso(hist[mid][0]))}</text>
        <text class="axis" x="${(W - pad.r).toFixed(1)}" y="${H - 4}" text-anchor="end">Today</text>
        <rect class="hit" x="0" y="0" width="${W}" height="${H}"/>
      </svg>
      <div class="chart-tip" hidden></div>`;
    box.innerHTML = svg;

    const el = box.querySelector('svg');
    const path = el.querySelector('.line');
    if (animate && !reduced()) {
      const len = path.getTotalLength();
      path.style.strokeDasharray = `${len}`;
      path.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 1100, easing: EASE, fill: 'both' })
        .finished.then(() => { path.style.strokeDasharray = ''; }).catch(() => {});
      for (const c of el.querySelectorAll('.now, .now-ring')) {
        c.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 950, fill: 'backwards' });
      }
    }

    const tip = box.querySelector('.chart-tip');
    const cursor = el.querySelector('.cursor');
    const dot = el.querySelector('.cursor-dot');
    const move = e => {
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      const i = Math.max(0, Math.min(hist.length - 1, Math.round(((px - pad.l) / (W - pad.l - pad.r)) * (hist.length - 1))));
      const [cx, cy] = pts[i];
      for (const a of ['x1', 'x2']) cursor.setAttribute(a, cx.toFixed(1));
      dot.setAttribute('cx', cx.toFixed(1));
      dot.setAttribute('cy', cy.toFixed(1));
      cursor.setAttribute('visibility', 'visible');
      dot.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.textContent = `${i === hist.length - 1 ? 'Today' : shortDay(iso(hist[i][0]))} · ${money(hist[i][1], currency)}`;
      const tw = tip.offsetWidth;
      tip.style.transform = `translate(${Math.max(0, Math.min(W - tw, cx - tw / 2)).toFixed(0)}px, ${(cy - 34).toFixed(0)}px)`;
    };
    const leave = () => {
      cursor.setAttribute('visibility', 'hidden');
      dot.setAttribute('visibility', 'hidden');
      tip.hidden = true;
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerleave', leave);
  }
}
