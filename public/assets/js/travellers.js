// Travellers and cabin, with the same limits airlines apply.

import { icon } from './icons.js';
import { placePop, popIn } from './motion.js';

export const CABINS = ['Economy', 'Premium economy', 'Business', 'First'];
const ROWS = [
  ['adults', 'Adults', '12 and over'],
  ['children', 'Children', '2 to 11'],
  ['infantsSeat', 'Infants in a seat', 'Under 2'],
  ['infantsLap', 'Infants on a lap', 'Under 2, one per adult']
];
const MAX = 9;

export class Travellers {
  constructor(root, { onChange } = {}) {
    this.root = root;
    this.btn = root.querySelector('.pax-btn');
    this.pop = root.querySelector('.pop-pax');
    this.onChange = onChange;
    this.value = { adults: 1, children: 0, infantsSeat: 0, infantsLap: 0, cabin: 1 };

    this.btn.addEventListener('click', () => (this.pop.hidden ? this.open() : this.close()));
    this.pop.addEventListener('click', e => {
      const step = e.target.closest('[data-step]');
      if (step) {
        const [key, d] = step.dataset.step.split(':');
        this.change(key, Number(d));
        return;
      }
      const cabin = e.target.closest('[data-cabin]');
      if (cabin) { this.value.cabin = Number(cabin.dataset.cabin); this.commit(); return; }
      if (e.target.closest('[data-done]')) { this.close(); this.btn.focus(); }
    });
    this.pop.addEventListener('keydown', e => { if (e.key === 'Escape') { this.close(); this.btn.focus(); } });
    document.addEventListener('pointerdown', e => { if (!this.pop.hidden && !this.root.contains(e.target)) this.close(); });
    this.root.addEventListener('focusout', e => { if (!this.pop.hidden && e.relatedTarget && !this.root.contains(e.relatedTarget)) this.close(); });
    this.paint();
  }

  total(v = this.value) { return v.adults + v.children + v.infantsSeat + v.infantsLap; }

  can(key, d, v = this.value) {
    const next = v[key] + d;
    if (d > 0 && this.total(v) >= MAX) return false;
    if (key === 'adults') return next >= 1 && next <= MAX;
    if (key === 'infantsLap') return next >= 0 && next <= v.adults;
    return next >= 0;
  }

  change(key, d) {
    if (!this.can(key, d)) return;
    this.value[key] += d;
    if (this.value.infantsLap > this.value.adults) this.value.infantsLap = this.value.adults;
    this.commit();
  }

  set(v) {
    Object.assign(this.value, v);
    this.paint();
  }

  commit() {
    this.paint();
    if (!this.pop.hidden) this.render(true);
    this.onChange?.({ ...this.value });
  }

  label() {
    const n = this.total();
    const who = n === 1 ? '1 adult' : this.value.adults === n ? `${n} adults` : `${n} travellers`;
    return `${who} · ${CABINS[this.value.cabin - 1]}`;
  }

  paint() {
    this.btn.querySelector('[data-val]').textContent = this.label();
  }

  render(keepFocus = false) {
    const focused = keepFocus ? document.activeElement?.dataset.step || document.activeElement?.dataset.cabin : null;
    const v = this.value;
    const rows = ROWS.map(([key, name, hint]) => `
      <div class="pax-row">
        <div class="pax-name"><span>${name}</span><span class="pax-hint">${hint}</span></div>
        <div class="stepper" role="group" aria-label="${name}">
          <button type="button" class="icon-btn" data-step="${key}:-1" aria-label="Fewer ${name.toLowerCase()}" ${this.can(key, -1) ? '' : 'disabled'}>${icon('minus')}</button>
          <output aria-live="polite">${v[key]}</output>
          <button type="button" class="icon-btn" data-step="${key}:1" aria-label="More ${name.toLowerCase()}" ${this.can(key, 1) ? '' : 'disabled'}>${icon('plus')}</button>
        </div>
      </div>`).join('');
    const cabins = CABINS.map((c, i) => `
      <button type="button" class="chip" data-cabin="${i + 1}" aria-pressed="${v.cabin === i + 1}">${c}</button>`).join('');
    this.pop.innerHTML = `
      <div class="pax-rows">${rows}</div>
      <div class="pax-cabin"><span class="pop-label">Cabin</span><div class="chips">${cabins}</div></div>
      <div class="pop-foot">
        <span class="pop-note">${this.total() >= MAX ? 'Up to 9 travellers per booking' : 'Prices shown are for everyone travelling'}</span>
        <button type="button" class="btn btn-secondary btn-sm" data-done>Done</button>
      </div>`;
    if (focused) this.pop.querySelector(`[data-step="${focused}"], [data-cabin="${focused}"]`)?.focus();
  }

  open() {
    this.render();
    this.pop.hidden = false;
    this.root.classList.add('is-open');
    this.btn.setAttribute('aria-expanded', 'true');
    popIn(this.pop, placePop(this.pop, this.root));
    this.pop.querySelector('button:not(:disabled)')?.focus();
  }

  close() {
    if (this.pop.hidden) return;
    this.pop.hidden = true;
    this.root.classList.remove('is-open');
    this.btn.setAttribute('aria-expanded', 'false');
  }
}
