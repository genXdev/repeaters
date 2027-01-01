<?php

class ApiCache
{
    private array $config;
    private string $root;

    private const HistoryBucketTimestampPattern = '#^history/(?:(?:frozen|audio)/)?(\d{10,13})(?:[/.]|$)#';

    public function __construct(array $config)
    {
        $this->config = $config;
        $path = (string) ($config['path'] ?? '');
        if ($path === '') {
            $path = ApiConfig::projectRoot() . '/var/cache';
        }
        if (!preg_match('#^([A-Za-z]:[\\\\/]|/)#', $path)) {
            $path = ApiConfig::projectRoot() . '/' . ltrim($path, '/\\');
        }
        $this->root = rtrim($path, '/\\');
    }

    public function isEnabled(): bool
    {
        return (bool) ($this->config['enabled'] ?? true);
    }

    public function getRoot(): string
    {
        return $this->root;
    }

    public function getPolicy(string $remainder, string $method): ?array
    {
        if (!in_array($method, ['GET', 'HEAD'], true)) {
            return null;
        }

        if (in_array($remainder, ['repeater-info.json', 'api/info', 'api/config'], true)) {
            return $this->createPolicy((int) $this->config['profileTtlSeconds'], false, false);
        }

        if ($remainder === 'metadata/hamnet.json') {
            return $this->createPolicy((int) $this->config['metadataTtlSeconds'], false, false);
        }

        if (str_starts_with($remainder, 'metadata/')) {
            return $this->createPolicy((int) $this->config['metadataTtlSeconds'], false, false);
        }

        if ($remainder === 'history/index.json') {
            return $this->createPolicy((int) $this->config['historyIndexTtlSeconds'], false, false);
        }

        if (str_starts_with($remainder, 'api/recordings/')) {
            return $this->createAudioPolicy($remainder);
        }

        if (str_starts_with($remainder, 'history/')) {
            if (str_starts_with($remainder, 'history/audio/') ||
                preg_match('/\.(mp3|m4a|aac|ogg|opus|wav|flac)$/i', $remainder) === 1) {
                return $this->createAudioPolicy($remainder);
            }
            if (str_starts_with($remainder, 'history/frozen/')) {
                return $this->createPolicy((int) $this->config['historyFrozenTtlSeconds'], false, true);
            }
            return $this->createPolicy((int) $this->config['historyRecentTtlSeconds'], false, false);
        }

        if ($remainder === 'api/events' ||
            str_starts_with($remainder, 'api/live/') ||
            str_starts_with($remainder, 'api/aprs/')) {
            return null;
        }

        if (str_starts_with($remainder, 'api/')) {
            return $this->createPolicy((int) ($this->config['apiTtlSeconds'] ?? 10), false, false);
        }

        return null;
    }

    private function createPolicy(int $ttlSeconds, bool $range, bool $immutable): array
    {
        return [
            'ttlSeconds' => max(0, $ttlSeconds),
            'range' => $range,
            'immutable' => $immutable,
            'windowed' => false,
            'windowSeconds' => 0,
            'sourceTimestampMs' => null,
            'cacheControl' => 'public, max-age=' . max(0, $ttlSeconds) . ($immutable ? ', immutable' : ''),
        ];
    }

    private function createAudioPolicy(string $remainder): ?array
    {
        $windowSeconds = max(0, (int) $this->config['audioWindowSeconds']);
        if ($windowSeconds <= 0) {
            return null;
        }
        return [
            'ttlSeconds' => $windowSeconds,
            'range' => true,
            'immutable' => true,
            'windowed' => true,
            'windowSeconds' => $windowSeconds,
            'sourceTimestampMs' => self::getHistoryBucketTimestampMs($remainder),
            'cacheControl' => 'public, max-age=' . $windowSeconds . ', immutable',
        ];
    }

    public static function getHistoryBucketTimestampMs(string $remainder): ?int
    {
        if (preg_match(self::HistoryBucketTimestampPattern, $remainder, $matches) !== 1) {
            return null;
        }
        $value = (int) $matches[1];
        return strlen($matches[1]) <= 10 ? $value * 1000 : $value;
    }

    public static function isKnownWindowExpired(array $policy, ?int $now = null): bool
    {
        if (empty($policy['windowed']) || !isset($policy['sourceTimestampMs']) ||
            !is_int($policy['sourceTimestampMs'])) {
            return false;
        }
        $now = $now ?? time();
        $windowMs = max(0, (int) ($policy['windowSeconds'] ?? 0)) * 1000;
        $ageMs = ($now * 1000) - $policy['sourceTimestampMs'];
        if ($ageMs >= $windowMs) {
            return true;
        }
        return (int) floor(($windowMs - $ageMs) / 1000) < 1;
    }

    public function prepareHeaders(array $headers, array $policy): array
    {
        $result = [];
        foreach ($headers as $pair) {
            $name = strtolower((string) ($pair[0] ?? ''));
            if ($name === 'vary') {
                continue;
            }
            $result[] = $pair;
        }
        ApiHttp::setHeaderValue($result, 'Cache-Control', (string) $policy['cacheControl']);
        if (!empty($policy['range'])) {
            ApiHttp::setHeaderValue($result, 'Accept-Ranges', 'bytes');
        }
        return $result;
    }

    public function resolveWindowedHeaders(array $headers, array $policy, ?int $now = null): array
    {
        $now = $now ?? time();
        $result = [];
        foreach ($headers as $pair) {
            $name = strtolower((string) ($pair[0] ?? ''));
            if ($name === 'vary') {
                continue;
            }
            $result[] = $pair;
        }

        $referenceMs = null;
        if (isset($policy['sourceTimestampMs']) && is_int($policy['sourceTimestampMs'])) {
            $referenceMs = $policy['sourceTimestampMs'];
        } else {
            $lastModified = ApiHttp::getHeaderValue($result, 'Last-Modified');
            if ($lastModified !== null && $lastModified !== '') {
                $parsed = strtotime($lastModified);
                if ($parsed !== false) {
                    $referenceMs = $parsed * 1000;
                }
            }
        }

        $windowSeconds = max(0, (int) $policy['windowSeconds']);
        $ttlSeconds = (int) $policy['ttlSeconds'];
        if ($referenceMs !== null) {
            $windowMs = $windowSeconds * 1000;
            $ageMs = ($now * 1000) - $referenceMs;
            if ($ageMs >= $windowMs) {
                return ['cacheable' => false, 'ttlSeconds' => 0, 'headers' => $result];
            }
            $remainingSeconds = (int) floor(($windowMs - $ageMs) / 1000);
            if ($remainingSeconds < 1) {
                return ['cacheable' => false, 'ttlSeconds' => 0, 'headers' => $result];
            }
            $ttlSeconds = min($ttlSeconds, $remainingSeconds);
        }

        $cacheControl = 'public, max-age=' . $ttlSeconds . (!empty($policy['immutable']) ? ', immutable' : '');
        ApiHttp::setHeaderValue($result, 'Cache-Control', $cacheControl);
        if (!empty($policy['range'])) {
            ApiHttp::setHeaderValue($result, 'Accept-Ranges', 'bytes');
        }
        return ['cacheable' => true, 'ttlSeconds' => $ttlSeconds, 'headers' => $result];
    }

    public function keyFor(string $pathWithQuery): string
    {
        return hash('sha256', $pathWithQuery);
    }

    public function lookup(string $key): ?array
    {
        if (!$this->isEnabled()) {
            return null;
        }
        $paths = $this->pathsFor($key);
        if ($paths === null) {
            return null;
        }
        if (!is_file($paths['meta']) || !is_file($paths['body'])) {
            return null;
        }
        $rawMeta = @file_get_contents($paths['meta']);
        $meta = is_string($rawMeta) ? json_decode($rawMeta, true) : null;
        if (!is_array($meta) || !isset($meta['headers']) || !is_array($meta['headers'])) {
            $this->deleteEntry($key);
            return null;
        }
        $expiresAt = (int) ($meta['expiresAt'] ?? 0);
        if ($expiresAt < time()) {
            $this->deleteEntry($key);
            return null;
        }
        $length = @filesize($paths['body']);
        if ($length === false) {
            return null;
        }
        return [
            'bodyPath' => $paths['body'],
            'length' => (int) $length,
            'headers' => $meta['headers'],
            'expiresAt' => $expiresAt,
            'ttlSeconds' => (int) ($meta['ttlSeconds'] ?? 0),
        ];
    }

    public function acquireLock(string $key, int $timeoutSeconds = 10): mixed
    {
        $paths = $this->pathsFor($key);
        if ($paths === null) {
            return null;
        }
        $handle = @fopen($paths['lock'], 'c');
        if ($handle === false) {
            return null;
        }
        $deadline = microtime(true) + max(0, $timeoutSeconds);
        while (true) {
            if (@flock($handle, LOCK_EX | LOCK_NB)) {
                return $handle;
            }
            if (microtime(true) >= $deadline) {
                fclose($handle);
                return null;
            }
            usleep(50000);
        }
    }

    public function releaseLock(mixed $handle): void
    {
        if (is_resource($handle)) {
            @flock($handle, LOCK_UN);
            @fclose($handle);
        }
    }

    public function createTempFile(string $key): ?array
    {
        $paths = $this->pathsFor($key);
        if ($paths === null) {
            return null;
        }
        $tempPath = $paths['body'] . '.tmp.' . getmypid() . '.' . bin2hex(random_bytes(4));
        $handle = @fopen($tempPath, 'wb');
        if ($handle === false) {
            return null;
        }
        return ['handle' => $handle, 'path' => $tempPath];
    }

    public function commitEntry(string $key, array $headers, int $ttlSeconds, string $tempBodyPath): void
    {
        $paths = $this->pathsFor($key);
        if ($paths === null) {
            @unlink($tempBodyPath);
            return;
        }
        if (!@rename($tempBodyPath, $paths['body'])) {
            @unlink($tempBodyPath);
            return;
        }
        $metaTempPath = $paths['meta'] . '.tmp.' . getmypid() . '.' . bin2hex(random_bytes(4));
        $meta = [
            'headers' => array_values($headers),
            'ttlSeconds' => $ttlSeconds,
            'expiresAt' => time() + max(1, $ttlSeconds),
        ];
        $encoded = json_encode($meta, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($encoded === false) {
            @unlink($paths['body']);
            return;
        }
        if (@file_put_contents($metaTempPath, $encoded) === false || !@rename($metaTempPath, $paths['meta'])) {
            @unlink($metaTempPath);
            @unlink($paths['body']);
        }
    }

    public function deleteEntry(string $key): void
    {
        $paths = $this->pathsFor($key, false);
        if ($paths === null) {
            return;
        }
        @unlink($paths['meta']);
        @unlink($paths['body']);
    }

    public function maybePurge(): void
    {
        if (!$this->isEnabled()) {
            return;
        }
        if (!is_dir($this->root)) {
            if (!@mkdir($this->root, 0775, true) && !is_dir($this->root)) {
                return;
            }
            @chmod($this->root, 0775);
        }
        $interval = max(1, (int) ($this->config['cleanupIntervalSeconds'] ?? 300));
        $stampPath = $this->root . '/last-cleanup';
        $lastCleanup = @filemtime($stampPath);
        if ($lastCleanup !== false && time() - $lastCleanup < $interval) {
            return;
        }
        $lockHandle = @fopen($this->root . '/cleanup.lock', 'c');
        if ($lockHandle === false) {
            return;
        }
        if (!@flock($lockHandle, LOCK_EX | LOCK_NB)) {
            fclose($lockHandle);
            return;
        }
        try {
            $this->purgeExpired();
            @touch($stampPath);
        } finally {
            @flock($lockHandle, LOCK_UN);
            fclose($lockHandle);
        }
    }

    public function purgeExpired(): int
    {
        $removed = 0;
        $now = time();
        $entries = @scandir($this->root);
        if (!is_array($entries)) {
            return 0;
        }
        foreach ($entries as $entry) {
            if ($entry === '.' || $entry === '..') {
                continue;
            }
            $directory = $this->root . '/' . $entry;
            if (!is_dir($directory)) {
                continue;
            }
            $files = @scandir($directory);
            if (!is_array($files)) {
                continue;
            }
            foreach ($files as $file) {
                $path = $directory . '/' . $file;
                if (!is_file($path)) {
                    continue;
                }
                if (str_starts_with($file, '.body.tmp.') || str_contains($file, '.tmp.')) {
                    if ($now - (int) @filemtime($path) > 3600) {
                        @unlink($path);
                    }
                    continue;
                }
                if (!str_ends_with($file, '.meta.json')) {
                    continue;
                }
                $rawMeta = @file_get_contents($path);
                $meta = is_string($rawMeta) ? json_decode($rawMeta, true) : null;
                if (!is_array($meta) || (int) ($meta['expiresAt'] ?? 0) < $now) {
                    $hash = substr($file, 0, -strlen('.meta.json'));
                    $base = $directory . '/' . $hash;
                    $metaMtime = (int) @filemtime($path);
                    $bodyMtime = @filemtime($base . '.body');
                    if ($bodyMtime !== false && (int) $bodyMtime > $metaMtime) {
                        // Another process is replacing this entry; leave it for the next cleanup pass.
                        continue;
                    }
                    @unlink($path);
                    @unlink($base . '.body');
                    $removed++;
                }
            }
        }

        foreach (glob($this->root . '/*/*.body') ?: [] as $bodyPath) {
            $metaPath = substr($bodyPath, 0, -strlen('.body')) . '.meta.json';
            if (!is_file($metaPath)) {
                $bodyMtime = @filemtime($bodyPath);
                if ($bodyMtime !== false && $now - (int) $bodyMtime > 60) {
                    @unlink($bodyPath);
                }
            }
        }

        return $removed;
    }

    private function pathsFor(string $key, bool $createDirectory = true): ?array
    {
        if (!$this->isEnabled()) {
            return null;
        }
        if (preg_match('/^[a-f0-9]{64}$/', $key) !== 1) {
            return null;
        }
        $directory = $this->root . '/' . substr($key, 0, 2);
        if (!is_dir($directory)) {
            if (!$createDirectory) {
                return null;
            }
            if (!@mkdir($directory, 0775, true) && !is_dir($directory)) {
                return null;
            }
            @chmod($directory, 0775);
        }
        $base = $directory . '/' . $key;
        return [
            'meta' => $base . '.meta.json',
            'body' => $base . '.body',
            'lock' => $base . '.lock',
        ];
    }

    public static function parseByteRange(string $rangeHeader, int $totalLength): array
    {
        if (!str_starts_with(strtolower(trim($rangeHeader)), 'bytes=')) {
            return ['unsupported' => true];
        }
        $value = trim(substr(trim($rangeHeader), 6));
        if ($value === '' || str_contains($value, ',')) {
            return ['unsupported' => true];
        }
        if (preg_match('/^(\d*)-(\d*)$/', $value, $matches) !== 1) {
            return ['unsupported' => true];
        }
        $startText = $matches[1];
        $endText = $matches[2];
        if ($startText === '' && $endText === '') {
            return ['unsupported' => true];
        }
        if ($totalLength <= 0) {
            return ['invalid' => true];
        }

        if ($startText === '') {
            $suffixLength = (int) $endText;
            if ($suffixLength <= 0) {
                return ['invalid' => true];
            }
            $start = max(0, $totalLength - $suffixLength);
            $end = $totalLength - 1;
        } else {
            $start = (int) $startText;
            $end = $endText === '' ? $totalLength - 1 : (int) $endText;
            if ($end >= $totalLength) {
                $end = $totalLength - 1;
            }
        }

        if ($start < 0 || $start >= $totalLength || $end < $start) {
            return ['invalid' => true];
        }
        return ['start' => $start, 'end' => $end];
    }

    public static function matchesIfNoneMatch(string $ifNoneMatch, ?string $etag): bool
    {
        if ($ifNoneMatch === '' || $etag === null || $etag === '') {
            return false;
        }
        $normalizedEtag = preg_replace('#^W/#i', '', trim($etag));
        foreach (explode(',', $ifNoneMatch) as $candidate) {
            $trimmed = trim($candidate);
            if ($trimmed === '*') {
                return true;
            }
            if (preg_replace('#^W/#i', '', $trimmed) === $normalizedEtag) {
                return true;
            }
        }
        return false;
    }
}
