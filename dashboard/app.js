// Token Radar's plain dashboard. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the accounting, the model's validation
// scores, the board, its filters, a compare tray and each protocol's detail
// view. No network: every byte it shows is in data.js.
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
  var qEl = $('q'), catEl = $('cat'), chainEl = $('chain'), sortEl = $('sort');
  var watchEl = $('watch'), cleanEl = $('clean');
  var rowsEl = $('rows'), countEl = $('count'), emptyEl = $('empty');

  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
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

  // Header, accounting strip, model scores, selects, reference lists.
  var m = DATA.meta;
  var acc = m.accounting;
  $('meta').textContent = 'Snapshot ' + m.as_of + ' · ' + m.protocols + ' protocols at or above $5M TVL · model ' + m.modelVersion;
  $('accounting').innerHTML =
    '<div class="stat hl"><b>' + acc.ranked + ' ranked</b><span>pre-token launch candidates · ' + money(acc.rankedTvl) + ' TVL · watchlist ' + acc.watchlistCovered + '/' + m.watchlist + ' covered</span></div>' +
    '<div class="stat"><b>' + acc.excludedPreToken + ' excluded</b><span>pre-token but not launch candidates · ' + money(acc.excludedTvl) + ' TVL · reasons below</span></div>' +
    '<div class="stat"><b>' + acc.launched + ' launched</b><span>token already trades · ' + money(acc.launchedTvl) + ' TVL · ' + m.labelled + ' with market cap fit the model</span></div>' +
    '<div class="stat"><b>' + acc.total + ' accounted</b><span>every protocol in the snapshot, none silently dropped</span></div>';
  $('model-text').textContent = m.model;
  $('scores-body').innerHTML = m.scores.map(function (s) {
    var ens = s.name === 'Ensemble';
    return '<tr' + (ens ? ' class="ens"' : '') + '><td>' + esc(s.name) + '</td>' +
      '<td class="num">' + (ens ? '—' : Math.round(s.weight * 100) + '%') + '</td>' +
      '<td class="num">×' + s.medianMiss.toFixed(1) + '</td>' +
      '<td class="num">' + s.spearman.toFixed(2) + '</td>' +
      '<td class="num">' + s.auc.toFixed(2) + '</td></tr>';
  }).join('');
  $('scores-note').textContent = 'Five-fold cross-validation on the ' + m.labelled +
    ' launched protocols with a recorded market cap. Typical miss is the median factor between prediction and recorded market cap. ' +
    'Market caps are noisy — this page shows the miss instead of hiding it.';
  DATA.categories.forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; catEl.appendChild(o);
  });
  DATA.chains.forEach(function (c) {
    var o = document.createElement('option'); o.value = c; o.textContent = c; chainEl.appendChild(o);
  });
  $('excluded-note').textContent = acc.excludedPreToken + ' protocols record no token but are not launch candidates — centralised venues, bridges, ' +
    'liquid-staking and wrapped or staked products of tokens that already trade, and versioned copies. They hold ' + money(acc.excludedTvl) +
    ' of TVL and would swamp the board on size alone, so they are listed here with their reason instead of ranked.';
  $('excluded-summary').textContent = 'Show all ' + acc.excludedPreToken + ' excluded protocols and their reasons';
  $('excluded-rows').innerHTML = DATA.excluded.map(function (r) {
    return '<tr><td><span class="pname">' + esc(r.name) + '</span><span class="pslug">' + esc(r.slug) + '</span></td>' +
      '<td>' + esc(r.category || '—') + '</td><td class="num">' + money(r.tvl_usd) + '</td><td>' + esc(r.reason) + '</td></tr>';
  }).join('');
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
    if (state.clean) parts.push('clean=1');
    if (state.cmp.length) parts.push('cmp=' + state.cmp.map(encodeURIComponent).join(','));
    if (state.p) parts.push('p=' + encodeURIComponent(state.p));
    var next = parts.length ? '#' + parts.join('&') : '';
    if (next !== window.location.hash) window.history.replaceState(null, '', next || window.location.pathname + window.location.search);
  }

  var state = { q: '', cat: '', chain: '', sort: 'value', watch: false, clean: false, cmp: [], p: null };
  function applyHash() {
    var h = readHash();
    state.q = h.q || ''; state.cat = h.cat || ''; state.chain = h.chain || '';
    state.sort = h.sort || 'value'; state.watch = h.watch === '1'; state.clean = h.clean === '1';
    state.cmp = (h.cmp || '').split(',').filter(function (s) { return bySlug[s]; }).slice(0, 3);
    state.p = h.p || null;
    qEl.value = state.q; catEl.value = state.cat; chainEl.value = state.chain;
    sortEl.value = state.sort; watchEl.checked = state.watch; cleanEl.checked = state.clean;
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.clean && r.flags.length > 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    if (state.sort === 'tvl') list.sort(function (a, b) { return b.tvl_usd - a.tvl_usd || a.rank - b.rank; });
    else if (state.sort === 'growth') list.sort(function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0) || a.rank - b.rank; });
    else if (state.sort === 'perhour') list.sort(function (a, b) { return b.farm_usd_per_hour - a.farm_usd_per_hour || a.rank - b.rank; });
    else if (state.sort === 'spread') list.sort(function (a, b) { return a.sub.spread - b.sub.spread || a.rank - b.rank; });
    else if (state.sort === 'new') list.sort(function (a, b) { return (b.listed_at || '') < (a.listed_at || '') ? -1 : (b.listed_at || '') > (a.listed_at || '') ? 1 : a.rank - b.rank; });
    else list.sort(function (a, b) { return a.rank - b.rank; });
    return list;
  }

  function renderTray() {
    var tray = $('tray');
    if (!state.cmp.length) { tray.hidden = true; return; }
    tray.hidden = false;
    $('tray-count').textContent = state.cmp.length + ' of 3 pinned — pin from the board to compare side by side';
    var picked = state.cmp.map(function (s) { return bySlug[s]; });
    var line = function (label, fn) {
      return '<tr><th>' + label + '</th>' + picked.map(function (r) { return '<td class="num">' + fn(r) + '</td>'; }).join('') + '</tr>';
    };
    $('tray-body').innerHTML = '<table><tr><th></th>' + picked.map(function (r) {
      return '<th class="num">#' + r.rank + ' ' + esc(r.name) + '</th>';
    }).join('') + '</tr>' +
      line('Implied value', function (r) { return '<b>' + money(r.implied_value_usd) + '</b>'; }) +
      line('TVL · 7d', function (r) { return money(r.tvl_usd) + ' · ' + growthText(r.change_7d); }) +
      line('Model spread', function (r) { return r.sub.spread.toFixed(1) + '×'; }) +
      line('Farm $/hour', function (r) { return '$' + r.farm_usd_per_hour.toFixed(2) + ' on $' + r.farm_deposit_usd; }) +
      line('Risk flags', function (r) { return r.flags.length ? r.flags.map(function (f) { return esc(f.label); }).join(', ') : 'none'; }) +
      '</table>';
  }

  function render() {
    var list = filtered();
    countEl.textContent = list.length + ' of ' + rows.length + ' protocols';
    emptyEl.hidden = list.length > 0;
    rowsEl.innerHTML = list.map(function (r) {
      var pinned = state.cmp.indexOf(r.slug) >= 0;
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
        '<td class="num">' + r.sub.spread.toFixed(1) + '×</td>' +
        '<td class="num perhour">$' + r.farm_usd_per_hour.toFixed(2) + '</td>' +
        '<td>' + (r.flags.length
          ? r.flags.map(function (f) { return '<span class="flag">' + esc(f.label) + '</span>'; }).join('')
          : '<span class="pslug">—</span>') + '</td>' +
        '<td><button type="button" class="pin' + (pinned ? ' on' : '') + '" data-pin="' + esc(r.slug) + '">' + (pinned ? 'Pinned' : 'Compare') + '</button> ' +
        '<button type="button" class="openbtn" data-open="' + esc(r.slug) + '">Farm plan →</button></td></tr>';
    }).join('');
    renderTray();
    writeHash(state);
    window.__shotReady = true;
  }

  function barRow(label, value, max, cls) {
    var pct = Math.max(2, Math.round(100 * Math.log10(Math.max(10, value)) / Math.log10(Math.max(10, max))));
    return '<div class="bar-row"><span class="lbl">' + label + '</span>' +
      '<span class="bar' + (cls ? ' ' + cls : '') + '"><i style="width:' + pct + '%"></i></span>' +
      '<span class="val">' + money(value) + '</span></div>';
  }

  function openDetail(slug) {
    var r = bySlug[slug];
    if (!r) return;
    var weights = {};
    m.scores.forEach(function (s) { weights[s.name] = s.weight; });
    var maxSub = Math.max(r.sub.multiple, r.sub.category, r.sub.regression, r.implied_value_usd);
    $('detail-body').innerHTML =
      '<h2>' + esc(r.name) + (r.watchlist ? ' <span class="wl">WATCHLIST</span>' : '') + '</h2>' +
      '<p class="sub">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) + '</p>' +
      '<dl class="kv">' +
      '<div><dt>Implied value (ensemble)</dt><dd>' + money(r.implied_value_usd) + '</dd></div>' +
      '<div><dt>Rank</dt><dd>#' + r.rank + ' of ' + rows.length + '</dd></div>' +
      '<div><dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd></div>' +
      '<div><dt>7-day TVL change</dt><dd>' + (r.change_7d === null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') + '</dd></div>' +
      '<div><dt>Tracked since</dt><dd>' + (r.listed_at || 'not reported') + ' (' + ageText(r.ageDays) + ')</dd></div>' +
      '<div><dt>Token recorded</dt><dd>None — records no token</dd></div>' +
      '<div><dt>Farm estimate</dt><dd>$' + r.farm_usd_per_hour.toFixed(2) + '/hour on a $' + r.farm_deposit_usd + ' deposit</dd></div>' +
      '<div><dt>Model spread</dt><dd>' + r.sub.spread.toFixed(1) + '× between widest readings</dd></div>' +
      '</dl>' +
      '<h3>The three readings</h3><div class="bars">' +
      barRow('TVL multiple · ' + Math.round(weights['TVL multiple'] * 100) + '%', r.sub.multiple, maxSub) +
      barRow('Category record · ' + Math.round(weights['Category record'] * 100) + '%', r.sub.category, maxSub) +
      barRow('Log regression · ' + Math.round(weights['Log regression'] * 100) + '%', r.sub.regression, maxSub) +
      barRow('Ensemble', r.implied_value_usd, maxSub, 'ens') +
      '</div>' +
      '<h3>Risk flags</h3>' + (r.flags.length
        ? '<div class="flaglist">' + r.flags.map(function (f) {
            return '<div class="flagitem"><b>' + esc(f.label) + '</b><p>' + esc(f.detail) + '</p></div>';
          }).join('') + '</div>'
        : '<p class="noflags">No risk flags on this protocol from the snapshot figures.</p>') +
      '<h3>How to farm it</h3><ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Implied value is this radar’s own claim from the snapshot’s figures — not a promise of a launch or a price. “Records no token” means DefiLlama’s record carries no token, not proof that it has none.</p>';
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
  cleanEl.addEventListener('change', function () { state.clean = cleanEl.checked; render(); });
  $('tray-clear').addEventListener('click', function () { state.cmp = []; render(); });
  rowsEl.addEventListener('click', function (e) {
    var pin = e.target.closest ? e.target.closest('[data-pin]') : null;
    if (pin) {
      var slug = pin.getAttribute('data-pin');
      var at = state.cmp.indexOf(slug);
      if (at >= 0) state.cmp.splice(at, 1);
      else if (state.cmp.length < 3) state.cmp.push(slug);
      render();
      return;
    }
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
