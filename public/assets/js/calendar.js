// Date picker for one-way and return trips, keyboard accessible, no library.

import { icon } from './icons.js';
import { dayLabel, longDay, todayISO, addDays } from './format.js';
import { EASE, reduced, placePop, popIn } from './motion.js';

const monthFmt = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dowFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'narrow', timeZone: 'UTC' });

function firstDayOfWeek() {
  try {
    const info = new Intl.Locale(navigator.language).weekInfo || new Intl.Locale(navigator.language).getWeekInfo?.();
    if (info?.firstDay) return info.firstDay % 7; // 0 = Sunday
  } catch { /* older browsers */ }
  return 1;
}

const ym = iso => iso.slice(0, 7);
const monthStart = key => `${key}-01`;
function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export class DatePicker {
  constructor(root, { onChange }) {
    this.root = root;
    this.pop = root.querySelector('.pop-cal');
    this.btnDepart = root.querySelector('[data-pick="depart"]');
    this.btnReturn = root.querySelector('[data-pick="return"]');
    this.onChange = onChange;
    this.mode = 'single';
    this.depart = todayISO(14);
    this.ret = null;
    this.picking = 'depart';
    this.min = todayISO(0);
    this.max = todayISO(330);
    this.view = ym(this.depart);
    this.focusDay = this.depart;
    this.hoverDay = null;
    this.weekStart = firstDayOfWeek();

    this.btnDepart.addEventListener('click', () => this.toggle('depart'));
    this.btnReturn.addEventListener('click', () => this.toggle('return'));
    this.pop.addEventListener('click', e => this.click(e));
    this.pop.addEventListener('keydown', e => this.key(e));
    this.pop.addEventListener('pointerover', e => {
      const d = e.target.closest('[data-date]')?.dataset.date;
      if (d !== this.hoverDay && this.mode === 'range' && this.picking === 'return') { this.hoverDay = d || null; this.paintRange(); }
    });
    document.addEventListener('pointerdown', e => { if (!this.pop.hidden && !this.root.contains(e.target)) this.close(); });
    // keyboard users leave with Tab, which fires no pointer event
    this.root.addEventListener('focusout', e => { if (!this.pop.hidden && e.relatedTarget && !this.root.contains(e.relatedTarget)) this.close(); });
    this.paintButtons();
  }

  setMode(mode) {
    this.mode = mode;
    if (mode === 'single') this.ret = null;
    this.root.classList.toggle('is-range', mode === 'range');
    this.paintButtons();
  }

  set(depart, ret) {
    if (depart) this.depart = depart;
    this.ret = this.mode === 'range' ? ret || null : null;
    this.view = ym(this.depart);
    this.paintButtons();
  }

  toggle(which) {
    if (!this.pop.hidden && this.picking === which) { this.close(); return; }
    this.picking = which === 'return' && this.mode === 'range' ? 'return' : 'depart';
    this.focusDay = this.picking === 'return' ? (this.ret || addDays(this.depart, 3)) : this.depart;
    // show the whole trip when it fits in the visible months, otherwise the month being picked
    const n = this.months(), from = ym(this.depart);
    const target = ym(this.picking === 'return' ? this.focusDay : this.depart);
    this.view = target <= shiftMonth(from, n - 1) ? from : shiftMonth(target, 1 - n);
    this.open();
  }

  open() {
    this.pop.hidden = false;
    this.root.classList.add('is-open');
    this.render();
    const dir = placePop(this.pop, this.root);
    this.pop.querySelector(`[data-date="${this.focusDay}"]`)?.focus({ preventScroll: true });
    popIn(this.pop, dir);
  }

  close() {
    if (this.pop.hidden) return;
    this.pop.hidden = true;
    this.root.classList.remove('is-open');
    this.hoverDay = null;
  }

  months() { return window.matchMedia('(max-width: 720px)').matches ? 1 : 2; }

  render(direction = 0) {
    const n = this.months();
    const prevOk = this.view > ym(this.min);
    const nextOk = shiftMonth(this.view, n - 1) < ym(this.max);
    const title = this.mode === 'range' ? (this.picking === 'return' ? 'Choose your return date' : 'Choose your departure date') : 'Choose a date';
    let grids = '';
    for (let k = 0; k < n; k++) grids += this.month(shiftMonth(this.view, k));
    const nights = this.mode === 'range' && this.ret ? Math.round((Date.parse(this.ret) - Date.parse(this.depart)) / 86400000) : null;

    this.pop.innerHTML = `
      <div class="cal-top">
        <span class="cal-title">${title}</span>
        <div class="cal-nav">
          <button type="button" class="icon-btn" data-nav="-1" aria-label="Previous month" ${prevOk ? '' : 'disabled'}>${icon('left')}</button>
          <button type="button" class="icon-btn" data-nav="1" aria-label="Next month" ${nextOk ? '' : 'disabled'}>${icon('right')}</button>
        </div>
      </div>
      <div class="cal-months" data-months="${n}">${grids}</div>
      <div class="cal-foot">
        <span class="cal-summary">${this.summary(nights)}</span>
        <div class="cal-actions">
          ${this.mode === 'range' && this.ret ? '<button type="button" class="btn btn-quiet" data-act="clear">Clear return</button>' : ''}
          <button type="button" class="btn btn-secondary btn-sm" data-act="done">Done</button>
        </div>
      </div>`;
    this.paintRange();
    if (direction && !reduced()) {
      this.pop.querySelector('.cal-months').animate(
        [{ opacity: 0, transform: `translateX(${direction * 24}px)` }, { opacity: 1, transform: 'none' }],
        { duration: 260, easing: EASE }
      );
    }
  }

  summary(nights) {
    if (this.mode !== 'range') return dayLabel(this.depart);
    if (!this.ret) return `${dayLabel(this.depart)} · pick a return date`;
    return `${dayLabel(this.depart)} to ${dayLabel(this.ret)} · ${nights} ${nights === 1 ? 'night' : 'nights'}`;
  }

  month(key) {
    const first = new Date(`${monthStart(key)}T00:00:00Z`);
    const lead = (first.getUTCDay() - this.weekStart + 7) % 7;
    const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    let head = '';
    for (let i = 0; i < 7; i++) {
      const d = new Date(Date.UTC(2024, 0, 7 + ((this.weekStart + i) % 7))); // 7 Jan 2024 was a Sunday
      head += `<span class="cal-dow" aria-hidden="true">${dowFmt.format(d)}</span>`;
    }
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<span class="cal-pad"></span>';
    const today = todayISO(0);
    for (let d = 1; d <= days; d++) {
      const iso = `${key}-${String(d).padStart(2, '0')}`;
      const off = iso < this.min || iso > this.max;
      cells += `<button type="button" class="cal-day${iso === today ? ' is-today' : ''}" data-date="${iso}" aria-label="${longDay(iso)}"
        tabindex="${iso === this.focusDay ? 0 : -1}" ${off ? 'disabled' : ''}>${d}</button>`;
    }
    return `<div class="cal-month"><div class="cal-month-name">${monthFmt.format(first)}</div>
      <div class="cal-grid" role="grid">${head}${cells}</div></div>`;
  }

  paintRange() {
    const start = this.depart;
    const end = this.mode === 'range' ? (this.ret || (this.picking === 'return' && this.hoverDay > start ? this.hoverDay : null)) : null;
    for (const b of this.pop.querySelectorAll('.cal-day')) {
      const d = b.dataset.date;
      b.classList.toggle('is-start', d === start);
      b.classList.toggle('is-end', Boolean(end) && d === end);
      b.classList.toggle('in-range', Boolean(end) && d > start && d < end);
      b.classList.toggle('is-preview', !this.ret && Boolean(end) && d > start && d <= end);
      b.setAttribute('aria-pressed', d === start || d === end ? 'true' : 'false');
    }
  }

  click(e) {
    const nav = e.target.closest('[data-nav]');
    if (nav) {
      const dir = Number(nav.dataset.nav);
      this.view = shiftMonth(this.view, dir);
      this.render(dir);
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'done') { this.close(); return; }
    if (act === 'clear') { this.ret = null; this.picking = 'return'; this.commit(false); this.render(); return; }
    const day = e.target.closest('[data-date]');
    if (day && !day.disabled) this.choose(day.dataset.date);
  }

  choose(iso) {
    this.focusDay = iso;
    if (this.mode === 'single') {
      this.depart = iso;
      this.commit(true);
      return;
    }
    if (this.picking === 'depart') {
      this.depart = iso;
      if (this.ret && this.ret < iso) this.ret = null;
      this.picking = 'return';
      this.commit(false);
      this.render();
      this.pop.querySelector(`[data-date="${iso}"]`)?.focus({ preventScroll: true });
    } else if (iso < this.depart) {
      this.depart = iso;
      this.commit(false);
      this.render();
    } else {
      this.ret = iso;
      this.commit(true);
    }
  }

  commit(close) {
    this.paintButtons();
    this.onChange?.({ depart: this.depart, ret: this.ret });
    if (close) { this.close(); this.btnDepart.focus({ preventScroll: true }); }
  }

  key(e) {
    const cur = e.target.closest('[data-date]');
    if (e.key === 'Escape') { this.close(); this.btnDepart.focus(); return; }
    if (!cur) return;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    let next = null;
    if (steps[e.key]) next = addDays(cur.dataset.date, steps[e.key]);
    else if (e.key === 'PageUp' || e.key === 'PageDown') {
      const d = new Date(`${cur.dataset.date}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() + (e.key === 'PageDown' ? 1 : -1));
      next = d.toISOString().slice(0, 10);
    } else if (e.key === 'Home' || e.key === 'End') {
      const d = new Date(`${cur.dataset.date}T00:00:00Z`);
      const dow = (d.getUTCDay() - this.weekStart + 7) % 7;
      next = addDays(cur.dataset.date, e.key === 'Home' ? -dow : 6 - dow);
    }
    if (!next) return;
    e.preventDefault();
    if (next < this.min) next = this.min;
    if (next > this.max) next = this.max;
    this.focusDay = next;
    const n = this.months();
    if (ym(next) < this.view || ym(next) > shiftMonth(this.view, n - 1)) {
      const dir = ym(next) < this.view ? -1 : 1;
      this.view = dir < 0 ? ym(next) : shiftMonth(ym(next), -(n - 1));
      this.render(dir);
    } else {
      for (const b of this.pop.querySelectorAll('.cal-day')) b.tabIndex = b.dataset.date === next ? 0 : -1;
    }
    this.pop.querySelector(`[data-date="${next}"]`)?.focus({ preventScroll: true });
  }

  paintButtons() {
    this.btnDepart.querySelector('[data-val]').textContent = dayLabel(this.depart);
    const rv = this.btnReturn.querySelector('[data-val]');
    rv.textContent = this.ret ? dayLabel(this.ret) : 'Add return';
    this.btnReturn.classList.toggle('is-empty', !this.ret);
  }
}
