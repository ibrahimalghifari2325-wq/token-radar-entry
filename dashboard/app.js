// Token Radar's plain dashboard. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the board, its filters and each
// protocol's detail view. No network: every byte it shows is in data.js.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) {
    document.getElementById('meta').textContent = 'No radar data found beside this page.';
    window.__shotReady = true;
    return;
  }

  var rows = DATA.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });

  var $ = function (id) { return document.getElementById(id); };
  var qEl = $('q'), catEl = $('cat'), chainEl = $('chain'), sortEl = $('sort'), watchEl = $('watch');
  var rowsEl = $('rows'), countEl = $('count'), emptyEl = $('empty');

  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
    return '$' + n;
  }
  function ageText(days) {
    if (days === null || days === undefined) return '—';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    if (days >= 30) return Math.round(days / 30) + 'mo';
    return days + 'd';
  }
  function growthText(g) {
    if (g === null || g === undefined) return '—';
    var cls = g > 0 ? 'pos' : g < 0 ? 'neg' : '';
    return '<span class="' + cls + '">' + (g > 0 ? '+' : '') + g.toFixed(1) + '%</span>';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // Header, selects, launched strip, methodology.
  var m = DATA.meta;
  $('meta').textContent = 'Snapshot ' + m.as_of + ' · ' + m.protocols + ' protocols at or above $5M TVL · ' +
    m.watchlist + ' on the watchlist · ' + m.rows + ' rows ranked';
  $('model-text').textContent = m.model;
  DATA.categories.forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; catEl.appendChild(o);
  });
  DATA.chains.forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; chainEl.appendChild(o);
  });
  $('launched-list').innerHTML = DATA.launched.map(function (l) {
    return '<li><b>' + esc(l.name) + '</b> (' + esc(l.symbol || '—') + ') — ' + money(l.tvl_usd) + ' TVL' +
      (l.mcap_usd ? ', ' + money(l.mcap_usd) + ' market cap' : '') + '</li>';
  }).join('');

  function readHash() {
    var h = {};
    window.location.hash.replace(/^#/, '').split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0]) h[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || '');
    });
    return h;
  }
  function writeHash(state) {
    var parts = [];
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.cat) parts.push('cat=' + encodeURIComponent(state.cat));
    if (state.chain) parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.sort && state.sort !== 'value') parts.push('sort=' + state.sort);
    if (state.watch) parts.push('watch=1');
    if (state.p) parts.push('p=' + encodeURIComponent(state.p));
    var next = parts.length ? '#' + parts.join('&') : '';
    if (next !== window.location.hash) window.history.replaceState(null, '', next || window.location.pathname + window.location.search);
  }

  var state = { q: '', cat: '', chain: '', sort: 'value', watch: false, p: null };
  function applyHash() {
    var h = readHash();
    state.q = h.q || ''; state.cat = h.cat || ''; state.chain = h.chain || '';
    state.sort = h.sort || 'value'; state.watch = h.watch === '1'; state.p = h.p || null;
    qEl.value = state.q; catEl.value = state.cat; chainEl.value = state.chain;
    sortEl.value = state.sort; watchEl.checked = state.watch;
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    if (state.sort === 'tvl') list.sort(function (a, b) { return b.tvl_usd - a.tvl_usd || a.rank - b.rank; });
    else if (state.sort === 'growth') list.sort(function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0) || a.rank - b.rank; });
    else if (state.sort === 'new') list.sort(function (a, b) { return (b.listed_at || '') < (a.listed_at || '') ? -1 : (b.listed_at || '') > (a.listed_at || '') ? 1 : a.rank - b.rank; });
    else list.sort(function (a, b) { return a.rank - b.rank; });
    return list;
  }

  function render() {
    var list = filtered();
    countEl.textContent = list.length + ' of ' + rows.length + ' protocols';
    emptyEl.hidden = list.length > 0;
    rowsEl.innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' +
        (r.watchlist ? '<span class="wl">WATCHLIST</span>' : '') +
        '<span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + r.chains.slice(0, 3).map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('') +
        (r.chains.length > 3 ? ' <span class="chip">+' + (r.chains.length - 3) + '</span>' : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + growthText(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.ageDays) + '</td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
        '<td><button type="button" data-open="' + esc(r.slug) + '">Farm plan →</button></td></tr>';
    }).join('');
    writeHash(state);
    window.__shotReady = true;
  }

  function openDetail(slug) {
    var r = bySlug[slug];
    if (!r) return;
    var b = r.breakdown;
    $('detail-body').innerHTML =
      '<h2>' + esc(r.name) + (r.watchlist ? ' <span class="wl">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) + '</p>' +
      '<dl class="kv">' +
      '<div><dt>Implied value</dt><dd>' + money(r.implied_value_usd) + '</dd></div>' +
      '<div><dt>Rank</dt><dd>#' + r.rank + ' of ' + rows.length + '</dd></div>' +
      '<div><dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd></div>' +
      '<div><dt>7-day TVL change</dt><dd>' + (r.change_7d === null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') + '</dd></div>' +
      '<div><dt>Tracked since</dt><dd>' + (r.listed_at || 'not reported') + ' (' + ageText(r.ageDays) + ')</dd></div>' +
      '<div><dt>Token recorded</dt><dd>None — this is a pre-token protocol</dd></div>' +
      '<div><dt>Value multiple</dt><dd>' + b.multiple.toFixed(3) + '× TVL</dd></div>' +
      '<div><dt>Growth × Maturity × Category × Chains</dt><dd>' + b.growthMult.toFixed(2) + ' × ' + b.maturityMult.toFixed(2) + ' × ' + b.categoryMult.toFixed(2) + ' × ' + b.chainMult.toFixed(2) + '</dd></div>' +
      '</dl>' +
      '<h3>How to farm it</h3><ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Implied value is this radar\u2019s own claim from the snapshot\u2019s figures — not a promise of a launch or a price. “Records no token” means DefiLlama\u2019s record carries no token, not proof that it has none.</p>';
    var dlg = $('detail');
    if (!dlg.open) dlg.showModal();
    state.p = slug;
    writeHash(state);
    window.__shotReady = true;
  }

  qEl.addEventListener('input', function () { state.q = qEl.value; render(); });
  catEl.addEventListener('change', function () { state.cat = catEl.value; render(); });
  chainEl.addEventListener('change', function () { state.chain = chainEl.value; render(); });
  sortEl.addEventListener('change', function () { state.sort = sortEl.value; render(); });
  watchEl.addEventListener('change', function () { state.watch = watchEl.checked; render(); });
  rowsEl.addEventListener('click', function (e) {
    var btn = e.target.closest ? e.target.closest('[data-open]') : null;
    var tr = e.target.closest ? e.target.closest('tr[data-slug]') : null;
    if (btn) openDetail(btn.getAttribute('data-open'));
    else if (tr) openDetail(tr.getAttribute('data-slug'));
  });
  $('detail').addEventListener('close', function () {
    if (state.p) { state.p = null; writeHash(state); }
  });
  // Back/forward (or a hash-only navigation) re-applies the hash: the detail
  // view opens and closes with it, and the filters follow.
  window.addEventListener('hashchange', function () {
    var wasP = state.p;
    applyHash();
    render();
    if (state.p) openDetail(state.p);
    else if (wasP) { var dlg = $('detail'); if (dlg.open) dlg.close(); }
  });

  applyHash();
  render();
  if (state.p) openDetail(state.p);
})();
