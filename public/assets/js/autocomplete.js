// Airport combobox: type a city, airport, code or old name ("Bombay").

import { airportsLoaded, searchAirports } from './data.js';
import { icon } from './icons.js';
import { html } from './format.js';
import { placePop } from './motion.js';

function mark(text, query) {
  const q = query.trim();
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return html(text);
  return `${html(text.slice(0, i))}<mark>${html(text.slice(i, i + q.length))}</mark>${html(text.slice(i + q.length))}`;
}

export function valueFromAirport(a) {
  return { codes: a.iata, code: a.iata, label: a.city, sub: a.name, lat: a.lat, lon: a.lon, country: a.country };
}

export class AirportField {
  constructor(root, { onChange }) {
    this.root = root;
    this.input = root.querySelector('input');
    this.list = root.querySelector('[role="listbox"]');
    this.sub = root.querySelector('[data-sub]');
    this.codeEl = root.querySelector('[data-code]');
    this.onChange = onChange;
    this.value = null;
    this.rows = [];
    this.active = -1;
    this.query = '';

    this.input.addEventListener('focus', () => { this.input.select(); this.update(this.value ? '' : this.input.value); });
    this.input.addEventListener('input', () => {
      if (this.value) { this.value = null; this.paint(); this.onChange?.(null); }
      this.update(this.input.value);
    });
    this.input.addEventListener('keydown', e => this.key(e));
    this.input.addEventListener('blur', () => {
      if (!this.value && this.input.value.trim() && this.rows.length && this.query) this.pick(0, false);
      setTimeout(() => this.close(), 0);
    });
    this.list.addEventListener('mousedown', e => {
      const opt = e.target.closest('[role="option"]');
      if (!opt) return;
      e.preventDefault();
      this.pick(Number(opt.dataset.i));
    });
  }

  update(query) {
    this.query = query;
    this.rows = searchAirports(query);
    this.active = this.rows.length ? 0 : -1;
    if (!this.rows.length) {
      this.list.innerHTML = `<div class="opt-empty">${airportsLoaded() ? `No airport matches “${html(query)}”` : 'Loading airports…'}</div>`;
    } else {
      const head = query.trim() ? '' : '<div class="opt-head">Popular</div>';
      this.list.innerHTML = head + this.rows.map((r, i) => {
        if (r.type === 'city') {
          const names = r.airports.map(a => a.iata).join(' · ');
          return `<div role="option" class="opt opt-city" id="${this.list.id}-${i}" data-i="${i}" aria-selected="false">
            <span class="opt-icon">${icon('city')}</span>
            <span class="opt-main"><span class="opt-title">${mark(r.city, query)} <span class="opt-dim">all airports</span></span>
            <span class="opt-meta">${html(names)} · ${html(r.country)}</span></span>
            <span class="code">${r.airports.length}</span></div>`;
        }
        const a = r.airport;
        return `<div role="option" class="opt" id="${this.list.id}-${i}" data-i="${i}" aria-selected="false">
          <span class="opt-icon">${icon('plane')}</span>
          <span class="opt-main"><span class="opt-title">${mark(a.city, query)}</span>
          <span class="opt-meta">${mark(a.name, query)} · ${html(a.countryName)}</span></span>
          <span class="code">${a.iata}</span></div>`;
      }).join('');
    }
    this.open();
    this.highlight();
  }

  // the airport list has arrived: answer whatever was typed before it did
  refresh() {
    if (this.value) return;
    if (!this.list.hidden) this.update(this.query);
    else if (this.input.value.trim()) { this.update(this.input.value); this.pick(0, false); this.close(); }
  }

  key(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.list.hidden) { this.update(this.input.value); return; }
      const n = this.rows.length;
      if (!n) return;
      this.active = (this.active + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
      this.highlight();
    } else if (e.key === 'Enter') {
      if (!this.list.hidden && this.active >= 0) { e.preventDefault(); this.pick(this.active); }
    } else if (e.key === 'Escape') {
      this.close();
    }
  }

  highlight() {
    [...this.list.querySelectorAll('[role="option"]')].forEach(el => {
      const on = Number(el.dataset.i) === this.active;
      el.setAttribute('aria-selected', on);
      if (on) {
        // scroll the list only, never the page
        const l = this.list, top = el.offsetTop, bottom = top + el.offsetHeight;
        if (top < l.scrollTop) l.scrollTop = top - 6;
        else if (bottom > l.scrollTop + l.clientHeight) l.scrollTop = bottom - l.clientHeight + 6;
      }
    });
    this.input.setAttribute('aria-activedescendant', this.active >= 0 ? `${this.list.id}-${this.active}` : '');
  }

  pick(i, advance = true) {
    const r = this.rows[i];
    if (!r) return;
    if (r.type === 'city') {
      const a = r.airports[0];
      this.set({ codes: r.codes, code: a.iata, label: r.city, sub: `All airports · ${r.airports.map(x => x.iata).join(', ')}`, lat: a.lat, lon: a.lon, country: a.country });
    } else this.set(valueFromAirport(r.airport));
    this.close();
    this.onChange?.(this.value, advance);
  }

  set(value) {
    this.value = value;
    this.input.value = value ? value.label : '';
    this.paint();
  }

  paint() {
    const v = this.value;
    this.sub.textContent = v ? v.sub : '';
    this.codeEl.textContent = v ? (v.codes.includes(',') ? 'ALL' : v.code) : '';
    this.root.classList.toggle('has-value', Boolean(v));
  }

  open() {
    if (this.list.hidden) {
      this.list.hidden = false;
      placePop(this.list, this.root, 240);
    }
    this.input.setAttribute('aria-expanded', 'true');
    this.root.classList.add('is-open');
  }
  close() { this.list.hidden = true; this.input.setAttribute('aria-expanded', 'false'); this.root.classList.remove('is-open'); }
}
