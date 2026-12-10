<?php
/**
 * Algolia indexing for catalog data (new ISO 13399 tables: product_core + <type>_attributes).
 *
 * Milling is the first tool type. Records are CATALOG data only: no prices, discounts,
 * stock or customer data (Sandvik data-classification rule: this is a public,
 * client-side-searchable index).
 *
 * Credentials come from wp-config.php constants (never stored in the theme):
 *   ALGOLIA_APP_ID, ALGOLIA_ADMIN_API_KEY (server only), ALGOLIA_SEARCH_ONLY_API_KEY (browser)
 * Index name is an optional constant GWS_ALGOLIA_MILLING_INDEX, default below.
 *
 * WP-CLI:
 *   wp gws-algolia milling                      dry run (default): counts, field fill rates, samples
 *   wp gws-algolia milling --out=/path/x.jsonl  also write the records to a file
 *   wp gws-algolia milling --push               send records to Algolia (replaceAllObjects)
 *   wp gws-algolia configure                    apply index settings and synonyms
 */

if (!defined('ABSPATH')) exit;

const GWS_ALGOLIA_DEFAULT_MILLING_INDEX = 'gws_staging_milling';

function gws_algolia_milling_index(): string {
    return defined('GWS_ALGOLIA_MILLING_INDEX') ? GWS_ALGOLIA_MILLING_INDEX : GWS_ALGOLIA_DEFAULT_MILLING_INDEX;
}

function gws_algolia_client(): ?\Algolia\AlgoliaSearch\Api\SearchClient {
    static $client = null, $checked = false;
    if ($checked) return $client;
    $checked = true;
    $app = defined('ALGOLIA_APP_ID') ? ALGOLIA_APP_ID : '';
    $key = defined('ALGOLIA_ADMIN_API_KEY') ? ALGOLIA_ADMIN_API_KEY : '';
    if ($app === '' || $key === '') return null;
    return $client = \Algolia\AlgoliaSearch\Api\SearchClient::create($app, $key);
}

function gws_algolia_num($v, int $dp = 4): ?float {
    return ($v === null || $v === '') ? null : round((float) $v, $dp);
}

/** One search record from a joined product_core + milling_attributes row. */
function gws_algolia_milling_record(object $r, ?int $post_id): array {
    $desc = html_entity_decode((string) $r->PART_DESCRIPTION, ENT_QUOTES, 'UTF-8');
    $url = $post_id ? get_permalink($post_id) : null;
    $thumb = $post_id ? get_post_thumbnail_id($post_id) : 0;
    $image = $thumb ? wp_get_attachment_image_url($thumb, 'medium') : null;
    $rec = [
        'objectID'     => $r->PART,
        'sku'          => $r->PART,
        'title'        => $desc,
        // "Ø" is not typeable; searchable copy with "dia"/"diameter" so `dia .250` finds Ø.250
        'search_text'  => str_replace('Ø', 'dia diameter ', $desc),
        'url'          => $url ?: null,
        'image'        => $image ?: null,
        'series'       => $r->SERIES,
        'family'       => $r->FAMILY,
        'brand'        => $r->BRAND,
        'tool_type'    => $r->TOOL_TYPE,
        'sub_type'     => $r->SUB_TYPE,
        'coating'      => $r->COATING ?: null,
        'end_style'    => $r->TSYC ?: null,
        'flutes'       => $r->NOF !== null ? (int) $r->NOF : null,
        'helix_angle'  => gws_algolia_num($r->FHA),
        'helix'        => $r->FHA_DISPLAY ?: null,
        'native_unit'  => strtolower((string) $r->NATIVE_UNIT_SYSTEM),
        'cut_dia_mm'   => gws_algolia_num($r->DC),   'cut_dia_in'   => gws_algolia_num($r->DC_IN, 6),   'cut_dia'   => $r->DC_DISPLAY,
        'shank_dia_mm' => gws_algolia_num($r->DMM),  'shank_dia_in' => gws_algolia_num($r->DMM_IN, 6),  'shank_dia' => $r->DMM_DISPLAY,
        'oal_mm'       => gws_algolia_num($r->OAL),  'oal_in'       => gws_algolia_num($r->OAL_IN, 6),  'oal'       => $r->OAL_DISPLAY,
        'loc_mm'       => gws_algolia_num($r->LCF),  'loc_in'       => gws_algolia_num($r->LCF_IN, 6),  'loc'       => $r->LCF_DISPLAY,
        'corner_radius_mm' => gws_algolia_num($r->RE), 'corner_radius_in' => gws_algolia_num($r->RE_IN, 6), 'corner_radius' => $r->RE_DISPLAY,
        'reach_mm'     => gws_algolia_num($r->LPR),  'reach_in'     => gws_algolia_num($r->LPR_IN, 6),  'reach'     => $r->LPR_DISPLAY,
        'neck_dia_mm'  => gws_algolia_num($r->DN),   'neck_dia'     => $r->DN_DISPLAY,
        'weldon_flat'  => $r->HAS_WELDON_FLAT === null ? null : (bool) $r->HAS_WELDON_FLAT,
        'in_catalog'   => (bool) $r->IS_IN_CATALOG,
    ];
    return array_filter($rec, fn($v) => $v !== null && $v !== '');
}

/** All web-visible milling records. $limit 0 = all. */
function gws_algolia_milling_records(int $limit = 0): array {
    global $wpdb;
    $sql = "SELECT p.*, a.DN, a.DN_DISPLAY, a.HAS_WELDON_FLAT, pm.post_id
              FROM product_core p
              LEFT JOIN milling_attributes a ON a.PART = p.PART
              LEFT JOIN {$wpdb->postmeta} pm ON pm.meta_key = '_sku' AND pm.meta_value = p.PART
             WHERE p.TOOL_TYPE = 'MILLING' AND p.IS_WEB_VISIBLE = 1
             ORDER BY p.PART" . ($limit > 0 ? ' LIMIT ' . (int) $limit : '');
    $out = [];
    foreach ($wpdb->get_results($sql) as $row) {
        $out[] = gws_algolia_milling_record($row, $row->post_id ? (int) $row->post_id : null);
    }
    return $out;
}

function gws_algolia_configure_milling(): void {
    $client = gws_algolia_client();
    if (!$client) return;
    $idx = gws_algolia_milling_index();
    $client->setSettings($idx, [
        'searchableAttributes' => [
            'sku',
            'search_text',
            'series',
            'sub_type',
            'coating',
            'end_style',
            'family,brand',
        ],
        'attributesForFaceting' => [
            'searchable(series)', 'sub_type', 'coating', 'end_style', 'flutes', 'native_unit',
            'cut_dia_in', 'cut_dia_mm', 'shank_dia_in', 'shank_dia_mm', 'weldon_flat',
            // display-string facets for the results page sidebar
            'cut_dia', 'shank_dia', 'loc', 'oal', 'corner_radius',
        ],
        'customRanking' => ['asc(cut_dia_mm)', 'asc(oal_mm)'],
        'paginationLimitedTo' => 10000,
        'attributesToRetrieve' => ['*'],
        'unretrievableAttributes' => ['search_text'],
    ]);
    $client->saveSynonyms($idx, [
        ['objectID' => 'syn-dia',     'type' => 'synonym', 'synonyms' => ['dia', 'diameter', 'ø']],
        ['objectID' => 'syn-endmill', 'type' => 'synonym', 'synonyms' => ['endmill', 'end mill']],
        ['objectID' => 'syn-ball',    'type' => 'synonym', 'synonyms' => ['ball nose', 'ballnose', 'ball end']],
        ['objectID' => 'syn-corner',  'type' => 'synonym', 'synonyms' => ['corner radius', 'corner rad', 'bull nose', 'bullnose']],
        ['objectID' => 'syn-loc',     'type' => 'synonym', 'synonyms' => ['loc', 'length of cut', 'flute length']],
        ['objectID' => 'syn-oal',     'type' => 'synonym', 'synonyms' => ['oal', 'overall length']],
        ['objectID' => 'syn-shk',     'type' => 'synonym', 'synonyms' => ['shk', 'shank']],
        // standard chemistries only; branded codes (FX1..FX7, NF1) are not aliased
        ['objectID' => 'syn-tin',     'type' => 'synonym', 'synonyms' => ['tin', 'titanium nitride']],
        ['objectID' => 'syn-altin',   'type' => 'synonym', 'synonyms' => ['altin', 'aluminum titanium nitride']],
        ['objectID' => 'syn-ticn',    'type' => 'synonym', 'synonyms' => ['ticn', 'titanium carbonitride']],
    ], null, true);
}

/**
 * Header search-as-you-type dropdown (browser talks to Algolia with the SEARCH-ONLY key).
 * Off unless ALGOLIA_APP_ID and ALGOLIA_SEARCH_ONLY_API_KEY are defined, so an environment
 * without those constants (e.g. production) is unaffected.
 */
add_action('wp_enqueue_scripts', function () {
    if (!defined('ALGOLIA_APP_ID') || !defined('ALGOLIA_SEARCH_ONLY_API_KEY') || !ALGOLIA_SEARCH_ONLY_API_KEY) return;
    $dir = get_template_directory();
    $uri = get_template_directory_uri();
    $v = function (string $rel) use ($dir) { return filemtime($dir . $rel); };

    wp_enqueue_style('gws-algolia-search', $uri . '/assets/css/gws-algolia-search.css', [], $v('/assets/css/gws-algolia-search.css'));
    wp_enqueue_script('gws-algolia-query-parser', $uri . '/assets/js/gws-algolia-query-parser.js', [], $v('/assets/js/gws-algolia-query-parser.js'), true);
    wp_enqueue_script('gws-algolia-search', $uri . '/assets/js/gws-algolia-search.js', ['gws-algolia-query-parser'], $v('/assets/js/gws-algolia-search.js'), true);
    wp_localize_script('gws-algolia-search', 'gwsAlgoliaConfig', [
        'appId'     => ALGOLIA_APP_ID,
        'searchKey' => ALGOLIA_SEARCH_ONLY_API_KEY,
        'index'     => gws_algolia_milling_index(),
        'resultsUrl' => home_url('/tool-search/'),
        'siteSearchUrl' => home_url('/'),
    ]);

    if (get_query_var('gws_tool_search')) {
        wp_enqueue_script('gws-algolia-results', $uri . '/assets/js/gws-algolia-results.js', ['gws-algolia-query-parser'], $v('/assets/js/gws-algolia-results.js'), true);
    }
});

/**
 * Faceted results page at /tool-search/ (no WP page needed): rewrite rule + template_include.
 * Independent of FacetWP and WooCommerce attributes; reads only the Algolia index.
 */
add_action('init', function () {
    add_rewrite_rule('^tool-search/?$', 'index.php?gws_tool_search=1', 'top');
    // one-time self-healing flush so a deploy does not need a manual `wp rewrite flush`
    if (get_option('gws_tool_search_rewrite') !== '1') {
        flush_rewrite_rules(false);
        update_option('gws_tool_search_rewrite', '1', true);
    }
});
add_filter('query_vars', function ($v) { $v[] = 'gws_tool_search'; return $v; });
add_filter('template_include', function ($tpl) {
    if (!get_query_var('gws_tool_search')) return $tpl;
    if (!defined('ALGOLIA_APP_ID') || !defined('ALGOLIA_SEARCH_ONLY_API_KEY')) return $tpl;
    global $wp_query;
    $wp_query->is_404 = false;
    status_header(200);
    return get_template_directory() . '/tool-search.php';
});
add_filter('wp_robots', function ($r) {
    if (get_query_var('gws_tool_search')) { $r['noindex'] = true; $r['follow'] = true; }
    return $r;
});
add_filter('pre_get_document_title', function ($t) {
    return get_query_var('gws_tool_search') ? 'Milling Tool Search | GWS Tool Group' : $t;
});

if (defined('WP_CLI') && WP_CLI) {
    WP_CLI::add_command('gws-algolia', function (array $args, array $assoc) {
        $cmd = $args[0] ?? '';
        if ($cmd === 'configure') {
            if (!gws_algolia_client()) WP_CLI::error('ALGOLIA_APP_ID / ALGOLIA_ADMIN_API_KEY not set.');
            gws_algolia_configure_milling();
            WP_CLI::success('Settings and synonyms applied to ' . gws_algolia_milling_index());
            return;
        }
        if ($cmd !== 'milling') WP_CLI::error('Usage: wp gws-algolia milling [--push] [--out=file] [--limit=N] | configure');
        $records = gws_algolia_milling_records((int) ($assoc['limit'] ?? 0));
        $n = count($records);
        WP_CLI::log("Index: " . gws_algolia_milling_index() . " | records: $n");
        $fill = [];
        foreach ($records as $r) foreach ($r as $k => $v) $fill[$k] = ($fill[$k] ?? 0) + 1;
        $rows = [];
        foreach ($fill as $k => $c) $rows[] = ['field' => $k, 'filled' => $c, 'pct' => round($c * 100 / max($n, 1), 1)];
        WP_CLI\Utils\format_items('table', $rows, ['field', 'filled', 'pct']);
        $json = array_map(fn($r) => wp_json_encode($r, JSON_UNESCAPED_UNICODE), $records);
        $bytes = array_map('strlen', $json);
        WP_CLI::log('Record size: avg ' . (int) (array_sum($bytes) / max($n, 1)) . ' B, max ' . max($bytes ?: [0]) . ' B (Algolia limit 10 KB on most plans)');
        foreach ([0, (int) ($n / 2), $n - 1] as $i) if (isset($json[$i])) WP_CLI::log("Sample #$i: " . $json[$i]);
        if (!empty($assoc['out'])) { file_put_contents($assoc['out'], implode("\n", $json) . "\n"); WP_CLI::log("Wrote {$assoc['out']}"); }
        if (isset($assoc['push'])) {
            $client = gws_algolia_client();
            if (!$client) WP_CLI::error('ALGOLIA_APP_ID / ALGOLIA_ADMIN_API_KEY not set.');
            $client->replaceAllObjects(gws_algolia_milling_index(), $records);
            WP_CLI::success("Pushed $n records to " . gws_algolia_milling_index());
        } else {
            WP_CLI::log('DRY RUN: nothing sent to Algolia. Add --push to send.');
        }
    });
}
