<?php

return [
    'sources' => [
        [
            'host' => 'rotate.aprs2.net',
            'port' => 14580,
            'filter' => 'r/52/05/300',
            'callsign' => 'pc7x',
            'passcode' => '-1',
        ],
        [
            'host' => 'rotate.aprs2.net',
            'port' => 14580,
            'filter' => 'r/12/-69/165',
            'callsign' => 'pc7x',
            'passcode' => '-1',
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
    'flushIntervalMilliseconds' => 200,
    'allowedOrigins' => ['*'],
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
