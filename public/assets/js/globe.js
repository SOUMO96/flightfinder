// A dot-matrix globe on canvas: orthographic projection, the real day/night
// terminator, airports glowing on the night side, great-circle route arcs and
// live aircraft moved by dead reckoning between updates. No libraries.

import { DEG, toVec, greatCircle, subsolarPoint, centralAngle, midpoint, destination } from './geo.js';

const INK = '237,234,228';
const AMBER = '242,179,61';
const GROUND = '#121211';
const ORIGIN_ZOOM = 5.5;
const SKY_RING = Math.sin(463 / 6371); // the live aircraft's 250 nautical miles, as a share of the globe's radius

// Aircraft from above: nose towards +x, 24 units long
const JET = new Path2D('M12 0C11.9-.75 10.4-1.4 8.4-1.4L3.7-1.4L2.35-3.5L3.5-3.5C4.2-3.5 4.2-5 3.5-5L1.4-5L-2.7-11.6C-2.9-11.9-4.3-12-4.2-11.5L-1.25-4.4L-1.5-1.4L-7.4-1.15L-10.3-4.8C-10.5-5-11.6-5-11.5-4.6L-10.5-.85L-12 0L-10.5.85L-11.5 4.6C-11.6 5-10.5 5-10.3 4.8L-7.4 1.15L-1.5 1.4L-1.25 4.4L-4.2 11.5C-4.3 12-2.9 11.9-2.7 11.6L1.4 5L3.5 5C4.2 5 4.2 3.5 3.5 3.5L2.35 3.5L3.7 1.4L8.4 1.4C10.4 1.4 11.9.75 12 0Z');
const LIGHT = new Path2D('M9.4 0C9.4-.7 8.6-1.3 7-1.4L4.6-1.5L4.1-10.6C4-11.2 3.7-11.5 3.1-11.5L1.5-11.5C1-11.5.7-11.2.7-10.6L.3-1.4L-6.2-.75L-6.6-3.9C-6.7-4.3-6.9-4.5-7.3-4.5L-8.4-4.5C-8.8-4.5-9-4.3-9-3.9L-8.9-.5L-9.6 0L-8.9.5L-9 3.9C-9 4.3-8.8 4.5-8.4 4.5L-7.3 4.5C-6.9 4.5-6.7 4.3-6.6 3.9L-6.2.75L.3 1.4L.7 10.6C.7 11.2 1 11.5 1.5 11.5L3.1 11.5C3.7 11.5 4 11.2 4.1 10.6L4.6 1.5L7 1.4C8.6 1.3 9.4.7 9.4 0Z');
const HELICOPTER = new Path2D('M8 0C8-2 6.2-3.1 3.6-3.1C1-3.1-.9-2.2-2-.85L-9.8-.65L-9.8-2.7L-11.4-2.7L-11.4 2.7L-9.8 2.7L-9.8.65L-2 .85C-.9 2.2 1 3.1 3.6 3.1C6.2 3.1 8 2 8 0ZM10.4-7.2L9.4-8.2L2.6-1.4L-4.2-8.2L-5.2-7.2L1.6-.4L2 0L1.6.4L-5.2 7.2L-4.2 8.2L2.6 1.4L9.4 8.2L10.4 7.2L3.6.4L3.2 0L3.6-.4Z');

const look = (outline, scale, color = `rgb(${INK})`) => ({ outline, scale, color, picture: null, px: 0 });
// by the category each aircraft broadcasts about itself; anything else is drawn as a mid-size jet
const LOOKS = { A1: look(LIGHT, 0.8), A2: look(JET, 0.85), A5: look(JET, 1.25), A7: look(HELICOPTER, 0.95) };
const MIDSIZE = look(JET, 1);
const ON_ROUTE = look(JET, 1, 'rgb(255,240,214)');
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrap = d => ((d % 360) + 540) % 360 - 180;
const easeOut = t => 1 - Math.pow(1 - t, 3);

function toVecs(int16) {
  const n = int16.length / 2;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = toVec(int16[i * 2] / 100, int16[i * 2 + 1] / 100);
    out[i * 3] = v[0]; out[i * 3 + 1] = v[1]; out[i * 3 + 2] = v[2];
  }
  return out;
}

export class Globe {
  constructor(canvas, { reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.reduced = reducedMotion;
    this.view = { lat: 16, lon: 72, zoom: 1 };
    this.target = { lat: 16, lon: 72, zoom: 1 };
    this.layout = { cx: 0.7, cy: 0.56, r: 0.44, lens: 0 };
    this.layoutTarget = { ...this.layout };
    this.coarse = null;
    this.fine = null;
    this.lights = null;
    this.origin = null;
    this.route = null;
    this.planes = [];
    this.hits = [];
    this.drag = null;
    this.vel = { lat: 0, lon: 0 };
    this.idleSince = 0;
    this.sun = toVec(...subsolarPoint());
    this.sunAt = performance.now();
    this.visible = true;
    this.raf = 0;
    this.last = 0;
    this.lastDraw = 0;
    this.dirty = true;
    this.buckets = Array.from({ length: 16 }, () => []);
    this.onHover = null;
    this.bind();
    this.resize();
  }

  setData({ coarse, fine, lights }) {
    this.coarse = toVecs(coarse);
    this.fine = toVecs(fine);
    this.lights = new Float32Array(lights.length * 3);
    lights.forEach(([lat, lon], i) => { const v = toVec(lat, lon); this.lights.set(v, i * 3); });
    this.start();
  }

  setLayout(l, instant = false) {
    this.resize();
    Object.assign(this.layoutTarget, l);
    if (instant || this.reduced) Object.assign(this.layout, this.layoutTarget);
    this.baseR = Math.min(this.W, this.H) * this.layoutTarget.r;
    this.dirty = true;
    if (this.route) this.frameRoute();
    else if (this.origin) this.focus(this.origin.lat, this.origin.lon, ORIGIN_ZOOM);
  }

  focus(lat, lon, zoom) {
    this.target.lat = Math.max(-60, Math.min(70, lat));
    this.target.lon = this.view.lon + wrap(lon - this.view.lon);
    this.target.zoom = zoom;
    if (this.reduced) Object.assign(this.view, this.target);
    this.dirty = true;
  }

  setOrigin(a) {
    this.origin = a;
    if (!this.route && a) this.focus(a.lat, a.lon, ORIGIN_ZOOM);
    if (!a && !this.route) this.target.zoom = 1;
    this.dirty = true;
  }

  setRoute(a, b) {
    if (!a || !b) { this.route = null; this.setOrigin(a || null); return; }
    const angle = centralAngle(a.lat, a.lon, b.lat, b.lon);
    this.origin = a;
    this.route = {
      a, b, angle,
      pts: greatCircle([a.lat, a.lon], [b.lat, b.lon], 128),
      h: Math.min(0.2, 0.025 + angle * 0.09),
      born: performance.now()
    };
    this.dirty = true;
    this.frameRoute();
  }

  // centre the route and zoom until it spans most of the globe's resting disc
  frameRoute() {
    const r = this.route;
    if (!r) return;
    const [mlat, mlon] = midpoint([r.a.lat, r.a.lon], [r.b.lat, r.b.lon]);
    const half = Math.max(0.02, Math.sin(Math.min(Math.PI / 2, r.angle / 2)));
    this.focus(mlat, mlon, Math.max(1, Math.min(7, 0.78 / half)));
  }

  setPlanes(list) {
    const t0 = Date.now();
    this.planes = list.map(p => ({ lat: p[0], lon: p[1], track: p[2], gs: p[3], alt: p[4], cs: p[5], type: p[6], airline: p[7], look: LOOKS[p[8]] || MIDSIZE, t0 }))
      .sort((a, b) => b.alt - a.alt); // highest first
    this.dirty = true;
  }

  // ---------- lifecycle ----------

  bind() {
    const c = this.canvas;
    this.ro = new ResizeObserver(() => { this.resize(); if (this.route) this.frameRoute(); });
    this.ro.observe(c);
    this.io = new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; if (this.visible) this.start(); });
    this.io.observe(c);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.start(); });

    c.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      c.setPointerCapture(e.pointerId);
      this.drag = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.vel = { lat: 0, lon: 0 };
      c.classList.add('dragging');
    });
    c.addEventListener('pointermove', e => {
      if (this.drag) {
        const now = performance.now();
        const rCss = (this.baseR * this.view.zoom) / this.dpr;
        const dLon = -((e.clientX - this.drag.x) / rCss) / DEG;
        const dLat = ((e.clientY - this.drag.y) / rCss) / DEG;
        const dt = Math.max(1, now - this.drag.t) / 1000;
        this.target.lon += dLon;
        this.target.lat = Math.max(-60, Math.min(70, this.target.lat + dLat));
        Object.assign(this.view, { lat: this.target.lat, lon: this.target.lon });
        this.vel = { lat: dLat / dt, lon: dLon / dt };
        this.drag = { x: e.clientX, y: e.clientY, t: now };
        this.idleSince = now;
        this.dirty = true;
      } else this.hover(e);
    });
    const end = () => { this.drag = null; c.classList.remove('dragging'); };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => this.onHover?.(null));
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      // keep the globe where it is on screen, so a resize becomes a glide, not a jump
      if (this.W && this.H && dpr === this.dpr) {
        this.layout.cx *= this.W / w;
        this.layout.cy *= this.H / h;
        this.layout.r *= Math.min(this.W, this.H) / Math.min(w, h);
      }
      this.canvas.width = w;
      this.canvas.height = h;
      this.dirty = true;
    }
    this.dpr = dpr;
    this.W = w;
    this.H = h;
    this.baseR = Math.min(w, h) * this.layoutTarget.r;
  }

  start() {
    if (this.raf || !this.coarse) return;
    this.last = performance.now();
    const loop = t => {
      if (!this.visible || document.hidden) { this.raf = 0; return; }
      this.tick(t);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  // ---------- per frame ----------

  tick(t) {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    const v = this.view, g = this.target;

    if (!this.drag) {
      const idle = t - this.idleSince > 6000;
      if (!this.route && !this.origin && idle && !this.reduced) g.lon += dt * 2.4;
      if (Math.abs(this.vel.lon) + Math.abs(this.vel.lat) > 0.01 && !this.reduced) {
        g.lon += this.vel.lon * dt;
        g.lat = Math.max(-60, Math.min(70, g.lat + this.vel.lat * dt));
        const damp = Math.exp(-dt * 3.2);
        this.vel.lon *= damp; this.vel.lat *= damp;
      }
    }
    const k = this.reduced ? 1 : 1 - Math.exp(-dt * 3.4);
    v.lon += wrap(g.lon - v.lon) * k;
    v.lat += (g.lat - v.lat) * k;
    v.zoom += (g.zoom - v.zoom) * k;
    for (const key of ['cx', 'cy', 'r', 'lens']) this.layout[key] += (this.layoutTarget[key] - this.layout[key]) * k;

    if (t - this.sunAt > 60_000) { this.sun = toVec(...subsolarPoint()); this.sunAt = t; this.dirty = true; }
    // with reduced motion nothing moves on its own, so only redraw on change
    if (this.reduced && !this.dirty && t - this.lastDraw < 5000) return;
    this.dirty = false;
    this.lastDraw = t;
    this.draw(t);
  }

  draw(t) {
    const { ctx, W, H, dpr } = this;
    ctx.clearRect(0, 0, W, H);
    const R = Math.min(W, H) * this.layout.r * this.view.zoom;
    const cx = W * this.layout.cx, cy = H * this.layout.cy;
    const l0 = this.view.lon * DEG, p0 = this.view.lat * DEG;
    const cl = Math.cos(l0), sl = Math.sin(l0), cp = Math.cos(p0), sp = Math.sin(p0);
    const [s0, s1, s2] = this.sun;
    const out = [0, 0, 0];
    const proj = (x, y, z) => {
      const x1 = x * cl + y * sl, y1 = -x * sl + y * cl;
      out[0] = x1 * cp + z * sp;
      out[1] = cx + R * y1;
      out[2] = cy - R * (-x1 * sp + z * cp);
      return out;
    };

    // In the compact results header the globe becomes a lens: a zoomed view seen through its own
    // disc, so a short route never spreads map dots behind the text next to it
    const lens = this.layout.lens || 0;
    const discR = Math.min(W, H) * this.layout.r;
    const clipR = discR * (1 + (this.view.zoom - 1) * (1 - lens));
    this.clip = lens > 0.01 ? { x: cx, y: cy, r: clipR } : null;
    if (this.clip) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, clipR, 0, Math.PI * 2);
      ctx.clip();
    }

    // the sphere itself: a faint disc and a hairline rim
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${INK},0.018)`;
    ctx.fill();
    ctx.lineWidth = dpr;
    ctx.strokeStyle = `rgba(${INK},0.07)`;
    ctx.stroke();

    // land dots, brighter by day, dimmer by night, darker towards the rim
    const dots = this.view.zoom > 1.8 ? this.fine : this.coarse;
    const size = Math.max(1.4, Math.min(2.8, 1.3 * Math.sqrt(this.view.zoom))) * dpr;
    const B = this.buckets;
    for (const b of B) b.length = 0;
    const pad = size * 2;
    for (let i = 0; i < dots.length; i += 3) {
      const x = dots[i], y = dots[i + 1], z = dots[i + 2];
      proj(x, y, z);
      if (out[0] <= 0) continue;
      const sx = out[1], sy = out[2];
      if (sx < -pad || sy < -pad || sx > W + pad || sy > H + pad) continue;
      const light = smooth(-0.1, 0.12, x * s0 + y * s1 + z * s2);
      const a = (0.15 + 0.43 * light) * (0.32 + 0.68 * out[0]);
      B[Math.min(B.length - 1, (a / 0.04) | 0)].push(sx, sy);
    }
    for (let b = 0; b < B.length; b++) {
      const pts = B[b];
      if (!pts.length) continue;
      ctx.fillStyle = `rgba(${INK},${((b + 0.5) * 0.04).toFixed(3)})`;
      for (let i = 0; i < pts.length; i += 2) ctx.fillRect(pts[i] - size / 2, pts[i + 1] - size / 2, size, size);
    }

    // airports at night
    if (this.lights) {
      const ls = Math.max(1.2, size * 0.95);
      for (let i = 0; i < this.lights.length; i += 3) {
        const x = this.lights[i], y = this.lights[i + 1], z = this.lights[i + 2];
        const night = 1 - smooth(-0.14, 0.04, x * s0 + y * s1 + z * s2);
        if (night < 0.05) continue;
        proj(x, y, z);
        if (out[0] <= 0) continue;
        const sx = out[1], sy = out[2];
        if (sx < 0 || sy < 0 || sx > W || sy > H) continue;
        ctx.fillStyle = `rgba(${AMBER},${(0.92 * night * (0.35 + 0.65 * out[0])).toFixed(3)})`;
        ctx.fillRect(sx - ls / 2, sy - ls / 2, ls, ls);
      }
    }

    // live aircraft range ring around the origin
    if (this.origin && this.planes.length) {
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i <= 72; i++) {
        const [la, lo] = destination(this.origin.lat, this.origin.lon, i * 5, 463);
        const v = toVec(la, lo);
        proj(v[0], v[1], v[2]);
        if (out[0] <= 0) { pen = false; continue; }
        if (pen) ctx.lineTo(out[1], out[2]); else { ctx.moveTo(out[1], out[2]); pen = true; }
      }
      ctx.setLineDash([2 * dpr, 4 * dpr]);
      ctx.strokeStyle = `rgba(${INK},0.14)`;
      ctx.lineWidth = dpr;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    this.drawPlanes(proj, out, dpr, R);
    const progress = this.drawRoute(t, proj, out, cx, cy, R, dpr);

    if (lens > 0.01) {
      ctx.restore();
      ctx.beginPath();
      ctx.arc(cx, cy, clipR, 0, Math.PI * 2);
      ctx.lineWidth = dpr;
      ctx.strokeStyle = `rgba(${INK},${(0.12 * lens).toFixed(3)})`;
      ctx.stroke();
    }
    // markers sit above the lens edge so their code tags are never cut off
    if (this.route) {
      this.drawMarker(this.route.a, proj, out, dpr, 1);
      this.drawMarker(this.route.b, proj, out, dpr, progress);
    } else if (this.origin) this.drawMarker(this.origin, proj, out, dpr, 1);
  }

  // Stamps one aircraft. Its picture is drawn once per size, because tracing hundreds of outlines
  // on every frame would stutter, and at twice the size, so it stays crisp when turned.
  drawAircraft(kind, x, y, angle, length, shrink = 1, alpha = 1) {
    const px = Math.round(length * kind.scale * 2);
    if (kind.px !== px) {
      const edge = 5 * this.dpr; // a dark edge lifts it off the map and off its neighbours
      const c = kind.picture ||= document.createElement('canvas');
      c.width = c.height = Math.ceil(px * 1.04 + edge);
      const g = c.getContext('2d'), k = px / 24;
      g.setTransform(k, 0, 0, k, c.width / 2, c.height / 2);
      g.lineJoin = 'round';
      g.lineWidth = edge / k;
      g.strokeStyle = GROUND;
      g.stroke(kind.outline);
      g.fillStyle = kind.color;
      g.fill(kind.outline);
      kind.px = px;
    }
    const ctx = this.ctx, half = kind.picture.width / 2;
    const c = Math.cos(angle) * shrink / 2, s = Math.sin(angle) * shrink / 2;
    ctx.setTransform(c, s, -s, c, x, y);
    ctx.globalAlpha = alpha;
    ctx.drawImage(kind.picture, -half, -half);
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  drawPlanes(proj, out, dpr, R) {
    this.hits.length = 0;
    if (!this.planes.length) return;
    const now = Date.now();
    // as large as the crowd in the ring allows; when even the smallest size has no room,
    // the highest aircraft are shown and the ones they would cover are left out
    const room = (1.4 * R * SKY_RING) / Math.sqrt(this.planes.length);
    const length = Math.max(9 * dpr, Math.min(17 * dpr, room));
    const gap = length * Math.max(0.5, Math.min(1.1, (0.5 * length) / room));
    const shown = [];
    for (const p of this.planes) {
      const secs = this.reduced ? 0 : Math.min(90, (now - p.t0) / 1000);
      const [lat, lon] = p.gs > 40 ? destination(p.lat, p.lon, p.track, (p.gs * 1.852 * secs) / 3600) : [p.lat, p.lon];
      const v = toVec(lat, lon);
      proj(v[0], v[1], v[2]);
      if (out[0] <= 0) continue;
      const x = out[1], y = out[2];
      if (this.clip && Math.hypot(x - this.clip.x, y - this.clip.y) > this.clip.r) continue;
      if (shown.some(q => (q.x - x) ** 2 + (q.y - y) ** 2 < gap * gap)) continue;
      const va = toVec(...destination(lat, lon, p.track, 30));
      proj(va[0], va[1], va[2]);
      shown.push({ x, y, angle: Math.atan2(out[2] - y, out[1] - x), plane: p });
    }
    // seen from above, so one coming in to land is smaller and dimmer, under those at cruise
    for (let i = shown.length - 1; i >= 0; i--) {
      const { x, y, angle, plane } = shown[i], height = smooth(0, 30000, plane.alt);
      this.drawAircraft(plane.look, x, y, angle, length, 0.7 + 0.3 * height, 0.62 + 0.33 * height);
      this.hits.push({ x: x / dpr, y: y / dpr, plane });
    }
  }

  drawRoute(t, proj, out, cx, cy, R, dpr) {
    const r = this.route;
    if (!r) return;
    const ctx = this.ctx;
    const n = r.pts.length - 1;
    const progress = this.reduced ? 1 : easeOut(Math.min(1, (t - r.born) / 1600));
    const screen = new Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const s = 1 + r.h * Math.sin((Math.PI * i) / n);
      const p = r.pts[i];
      proj(p[0] * s, p[1] * s, p[2] * s);
      const hidden = out[0] < 0 && Math.hypot(out[1] - cx, out[2] - cy) < R;
      screen[i] = hidden ? null : [out[1], out[2]];
    }
    const upto = Math.floor(progress * n);

    // ground track, a faint shadow of the arc
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i <= upto; i++) {
      const p = r.pts[i];
      proj(p[0], p[1], p[2]);
      if (out[0] <= 0) { pen = false; continue; }
      if (pen) ctx.lineTo(out[1], out[2]); else { ctx.moveTo(out[1], out[2]); pen = true; }
    }
    ctx.strokeStyle = `rgba(${INK},0.12)`;
    ctx.lineWidth = dpr;
    ctx.stroke();

    // the arc
    ctx.beginPath();
    pen = false;
    for (let i = 0; i <= upto; i++) {
      const s = screen[i];
      if (!s) { pen = false; continue; }
      if (pen) ctx.lineTo(s[0], s[1]); else { ctx.moveTo(s[0], s[1]); pen = true; }
    }
    ctx.strokeStyle = `rgba(${AMBER},0.9)`;
    ctx.lineWidth = 1.6 * dpr;
    ctx.lineCap = 'round';
    ctx.stroke();

    // an aircraft draws the arc, then keeps flying it with a trail of light behind;
    // with reduced motion it rests halfway
    let flown = progress, fade = 1 - smooth(0.9, 1, progress);
    if (this.reduced) { flown = 0.5; fade = 1; }
    else if (progress >= 1) {
      const period = 5200 + r.angle * 3600;
      flown = smooth(0, 1, ((t - r.born - 1600) % period) / period);
      fade = smooth(0, 0.08, flown) * (1 - smooth(0.92, 1, flown));
    }
    // a point between two samples, so slow flight stays smooth
    const at = f => {
      const i = Math.max(0, Math.min(n - 1, Math.floor(f))), k = f - i, a = screen[i], b = screen[i + 1];
      return a && b ? [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k] : null;
    };
    const head = flown * n, here = at(head);
    if (here && fade > 0) {
      for (let k = 0; k < 20 && !this.reduced; k++) {
        const a = head - k - 1 < 0 ? null : at(head - k - 1), b = at(head - k);
        if (!a || !b) break;
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.strokeStyle = `rgba(255,236,200,${(0.9 * fade * (1 - k / 20)).toFixed(3)})`;
        ctx.lineWidth = 2.2 * dpr;
        ctx.stroke();
      }
      const back = at(Math.max(0, head - 1)) || here, ahead = at(Math.min(n, head + 1)) || here;
      const disc = Math.min(this.W, this.H) * this.layout.r;
      this.drawAircraft(ON_ROUTE, here[0], here[1], Math.atan2(ahead[1] - back[1], ahead[0] - back[0]),
        Math.max(16 * dpr, Math.min(26 * dpr, disc * 0.07)), 1, fade);
    }

    return progress;
  }

  drawMarker(p, proj, out, dpr, alpha) {
    const ctx = this.ctx;
    const v = toVec(p.lat, p.lon);
    proj(v[0], v[1], v[2]);
    if (out[0] <= 0 || alpha <= 0) return;
    const x = out[1], y = out[2];
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(x, y, 5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = '#141413';
    ctx.fill();
    ctx.lineWidth = 1.5 * dpr;
    ctx.strokeStyle = `rgba(${AMBER},1)`;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 1.8 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${AMBER},1)`;
    ctx.fill();
    if (p.code) {
      ctx.font = `500 ${11 * dpr}px "Geist Mono", ui-monospace, monospace`;
      const w = ctx.measureText(p.code).width + 10 * dpr;
      // tag sits up and to the right, and flips to stay inside the canvas
      let bx = x + 9 * dpr, by = y - 9 * dpr - 18 * dpr;
      if (bx + w > this.canvas.width - 4 * dpr) bx = x - 9 * dpr - w;
      if (by < 4 * dpr) by = y + 9 * dpr;
      ctx.fillStyle = 'rgba(26,25,24,0.92)';
      ctx.beginPath();
      ctx.roundRect(bx, by, w, 18 * dpr, 4 * dpr);
      ctx.fill();
      ctx.strokeStyle = `rgba(${INK},0.14)`;
      ctx.lineWidth = dpr;
      ctx.stroke();
      ctx.fillStyle = `rgba(${INK},1)`;
      ctx.textBaseline = 'middle';
      ctx.fillText(p.code, bx + 5 * dpr, by + 9.5 * dpr);
    }
    ctx.globalAlpha = 1;
  }

  hover(e) {
    if (!this.onHover) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    let best = null, bd = 144;
    for (const h of this.hits) {
      const d = (h.x - x) ** 2 + (h.y - y) ** 2;
      if (d < bd) { bd = d; best = h; }
    }
    this.onHover(best ? { plane: best.plane, x: best.x, y: best.y } : null);
  }
}
