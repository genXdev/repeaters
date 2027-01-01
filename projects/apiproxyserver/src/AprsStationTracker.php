<?php

require_once __DIR__ . '/AprsPacketParser.php';

class AprsStationTracker
{
    private array $config;
    private int $trackedLifetimeMs = 64800000;
    private int $stationExpiryMs = 900000;
    private int $longQrvExpiryMs = 25200000;
    private int $maxTrackPositions = 720;
    private float $minimumWaypointChangeMeters = 20.0;
    private float $waypointAppendDistanceMeters = 50.0;
    private float $maxWaypointJumpMeters = 3000.0;

    public function __construct(array $config)
    {
        $this->config = $config;
        $this->stationExpiryMs = (int) ($config['stationExpiryMilliseconds'] ?? $this->stationExpiryMs);
        $this->maxTrackPositions = max(10, (int) ($config['maxTrackPositionsPerStation'] ?? $this->maxTrackPositions));
        $this->minimumWaypointChangeMeters = max(0.0, (float) ($config['minimumWaypointChangeMeters'] ?? $this->minimumWaypointChangeMeters));
        $this->waypointAppendDistanceMeters = max(0.0, (float) ($config['waypointAppendDistanceMeters'] ?? $this->waypointAppendDistanceMeters));
        $this->maxWaypointJumpMeters = max(0.0, (float) ($config['maxWaypointJumpMeters'] ?? $this->maxWaypointJumpMeters));
        $this->loadBannedList('bannedAPRSStations', 'bannedAPRSStationsFile');
        $this->loadBannedList('bannedAPRSTrackStations', 'bannedAPRSTrackStationsFile');
        $this->config['bannedAPRSStations'] = array_values(array_map(
            fn($value): string => strtoupper(trim((string) $value)),
            $this->config['bannedAPRSStations']
        ));
        $this->config['bannedAPRSTrackStations'] = array_values(array_map(
            fn($value): string => strtoupper(trim((string) $value)),
            $this->config['bannedAPRSTrackStations']
        ));
    }

    private function loadBannedList(string $configKey, string $fileConfigKey): void
    {
        if (isset($this->config[$configKey]) && is_array($this->config[$configKey])) {
            return;
        }

        $path = $this->config[$fileConfigKey] ?? null;
        if (!is_string($path) || $path === '' || !file_exists($path)) {
            $this->config[$configKey] = [];
            return;
        }

        $decoded = json_decode((string) file_get_contents($path), true);
        $this->config[$configKey] = is_array($decoded) ? $decoded : [];
    }

    public function emptyState(): array
    {
        $qrv = [];
        foreach (array_keys($this->config['repeaters'] ?? []) as $repeater) {
            $qrv[$repeater] = [];
        }
        return ['qrv' => $qrv, 'tracked' => [], 'echolink' => []];
    }

    public function processLine(string $line, array &$trackerState, float $nowMs, ?bool &$changed = null): array
    {
        $changed = false;
        $line = preg_replace('/[\x80-\xFF]/', '?', $line);
        $line = rtrim($line, "\r\n");

        if (str_starts_with(strtoupper($line), 'ER-')) {
            return [];
        }

        $headerEnd = strpos($line, '>');
        if ($headerEnd === false || $headerEnd <= 1 || $headerEnd >= 15) {
            return [];
        }

        $callsign = substr($line, 0, $headerEnd);
        $lowerLine = strtolower($line);
        $events = [];
        $isQrt = strpos($lowerLine, 'qrt ') !== false || strpos($lowerLine, ' qrt') !== false;

        foreach ($this->config['repeaters'] ?? [] as $repeater => $repeaterConfig) {
            if (!isset($trackerState['qrv'][$repeater])) {
                $trackerState['qrv'][$repeater] = [];
            }

            foreach ($repeaterConfig['qrRules'] ?? [] as $rule) {
                if (!$this->matchesQrRule($rule, $line, $callsign)) continue;

                if ($isQrt) {
                    if ($this->updateQrvStation($trackerState['qrv'][$repeater], $callsign, $nowMs, true)) {
                        $events[] = ['event' => 'Proxy:qrtStation', 'station' => $callsign, 'repeater' => $repeater];
                        $changed = true;
                    }
                } else {
                    if ($this->updateQrvStation($trackerState['qrv'][$repeater], $callsign, $nowMs, false)) {
                        $events[] = ['event' => 'Proxy:qrvStation', 'station' => $callsign, 'repeater' => $repeater];
                        $changed = true;
                    }
                }
            }
        }

        $decodedPacket = null;
        $packetType = PacketDecoder::decodePacket($line, $decodedPacket);
        $this->processAprsPacket($trackerState, $callsign, $decodedPacket, $packetType, $nowMs, $events, $changed);

        return $events;
    }

    private function processAprsPacket(array &$trackerState, string $headerCallsign, ?AprsPacketBase $decodedPacket, int $packetType, float $nowMs, array &$events, bool &$changed): void
    {
        if ($packetType !== AprsPacketTypes::Position || $decodedPacket === null || !($decodedPacket instanceof PositionPacket)) {
            return;
        }

        if (!$decodedPacket->isMobileStation() && !$this->isQrvStation($trackerState, $decodedPacket->Station)) {
            return;
        }

        $newPosition = [
            'alt' => $decodedPacket->Alt,
            'crs' => $decodedPacket->Crs,
            'lat' => $decodedPacket->Lat,
            'lon' => $decodedPacket->Lon,
            'mom' => $decodedPacket->Mom,
            'spd' => $decodedPacket->Spd,
            'symA' => $decodedPacket->SymA,
            'symC' => $decodedPacket->SymC,
            'symO' => $decodedPacket->SymO,
            'repl' => false,
        ];

        if ($this->isNorthSeaRestrictedArea($decodedPacket->Lat, $decodedPacket->Lon) ||
            in_array($this->upperCallsignNoSsid($headerCallsign), $this->config['bannedAPRSStations'], true)) {
            return;
        }

        $changed = true;

        $reset = false;
        if ($this->updateTrackedStationPositions(
            $trackerState['tracked'],
            $decodedPacket->Station,
            $newPosition,
            $nowMs,
            $decodedPacket->isMobileTrackSymbol(),
            $reset)) {
            $event = ['event' => 'Proxy:trackUpdate', 'station' => $decodedPacket->Station, 'pos' => $newPosition];
            if ($reset) $event['reset'] = true;
            $events[] = $event;
        }
    }

    private function matchesQrRule(array $rule, string $line, string $callsign): bool
    {
        $excludeCallsigns = $rule['excludeCallsigns'] ?? (isset($rule['excludeCallsign']) ? [$rule['excludeCallsign']] : []);

        foreach ($excludeCallsigns as $excludeCallsign) {
            if ($excludeCallsign !== '' && stripos($callsign, (string) $excludeCallsign) !== false) {
                return false;
            }
        }

        $matches = false;
        $frequency = $rule['frequency'] ?? '';
        $required = $rule['required'] ?? [];
        $forbidden = $rule['forbidden'] ?? [];
        $alternate = $rule['alternate'] ?? [];

        if ($frequency !== '' && stripos($line, (string) $frequency) !== false) {
            $matches = true;
            foreach ($required as $needle) {
                if (stripos($line, (string) $needle) === false) {
                    $matches = false;
                    break;
                }
            }
            foreach ($forbidden as $needle) {
                if (stripos($line, (string) $needle) !== false) {
                    $matches = false;
                    break;
                }
            }
        }

        if (!$matches) {
            foreach ($alternate as $needle) {
                if (stripos($line, (string) $needle) !== false) {
                    $matches = true;
                    break;
                }
            }
        }

        return $matches;
    }

    private function isQrvStation(array $trackerState, string $callsign): bool
    {
        foreach ($trackerState['qrv'] as $stations) {
            foreach ($stations as $qrvStation) {
                if (strcasecmp($qrvStation['call'], $callsign) === 0) return true;
            }
        }
        return false;
    }

    public function cleanup(array &$trackerState, float $nowMs): bool
    {
        $changed = false;

        foreach ($trackerState['qrv'] as $repeater => &$stations) {
            foreach ($stations as $index => $station) {
                $age = $station['mom'] - $station['mom0'];
                $remove = $age > $this->trackedLifetimeMs
                    ? $station['mom'] < $nowMs - $this->longQrvExpiryMs
                    : $station['mom'] < $nowMs - $this->stationExpiryMs;
                if ($remove) {
                    unset($stations[$index]);
                    $changed = true;
                }
            }
            $stations = array_values($stations);
        }
        unset($stations);

        $duetime60 = $nowMs - 3600000;
        $duetime30 = $nowMs - $this->stationExpiryMs;
        $duetime7h = $nowMs - $this->longQrvExpiryMs;
        $tracked = [];

        foreach ($trackerState['tracked'] as $station) {
            $call = $station['call'];
            $i2 = strpos($call, '-');
            if ($i2 !== false && $i2 > 0 && $i2 >= strlen($call) - 3) {
                $call = substr($call, 0, $i2);
            }
            $base = strtoupper(trim($call));

            if (in_array($base, $this->config['bannedAPRSStations'], true) || ($station['mom'] - $station['mom0']) > $this->trackedLifetimeMs) {
                if ($station['mom'] < $duetime7h) {
                    $changed = true;
                    continue;
                }
            } else {
                if ($station['mom'] < $duetime30) {
                    $changed = true;
                    continue;
                }
            }

            $filter = in_array($base, $this->config['bannedAPRSTrackStations'], true);
            $positions = $station['pos'] ?? [];
            for ($i3 = count($positions) - 2; $i3 >= 0; $i3--) {
                $pos = $positions[$i3];
                if ($filter ||
                    $this->isNorthSeaRestrictedArea((float) ($pos['lat'] ?? 0), (float) ($pos['lon'] ?? 0)) ||
                    ($pos['mom'] ?? 0) < $duetime60) {
                    array_splice($positions, $i3, 1);
                    $changed = true;
                }
            }
            $station['pos'] = $positions;

            $beforeCount = count($station['pos']);
            $station = $this->sanitizeTrack($station);
            if (count($station['pos']) !== $beforeCount) $changed = true;
            $tracked[] = $station;
        }

        $trackerState['tracked'] = $tracked;
        return $changed;
    }

    public function buildSnapshot(array $trackerState, float $nowMs): array
    {
        $qrvList = [];
        foreach ($trackerState['qrv'] as $repeater => $stations) {
            foreach ($stations as $station) {
                $base = $this->upperCallsignNoSsid($station['call']);
                if (in_array($base, $this->config['bannedAPRSStations'], true)) continue;
                if ($station['mom'] < $nowMs - $this->stationExpiryMs) continue;
                if (($station['mom'] - $station['mom0']) >= $this->trackedLifetimeMs) continue;
                $key = $repeater . '|' . strtoupper($station['call']);
                $qrvList[$key] = [
                    'call' => $station['call'],
                    'mom' => $station['mom'],
                    'mom0' => $station['mom0'],
                    'repeater' => $repeater
                ];
            }
        }

        $trackedList = [];
        foreach ($trackerState['tracked'] as $station) {
            $call = $station['call'];
            $i2 = strpos($call, '-');
            if ($i2 !== false && $i2 > 0 && $i2 >= strlen($call) - 3) {
                $call = substr($call, 0, $i2);
            }
            $base = strtoupper(trim($call));

            if (in_array($base, $this->config['bannedAPRSStations'], true) ||
                in_array($base, $this->config['bannedAPRSTrackStations'], true)) {
                continue;
            }

            $filtered = false;
            foreach ($station['pos'] as $position) {
                if ($this->isNorthSeaRestrictedArea($position['lat'], $position['lon'])) {
                    $filtered = true;
                    break;
                }
            }

            if ($filtered) continue;
            if ($station['mom'] < $nowMs - $this->stationExpiryMs) continue;
            if (($station['mom'] - $station['mom0']) >= $this->trackedLifetimeMs) continue;
            $trackedList[] = $this->sanitizeTrack($station);
        }

        return [
            'event' => 'Proxy:stationList',
            'echolinkList' => array_values($trackerState['echolink'] ?? []),
            'aprsQrvList' => array_values($qrvList),
            'aprsTrackedList' => $trackedList,
        ];
    }

    private function updateQrvStation(array &$stations, string $callsign, float $nowMs, bool $remove): bool
    {
        $upper = strtoupper($callsign);
        if (in_array($this->upperCallsignNoSsid($callsign), $this->config['bannedAPRSStations'], true)) {
            return false;
        }

        for ($i = count($stations) - 1; $i >= 0; $i--) {
            $station = $stations[$i];
            if (strtoupper($station['call']) === $upper) {
                $station['call'] = $upper;
                $station['mom'] = $nowMs;
                array_splice($stations, $i, 1);
                $tooOldToDelete = ($station['mom'] - $station['mom0']) > $this->trackedLifetimeMs;

                if (!$remove || $tooOldToDelete) {
                    $stations[] = $station;
                    return !$tooOldToDelete;
                }

                return !$tooOldToDelete;
            }
        }

        if (!$remove) {
            $stations[] = ['call' => $upper, 'mom' => $nowMs, 'mom0' => $nowMs];
            return true;
        }

        return false;
    }

    private function updateTrackedStationPositions(
        array &$list,
        string $callsign,
        array &$newPosition,
        float $nowMs,
        bool $isMobileTrack,
        ?bool &$reset = null
    ): bool
    {
        $reset = false;

        for ($i = count($list) - 1; $i >= 0; $i--) {
            if ($list[$i]['call'] !== $callsign) continue;

            $positions = &$list[$i]['pos'];
            if (count($positions) === 0) continue;
            $last = $positions[count($positions) - 1];
            if (!$this->sameSymbolType($last, $newPosition)) continue;

            $list[$i]['mom'] = $nowMs;

            if ($this->isNorthSeaRestrictedArea($newPosition['lat'], $newPosition['lon'])) {
                return false;
            }

            $filtered = [];
            foreach ($positions as $position) {
                if ($this->sameSymbolType($position, $newPosition)) {
                    $filtered[] = $position;
                }
            }
            if (count($filtered) !== count($positions)) {
                $positions = $filtered;
            }

            if (!$isMobileTrack) {
                $positions = [$newPosition];
                $reset = true;
                return ($list[$i]['mom'] - $list[$i]['mom0']) < $this->trackedLifetimeMs;
            }

            $distanceMeters = $this->distanceMeters($last['lat'], $last['lon'], $newPosition['lat'], $newPosition['lon']);
            if ($this->maxWaypointJumpMeters > 0 && $distanceMeters > $this->maxWaypointJumpMeters) {
                $positions = [$newPosition];
                $reset = true;
                return ($list[$i]['mom'] - $list[$i]['mom0']) < $this->trackedLifetimeMs;
            }

            $durationSeconds = ($newPosition['mom'] - $last['mom']) / 1000.0;

            if ($durationSeconds > 0.0) {
                $speedKmh = ($distanceMeters / $durationSeconds) * 3.6;
                if ($speedKmh > 1600.0) {
                    return false;
                }
            }

            $append = $distanceMeters >= $this->waypointAppendDistanceMeters;
            if (!$append && $distanceMeters >= $this->minimumWaypointChangeMeters && count($positions) === 1) {
                $append = true;
            }
            if (!$append && $distanceMeters >= $this->minimumWaypointChangeMeters && count($positions) >= 2) {
                $beforeLast = $positions[count($positions) - 2];
                $append = $this->distanceMeters($beforeLast['lat'], $beforeLast['lon'], $newPosition['lat'], $newPosition['lon']) >= $this->waypointAppendDistanceMeters;
            }

            if ($append) {
                $positions[] = $newPosition;
            } else {
                $positions[count($positions) - 1] = $newPosition;
                $newPosition['repl'] = true;
            }

            if (count($positions) > $this->maxTrackPositions) {
                $positions = array_slice($positions, -$this->maxTrackPositions);
            }

            return ($list[$i]['mom'] - $list[$i]['mom0']) < $this->trackedLifetimeMs;
        }

        $list[] = [
            'call' => $callsign,
            'mom' => $nowMs,
            'mom0' => $nowMs,
            'pos' => [$newPosition],
        ];
        return true;
    }

    private function sanitizeTrack(array $station): array
    {
        $positions = $station['pos'] ?? [];
        if (count($positions) <= 1) return $station;

        $last = $positions[count($positions) - 1];
        if (!PositionPacket::isMobileTrackCode((int) ($last['symC'] ?? 0), (bool) ($last['symA'] ?? false))) {
            $station['pos'] = [$last];
            return $station;
        }

        $start = count($positions) - 1;
        while ($start > 0 && $this->sameSymbolType($positions[$start - 1], $last)) {
            $start--;
        }
        if ($start > 0) {
            $station['pos'] = array_slice($positions, $start);
        }
        if ($this->maxWaypointJumpMeters > 0 && count($station['pos']) > 1) {
            $lastJumpIndex = 0;
            for ($index = 1; $index < count($station['pos']); $index++) {
                $previous = $station['pos'][$index - 1];
                $current = $station['pos'][$index];
                if ($this->distanceMeters($previous['lat'], $previous['lon'], $current['lat'], $current['lon']) > $this->maxWaypointJumpMeters) {
                    $lastJumpIndex = $index;
                }
            }
            if ($lastJumpIndex > 0) {
                $station['pos'] = array_slice($station['pos'], $lastJumpIndex);
            }
        }
        if (count($station['pos']) > $this->maxTrackPositions) {
            $station['pos'] = array_slice($station['pos'], -$this->maxTrackPositions);
        }
        return $station;
    }

    private function sameSymbolType(array $first, array $second): bool
    {
        return (bool) ($first['symA'] ?? false) === (bool) ($second['symA'] ?? false)
            && (int) ($first['symC'] ?? 0) === (int) ($second['symC'] ?? 0)
            && ($first['symO'] ?? null) === ($second['symO'] ?? null);
    }

    private function upperCallsignNoSsid(string $callsign): string
    {
        $callsign = strtoupper(trim($callsign));
        $dash = strpos($callsign, '-');
        if ($dash !== false && $dash > 0 && $dash >= strlen($callsign) - 3) {
            return substr($callsign, 0, $dash);
        }
        return $callsign;
    }

    private function isNorthSeaRestrictedArea(float $lat, float $lon): bool
    {
        return $lat > 51.7120 && $lat < 52.975820 && $lon > 2.435 && $lon < 3.6715;
    }

    private function distanceMeters(float $lat1, float $lon1, float $lat2, float $lon2): float
    {
        $radius = 6371000.0;
        $dLat = deg2rad($lat2 - $lat1);
        $dLon = deg2rad($lon2 - $lon1);
        $a = sin($dLat / 2) * sin($dLat / 2) +
            cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLon / 2) * sin($dLon / 2);
        return 2 * $radius * asin(min(1.0, sqrt($a)));
    }
}
