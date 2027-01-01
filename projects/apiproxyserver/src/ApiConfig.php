<?php

class ApiConfig
{
    public const DefaultAllowedUrls = [
        'https://pi2nos.hamnet.nl/',
        'https://pi3utr.hamnet.nl/',
        'https://source-repeaters.genxdev.net/',
        'https://repeaters.genxdev.net/',
    ];

    public static function projectRoot(): string
    {
        return dirname(__DIR__);
    }

    public static function resolveConfigFile(?string $configFile = null): string
    {
        if (is_string($configFile) && $configFile !== '') {
            return $configFile;
        }

        $environmentPath = getenv('APIPROXYSERVER_CONFIG');
        if (is_string($environmentPath) && $environmentPath !== '') {
            return $environmentPath;
        }

        $legacyEnvironmentPath = getenv('APRS_CONFIG');
        if (is_string($legacyEnvironmentPath) && $legacyEnvironmentPath !== '') {
            return $legacyEnvironmentPath;
        }

        return self::projectRoot() . '/config/config.php';
    }

    public static function load(?string $configFile = null): array
    {
        $path = self::resolveConfigFile($configFile);
        if (!file_exists($path)) {
            throw new RuntimeException('Config file not found: ' . $path);
        }

        $config = require $path;
        if (!is_array($config)) {
            throw new RuntimeException('Config file did not return an array: ' . $path);
        }

        $override = self::loadDeploymentOverride($path);
        if ($override !== null) {
            $config = self::mergeDeploymentOverride($config, $override);
        }

        return self::applyDefaults($config, self::projectRoot());
    }

    public static function resolveDeploymentOverrideFile(string $configPath): string
    {
        return dirname($configPath) . '/deployment.json';
    }

    public static function loadDeploymentOverride(string $configPath): ?array
    {
        $overridePath = self::resolveDeploymentOverrideFile($configPath);
        if (!is_file($overridePath)) {
            return null;
        }
        $raw = @file_get_contents($overridePath);
        if (!is_string($raw)) {
            throw new RuntimeException('Deployment config could not be read: ' . $overridePath);
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            throw new RuntimeException('Deployment config is not valid JSON: ' . $overridePath);
        }
        return $decoded;
    }

    public static function mergeDeploymentOverride(array $config, array $override): array
    {
        foreach (['allowedOrigins', 'allowedReferers'] as $key) {
            if (isset($override[$key]) && is_array($override[$key])) {
                $config[$key] = $override[$key];
            }
        }

        $overrideCache = $override['cache'] ?? null;
        if (is_array($overrideCache) && array_key_exists('audioWindowSeconds', $overrideCache)) {
            $cache = isset($config['cache']) && is_array($config['cache']) ? $config['cache'] : [];
            $cache['audioWindowSeconds'] = $overrideCache['audioWindowSeconds'];
            $config['cache'] = $cache;
        }

        if (isset($override['apiRepeaters']) && is_array($override['apiRepeaters']) &&
            count($override['apiRepeaters']) > 0) {
            $config['apiRepeaters'] = $override['apiRepeaters'];
        }

        if (isset($override['sources']) && is_array($override['sources']) && count($override['sources']) > 0) {
            $config['sources'] = $override['sources'];
        }

        return $config;
    }

    public static function applyDefaults(array $config, string $projectRoot): array
    {
        $allowedOrigins = $config['allowedOrigins'] ?? null;
        if (!is_array($allowedOrigins) || count($allowedOrigins) === 0) {
            $allowedOrigins = self::DefaultAllowedUrls;
        }
        $config['allowedOrigins'] = array_values(array_map(
            static fn($value): string => trim((string) $value),
            array_filter($allowedOrigins, static fn($value): bool => trim((string) $value) !== '')));

        $allowedReferers = $config['allowedReferers'] ?? null;
        if (!is_array($allowedReferers) || count($allowedReferers) === 0) {
            $allowedReferers = self::DefaultAllowedUrls;
        }
        $config['allowedReferers'] = array_values(array_map(
            static fn($value): string => trim((string) $value),
            array_filter($allowedReferers, static fn($value): bool => trim((string) $value) !== '')));

        if (!isset($config['apiRepeaters']) || !is_array($config['apiRepeaters']) || count($config['apiRepeaters']) === 0) {
            $config['apiRepeaters'] = [
                'pi2nos' => [
                    'prefix' => '/pi2nos/',
                    'upstream' => 'https://pi2nos.hamnet.nl/',
                ],
                'pi3utr' => [
                    'prefix' => '/pi3utr/',
                    'upstream' => 'https://pi3utr.hamnet.nl/',
                ],
            ];
        }

        $normalizedRepeaters = [];
        foreach ($config['apiRepeaters'] as $repeaterId => $repeaterConfig) {
            if (!is_array($repeaterConfig)) {
                throw new RuntimeException('apiRepeaters.' . $repeaterId . ' must be an array');
            }
            $normalizedRepeaters[(string) $repeaterId] = [
                'prefix' => self::normalizePrefix((string) ($repeaterConfig['prefix'] ?? '/'), (string) $repeaterId),
                'upstream' => self::normalizeUpstream((string) ($repeaterConfig['upstream'] ?? ''), (string) $repeaterId),
            ];
        }
        $config['apiRepeaters'] = $normalizedRepeaters;

        $cache = isset($config['cache']) && is_array($config['cache']) ? $config['cache'] : [];
        $config['cache'] = array_merge([
            'enabled' => true,
            'path' => $projectRoot . '/var/cache',
            'profileTtlSeconds' => 300,
            'metadataTtlSeconds' => 300,
            'apiTtlSeconds' => 10,
            'historyIndexTtlSeconds' => 30,
            'historyRecentTtlSeconds' => 10,
            'historyFrozenTtlSeconds' => 30 * 24 * 60 * 60,
            'audioWindowSeconds' => 8 * 60 * 60,
            'cleanupIntervalSeconds' => 300,
        ], $cache);
        $config['cache']['enabled'] = (bool) $config['cache']['enabled'];
        foreach ([
            'profileTtlSeconds',
            'metadataTtlSeconds',
            'apiTtlSeconds',
            'historyIndexTtlSeconds',
            'historyRecentTtlSeconds',
            'historyFrozenTtlSeconds',
            'audioWindowSeconds',
            'cleanupIntervalSeconds',
        ] as $numericKey) {
            $config['cache'][$numericKey] = max(0, (int) $config['cache'][$numericKey]);
        }

        $relay = isset($config['relay']) && is_array($config['relay']) ? $config['relay'] : [];
        $config['relay'] = array_merge([
            'listen' => '127.0.0.1:8098',
            'statePath' => $projectRoot . '/var/live-events-state.json',
            'heartbeatSeconds' => 15,
            'upstreamIdleTimeoutSeconds' => 45,
            'reconnectBackoffSeconds' => 1,
            'reconnectBackoffMaximumSeconds' => 30,
            'idleGraceSeconds' => 60,
            'persistIntervalSeconds' => 2,
            'liveMaxClientBufferedBytes' => 262144,
            'flvMaxClientBufferedBytes' => 524288,
            'flvUpstreamConnectTimeoutSeconds' => 10,
        ], $relay);
        foreach ([
            'heartbeatSeconds',
            'upstreamIdleTimeoutSeconds',
            'reconnectBackoffSeconds',
            'reconnectBackoffMaximumSeconds',
            'idleGraceSeconds',
            'persistIntervalSeconds',
            'liveMaxClientBufferedBytes',
            'flvMaxClientBufferedBytes',
            'flvUpstreamConnectTimeoutSeconds',
        ] as $numericKey) {
            $config['relay'][$numericKey] = max(1, (int) $config['relay'][$numericKey]);
        }

        if (!isset($config['storagePath']) || !is_string($config['storagePath']) || $config['storagePath'] === '') {
            $config['storagePath'] = dirname($config['relay']['statePath']) . '/aprs-state.json';
        }

        return $config;
    }

    public static function normalizePrefix(string $prefix, string $repeaterId): string
    {
        $prefix = trim(str_replace('\\', '/', $prefix));
        if ($prefix === '' || $prefix === '/') {
            return '/';
        }
        if (preg_match('#^[a-zA-Z][a-zA-Z0-9+.-]*://#', $prefix) === 1) {
            throw new RuntimeException('apiRepeaters.' . $repeaterId . '.prefix must be a relative path');
        }
        if (!str_starts_with($prefix, '/')) {
            $prefix = '/' . $prefix;
        }
        if (!str_ends_with($prefix, '/')) {
            $prefix .= '/';
        }
        return $prefix;
    }

    public static function normalizeUpstream(string $upstream, string $repeaterId): string
    {
        $upstream = trim($upstream);
        $parts = parse_url($upstream);
        if ($upstream === '' || !is_array($parts) ||
            !in_array(strtolower((string) ($parts['scheme'] ?? '')), ['http', 'https'], true) ||
            !isset($parts['host']) || $parts['host'] === '' ||
            isset($parts['query']) || isset($parts['fragment'])) {
            throw new RuntimeException('apiRepeaters.' . $repeaterId . '.upstream must be an absolute http(s) base URL');
        }
        if (!str_ends_with($upstream, '/')) {
            $upstream .= '/';
        }
        return $upstream;
    }

    public static function findRepeater(array $config, string $path): ?array
    {
        $best = null;
        foreach ($config['apiRepeaters'] as $repeaterId => $repeaterConfig) {
            $prefix = (string) $repeaterConfig['prefix'];
            if (!str_starts_with($path, $prefix)) {
                continue;
            }
            if ($best !== null && strlen($prefix) <= strlen((string) $best['prefix'])) {
                continue;
            }
            $best = [
                'id' => (string) $repeaterId,
                'prefix' => $prefix,
                'upstream' => (string) $repeaterConfig['upstream'],
                'remainder' => substr($path, strlen($prefix)),
            ];
        }
        return $best;
    }

    public static function parseListenAddress(string $listen): array
    {
        $listen = trim($listen);
        $separator = strrpos($listen, ':');
        if ($separator === false) {
            throw new RuntimeException('relay.listen must be host:port');
        }
        $host = trim(substr($listen, 0, $separator));
        $port = (int) trim(substr($listen, $separator + 1));
        if ($host === '' || $port <= 0 || $port > 65535) {
            throw new RuntimeException('relay.listen must be host:port');
        }
        return [$host, $port];
    }
}
