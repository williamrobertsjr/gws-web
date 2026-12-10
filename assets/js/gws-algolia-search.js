// Header quick-search dropdown backed by the Algolia milling index.
// Attaches to the existing SearchWP header input; Enter with no highlighted
// result still submits the form natively (SearchWP results page).
// Needs window.gwsAlgoliaConfig {appId, searchKey, index} and gwsAlgoliaParseQuery.
(function () {
  'use strict';
  var cfg = window.gwsAlgoliaConfig;
  var parse = window.gwsAlgoliaParseQuery;
  if (!cfg || !cfg.appId || !cfg.searchKey || typeof parse !== 'function') return;

  var HITS = 8, MIN_CHARS = 2, DEBOUNCE_MS = 180;
  var endpoint = 'https://' + cfg.appId + '-dsn.algolia.net/1/indexes/' + encodeURIComponent(cfg.index) + '/query';

  function query(body, signal) {
    return fetch(endpoint, {
      method: 'POST',
      signal: signal,
      headers: {
        'X-Algolia-Application-Id': cfg.appId,
        'X-Algolia-API-Key': cfg.searchKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    }).then(function (r) { if (!r.ok) throw new Error('algolia ' + r.status); return r.json(); });
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function init() {
    var input = document.querySelector('#searchwp-form-1 input[type="search"], header input[type="search"]');
    if (!input) return;
    var holder = input.closest('.searchwp-form-input-container') || input.parentElement;
    holder.classList.add('gws-as-holder');
    var box = el('div', 'gws-as-dropdown');
    box.id = 'gws-as-dropdown';
    box.setAttribute('role', 'listbox');
    box.hidden = true;
    holder.appendChild(box);
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-controls', box.id);
    input.setAttribute('aria-expanded', 'false');

    var timer = null, ctrl = null, active = -1, seq = 0, lastRaw = '', resolved = { raw: null, nb: 0 };

    function close() { box.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1; }
    function open() { box.hidden = false; input.setAttribute('aria-expanded', 'true'); }
    function items() { return Array.prototype.slice.call(box.querySelectorAll('a.gws-as-item, a.gws-as-all, a.gws-as-site')); }
    function highlight(i) {
      items().forEach(function (a, n) { a.classList.toggle('is-active', n === i); });
      var a = items()[i]; if (a) a.scrollIntoView({ block: 'nearest' });
    }

    function toolsUrl(raw) { return cfg.resultsUrl + '?raw=' + encodeURIComponent(raw); }
    // Hit count for Enter pressed before the debounced search finished (same logic as run()).
    function countTools(raw) {
      var parsed = parse(raw), body = { query: parsed.text, hitsPerPage: 0 };
      if (parsed.facetFilters.length) body.facetFilters = parsed.facetFilters;
      if (parsed.numericFilters.length) body.numericFilters = parsed.numericFilters;
      return query(body).then(function (res) {
        if (res.nbHits || !(parsed.facetFilters.length || parsed.numericFilters.length)) return res.nbHits;
        return query({ query: raw, hitsPerPage: 0 }).then(function (r2) { return r2.nbHits; });
      });
    }

    function siteSearchUrl(raw) {
      var form = input.form;
      if (!form) return null;
      var p = new URLSearchParams(new FormData(form));
      p.set(input.name || 's', raw);
      return (form.getAttribute('action') || '/') + (String(form.action).indexOf('?') > -1 ? '&' : '?') + p.toString();
    }
    function siteLink() {
      var url = siteSearchUrl(lastRaw);
      if (!url) return null;
      var a = el('a', 'gws-as-site', 'Search brochures, blog and pages for “' + lastRaw + '” →');
      a.href = url; a.setAttribute('role', 'option');
      return a;
    }

    function render(hits, parsed, total, relaxed) {
      box.textContent = '';
      active = -1;
      if (parsed.chips.length) {
        var chips = el('div', 'gws-as-chips');
        parsed.chips.forEach(function (c) { chips.appendChild(el('span', 'gws-as-chip', c)); });
        box.appendChild(chips);
      }
      if (!hits.length) {
        box.appendChild(el('div', 'gws-as-msg', 'No milling tools found. Press Enter to search the whole site.'));
        var sl0 = siteLink(); if (sl0) box.appendChild(sl0);
        return open();
      }
      if (relaxed) box.appendChild(el('div', 'gws-as-msg', 'No exact match for those sizes; showing text matches.'));
      hits.forEach(function (h) {
        var a = el('a', 'gws-as-item');
        a.href = h.url || '#';
        a.setAttribute('role', 'option');
        if (h.image) {
          var img = el('img', 'gws-as-img'); img.src = h.image; img.alt = ''; img.loading = 'lazy'; a.appendChild(img);
        }
        var body = el('div', 'gws-as-body');
        body.appendChild(el('div', 'gws-as-title', h.title || h.sku));
        var meta = [h.sku];
        if (h.flutes) meta.push(h.flutes + ' FL');
        if (h.coating) meta.push(h.coating);
        if (h.series) meta.push('Series ' + h.series);
        body.appendChild(el('div', 'gws-as-meta', meta.join(' · ')));
        a.appendChild(body);
        box.appendChild(a);
      });
      if (cfg.resultsUrl) {
        var all = el('a', 'gws-as-all', 'See all ' + total.toLocaleString() + ' results with filters →');
        all.href = toolsUrl(lastRaw);
        all.setAttribute('role', 'option');
        box.appendChild(all);
      }
      var sl = siteLink(); if (sl) box.appendChild(sl);
      open();
    }

    function run(raw) {
      if (ctrl) ctrl.abort();
      ctrl = new AbortController();
      var mine = ++seq;
      lastRaw = raw;
      var parsed = parse(raw);
      var body = { query: parsed.text, hitsPerPage: HITS };
      if (parsed.facetFilters.length) body.facetFilters = parsed.facetFilters;
      if (parsed.numericFilters.length) body.numericFilters = parsed.numericFilters;
      query(body, ctrl.signal).then(function (res) {
        if (mine !== seq) return;
        if (!res.nbHits && (parsed.facetFilters.length || parsed.numericFilters.length)) {
          // nothing matches the interpreted filters: fall back to plain text relevance
          return query({ query: raw, hitsPerPage: HITS }, ctrl.signal).then(function (r2) {
            if (mine === seq) { resolved = { raw: raw, nb: r2.nbHits }; render(r2.hits, { chips: [] }, r2.nbHits, true); }
          });
        }
        resolved = { raw: raw, nb: res.nbHits };
        render(res.hits, parsed, res.nbHits, false);
      }).catch(function (e) { if (e.name !== 'AbortError') close(); });
    }

    input.addEventListener('input', function () {
      var v = input.value.trim();
      clearTimeout(timer);
      if (v.length < MIN_CHARS) { if (ctrl) ctrl.abort(); seq++; return close(); }
      timer = setTimeout(function () { run(v); }, DEBOUNCE_MS);
    });
    input.addEventListener('keydown', function (e) {
      var list = items();
      if (e.key === 'ArrowDown' && !box.hidden && list.length) {
        e.preventDefault(); active = Math.min(active + 1, list.length - 1); highlight(active);
      } else if (e.key === 'ArrowUp' && !box.hidden && list.length) {
        e.preventDefault(); active = Math.max(active - 1, -1); highlight(active);
      } else if (e.key === 'Enter' && active >= 0 && list[active]) {
        e.preventDefault(); window.location.href = list[active].href;
      } else if (e.key === 'Enter' && input.value.trim().length >= MIN_CHARS && cfg.resultsUrl) {
        // No result highlighted: tool-like queries go to the faceted page, everything else
        // (brochures, blog posts, pages, other tool types) falls through to SearchWP.
        var v = input.value.trim();
        if (resolved.raw === v) {
          if (resolved.nb > 0) { e.preventDefault(); window.location.href = toolsUrl(v); }
          return; // 0 tool hits: let the form submit natively
        }
        e.preventDefault();
        clearTimeout(timer);
        countTools(v).then(function (n) {
          if (n > 0) window.location.href = toolsUrl(v);
          else if (input.form.requestSubmit) input.form.requestSubmit(); else input.form.submit();
        }).catch(function () { if (input.form.requestSubmit) input.form.requestSubmit(); else input.form.submit(); });
      } else if (e.key === 'Escape') { close(); }
    });
    document.addEventListener('click', function (e) { if (!holder.contains(e.target)) close(); });
    input.addEventListener('focus', function () { if (box.childNodes.length) open(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
