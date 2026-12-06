// Hearthlist landing page interactions: mobile menu, cost calculator,
// pricing toggle, and placeholder handling for forms that have no backend yet.
(function () {
  'use strict';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ---------- Toast ----------
  var toastTimer;
  function toast(text) {
    var el = $('.hl-toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'hl-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4000);
  }

  // ---------- Mobile menu ----------
  var menuBtn = $('.hl-menu-btn');
  var drawer = $('#hl-drawer');
  function setMenu(open) {
    if (!menuBtn || !drawer) return;
    drawer.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  if (menuBtn && drawer) {
    menuBtn.addEventListener('click', function () { setMenu(drawer.hidden); });
    $$('a', drawer).forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !drawer.hidden) { setMenu(false); menuBtn.focus(); }
    });
  }

  // ---------- Cost calculator ----------
  // Coefficients mirror docs/hearthlist-product-document.md (Part 4, section 6).
  // ASSUMPTIONS marked there must be validated before launch.
  var CALC = {
    timeReclaimedRate: 0.5,
    avgDeferredBacklog: 3150,
    earlyCatchShare: 0.25,
    olderHomeThreshold: 20,
    olderHomeMultiplier: 1.25,
    annualPrice: 79
  };
  var state = { age: 25, jobs: 8, hours: 4, rate: 30, annual: true };
  var clamp = function (v, lo, hi) { v = Number(v); return Math.max(lo, Math.min(hi, isNaN(v) ? lo : v)); };
  var fmt = function (n) { return Math.round(n).toLocaleString('en-US'); };

  function renderCalc() {
    var hoursBack = state.hours * 12 * CALC.timeReclaimedRate;
    var timeValue = hoursBack * state.rate;
    var backlog = CALC.avgDeferredBacklog * Math.min(state.jobs / 8, 3) *
      (state.age > CALC.olderHomeThreshold ? CALC.olderHomeMultiplier : 1);
    var avoidable = backlog * CALC.earlyCatchShare;
    var total = Math.round(timeValue + avoidable);
    var out = {
      age: state.age, jobs: state.jobs, hours: state.hours,
      hoursBack: fmt(hoursBack), backlog: fmt(backlog), avoidable: fmt(avoidable), total: fmt(total)
    };
    $$('[data-out]').forEach(function (el) {
      var k = el.getAttribute('data-out');
      if (k in out) el.textContent = out[k];
    });
    var pct = Math.max(3, Math.min(100, Math.round((CALC.annualPrice / Math.max(total, CALC.annualPrice)) * 100)));
    $$('[data-out-width="costPct"]').forEach(function (el) { el.style.width = pct + '%'; });
  }

  var age = $('#c-age'), hrs = $('#c-hrs'), rate = $('#c-rate');
  if (age) age.addEventListener('input', function () { state.age = clamp(age.value, 0, 100); renderCalc(); });
  if (hrs) hrs.addEventListener('input', function () { state.hours = clamp(hrs.value, 0, 20); renderCalc(); });
  if (rate) rate.addEventListener('input', function () { state.rate = clamp(rate.value, 0, 200); renderCalc(); });
  if (rate) rate.addEventListener('blur', function () { rate.value = state.rate; });
  var dec = $('[data-action="dec-jobs"]'), inc = $('[data-action="inc-jobs"]');
  if (dec) dec.addEventListener('click', function () { state.jobs = Math.max(0, state.jobs - 1); renderCalc(); });
  if (inc) inc.addEventListener('click', function () { state.jobs = Math.min(50, state.jobs + 1); renderCalc(); });
  renderCalc();

  // ---------- Pricing toggle ----------
  var PRICES = {
    annual: { hh: '$79', plus: '$149', per: '/yr', hhNote: '≈ $6.58/mo, billed yearly', plusNote: '≈ $12.42/mo, billed yearly' },
    monthly: { hh: '$7.99', plus: '$14.99', per: '/mo', hhNote: 'Billed monthly', plusNote: 'Billed monthly' }
  };
  function renderPricing() {
    var p = state.annual ? PRICES.annual : PRICES.monthly;
    $$('[data-price="hh"]').forEach(function (el) { el.textContent = p.hh; });
    $$('[data-price="plus"]').forEach(function (el) { el.textContent = p.plus; });
    $$('[data-note="hh"]').forEach(function (el) { el.textContent = p.hhNote; });
    $$('[data-note="plus"]').forEach(function (el) { el.textContent = p.plusNote; });
    $$('[data-per]').forEach(function (el) { el.textContent = p.per; });
    $$('[data-billing]').forEach(function (btn) {
      var on = (btn.getAttribute('data-billing') === 'annual') === state.annual;
      btn.setAttribute('aria-pressed', String(on));
      btn.style.background = on ? '#1E3A5F' : 'transparent';
      btn.style.color = on ? '#FFFFFF' : '#1E3A5F';
    });
  }
  $$('[data-billing]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.annual = btn.getAttribute('data-billing') === 'annual';
      renderPricing();
    });
  });
  renderPricing();

  // ---------- Placeholder actions (no backend yet) ----------
  var emailOk = function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); };
  var waitlistBtn = $('[data-action="waitlist"]');
  if (waitlistBtn) waitlistBtn.addEventListener('click', function () {
    var email = $('#w-email');
    if (!email || !emailOk(email.value.trim())) { toast('That email looks like it’s missing something. Mind checking it?'); if (email) email.focus(); return; }
    toast('Thanks! Founding-household signups open soon.');
  });
  var nlBtn = $('[data-action="newsletter"]');
  if (nlBtn) nlBtn.addEventListener('click', function () {
    var email = $('#nl');
    if (!email || !emailOk(email.value.trim())) { toast('That email looks like it’s missing something. Mind checking it?'); if (email) email.focus(); return; }
    toast('Thanks! The seasonal checklist list opens soon.');
  });
  var play = $('[data-action="play-demo"]');
  if (play) play.addEventListener('click', function () { toast('The 2-minute tour is coming soon.'); });
})();
