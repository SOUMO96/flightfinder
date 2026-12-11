// A live, checkable privacy meter: counts what this page has actually done,
// straight from the browser's own records.

export function startPrivacyMeter(el) {
  let blocked = 0;
  document.addEventListener('securitypolicyviolation', () => { blocked++; update(); });

  function thirdParty() {
    return performance.getEntriesByType('resource').filter(e => {
      try { return new URL(e.name).origin !== location.origin; } catch { return false; }
    }).length;
  }

  function put(key, value) {
    for (const node of el.querySelectorAll(`[data-k="${key}"]`)) node.textContent = value;
  }

  function update() {
    const requests = thirdParty();
    const cookies = document.cookie ? document.cookie.split(';').length : 0;
    let stored = 0;
    try { stored = localStorage.length + sessionStorage.length; } catch { /* storage disabled */ }
    put('requests', requests);
    put('cookies', cookies);
    put('stored', stored);
    put('blocked', blocked);
    el.classList.toggle('is-clean', requests === 0 && cookies === 0 && stored === 0);
  }

  update();
  try { new PerformanceObserver(update).observe({ type: 'resource', buffered: true }); } catch { /* older browsers */ }
  setInterval(update, 5000);
}
