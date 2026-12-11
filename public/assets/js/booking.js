// Where to book: the airline first, then agencies on the verified list.
// Sellers nobody has verified are counted and named, never linked.

import { api } from './api.js';
import { icon } from './icons.js';
import { money, clock, duration, dayLabel, html, plural } from './format.js';
import { EASE, reduced, enter } from './motion.js';

export class Booking {
  constructor(dialog) {
    this.dialog = dialog;
    this.panel = dialog.querySelector('.drawer-panel');
    this.body = dialog.querySelector('.drawer-body');
    this.trip = dialog.querySelector('.drawer-trip');
    this.kicker = dialog.querySelector('.drawer-kicker');
    this.options = [];
    this.ctl = null;

    dialog.addEventListener('click', e => {
      if (e.target === dialog || e.target.closest('[data-close]')) this.close();
      const go = e.target.closest('[data-go]');
      if (go) this.go(go);
      if (e.target.closest('[data-retry]')) this.load();
    });
    dialog.addEventListener('cancel', e => { e.preventDefault(); this.close(); });
  }

  open(ctx) {
    this.ctx = ctx;
    const q = ctx.query;
    const n = q.adults + q.children + q.infantsSeat + q.infantsLap;
    this.kicker.textContent = [
      q.ret ? `${dayLabel(q.depart)} to ${dayLabel(q.ret)}` : dayLabel(q.depart),
      q.ret ? 'Round trip' : 'One way',
      n === 1 ? '1 traveller' : `${n} travellers`
    ].join(' · ');
    this.trip.innerHTML = ctx.itineraries.map((it, i) => {
      const f = it.segments[0], l = it.segments[it.segments.length - 1];
      return `<div class="mini">
        <span class="mini-label">${ctx.itineraries.length > 1 ? (i ? 'Return' : 'Outbound') : 'Flight'}</span>
        <span class="mini-route"><span class="time">${clock(f.from.time)}</span><span class="code">${html(f.from.code)}</span>
          <span class="mini-line" aria-hidden="true"></span>
          <span class="time">${clock(l.to.time)}</span><span class="code">${html(l.to.code)}</span></span>
        <span class="mini-meta">${html(it.airlines.join(' + '))} · ${duration(it.totalMinutes)} · ${it.stops ? plural(it.stops, 'stop') : 'Non-stop'}</span>
      </div>`;
    }).join('');
    this.dialog.showModal();
    if (!reduced()) {
      const wide = window.matchMedia('(min-width: 720px)').matches;
      this.panel.animate([{ transform: wide ? 'translateX(100%)' : 'translateY(100%)' }, { transform: 'none' }], { duration: 420, easing: EASE });
    }
    this.load();
  }

  async load() {
    const { query, bookingToken, itineraries, currency } = this.ctx;
    this.ctl?.abort();
    this.ctl = new AbortController();
    this.body.innerHTML = `<p class="drawer-status">Checking who sells this fare</p>
      ${'<div class="seller seller-ghost" aria-hidden="true"><span class="ghost g-40"></span><span class="ghost g-20"></span></div>'.repeat(3)}`;
    if (!bookingToken) {
      this.body.innerHTML = `<div class="state"><h3>This fare can’t be booked from here</h3><p>The fare source didn’t share sellers for this flight. Try another flight.</p></div>`;
      return;
    }
    const last = itineraries[itineraries.length - 1];
    try {
      const data = await api.booking({ ...query, bookingToken, airlines: [...new Set(itineraries.flatMap(i => i.airlines))], code: last.codes[0] || null }, this.ctl.signal);
      this.render(data, currency);
    } catch (err) {
      if (err.name === 'AbortError') return;
      this.body.innerHTML = `<div class="state"><h3>Sellers could not be loaded</h3><p>${html(err.message)}</p>
        <button type="button" class="btn btn-secondary" data-retry>Try again</button></div>`;
    }
  }

  render(data, currency) {
    const opts = data.options || [];
    this.options = opts;
    const sample = data.source === 'sample';
    const group = (kind, title, note) => {
      const list = opts.map((o, i) => [o, i]).filter(([o]) => o.kind === kind);
      if (!list.length) return '';
      return `<section class="sellers">
        <h3 class="sellers-title">${title}</h3>
        ${note ? `<p class="sellers-note">${note}</p>` : ''}
        <ul class="seller-list">${list.map(([o, i]) => this.row(o, i, currency, kind === 'airline' && i === 0)).join('')}</ul>
      </section>`;
    };
    const hidden = opts.filter(o => o.kind === 'unverified');
    const cheapestHidden = hidden.reduce((m, o) => (o.price != null && (m == null || o.price < m) ? o.price : m), null);

    this.body.innerHTML = `
      ${sample ? `<p class="notice">${icon('info')}<span>Sample fares. Sellers and prices here are examples; the buttons open each seller’s real website so you can check the actual price.</span></p>` : ''}
      ${!opts.length ? `<div class="state"><h3>No sellers returned this fare</h3><p>It may have just sold out. Go back and pick another flight.</p></div>` : ''}
      ${group('airline', 'Book directly with the airline', 'Usually the safest choice: changes, refunds and disruption help come straight from the airline.')}
      ${group('agency', 'Trusted agencies', 'Established agencies on our verified list.')}
      ${hidden.length ? `<section class="sellers sellers-hidden">
        <h3 class="sellers-title">${icon('eyeoff')}${plural(hidden.length, 'seller')} hidden</h3>
        <p class="sellers-note">${html(hidden.map(o => o.seller).join(', '))}${cheapestHidden != null ? ` · from ${money(cheapestHidden, currency)}` : ''}.
          We couldn’t verify ${hidden.length === 1 ? 'this seller' : 'these sellers'}, so we don’t link to ${hidden.length === 1 ? 'it' : 'them'}. Unknown agencies are where most fare scams happen.</p>
      </section>` : ''}
      <p class="drawer-foot">${icon('shield')}<span>You pay on the seller’s own website, never here. We open it without telling them where you came from, and they see your visit like any other website would. Prices can change until you pay.</span></p>`;
    for (const [i, el] of [...this.body.querySelectorAll('.sellers')].entries()) enter(el, i * 60, 8);
  }

  row(o, i, currency, primary) {
    if (o.separate) {
      return `<li class="seller seller-split">
        <div class="seller-main">
          <span class="seller-name">${html(o.seller)}</span>
          <span class="seller-fare">2 separate tickets. If one flight changes, the other airline won’t rebook you</span>
          ${o.legs.map((l, k) => `<div class="leg-row"><span>${k ? 'Return' : 'Outbound'} · ${html(l.seller)}</span>
            <span class="price">${money(l.price, currency)}</span>
            ${l.kind === 'unverified' ? '<span class="tag">Not verified</span>' : `<button type="button" class="btn btn-secondary btn-sm" data-go="${i}:${k}">Open${icon('external')}</button>`}</div>`).join('')}
        </div>
        <div class="seller-end"><span class="price">${money(o.price, currency)}</span></div>
      </li>`;
    }
    const incl = [...o.baggage, ...o.extensions].slice(0, 4);
    const canGo = Boolean(o.request || o.site);
    return `<li class="seller">
      <div class="seller-main">
        <span class="seller-name">${html(o.seller)}${o.kind === 'airline' ? `<span class="tag tag-quiet">${icon('check')}Airline</span>` : ''}</span>
        ${o.fareName ? `<span class="seller-fare">${html(o.fareName)}</span>` : ''}
        ${incl.length ? `<ul class="seller-incl">${incl.map(x => `<li>${html(x)}</li>`).join('')}</ul>` : ''}
        ${o.phone ? `<span class="seller-fare">Book by phone: ${html(o.phone)}</span>` : ''}
        <span class="seller-err" hidden></span>
      </div>
      <div class="seller-end">
        <span class="price">${money(o.price, currency)}</span>
        ${canGo ? `<button type="button" class="btn ${primary ? 'btn-primary' : 'btn-secondary'} btn-sm" data-go="${i}">Go to ${html(shortName(o.seller))}${icon('external')}</button>` : ''}
      </div>
    </li>`;
  }

  async go(btn) {
    const [i, k] = btn.dataset.go.split(':').map(Number);
    const opt = Number.isInteger(k) ? this.options[i].legs[k] : this.options[i];
    if (!opt || opt.kind === 'unverified') return;
    // open the tab inside the click, so pop-up blockers allow it, then send it on
    const w = window.open('about:blank', '_blank');
    if (w) {
      try {
        w.opener = null;
        w.document.title = `Opening ${opt.seller}`;
        w.document.body.textContent = `Opening ${opt.seller}…`;
      } catch { /* cross-origin already */ }
    }
    const row = btn.closest('.seller');
    const err = row?.querySelector('.seller-err');
    btn.disabled = true;
    btn.classList.add('is-busy');
    try {
      const r = await api.book({ request: opt.request, site: opt.site });
      if (w && !w.closed) w.location.replace(r.url);
      else this.fallbackLink(btn, r.url, opt.seller);
    } catch (e) {
      w?.close();
      if (err) { err.hidden = false; err.textContent = e.message; }
    } finally {
      btn.disabled = false;
      btn.classList.remove('is-busy');
    }
  }

  fallbackLink(btn, url, seller) {
    const a = document.createElement('a');
    a.className = btn.className;
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.innerHTML = `Open ${html(shortName(seller))}${icon('external')}`;
    btn.replaceWith(a);
    a.focus();
  }

  close() {
    if (!this.dialog.open) return;
    this.ctl?.abort();
    if (reduced()) { this.dialog.close(); return; }
    const wide = window.matchMedia('(min-width: 720px)').matches;
    this.panel.animate([{ transform: 'none' }, { transform: wide ? 'translateX(100%)' : 'translateY(100%)' }], { duration: 260, easing: 'cubic-bezier(0.4, 0, 1, 1)' })
      .finished.then(() => this.dialog.close(), () => this.dialog.close());
  }
}

function shortName(s) {
  return String(s).replace(/\b(Airlines?|Airways|International)\b/gi, '').replace(/\s+/g, ' ').trim() || s;
}
