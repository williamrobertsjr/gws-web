// Dimension-aware query parser for the milling Algolia index.
//
// parse("2 FL .5 AlTiN ball nose") ->
//   { text: '', facetFilters: [['flutes:2'],['coating:AlTiN'],['sub_type:Ball Nose']],
//     numericFilters: ['cut_dia_in >= 0.4994', 'cut_dia_in <= 0.5006'], chips: ['2 FL', ...] }
//
// Rules (conservative: when unsure, leave the token as free text):
//  - Part-number-like input (digits + dash, e.g. 250-300100) is never parsed.
//  - Sizes: fractions (1/4, 1-1/4), decimals (.250, 0.5), or any number + mm / in / ".
//    A bare integer is NOT a size (could be a series or part number).
//  - A size is the cut diameter unless a keyword is next to it: shank/shk, oal,
//    loc/"length of cut", radius/rad/cr/r. Keyword may come before or after.
//  - Flutes: "2 fl", "2fl", "2 flute(s)", "2f".
//  - Coating / sub-type / end-style: matched as whole words against known values.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.gwsAlgoliaParseQuery = factory();
})(typeof window !== 'undefined' ? window : this, function () {
  var TOL_IN = 0.0006;   // *_in stored to 6 dp with ~1e-6 noise; sizes typed to 3-4 dp
  var TOL_MM = 0.02;     // mm stored to 4 dp; typed to 1-2 dp
  var MIN_MM = 0.05, MAX_MM = 200;

  var COATINGS = [
    ['altin', 'AlTiN'], ['ticn', 'TiCN'], ['tin', 'TiN'], ['bright', 'Bright'], ['uncoated', 'Bright'],
    ['fx1', 'FX1'], ['fx2', 'FX2'], ['fx3', 'FX3'], ['fx7', 'FX7'], ['nf1', 'NF1']
  ];
  // longest phrases first
  var SUBTYPES = [
    ['corner chamfer', 'Corner Chamfer'], ['chamfer mills', 'Chamfer Mills'], ['chamfer mill', 'Chamfer Mills'],
    ['micro end mills', 'Micro End Mills'], ['micro end mill', 'Micro End Mills'], ['micro', 'Micro End Mills'],
    ['drill mills', 'Drill/Mills'], ['drill mill', 'Drill/Mills'], ['drill/mill', 'Drill/Mills'],
    ['corner radius', 'Corner Radius'], ['bull nose', 'Corner Radius'], ['bullnose', 'Corner Radius'],
    ['ball nose', 'Ball Nose'], ['ballnose', 'Ball Nose'], ['ball end', 'Ball Nose'], ['ball', 'Ball Nose'],
    ['square', 'Square'], ['chamfer', 'Chamfer Mills']
  ];
  var ENDSTYLES = [['single end', 'Single End'], ['double end', 'Double End']];

  // keyword -> field prefix
  var KEYWORDS = [
    ['length of cut', 'loc'], ['overall length', 'oal'], ['flute length', 'loc'], ['corner radius', 'corner_radius'],
    ['shank', 'shank_dia'], ['shk', 'shank_dia'], ['oal', 'oal'], ['loc', 'loc'],
    ['radius', 'corner_radius'], ['rad', 'corner_radius'], ['cr', 'corner_radius'],
    ['diameter', 'cut_dia'], ['dia', 'cut_dia'], ['ø', 'cut_dia'], ['cut', 'cut_dia']
  ];
  var LABELS = { cut_dia: 'Dia', shank_dia: 'Shank', oal: 'OAL', loc: 'LOC', corner_radius: 'Radius' };

  var NUM = '(\\d+-\\d+\\/\\d+|\\d+\\/\\d+|\\d*\\.\\d+|\\d+)';
  var UNIT = '(?:\\s*(mm|inch(?:es)?|in\\b\\.?|"))?';

  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&'); }
  function cut(str, m) { return str.slice(0, m.index) + ' ' + str.slice(m.index + m[0].length); }

  function toNumber(tok) {
    var m;
    if ((m = tok.match(/^(\d+)-(\d+)\/(\d+)$/))) return +m[1] + m[2] / m[3];
    if ((m = tok.match(/^(\d+)\/(\d+)$/))) return m[1] / m[2];
    return parseFloat(tok);
  }

  function fmtIn(n) { return String(+n.toFixed(4)); }

  function take(q, table, chips, out, field) {
    for (var i = 0; i < table.length; i++) {
      var re = new RegExp('(^|[^a-z0-9])' + esc(table[i][0]) + '(?![a-z0-9])', 'i');
      var m = q.match(re);
      if (m) {
        out.push([field + ':' + table[i][1]]);
        chips.push(table[i][1]);
        // keep the leading delimiter, drop the term
        q = q.slice(0, m.index + m[1].length) + ' ' + q.slice(m.index + m[0].length);
        break;
      }
    }
    return q;
  }

  function parse(raw) {
    var q = ' ' + String(raw || '').replace(/[“”]/g, '"').trim() + ' ';
    var res = { text: String(raw || '').trim(), facetFilters: [], numericFilters: [], nums: [], chips: [] };
    // Part numbers / SKUs: leave alone.
    if (/\d-\d{3,}|^\s*[a-z]*\d{3,}[a-z0-9]*-[a-z0-9-]+\s*$/i.test(q) && !/\//.test(q)) return res;

    var facets = [], chips = [], nums = [], m;

    // flutes
    if ((m = q.match(/(^|[^\w.\/])(\d{1,2})\s*(?:flutes?|fl|f)(?![a-z0-9])/i))) {
      facets.push(['flutes:' + parseInt(m[2], 10)]);
      chips.push(parseInt(m[2], 10) + ' FL');
      q = q.slice(0, m.index + m[1].length) + ' ' + q.slice(m.index + m[0].length);
    }
    q = take(q, ENDSTYLES, chips, facets, 'end_style');
    q = take(q, COATINGS, chips, facets, 'coating');

    // sizes: keyword before the number, number before the keyword, or bare
    var kwAlt = KEYWORDS.map(function (k) { return esc(k[0]); }).join('|');
    var kwField = function (w) {
      w = w.toLowerCase();
      for (var i = 0; i < KEYWORDS.length; i++) if (KEYWORDS[i][0] === w) return KEYWORDS[i][1];
      return null;
    };
    var patterns = [
      { re: new RegExp('(^|[^a-z0-9])(' + kwAlt + ')\\.?\\s*[:=]?\\s*' + NUM + UNIT + '(?![\\w.\\/])', 'i'), kw: 2, num: 3, unit: 4 },
      { re: new RegExp('(^|[^\\w.\\/-])' + NUM + UNIT + '\\s*(' + kwAlt + ')(?![a-z0-9])', 'i'), kw: 4, num: 2, unit: 3 },
      { re: new RegExp('(^|[^\\w.\\/-])' + NUM + UNIT + '(?![\\w.\\/])', 'i'), kw: 0, num: 2, unit: 3 }
    ];
    patterns.forEach(function (p) {
      var guard = 0;
      while (guard++ < 6 && (m = q.match(p.re))) {
        var tok = m[p.num], unit = (m[p.unit] || '').toLowerCase().replace('.', '');
        var isFrac = tok.indexOf('/') > -1, hasDot = tok.indexOf('.') > -1;
        var explicitUnit = unit !== '';
        // bare integer without unit is not a size (series / part number / count)
        if (!isFrac && !hasDot && !explicitUnit) {
          if (!p.kw || !m[p.kw]) break;
        }
        var field = p.kw && m[p.kw] ? kwField(m[p.kw]) : 'cut_dia';
        var val = toNumber(tok);
        var mm = unit === 'mm';
        if (!isFinite(val)) break;
        var valMm = mm ? val : val * 25.4;
        if (valMm < MIN_MM || valMm > MAX_MM) break;
        var already = nums.some(function (n) { return n.field === field; });
        if (already) break;
        nums.push({ field: field, val: val, mm: mm });
        q = q.slice(0, m.index + m[1].length) + ' ' + q.slice(m.index + m[0].length);
      }
    });

    q = take(q, SUBTYPES, chips, facets, 'sub_type');

    nums.forEach(function (n) {
      var key = n.mm ? n.field + '_mm' : n.field + '_in';
      var tol = n.mm ? TOL_MM : TOL_IN;
      var lo = +(n.val - tol).toFixed(5), hi = +(n.val + tol).toFixed(5);
      var label = (n.field === 'cut_dia' ? 'Ø ' : LABELS[n.field] + ' ') + (n.mm ? n.val + ' mm' : fmtIn(n.val) + ' in');
      res.numericFilters.push(key + ' >= ' + lo, key + ' <= ' + hi);
      res.nums.push({ key: key, lo: lo, hi: hi, label: label });
      chips.push(label);
    });

    var leftover = q.replace(/\b(dia|diameter|end mills?|endmills?|mills?|tool|tools|with|and|x)\b/gi, ' ')
      .replace(/[Øø"]/g, ' ').replace(/\s+/g, ' ').trim();
    if (facets.length || nums.length) {
      res.text = leftover;
      res.facetFilters = facets;
      res.chips = chips;
    }
    return res;
  }

  return parse;
});
