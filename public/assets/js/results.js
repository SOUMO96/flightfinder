// Results: ranking, filters and boarding-pass cards. Filtering and sorting
// move cards to their new places (FLIP) instead of redrawing the list.

import { icon } from './icons.js';
import { money, duration, clock, minuteOfDay, dayDiff, kg, html, plural, dayLabel } from './format.js';
import { flip, enter, EASE, reduced } from './motion.js';
import { airport, placeName } from './data.js';
import { PriceInsight } from './chart.js';

const PAGE = 25;
const byPrice = (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity);
const SORTS = {
  best: (a, b) => a._score - b._score,
  cheapest: (a, b) => byPrice(a, b) || a.totalMinutes - b.totalMinutes,
  fastest: (a, b) => a.totalMinutes - b.totalMinutes || byPrice(a, b),
  earliest: (a, b) => a._depAbs - b._depAbs || byPrice(a, b)
};

const cityOf = code => placeName(code);
function airportName(code, apiName) {
  if (apiName && apiName !== code) return apiName;
  return airport(code)?.name || code;
}
const stamp = s => Date.parse(String(s).replace(' ', 'T') + ':00Z');

function prepare(items) {
  const priced = items.map(i => i.price).filter(Number.isFinite);
  const minP = priced.length ? Math.min(...priced) : 1;
  const minD = Math.min(...items.map(i => i.totalMinutes || Infinity)) || 1;
  for (const it of items) {
    const first = it.segments[0], last = it.segments[it.segments.length - 1];
    it._dep = minuteOfDay(first.from.time);
    it._depAbs = stamp(first.from.time);
    it._days = dayDiff(first.from.time, last.to.time);
    it._delayed = it.segments.some(s => s.oftenDelayed);
    it._airlines = it.airlines.length ? it.airlines : [first.airline || 'Airline'];
    // "Best" balances price, journey time and stops, the same idea the big search engines use
    it._score = Number.isFinite(it.price)
      ? it.price / minP + 0.7 * (it.totalMinutes / minD) + 0.12 * it.stops + (it._delayed ? 0.08 : 0)
      : Infinity;
  }
}

function emissions(e) {
  if (!e) return '';
  let note = 'typical for this route';
  let cls = '';
  if (Number.isFinite(e.diff) && e.diff <= -5) { note = `${Math.abs(e.diff)}% less than typical`; cls = ' good'; }
  else if (Number.isFinite(e.diff) && e.diff >= 5) { note = `${e.diff}% more than typical`; }
  return `<span class="meta${cls}">${icon('leaf')}${kg(e.grams)} CO<sub>2</sub>e · ${note}</span>`;
}

export class Results {
  constructor(root, { onSelect, onBack, onShiftDate }) {
    this.root = root;
    this.onSelect = onSelect;
    this.onBack = onBack;
    this.onShiftDate = onShiftDate;
    this.listEl = root.querySelector('#list');
    this.metaEl = root.querySelector('#list-meta');
    this.titleEl = root.querySelector('#list-title');
    this.stateEl = root.querySelector('#list-state');
    this.moreBtn = root.querySelector('#more');
    this.pinnedEl = root.querySelector('#pinned');
    this.stepsEl = root.querySelector('#steps');
    this.sortsEl = root.querySelector('#sorts');
    this.filtersEl = root.querySelector('#filters');
    this.filtersHome = this.filtersEl.parentElement;
    this.sheet = document.querySelector('#sheet');
    this.insight = new PriceInsight(root.querySelector('#insight'));
    this.sort = 'best';
    this.items = [];
    this.cards = new Map();
    this.timers = [];
    this.bind();
  }

  bind() {
    this.sortsEl.addEventListener('click', e => {
      const b = e.target.closest('[data-sort]');
      if (!b || b.dataset.sort === this.sort) return;
      this.sort = b.dataset.sort;
      this.limit = PAGE;
      this.update();
    });
    this.listEl.addEventListener('click', e => {
      const card = e.target.closest('.pass');
      if (!card) return;
      const it = this.items.find(i => i.id === card.dataset.id);
      if (!it) return;
      if (e.target.closest('[data-select]')) this.onSelect(it, card);
      else if (e.target.closest('.pass-more')) this.toggleDetails(card, it);
    });
    // a logo that fails to load falls back to the airline code tag
    this.root.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
    this.moreBtn.addEventListener('click', () => { this.limit += PAGE; this.update(); });
    this.pinnedEl.addEventListener('click', e => { if (e.target.closest('[data-back]')) this.onBack(); });
    this.stateEl.addEventListener('click', e => {
      const shift = e.target.closest('[data-shift]');
      if (shift) this.onShiftDate(Number(shift.dataset.shift));
      if (e.target.closest('[data-reset]')) this.resetFilters();
      if (e.target.closest('[data-retry]')) this.retry?.();
    });

    const f = this.filtersEl;
    f.addEventListener('change', e => this.filterInput(e.target, true));
    f.addEventListener('input', e => { if (e.target.type === 'range') this.filterInput(e.target, false); });
    f.addEventListener('click', e => { if (e.target.closest('[data-reset]')) this.resetFilters(); });

    document.querySelector('#open-filters').addEventListener('click', () => this.openSheet());
    this.sheet.addEventListener('close', () => this.filtersHome.append(this.filtersEl));
    this.sheet.addEventListener('click', e => {
      if (e.target === this.sheet || e.target.closest('[data-sheet-close]')) this.sheet.close();
    });
    window.addEventListener('resize', () => { if (this.sheet.open && window.matchMedia('(min-width: 1000px)').matches) this.sheet.close(); });
  }

  // ---------- states ----------

  loading(ctx) {
    this.ctx = ctx;
    this.items = [];
    this.cards.clear();
    this.clearTimers();
    this.root.classList.add('is-loading');
    this.paintFrame();
    this.stateEl.hidden = true;
    this.moreBtn.hidden = true;
    this.filtersEl.classList.add('is-idle');
    if (ctx.stage !== 'return') this.insight.render(null, ctx);
    const ghost = `<li class="pass pass-ghost" aria-hidden="true"><div class="pass-main">
      <span class="ghost g-40"></span><span class="ghost g-80"></span><span class="ghost g-30"></span></div>
      <div class="pass-stub"><span class="ghost g-60"></span><span class="ghost g-80 g-tall"></span></div></li>`;
    this.listEl.replaceChildren();
    this.listEl.innerHTML = ghost.repeat(4);
    this.metaEl.textContent = ctx.stage === 'return' ? 'Checking return flights' : 'Checking fares';
    this.timers.push(setTimeout(() => { this.metaEl.textContent = 'Still checking. Live searches compare every airline and seller, which can take a few seconds'; }, 5000));
    this.timers.push(setTimeout(() => { this.metaEl.textContent = 'Almost there. Busy routes have hundreds of fares to compare'; }, 14000));
  }

  error(err, retry) {
    this.clearTimers();
    this.retry = retry;
    this.root.classList.remove('is-loading');
    this.listEl.replaceChildren();
    this.moreBtn.hidden = true;
    const msg = {
      rate_limited: ['Too many live searches this hour', 'The fare source allows a limited number of searches per hour. Try again in a few minutes.'],
      config: ['Live fares are not set up correctly', 'The fare key was rejected. Check SERPAPI_KEY in the .env file and restart the server.'],
      offline: ['No connection to FlightFinder', 'Check your internet connection and try again.'],
      timeout: ['The fare source took too long', 'This sometimes happens on busy routes. Trying again usually works.'],
      upstream: ['The fare source had a problem', 'Nothing is wrong with your search. Try again in a moment.']
    }[err.code] || ['This search did not work', err.message || 'Something went wrong. Try again.'];
    this.metaEl.textContent = '';
    this.showState(`
      <h3>${html(msg[0])}</h3>
      <p>${html(msg[1])}</p>
      ${err.code === 'bad_request' || err.code === 'config' ? '' : '<button type="button" class="btn btn-secondary" data-retry>Try again</button>'}`);
  }

  show(data, ctx) {
    this.ctx = ctx;
    this.clearTimers();
    this.root.classList.remove('is-loading');
    this.filtersEl.classList.remove('is-idle');
    this.items = data.itineraries || [];
    this.cards.clear();
    this.limit = PAGE;
    prepare(this.items);
    const durs = this.items.map(i => i.totalMinutes);
    this.bounds = { minDur: Math.min(...durs), maxDur: Math.max(...durs) };
    this.f = { stops: 'any', excluded: new Set(), dep: [0, 1440], maxDur: Infinity, hideDelayed: false };
    this.paintFrame();
    if (ctx.stage !== 'return') this.insight.render(data.insights, ctx);
    this.buildFilters();
    this.listEl.replaceChildren();
    this.update({ entrance: true });
  }

  // ---------- frame around the list ----------

  paintFrame() {
    const { stage, query } = this.ctx;
    const out = stage === 'return';
    const a = out ? query.to : query.from, b = out ? query.from : query.to;
    const when = out ? query.ret : query.depart;
    this.titleEl.innerHTML = `${out ? 'Return flights' : query.ret ? 'Outbound flights' : 'Flights'} from ${html(cityOf(a.split(',')[0]))} to ${html(cityOf(b.split(',')[0]))}<span class="list-date">${dayLabel(when)}</span>`;

    this.stepsEl.hidden = !query.ret;
    if (query.ret) {
      for (const li of this.stepsEl.children) {
        const s = li.dataset.step;
        li.toggleAttribute('aria-current', s === (out ? 'return' : 'outbound'));
        li.classList.toggle('is-done', out && s === 'outbound');
      }
    }

    const ob = this.ctx.outbound;
    this.pinnedEl.hidden = !ob;
    if (ob) {
      const f = ob.segments[0], l = ob.segments[ob.segments.length - 1];
      this.pinnedEl.innerHTML = `
        <div class="pinned-head"><span class="pinned-label">${icon('check')}Your outbound flight · ${dayLabel(query.depart)}</span>
          <button type="button" class="link" data-back>Change</button></div>
        <div class="pinned-body">
          <span class="pinned-air">${html(ob._airlines?.join(' + ') || ob.airlines.join(' + '))}</span>
          <span class="pinned-times"><span class="time">${clock(f.from.time)}</span> <span class="code">${html(f.from.code)}</span>
            <span class="pinned-line" aria-hidden="true"></span>
            <span class="time">${clock(l.to.time)}</span> <span class="code">${html(l.to.code)}</span></span>
          <span class="pinned-dur">${duration(ob.totalMinutes)} · ${ob.stops ? plural(ob.stops, 'stop') : 'Non-stop'}</span>
        </div>`;
    }
  }

  // ---------- filters ----------

  buildFilters() {
    const items = this.items;
    const cur = this.ctx.currency;
    if (!items.length) { this.filtersEl.innerHTML = ''; this.filtersEl.classList.add('is-idle'); return; }
    const minBy = pred => {
      const p = items.filter(pred).map(i => i.price).filter(Number.isFinite);
      return p.length ? Math.min(...p) : null;
    };
    const stopOpts = [
      ['any', 'Any number of stops', () => true],
      ['0', 'Non-stop only', i => i.stops === 0],
      ['1', 'Up to 1 stop', i => i.stops <= 1]
    ];
    const airlines = [...new Set(items.flatMap(i => i._airlines))].sort((a, b) => a.localeCompare(b));
    const counts = new Array(24).fill(0);
    for (const i of items) counts[Math.min(23, Math.floor(i._dep / 60))]++;
    const peak = Math.max(...counts, 1);
    const bars = counts.map((c, h) => {
      const bh = c ? Math.max(3, (c / peak) * 36) : 1;
      return `<rect data-h="${h}" x="${h * 10 + 1}" y="${(40 - bh).toFixed(1)}" width="8" height="${bh.toFixed(1)}" rx="1.5"/>`;
    }).join('');
    const { minDur, maxDur } = this.bounds;
    const delayed = items.some(i => i._delayed);

    this.filtersEl.innerHTML = `
      <div class="filters-head">
        <h2 class="filters-title">Filters</h2>
        <button type="button" class="link" data-reset hidden>Reset</button>
      </div>
      <fieldset class="fgroup">
        <legend>Stops</legend>
        ${stopOpts.map(([v, label, pred]) => {
          const p = minBy(pred);
          return `<label class="choice"><input type="radio" name="stops" value="${v}" ${v === 'any' ? 'checked' : ''} ${p == null ? 'disabled' : ''}>
            <span class="choice-label">${label}</span><span class="fprice">${p == null ? 'None' : money(p, cur)}</span></label>`;
        }).join('')}
      </fieldset>
      <fieldset class="fgroup">
        <legend>Departure time</legend>
        <svg class="histo" viewBox="0 0 240 40" preserveAspectRatio="none" aria-hidden="true">${bars}</svg>
        <div class="range2">
          <div class="range2-track"><div class="range2-fill"></div></div>
          <input type="range" data-range="dep0" min="0" max="1440" step="30" value="0" aria-label="Departing after">
          <input type="range" data-range="dep1" min="0" max="1440" step="30" value="1440" aria-label="Departing before">
        </div>
        <p class="range-out" data-out="dep">Any time of day</p>
      </fieldset>
      ${maxDur - minDur >= 30 ? `<fieldset class="fgroup">
        <legend>Journey time</legend>
        <input type="range" class="range1" data-range="dur" min="${minDur}" max="${maxDur}" step="5" value="${maxDur}" aria-label="Longest journey time">
        <p class="range-out" data-out="dur">Up to ${duration(maxDur)}</p>
      </fieldset>` : ''}
      <fieldset class="fgroup">
        <legend>Airlines</legend>
        ${airlines.map(a => `<label class="choice"><input type="checkbox" data-airline value="${html(a)}" checked>
          <span class="choice-label">${html(a)}</span><span class="fprice">${money(minBy(i => i._airlines.includes(a)), cur)}</span></label>`).join('')}
      </fieldset>
      ${delayed ? `<fieldset class="fgroup">
        <legend>Reliability</legend>
        <label class="choice"><input type="checkbox" data-f="delayed"><span class="choice-label">Hide flights that are often delayed by 30+ min</span></label>
      </fieldset>` : ''}`;
    this.paintRanges();
  }

  filterInput(t, animate) {
    const f = this.f;
    if (!f) return;
    if (t.name === 'stops') f.stops = t.value;
    else if (t.dataset.airline !== undefined) { if (t.checked) f.excluded.delete(t.value); else f.excluded.add(t.value); }
    else if (t.dataset.f === 'delayed') f.hideDelayed = t.checked;
    else if (t.dataset.range === 'dep0' || t.dataset.range === 'dep1') {
      const [a, b] = this.filtersEl.querySelectorAll('.range2 input');
      let lo = Number(a.value), hi = Number(b.value);
      if (hi - lo < 60) { if (t === a) lo = hi - 60; else hi = lo + 60; a.value = lo; b.value = hi; }
      f.dep = [Number(a.value), Number(b.value)];
    } else if (t.dataset.range === 'dur') f.maxDur = Number(t.value) >= this.bounds.maxDur ? Infinity : Number(t.value);
    else return;
    this.limit = PAGE;
    this.paintRanges();
    if (animate) this.update();
    else {
      cancelAnimationFrame(this.raf);
      this.raf = requestAnimationFrame(() => this.update({ animate: false }));
    }
  }

  paintRanges() {
    const f = this.f;
    const fill = this.filtersEl.querySelector('.range2-fill');
    if (fill) {
      fill.style.left = `${(f.dep[0] / 1440) * 100}%`;
      fill.style.right = `${100 - (f.dep[1] / 1440) * 100}%`;
      const fmt = m => (m >= 1440 ? '24:00' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
      this.filtersEl.querySelector('[data-out="dep"]').textContent =
        f.dep[0] === 0 && f.dep[1] === 1440 ? 'Any time of day' : `Leaves between ${fmt(f.dep[0])} and ${fmt(f.dep[1])}`;
      for (const r of this.filtersEl.querySelectorAll('.histo rect')) {
        const h = Number(r.dataset.h) * 60;
        r.classList.toggle('is-out', h + 59 < f.dep[0] || h > f.dep[1]);
      }
    }
    const dur = this.filtersEl.querySelector('[data-out="dur"]');
    if (dur) dur.textContent = `Up to ${duration(Number.isFinite(f.maxDur) ? f.maxDur : this.bounds.maxDur)}`;
    const active = f.stops !== 'any' || f.excluded.size || f.dep[0] > 0 || f.dep[1] < 1440 || Number.isFinite(f.maxDur) || f.hideDelayed;
    const reset = this.filtersEl.querySelector('[data-reset]');
    if (reset) reset.hidden = !active;
    document.querySelector('#open-filters').classList.toggle('is-active', Boolean(active));
  }

  resetFilters() {
    this.f = { stops: 'any', excluded: new Set(), dep: [0, 1440], maxDur: Infinity, hideDelayed: false };
    this.buildFilters();
    this.limit = PAGE;
    this.update();
  }

  pass(it) {
    const f = this.f;
    if (f.stops === '0' && it.stops > 0) return false;
    if (f.stops === '1' && it.stops > 1) return false;
    if (f.excluded.size && it._airlines.some(a => f.excluded.has(a))) return false;
    if (it._dep < f.dep[0] || it._dep > f.dep[1]) return false;
    if (it.totalMinutes > f.maxDur) return false;
    if (f.hideDelayed && it._delayed) return false;
    return true;
  }

  openSheet() {
    this.sheet.querySelector('.sheet-body').append(this.filtersEl);
    this.sheet.showModal();
    if (!reduced()) this.sheet.querySelector('.sheet-panel').animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 380, easing: EASE });
  }

  // ---------- list ----------

  update({ animate = true, entrance = false } = {}) {
    if (!this.f) return;
    const visible = this.items.filter(it => this.pass(it)).sort(SORTS[this.sort]);
    const shown = visible.slice(0, this.limit);
    const els = shown.map(it => this.cardFor(it));
    this.paintTags(visible);
    const mutate = () => this.listEl.replaceChildren(...els);
    if (animate && !entrance) flip(this.listEl, mutate); else mutate();
    if (entrance) els.slice(0, 8).forEach((el, i) => enter(el, 40 + i * 50, 12));

    const rest = visible.length - shown.length;
    this.moreBtn.hidden = rest <= 0;
    this.moreBtn.textContent = `Show ${Math.min(PAGE, rest)} more ${rest === 1 ? 'flight' : 'flights'}`;
    this.paintSorts(visible);
    this.paintMeta(visible.length);

    if (!this.items.length) {
      this.showState(`<h3>No flights found for this day</h3>
        <p>Airlines may not fly this route on ${dayLabel(this.ctx.stage === 'return' ? this.ctx.query.ret : this.ctx.query.depart)}. Try a day either side, or search all airports in the city.</p>
        ${this.ctx.stage === 'return' ? '' : `<div class="state-actions"><button type="button" class="btn btn-secondary" data-shift="-1">${icon('left')}One day earlier</button>
        <button type="button" class="btn btn-secondary" data-shift="1">One day later${icon('right')}</button></div>`}`);
    } else if (!visible.length) {
      this.showState(`<h3>No flights match your filters</h3><p>${plural(this.items.length, 'flight')} found in total.</p>
        <button type="button" class="btn btn-secondary" data-reset>Reset filters</button>`);
    } else this.stateEl.hidden = true;
  }

  showState(inner) {
    this.stateEl.innerHTML = inner;
    this.stateEl.hidden = false;
    enter(this.stateEl);
  }

  paintMeta(n) {
    const total = this.items.length;
    const { source, fetchedAt } = this.ctx;
    const showing = n === total ? plural(total, 'flight') : `${n} of ${plural(total, 'flight')}`;
    let when = '';
    if (fetchedAt) {
      const mins = Math.round((Date.now() - Date.parse(fetchedAt)) / 60000);
      when = mins < 1 ? 'checked just now' : `checked ${plural(mins, 'minute')} ago`;
    }
    this.metaEl.textContent = source === 'sample'
      ? `${showing} · Sample fares, not real prices`
      : `${showing} · Live fares ${when}`;
  }

  paintSorts(visible) {
    const cur = this.ctx.currency;
    const top = k => [...visible].sort(SORTS[k])[0];
    for (const b of this.sortsEl.querySelectorAll('[data-sort]')) {
      const k = b.dataset.sort;
      const on = k === this.sort;
      b.setAttribute('aria-pressed', on);
      const it = visible.length ? top(k) : null;
      const v = b.querySelector('.sort-val');
      v.textContent = !it ? '' : k === 'earliest' ? `${clock(it.segments[0].from.time)} · ${money(it.price, cur)}` : `${money(it.price, cur)} · ${duration(it.totalMinutes)}`;
    }
    const active = this.sortsEl.querySelector('[aria-pressed="true"]');
    const ink = this.sortsEl.querySelector('.sort-ink');
    if (active && ink) {
      const w = active.querySelector('.sort-name').offsetWidth;
      ink.style.transform = `translateX(${active.offsetLeft}px) scaleX(${(w / 100).toFixed(3)})`;
    }
  }

  paintTags(visible) {
    const first = k => (visible.length ? [...visible].sort(SORTS[k])[0]?.id : null);
    const tags = { [first('best')]: ['Best'] };
    const c = first('cheapest'), f = first('fastest');
    (tags[c] ||= []).push('Cheapest');
    (tags[f] ||= []).push('Fastest');
    for (const [id, el] of this.cards) {
      const t = tags[id] || [];
      const box = el.querySelector('.pass-tags');
      const next = t.map(x => `<span class="tag">${x}</span>`).join('');
      if (box.innerHTML !== next) box.innerHTML = next;
    }
  }

  priceNote() {
    const q = this.ctx.query;
    const n = q.adults + q.children + q.infantsSeat + q.infantsLap;
    const who = n > 1 ? `total for ${n} travellers` : '';
    if (this.ctx.stage === 'outbound') return who ? `round trip, ${who}` : 'round trip';
    if (this.ctx.stage === 'return') return who ? `round trip, ${who}` : 'round trip total';
    return who;
  }

  cardFor(it) {
    if (this.cards.has(it.id)) return this.cards.get(it.id);
    const cur = this.ctx.currency;
    const first = it.segments[0], last = it.segments[it.segments.length - 1];
    const code = it.codes[0] || '';
    const numbers = [...new Set(it.segments.map(s => s.flightNumber).filter(Boolean))].join(', ');
    const via = it.layovers.map(l => l.code).filter(Boolean).join(', ');
    const stops = it.stops === 0 ? 'Non-stop' : `${plural(it.stops, 'stop')}${via ? ' · ' + via : ''}`;
    const days = it._days > 0 ? `<sup class="days">+${it._days}</sup>` : '';
    const label = this.ctx.stage === 'outbound' ? 'Select' : 'View deals';
    const li = document.createElement('li');
    li.className = 'pass';
    li.dataset.id = it.id;
    li.innerHTML = `
      <div class="pass-main">
        <h3 class="sr-only">${html(it._airlines.join(' and '))}, leaves ${clock(first.from.time)} from ${html(first.from.code)},
          arrives ${clock(last.to.time)} at ${html(last.to.code)}${it._days ? `, ${plural(it._days, 'day')} later` : ''}, ${duration(it.totalMinutes)}, ${stops}, ${money(it.price, cur)}</h3>
        <div class="pass-air" aria-hidden="true">
          <span class="logo-box"><span class="logo-code">${html(code)}</span>${it.logo ? `<img src="${html(it.logo)}" alt="" width="28" height="28" loading="lazy" decoding="async">` : ''}</span>
          <span class="pass-airline">${html(it._airlines.join(' + '))}</span>
          <span class="pass-fn">${html(numbers)}</span>
          <span class="pass-tags"></span>
        </div>
        <div class="pass-route" aria-hidden="true">
          <div class="pt"><span class="time">${clock(first.from.time)}</span><span class="code">${html(first.from.code)}</span></div>
          <div class="leg">
            <span class="leg-dur">${duration(it.totalMinutes)}</span>
            <span class="leg-track" data-stops="${Math.min(it.stops, 3)}"></span>
            <span class="leg-stops${it.stops ? '' : ' is-direct'}">${html(stops)}</span>
          </div>
          <div class="pt pt-end"><span class="time">${clock(last.to.time)}${days}</span><span class="code">${html(last.to.code)}</span></div>
        </div>
        <div class="pass-meta">
          ${emissions(it.emissions)}
          ${it._delayed ? `<span class="meta warn">${icon('clock')}Often delayed 30+ min</span>` : ''}
          ${it.extensions.length ? `<span class="meta">${icon('luggage')}${html(it.extensions[0])}</span>` : ''}
          <button type="button" class="link pass-more" aria-expanded="false" aria-controls="d-${it.id}">Details${icon('down')}</button>
        </div>
        <div class="pass-details" id="d-${it.id}" hidden></div>
      </div>
      <div class="pass-stub">
        <span class="price">${money(it.price, cur)}</span>
        <span class="price-note">${this.priceNote()}</span>
        <button type="button" class="btn btn-secondary pass-select" data-select>${label}${icon('arrow')}</button>
      </div>`;
    this.cards.set(it.id, li);
    return li;
  }

  toggleDetails(card, it) {
    const box = card.querySelector('.pass-details');
    const btn = card.querySelector('.pass-more');
    if (!box.childElementCount) box.innerHTML = this.details(it);
    const open = box.hidden;
    flip(this.listEl, () => {
      box.hidden = !open;
      btn.setAttribute('aria-expanded', open);
      card.classList.toggle('is-open', open);
    });
    if (open) enter(box, 60, 6);
  }

  details(it) {
    const parts = [];
    it.segments.forEach((s, i) => {
      const info = [s.airline, s.flightNumber, s.aircraft, s.cabin, s.legroom && `${s.legroom} legroom`].filter(Boolean).map(html).join(' · ');
      parts.push(`<li class="fseg">
        <div class="seg-rail" aria-hidden="true"></div>
        <div class="seg-body">
          <p class="seg-place"><span class="time">${clock(s.from.time)}</span><span class="code">${html(s.from.code)}</span>${html(airportName(s.from.code, s.from.name))}</p>
          <p class="seg-info">${icon('plane')}<span>${info}<br>${duration(s.minutes)} in the air${s.overnight ? ' · overnight' : ''}</span></p>
          ${s.operatedBy ? `<p class="seg-info seg-sub">${html(s.operatedBy)}</p>` : ''}
          ${s.oftenDelayed ? `<p class="seg-info warn">${icon('clock')}<span>Often delayed by more than 30 minutes</span></p>` : ''}
          <p class="seg-place"><span class="time">${clock(s.to.time)}</span><span class="code">${html(s.to.code)}</span>${html(airportName(s.to.code, s.to.name))}</p>
        </div></li>`);
      const lay = it.layovers[i];
      const next = it.segments[i + 1];
      if (next) {
        const change = next.from.code !== s.to.code;
        parts.push(`<li class="lay">${icon('clock')}<span>${duration(lay?.minutes ?? 0)} layover in ${html(cityOf(s.to.code))}${lay?.overnight ? ' · overnight' : ''}${
          change ? ` · <strong>change airports</strong> from ${html(s.to.code)} to ${html(next.from.code)}` : ''}</span></li>`);
      }
    });
    const amenities = [...new Set(it.segments.flatMap(s => s.extensions))].slice(0, 6);
    return `<ol class="segs">${parts.join('')}</ol>
      ${amenities.length ? `<p class="amen">${amenities.map(html).join(' · ')}</p>` : ''}
      ${it.emissions ? `<p class="amen">${kg(it.emissions.grams)} CO<sub>2</sub>e per traveller${it.emissions.typical ? ` · typical for this route ${kg(it.emissions.typical)}` : ''}</p>` : ''}`;
  }

  clearTimers() { this.timers.forEach(clearTimeout); this.timers = []; }
}
