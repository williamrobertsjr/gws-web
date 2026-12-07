<?php
/**
 * Sales team email addresses.
 *
 * Edit this file when reps join, leave or change region. No code changes needed.
 * Used by gws_resolve_test_tools_recipients() in inc/gws-quote-api.php:
 * test-tools requests go to the rep's regional VP for approval (rep is CC'd),
 * and the VP forwards to the general sales inbox once approved.
 *
 * Addresses are matched case-insensitively. A rep should appear in only one list.
 */
return [

    // Regional VPs who approve test-tools requests.
    'vps' => [
        'east' => ['email' => 'justin.verburg@gwstoolgroup.com', 'name' => 'Justin Verburg'],
        'west' => ['email' => 'greg.gundrum@gwstoolgroup.com',   'name' => 'Greg Gundrum'],
    ],

    // Reps by region. Their requests go to that region's VP.
    'reps' => [
        'east' => [
            'amie.greene@gwstoolgroup.com',
            'scott.cross@gwstoolgroup.com',
            'travis@gwstoolgroup.com',
            'brian.mroz@gwstoolgroup.com',
            'alex.meerovich@gwstoolgroup.com',
            'cody.vancamp@gwstoolgroup.com',
            'justin.phelps@gwstoolgroup.com',
            'mike.littlejohn@gwstoolgroup.com',
            'robert.redden@gwstoolgroup.com',
            'lawrence.stenger@gwstoolgroup.com',
            'dan@durrie.com',
            'jason.a.davis@gwstoolgroup.com',
        ],
        'west' => [
            'taylor.smale@gwstoolgroup.com',
            'kent.carlsen@gwstoolgroup.com',
            'Kent@gwstoolgroup.com',
            'brian.villa@gwstoolgroup.com',
            'philip.fossee@gwstoolgroup.com',
            'cesar.vazquez@gwstoolgroup.com',
            'modesto.morales_c@gwstoolgroup.com',
            'modesto.morales_c@gwstoolgroup.com',
            'jarrett.stair@gwstoolgroup.com',
            'jacob.furnace@gwstoolgroup.com',
            'ricardo.corral@gwstoolgroup.com',
            'phil.saltness@gwstoolgroup.com',
            'jim.fite@gwstoolgroup.com',
            'thad.riesenbeck@gwstoolgroup.com',
        ],
    ],

    // Not tied to a region: requests go to both VPs.
    'national_accounts' => [
        'ryan.morin@gwstoolgroup.com',
        'shea.gibson@gwstoolgroup.com',
    ],

    // Used when the requester is a VP (avoids sending to themselves).
    'general_inbox' => ['email' => 'sales@gwstoolgroup.com', 'name' => 'GWS Tool Group'],

    // Used when the requester isn't listed above, for manual routing.
    'fallback' => ['email' => 'billy.roberts@gwstoolgroup.com', 'name' => 'Billy Roberts'],
];
