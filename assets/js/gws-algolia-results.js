// Faceted milling results page (/tool-search/). Vanilla JS, Algolia REST, search-only key.
// State lives in the URL: ?q=text&f.coating=AlTiN|TiN&f.flutes=2&n=cut_dia_in:0.2494:0.2506:%C3%98%200.25%20in&p=2
(function () {
  'use strict';
  var cfg = window.gwsAlgoliaConfig, parse = window.gwsAlgoliaParseQuery;
  var root = document.getElementById('gws-ts-facets');
  if (!cfg || !parse || !root) return;

  var HITS_PER_PAGE = 24, SHOW_DEFAULT = 8;
  var FACETS = [
    { attr: 'sub_type',      label: 'Tool Type',          open: true },
    { attr: 'flutes',        label: 'Flutes',             open: true, sort: 'num' },
    { attr: 'cut_dia',       label: 'Cutting Diameter',   open: true, sort: 'size' },
    { attr: 'coating',       label: 'Coating',            open: true },
    { attr: 'shank_dia',     label: 'Shank Diameter',     sort: 'size' },
    { attr: 'loc',           label: 'Length of Cut',      sort: 'size' },
    { attr: 'oal',           label: 'Overall Length',     sort: 'size' },
    { attr: 'corner_radius', label: 'Corner Radius',      sort: 'size' },
    { attr: 'end_style',     label: 'Single / Double End' },
    { attr: 'series',        label: 'Series' },
    { attr: 'native_unit',   label: 'Units',              title: true }
  ];
  var endpoint = 'https://' + cfg.appId + '-dsn.algolia.net/1/indexes/*/queries';
  var $q = document.getElementById('gws-ts-q'), $chips = document.getElementById('gws-ts-chips'),
      $stats = document.getElementById('gws-ts-stats'), $hits = document.getElementById('gws-ts-hits'),
      $pages = document.getElementById('gws-ts-pages'), $form = document.getElementById('gws-ts-form'),
      $toggle = document.getElementById('gws-ts-toggle');

  var state = { q: '', facets: {}, nums: [], page: 0 }, rawTyped = '';
  var openGroups = {}, expanded = {}, seq = 0, lastFacetData = {};
  FACETS.forEach(function (f) { if (f.open) openGroups[f.attr] = true; });

  // ---------- helpers ----------
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  // "1-1/2", "1/4", ".005", "9mm" -> inches, for ordering display strings
  function sizeValue(s) {
    var m, t = String(s).trim();
    if ((m = t.match(/^(\d+(?:\.\d+)?)\s*mm$/i))) return parseFloat(m[1]) / 25.4;
    if ((m = t.match(/^(\d+)-(\d+)\/(\d+)$/))) return +m[1] + m[2] / m[3];
    if ((m = t.match(/^(\d+)\/(\d+)$/))) return m[1] / m[2];
    var n = parseFloat(t); return isNaN(n) ? Infinity : n;
  }
  function activeCount() {
    var n = state.nums.length; Object.keys(state.facets).forEach(function (k) { n += state.facets[k].length; }); return n;
  }

  // ---------- URL <-> state ----------
  function toUrl() {
    var u = new URLSearchParams();
    if (state.q) u.set('q', state.q);
    Object.keys(state.facets).forEach(function (a) { if (state.facets[a].length) u.set('f.' + a, state.facets[a].join('|')); });
    state.nums.forEach(function (n) { u.append('n', [n.key, n.lo, n.hi, encodeURIComponent(n.label)].join(':')); });
    if (state.page) u.set('p', state.page + 1);
    var s = u.toString();
    return location.pathname + (s ? '?' + s : '');
  }
  function fromUrl() {
    var u = new URLSearchParams(location.search);
    state = { q: u.get('q') || '', facets: {}, nums: [], page: Math.max(0, (parseInt(u.get('p'), 10) || 1) - 1) };
    FACETS.forEach(function (f) { var v = u.get('f.' + f.attr); if (v) state.facets[f.attr] = v.split('|').filter(Boolean); });
    u.getAll('n').forEach(function (s) {
      var p = s.split(':'); if (p.length < 4) return;
      state.nums.push({ key: p[0], lo: +p[1], hi: +p[2], label: decodeURIComponent(p.slice(3).join(':')) });
    });
    var raw = u.get('raw');
    rawTyped = raw || state.q;
    if (raw) applyRaw(raw, true);
    $q.value = state.q;
  }
  function applyRaw(raw, replace) {
    rawTyped = raw;
    var p = parse(raw);
    state = { q: p.text || '', facets: {}, nums: p.nums || [], page: 0 };
    (p.facetFilters || []).forEach(function (g) {
      var kv = g[0], i = kv.indexOf(':'), a = kv.slice(0, i), v = kv.slice(i + 1);
      (state.facets[a] = state.facets[a] || []).push(v);
    });
    if (replace) history.replaceState(null, '', toUrl());
  }
  function siteLink() {
    var a = document.getElementById('gws-ts-site-link'), wrap = document.getElementById('gws-ts-site');
    if (!a || !cfg.siteSearchUrl) return;
    var t = rawTyped || state.q;
    wrap.hidden = !t;
    if (t) a.href = cfg.siteSearchUrl + (cfg.siteSearchUrl.indexOf('?') > -1 ? '&' : '?') + 'swps=' + encodeURIComponent(t) + '&swp_form%5Bform_id%5D=1';
  }
  function commit(push) {
    if (push) history.pushState(null, '', toUrl()); else history.replaceState(null, '', toUrl());
    $q.value = state.q;
    if (!state.q && !state.nums.length && !Object.keys(state.facets).length) rawTyped = '';
    siteLink();
    run();
  }

  // ---------- Algolia ----------
  function facetFilters(skip) {
    var out = [];
    Object.keys(state.facets).forEach(function (a) {
      if (a === skip || !state.facets[a].length) return;
      out.push(state.facets[a].map(function (v) { return a + ':' + v; }));
    });
    return out;
  }
  function numFilters() {
    var out = []; state.nums.forEach(function (n) { out.push(n.key + ' >= ' + n.lo, n.key + ' <= ' + n.hi); }); return out;
  }
  function params(extra) {
    var base = { query: state.q, numericFilters: JSON.stringify(numFilters()), maxValuesPerFacet: 300 };
    var p = new URLSearchParams(base);
    Object.keys(extra).forEach(function (k) { p.set(k, typeof extra[k] === 'string' ? extra[k] : JSON.stringify(extra[k])); });
    return p.toString();
  }
  function run() {
    var mine = ++seq;
    var all = FACETS.map(function (f) { return f.attr; });
    var reqs = [{ indexName: cfg.index, params: params({ hitsPerPage: HITS_PER_PAGE, page: state.page, facets: all, facetFilters: facetFilters(null) }) }];
    var extraAttrs = FACETS.filter(function (f) { return (state.facets[f.attr] || []).length; }).map(function (f) { return f.attr; });
    extraAttrs.forEach(function (a) {
      reqs.push({ indexName: cfg.index, params: params({ hitsPerPage: 0, facets: [a], facetFilters: facetFilters(a) }) });
    });
    $stats.textContent = 'Searching…';
    fetch(endpoint, {
      method: 'POST',
      headers: { 'X-Algolia-Application-Id': cfg.appId, 'X-Algolia-API-Key': cfg.searchKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: reqs })
    }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (data) {
        if (mine !== seq) return;
        var main = data.results[0], counts = {};
        FACETS.forEach(function (f) { counts[f.attr] = main.facets && main.facets[f.attr] || {}; });
        extraAttrs.forEach(function (a, i) { var r = data.results[i + 1]; counts[a] = r.facets && r.facets[a] || {}; });
        lastFacetData = counts;
        renderChips(); renderFacets(counts); renderStats(main); renderHits(main.hits); renderPages(main.nbPages);
      })
      .catch(function () { $stats.textContent = 'Search is unavailable right now. Please try again.'; });
  }

  // ---------- render ----------
  function renderChips() {
    $chips.textContent = '';
    function chip(label, remove) {
      var b = el('button', 'gws-ts-chip', label + '  ×'); b.type = 'button';
      b.setAttribute('aria-label', 'Remove filter ' + label); b.addEventListener('click', remove); $chips.appendChild(b);
    }
    if (state.q) chip('“' + state.q + '”', function () { state.q = ''; state.page = 0; commit(true); });
    state.nums.forEach(function (n, i) { chip(n.label, function () { state.nums.splice(i, 1); state.page = 0; commit(true); }); });
    Object.keys(state.facets).forEach(function (a) {
      var f = FACETS.filter(function (x) { return x.attr === a; })[0];
      state.facets[a].forEach(function (v) { chip((f ? f.label : a) + ': ' + v, function () { toggleFacet(a, v); }); });
    });
    if (activeCount() + (state.q ? 1 : 0) > 1) {
      var c = el('button', 'gws-ts-clear', 'Clear all'); c.type = 'button';
      c.addEventListener('click', function () { state = { q: '', facets: {}, nums: [], page: 0 }; commit(true); });
      $chips.appendChild(c);
    }
  }
  function toggleFacet(a, v) {
    var list = state.facets[a] = state.facets[a] || [], i = list.indexOf(v);
    if (i > -1) list.splice(i, 1); else list.push(v);
    if (!list.length) delete state.facets[a];
    state.page = 0; commit(true);
  }
  function renderFacets(counts) {
    root.textContent = '';
    FACETS.forEach(function (f) {
      var c = counts[f.attr] || {}, sel = state.facets[f.attr] || [];
      var vals = Object.keys(c);
      sel.forEach(function (s) { if (vals.indexOf(s) < 0) vals.push(s); });
      if (!vals.length) return;
      if (f.sort === 'size') vals.sort(function (a, b) { return sizeValue(a) - sizeValue(b); });
      else if (f.sort === 'num') vals.sort(function (a, b) { return a - b; });
      else vals.sort(function (a, b) { return (c[b] || 0) - (c[a] || 0) || a.localeCompare(b); });

      var d = el('details', 'gws-ts-group'); d.open = !!openGroups[f.attr] || sel.length > 0;
      d.addEventListener('toggle', function () { openGroups[f.attr] = d.open; });
      d.appendChild(el('summary', null, f.label + (sel.length ? ' (' + sel.length + ')' : '')));
      var ul = el('ul', 'gws-ts-list');
      var limit = expanded[f.attr] ? vals.length : SHOW_DEFAULT;
      vals.forEach(function (v, i) {
        var isSel = sel.indexOf(v) > -1;
        if (i >= limit && !isSel) return;
        var li = el('li'), lab = el('label'), cb = el('input'); cb.type = 'checkbox'; cb.checked = isSel;
        cb.addEventListener('change', function () { toggleFacet(f.attr, v); });
        lab.appendChild(cb);
        lab.appendChild(el('span', 'gws-ts-name', f.title ? v.charAt(0).toUpperCase() + v.slice(1) : v));
        lab.appendChild(el('span', 'gws-ts-count', String(c[v] || 0)));
        li.appendChild(lab); ul.appendChild(li);
      });
      d.appendChild(ul);
      if (vals.length > SHOW_DEFAULT) {
        var more = el('button', 'gws-ts-more', expanded[f.attr] ? 'Show fewer' : 'Show all ' + vals.length); more.type = 'button';
        more.addEventListener('click', function (e) { e.preventDefault(); expanded[f.attr] = !expanded[f.attr]; renderFacets(lastFacetData); });
        d.appendChild(more);
      }
      root.appendChild(d);
    });
  }
  function renderStats(main) {
    var n = main.nbHits;
    $stats.textContent = n ? n.toLocaleString() + (n === 1 ? ' tool' : ' tools') + (main.nbPages > 1 ? ' · page ' + (state.page + 1) + ' of ' + main.nbPages : '') : '';
  }
  function renderHits(hits) {
    $hits.textContent = '';
    if (!hits.length) {
      var box = el('div', 'gws-ts-empty');
      box.appendChild(el('p', null, activeCount() ? 'No tools match all of these filters. Remove one to widen the search.' : 'No milling tools found. Check the part number or try a size, such as 1/4 ball nose.'));
      $hits.appendChild(box); return;
    }
    hits.forEach(function (h) {
      var card = el(h.url ? 'a' : 'div', 'gws-ts-card'); if (h.url) card.href = h.url;
      var im = el('div', 'gws-ts-img');
      if (h.image) { var img = el('img'); img.src = h.image; img.alt = ''; img.loading = 'lazy'; im.appendChild(img); }
      card.appendChild(im);
      card.appendChild(el('div', 'gws-ts-sku', h.sku));
      card.appendChild(el('div', 'gws-ts-title', h.title || h.sku));
      var meta = []; if (h.series) meta.push('Series ' + h.series); if (h.coating) meta.push(h.coating); if (h.sub_type) meta.push(h.sub_type);
      if (meta.length) card.appendChild(el('div', 'gws-ts-meta', meta.join(' · ')));
      $hits.appendChild(card);
    });
  }
  function renderPages(nb) {
    $pages.textContent = '';
    if (nb < 2) return;
    function btn(label, page, cur, dis) {
      var b = el('button', cur ? 'is-current' : '', label); b.type = 'button'; b.disabled = !!dis;
      if (cur) b.setAttribute('aria-current', 'page');
      b.addEventListener('click', function () { state.page = page; commit(true); window.scrollTo({ top: 0, behavior: 'smooth' }); });
      $pages.appendChild(b);
    }
    btn('‹ Prev', state.page - 1, false, state.page === 0);
    for (var i = Math.max(0, state.page - 2); i <= Math.min(nb - 1, state.page + 2); i++) btn(String(i + 1), i, i === state.page, false);
    btn('Next ›', state.page + 1, false, state.page >= nb - 1);
  }

  // ---------- events ----------
  $form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $q.value.trim();
    if (!v) { state = { q: '', facets: {}, nums: [], page: 0 }; return commit(true); }
    applyRaw(v, false); commit(true);
  });
  window.addEventListener('popstate', function () { fromUrl(); run(); renderChips(); });
  $toggle.addEventListener('click', function () {
    var open = root.classList.toggle('is-open'); $toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  fromUrl(); siteLink(); run();
})();
