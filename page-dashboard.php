<?php 
$context = Timber::context();
// Obtain the current user's ID
$user_id = get_current_user_id(); // Define $user_id for the current user
// First, get the current user role
$userRole = get_current_user_role();

// Check if the user role is 'none' and redirect
if ( !is_user_logged_in()) {
    $current_url = home_url( $_SERVER['REQUEST_URI'] );
    wp_redirect( esc_url_raw( add_query_arg( 'redirect_to', $current_url, home_url( '/sign-in' ) ) ) );
    exit; // Always call exit after wp_redirect
}

// Connect to the Database
include 'db_connection.php';

// Fetch all series data
$stmt = $conn->prepare("SELECT * FROM `master_series_data` WHERE catalog = 'Y' AND series IN ('1010', 'BXPS', 'BX300') ORDER BY `order`");
$stmt->execute();
$result = $stmt->get_result();

$allSeries = [];
while($row = $result->fetch_assoc()) {
    $allSeries[] = $row;
}

$series_list = array_filter($allSeries, function($series) {
    return in_array($series['series'], ['1010', 'BXPS', 'BX300']);
});





// do_shortcode function to get the map content
$map_content = do_shortcode('[display-map id="132298"]');
// Adding user role to the context
$context['userRole'] = get_current_user_role();
$context['map_content'] = $map_content;
$context['series_list'] = $series_list;
$context['new_tier'] = get_field('new_tier', 'user_'.$user_id);

// Price list downloads: live period first, then upcoming periods (see gws_dd_periods()).
$context['price_periods'] = array_values(gws_dd_periods());
$context['price_export_url'] = '/wp-admin/admin-post.php?action=gws_parts_price_export'; // relative, same as the original links
// Admin/sales per-tier chips: [tier code, big label, small label]. exemptPlus is Ewie-only
// (Tier 1 discount, then +25% added back).
$context['price_tier_chips'] = [
  ['t1',          '55% off',   'Tier 1'],
  ['t2',          '52.5% off', 'Tier 2'],
  ['t3',          '50% off',   'Tier 3'],
  ['57_5',        '57.5% off', 'MSC Industrial'],
  ['direct_30',   '30% off',   'Direct 30'],
  ['direct_42_5', '42.5% off', 'Direct 42.5'],
  ['57',          '57% off',   'REM'],
  ['pl_55',       '55% off',   'PL 55'],
  ['pl_57',       '57% off',   'PL 57'],
  ['ploem_60',    '60% off',   'PLOEM 60'],
  ['ploem_65',    '65% off',   'PLOEM 65'],
  ['exemptPlus',  'Ewie',      'Tier 1 + 25%'],
  ['default',     'List price', ''],
];
$context['dashboard_posts'] = Timber::get_posts([
  'post_type' => array('post','case_studies', 'employee_spotlight'),
  'posts_per_page' => 6,
  'post_status'    => 'publish',
  'orderby'        => 'date',
  'order'          => 'DESC',
]);
Timber::render('page-dashboard.twig', $context); 

?>