<?php
/**
 * Faceted milling tool search (Algolia). Routed from /tool-search/ by inc/algolia-search.php.
 */
$context = Timber::context();
Timber::render('tool-search.twig', $context);
