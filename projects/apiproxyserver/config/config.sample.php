<?php

// Shared deployment settings generated from the deployment profile override
// these values through config/deployment.json when that file is present.
return [
    // APRS-IS ingest sources use receive-only login (passcode -1) with the
    // configured callsign and filters. Keep filters broad enough to include
    // QRV/QRT packets.
    'sources' => [
        [
            'host' => 'rotate.aprs2.net',
            'port' => 14580,
            'filter' => 'r/52/05/300',
            'callsign' => 'pc7x',
        ],
        [
            'host' => 'rotate.aprs2.net',
            'port' => 14580,
            'filter' => 'r/12/-69/165',
            'callsign' => 'pc7x',
        ],
    ],
    'storagePath' => dirname(__DIR__) . '/var/aprs-state.json',
    'heartbeatSeconds' => 5,
    'ssePollMicroseconds' => 500000,
    'sseMaxDurationSeconds' => 25,
    'ringBufferSize' => 500,
    'stationExpiryMilliseconds' => 900000,
    'connectTimeoutSeconds' => 5,
    'sourceIdleTimeoutSeconds' => 300,
    'sourceMaxAgeSeconds' => 21600,
    'reconnectBackoffSeconds' => 5,
    'reconnectBackoffMaximumSeconds' => 60,
    'maxTrackPositionsPerStation' => 720,
    'minimumWaypointChangeMeters' => 20,
    'waypointAppendDistanceMeters' => 50,
    'maxWaypointJumpMeters' => 3000,
    'flushIntervalMilliseconds' => 200,

    // Official origins allowed for CORS and matching Referer headers. Keep the
    // official HAMNET and GenXdev hosts here when the server is used as a
    // DNS-failover origin for those hosts.
    'allowedOrigins' => [
        'https://pi2nos.hamnet.nl/',
        'https://pi3utr.hamnet.nl/',
        'https://source-repeaters.genxdev.net/',
        'https://repeaters.genxdev.net/',
    ],
    'allowedReferers' => [
        'https://pi2nos.hamnet.nl/',
        'https://pi3utr.hamnet.nl/',
        'https://source-repeaters.genxdev.net/',
        'https://repeaters.genxdev.net/',
    ],

    // Repeaters proxied by this API server. The longest matching prefix wins.
    'apiRepeaters' => [
        'pi2nos' => [
            'prefix' => '/pi2nos/',
            'upstream' => 'https://pi2nos.hamnet.nl/',
        ],
        'pi3utr' => [
            'prefix' => '/pi3utr/',
            'upstream' => 'https://pi3utr.hamnet.nl/',
        ],
    ],

    // Edge-style disk cache for profile/metadata/history/audio responses.
    'cache' => [
        'enabled' => true,
        'path' => dirname(__DIR__) . '/var/cache',
        'profileTtlSeconds' => 300,
        'metadataTtlSeconds' => 300,
        'apiTtlSeconds' => 10,
        'historyIndexTtlSeconds' => 30,
        'historyRecentTtlSeconds' => 10,
        'historyFrozenTtlSeconds' => 2592000,
        'audioWindowSeconds' => 28800,
        'cleanupIntervalSeconds' => 300,
    ],

    // Internal relay daemon for shared live SSE and FLV fan-out.
    'relay' => [
        'listen' => '127.0.0.1:8098',
        'statePath' => dirname(__DIR__) . '/var/live-events-state.json',
        'heartbeatSeconds' => 15,
        'upstreamIdleTimeoutSeconds' => 45,
        'reconnectBackoffSeconds' => 1,
        'reconnectBackoffMaximumSeconds' => 30,
        'idleGraceSeconds' => 60,
        'persistIntervalSeconds' => 2,
        'liveMaxClientBufferedBytes' => 262144,
        'flvMaxClientBufferedBytes' => 524288,
        'flvUpstreamConnectTimeoutSeconds' => 10,
    ],

    'bannedAPRSStationsFile' => __DIR__ . '/bannedAPRSStations.json',
    'bannedAPRSTrackStationsFile' => __DIR__ . '/bannedAPRSTrackStations.json',
    'repeaters' => [
        'pi2nos' => [
            'qrRules' => [
                ['frequency' => '430.125', 'required' => ['VOICE'], 'forbidden' => ['0.0000MHz'], 'alternate' => ['pi2nos'], 'excludeCallsigns' => ['PI2NOS']],
                ['alternate' => ['pj2nos'], 'excludeCallsigns' => ['PI2NOS', 'PJ2NOS']],
            ],
        ],
        'pi6nos' => [
            'qrRules' => [
                ['frequency' => '1298.3750', 'required' => ['VOICE'], 'alternate' => ['pi6nos'], 'excludeCallsigns' => ['PI6NOS']],
            ],
        ],
        'pi3utr' => [
            'qrRules' => [
                ['frequency' => '145.575', 'required' => ['VOICE'], 'forbidden' => ['0.0000MHz'], 'alternate' => ['pi3utr'], 'excludeCallsigns' => ['PI3UTR']],
            ],
        ],
        'pi3goe' => [
            'qrRules' => [
                ['alternate' => ['pi3goe'], 'excludeCallsigns' => ['PI3GOE']],
            ],
        ],
        'pi1dft' => [
            'qrRules' => [
                ['alternate' => ['pi1dft'], 'excludeCallsigns' => ['PI1DFT']],
            ],
        ],
        'meetnet' => [
            'qrRules' => [
                ['alternate' => ['meetnet'], 'excludeCallsigns' => ['MEETNET']],
            ],
        ],
        'pi2non' => [
            'qrRules' => [
                ['frequency' => '430.275', 'required' => ['VOICE'], 'forbidden' => ['0.0000MHz', 'www.coversity.nl'], 'alternate' => ['pi2non'], 'excludeCallsigns' => ['PI2NON']],
            ],
        ],
    ],
];
