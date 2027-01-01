<?php

class ApiProxy
{
    private const UpstreamUserAgent = 'GenXdevApiProxyServer/1.0';
    private const RequestHeadersToDrop = [
        'host',
        'accept-encoding',
        'connection',
        'keep-alive',
        'proxy-authenticate',
        'proxy-authorization',
        'proxy-connection',
        'te',
        'trailer',
        'transfer-encoding',
        'upgrade',
        'cdn-loop',
        'cf-connecting-ip',
        'cf-ew-via',
        'cf-ipcountry',
        'cf-ray',
        'cf-visitor',
        'cf-worker',
        'origin',
        'x-forwarded-for',
        'x-forwarded-host',
        'x-forwarded-proto',
        'x-real-ip',
    ];

    private array $config;
    private ApiCache $cache;

    public function __construct(array $config)
    {
        $this->config = $config;
        $this->cache = new ApiCache($config['cache']);
    }

    public function handle(array $repeater, string $remainder, string $queryString, string $method, array $requestHeaders): void
    {
        $target = $this->buildTargetUrl($repeater, $remainder, $queryString);
        if ($target === null) {
            ApiHttp::sendError(400, 'invalid upstream request');
        }

        $this->cache->maybePurge();

        $policy = $this->cache->getPolicy($remainder, $method);
        if ($policy === null) {
            $this->proxyDirectRequest($target, $method, $requestHeaders, false);
            return;
        }

        $pathWithQuery = $repeater['prefix'] . $remainder . ($queryString !== '' ? '?' . $queryString : '');
        $cacheKey = $this->cache->keyFor($pathWithQuery);
        $entry = $this->cache->lookup($cacheKey);
        if ($entry !== null) {
            $this->serveCachedEntry($entry, $policy, $method, $requestHeaders);
            return;
        }

        if ($method === 'HEAD') {
            $this->proxyDirectRequest($target, $method, $requestHeaders, false);
            return;
        }

        $rangeHeader = $this->headerValue($requestHeaders, 'range');
        $rangeMiss = $policy['range'] && $rangeHeader !== null && $rangeHeader !== '';
        if (!empty($policy['windowed']) && ApiCache::isKnownWindowExpired($policy, time())) {
            $this->proxyDirectRequest(
                $target,
                $method,
                $requestHeaders,
                false,
                $rangeHeader === null || $rangeHeader === '');
            return;
        }

        $upstreamHeaders = $this->buildUpstreamHeaders($requestHeaders, true, true);
        $body = null;

        $lock = $this->cache->acquireLock($cacheKey, 10);
        if ($lock === null) {
            $this->proxyDirectRequest($target, $method, $requestHeaders, false);
            return;
        }

        try {
            $entry = $this->cache->lookup($cacheKey);
            if ($entry !== null) {
                $this->cache->releaseLock($lock);
                $lock = null;
                $this->serveCachedEntry($entry, $policy, $method, $requestHeaders);
                return;
            }

            $this->proxyCacheMiss($cacheKey, $target, $method, $upstreamHeaders, $body, $policy, $rangeMiss, $rangeHeader, $requestHeaders);
        } finally {
            if ($lock !== null) {
                $this->cache->releaseLock($lock);
            }
        }
    }

    private function proxyCacheMiss(
        string $cacheKey,
        string $target,
        string $method,
        array $upstreamHeaders,
        ?string $body,
        array $policy,
        bool $rangeMiss,
        ?string $rangeHeader,
        array $requestHeaders
    ): void {
        $temp = $this->cache->createTempFile($cacheKey);
        $tempHandle = $temp['handle'] ?? null;
        $tempPath = $temp['path'] ?? null;

        $statusCode = 0;
        $responseHeaders = [];
        $headersSent = false;
        $cacheableResponse = false;
        $preparedHeaders = [];
        $effectiveTtl = (int) $policy['ttlSeconds'];
        $abortForRangeFallback = false;
        $curlErrorMessage = '';
        $finalHeadersSeen = false;

        $finalizeHeaders = function () use (
            &$statusCode,
            &$responseHeaders,
            &$headersSent,
            &$cacheableResponse,
            &$preparedHeaders,
            &$effectiveTtl,
            &$abortForRangeFallback,
            $policy,
            $rangeMiss
        ): void {
            $cleaned = ApiHttp::cleanUpstreamHeaders($responseHeaders);

            if ($statusCode === 200) {
                $contentEncoding = ApiHttp::getHeaderValue($cleaned, 'Content-Encoding');
                if ($contentEncoding !== null && strtolower($contentEncoding) !== '' && strtolower($contentEncoding) !== 'identity') {
                    if ($rangeMiss) {
                        $abortForRangeFallback = true;
                        return;
                    }
                    if (!$headersSent) {
                        ApiHttp::sendResponseHeaders(200, $cleaned);
                        $headersSent = true;
                    }
                    return;
                }

                if (!empty($policy['windowed'])) {
                    $windowResult = $this->cache->resolveWindowedHeaders($cleaned, $policy, time());
                    if (empty($windowResult['cacheable'])) {
                        if ($rangeMiss) {
                            $abortForRangeFallback = true;
                            return;
                        }
                        $staleHeaders = $windowResult['headers'];
                        ApiHttp::setHeaderValue($staleHeaders, 'Cache-Control', 'no-store');
                        ApiHttp::sendResponseHeaders(200, $staleHeaders);
                        $headersSent = true;
                        return;
                    }
                    $preparedHeaders = $windowResult['headers'];
                    $effectiveTtl = (int) $windowResult['ttlSeconds'];
                } else {
                    $preparedHeaders = $this->cache->prepareHeaders($cleaned, $policy);
                    $effectiveTtl = (int) $policy['ttlSeconds'];
                }

                $cacheableResponse = true;
                if (!$rangeMiss && !$headersSent) {
                    ApiHttp::sendResponseHeaders(200, $preparedHeaders);
                    $headersSent = true;
                }
                return;
            }

            if (!$headersSent) {
                ApiHttp::sendResponseHeaders($statusCode > 0 ? $statusCode : 502, $cleaned);
                $headersSent = true;
            }
        };

        $headerCallback = function ($handle, string $line) use (
            &$statusCode,
            &$responseHeaders,
            &$finalHeadersSeen,
            &$abortForRangeFallback,
            $finalizeHeaders
        ): int {
            $trimmed = trim($line);
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $trimmed, $matches) === 1) {
                $statusCode = (int) $matches[1];
                $responseHeaders = [];
                $finalHeadersSeen = false;
                return strlen($line);
            }
            if ($trimmed === '') {
                if ($statusCode >= 300 && $statusCode < 400 && ApiHttp::getHeaderValue($responseHeaders, 'Location') !== null) {
                    return strlen($line);
                }
                if (!$finalHeadersSeen) {
                    $finalHeadersSeen = true;
                    $finalizeHeaders();
                    if ($abortForRangeFallback) {
                        return 0;
                    }
                }
                return strlen($line);
            }
            $colon = strpos($line, ':');
            if ($colon !== false) {
                $name = trim(substr($line, 0, $colon));
                $value = trim(substr($line, $colon + 1));
                if ($name !== '') {
                    $responseHeaders[] = [$name, $value];
                }
            }
            return strlen($line);
        };

        $writeCallback = function ($handle, string $chunk) use (
            &$headersSent,
            &$cacheableResponse,
            &$rangeMiss,
            &$tempHandle,
            &$tempPath
        ): int {
            $length = strlen($chunk);
            if ($length === 0) {
                return 0;
            }
            if (connection_aborted()) {
                return 0;
            }

            if ($cacheableResponse) {
                if (is_resource($tempHandle)) {
                    $written = fwrite($tempHandle, $chunk);
                    if ($written === false) {
                        return 0;
                    }
                }
                if ($rangeMiss) {
                    return $length;
                }
                echo $chunk;
                ApiHttp::flushOutput();
                return $length;
            }

            echo $chunk;
            ApiHttp::flushOutput();
            return $length;
        };

        $curl = $this->configureCurl(
            $target,
            'GET',
            $upstreamHeaders,
            null,
            false,
            true,
            $headerCallback,
            $writeCallback);
        $curlSuccess = $this->executeCurl($curl, $curlErrorMessage);
        @curl_close($curl);

        if (is_resource($tempHandle)) {
            @fclose($tempHandle);
            $tempHandle = null;
        }

        if ($abortForRangeFallback) {
            if ($tempPath !== null) {
                @unlink($tempPath);
            }
            $this->proxyDirectRequest($target, $method, $requestHeaders, false);
            return;
        }

        if (!$curlSuccess) {
            if ($tempPath !== null) {
                @unlink($tempPath);
            }
            if (!$headersSent) {
                ApiHttp::sendError(502, 'upstream unavailable');
            }
            return;
        }

        if (!$headersSent) {
            if ($tempPath !== null) {
                @unlink($tempPath);
            }
            ApiHttp::sendError(502, 'upstream unavailable');
            return;
        }

        if ($cacheableResponse && $tempPath !== null && is_file($tempPath)) {
            $this->cache->commitEntry($cacheKey, $preparedHeaders, $effectiveTtl, $tempPath);
            if ($rangeMiss && $rangeHeader !== null) {
                $entry = $this->cache->lookup($cacheKey);
                if ($entry !== null) {
                    $this->serveCachedEntry($entry, $policy, $method, $requestHeaders);
                    return;
                }
            }
            return;
        }

        if ($tempPath !== null) {
            @unlink($tempPath);
        }
    }

    private function proxyDirectRequest(
        string $target,
        string $method,
        array $requestHeaders,
        bool $identity,
        bool $noStore = false
    ): void
    {
        ApiHttp::disableOutputBuffering();

        $upstreamHeaders = $this->buildUpstreamHeaders($requestHeaders, $identity, false);
        $body = in_array($method, ['GET', 'HEAD'], true) ? null : ApiHttp::readRequestBody();

        $statusCode = 0;
        $responseHeaders = [];
        $headersSent = false;
        $finalHeadersSeen = false;
        $curlErrorMessage = '';

        $sendHeaders = function () use (&$statusCode, &$responseHeaders, &$headersSent, $noStore): void {
            if ($headersSent) {
                return;
            }
            $cleaned = ApiHttp::cleanUpstreamHeaders($responseHeaders);
            if ($noStore) {
                $cleaned = array_values(array_filter(
                    $cleaned,
                    static fn($pair): bool => !is_array($pair) ||
                        strtolower((string) ($pair[0] ?? '')) !== 'vary'));
                ApiHttp::setHeaderValue($cleaned, 'Cache-Control', 'no-store');
            }
            ApiHttp::sendResponseHeaders($statusCode > 0 ? $statusCode : 502, $cleaned);
            $headersSent = true;
        };

        $headerCallback = function ($handle, string $line) use (&$statusCode, &$responseHeaders, &$finalHeadersSeen, $sendHeaders): int {
            $trimmed = trim($line);
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $trimmed, $matches) === 1) {
                $statusCode = (int) $matches[1];
                $responseHeaders = [];
                $finalHeadersSeen = false;
                return strlen($line);
            }
            if ($trimmed === '') {
                if ($statusCode >= 300 && $statusCode < 400 && ApiHttp::getHeaderValue($responseHeaders, 'Location') !== null) {
                    return strlen($line);
                }
                if (!$finalHeadersSeen) {
                    $finalHeadersSeen = true;
                    $sendHeaders();
                }
                return strlen($line);
            }
            $colon = strpos($line, ':');
            if ($colon !== false) {
                $name = trim(substr($line, 0, $colon));
                $value = trim(substr($line, $colon + 1));
                if ($name !== '') {
                    $responseHeaders[] = [$name, $value];
                }
            }
            return strlen($line);
        };

        $writeCallback = function ($handle, string $chunk) use (&$headersSent, $sendHeaders): int {
            $length = strlen($chunk);
            if ($length === 0 || connection_aborted()) {
                return 0;
            }
            if (!$headersSent) {
                $sendHeaders();
            }
            echo $chunk;
            ApiHttp::flushOutput();
            return $length;
        };

        $follow = !in_array($method, ['POST'], true);
        $curl = $this->configureCurl(
            $target,
            $method,
            $upstreamHeaders,
            $body,
            $method === 'HEAD',
            $follow,
            $headerCallback,
            $writeCallback);
        $this->executeCurl($curl, $curlErrorMessage);
        @curl_close($curl);

        if (!$headersSent) {
            ApiHttp::sendError(502, 'upstream unavailable');
        }
    }

    private function serveCachedEntry(array $entry, array $policy, string $method, array $requestHeaders): void
    {
        ApiHttp::disableOutputBuffering();
        $headers = $entry['headers'];
        $length = (int) $entry['length'];
        $bodyPath = $entry['bodyPath'];

        if ($method === 'HEAD') {
            ApiHttp::setHeaderValue($headers, 'Content-Length', (string) $length);
            ApiHttp::sendResponseHeaders(200, $headers);
            return;
        }

        $rangeHeader = $this->headerValue($requestHeaders, 'range');
        if ($rangeHeader === null || $rangeHeader === '') {
            $ifNoneMatch = $this->headerValue($requestHeaders, 'if-none-match');
            $etag = ApiHttp::getHeaderValue($headers, 'ETag');
            if ($ifNoneMatch !== null && ApiCache::matchesIfNoneMatch($ifNoneMatch, $etag)) {
                $notModified = [];
                foreach (['ETag', 'Last-Modified', 'Cache-Control', 'Expires', 'Date'] as $name) {
                    $value = ApiHttp::getHeaderValue($headers, $name);
                    if ($value !== null) {
                        $notModified[] = [$name, $value];
                    }
                }
                ApiHttp::sendResponseHeaders(304, $notModified);
                return;
            }
        }

        if (!empty($policy['range']) && $rangeHeader !== null && $rangeHeader !== '') {
            $parsed = ApiCache::parseByteRange($rangeHeader, $length);
            if (isset($parsed['invalid'])) {
                $invalidHeaders = $headers;
                ApiHttp::setHeaderValue($invalidHeaders, 'Content-Range', 'bytes */' . $length);
                ApiHttp::setHeaderValue($invalidHeaders, 'Accept-Ranges', 'bytes');
                ApiHttp::removeHeaderValue($invalidHeaders, 'Content-Length');
                ApiHttp::sendResponseHeaders(416, $invalidHeaders);
                return;
            }
            if (!isset($parsed['unsupported'])) {
                $start = (int) $parsed['start'];
                $end = (int) $parsed['end'];
                $sliceLength = $end - $start + 1;
                $rangeHeaders = $headers;
                ApiHttp::setHeaderValue($rangeHeaders, 'Content-Range', 'bytes ' . $start . '-' . $end . '/' . $length);
                ApiHttp::setHeaderValue($rangeHeaders, 'Content-Length', (string) $sliceLength);
                ApiHttp::setHeaderValue($rangeHeaders, 'Accept-Ranges', 'bytes');
                ApiHttp::sendResponseHeaders(206, $rangeHeaders);
                $this->streamFile($bodyPath, $start, $sliceLength);
                return;
            }
        }

        ApiHttp::setHeaderValue($headers, 'Content-Length', (string) $length);
        ApiHttp::removeHeaderValue($headers, 'Content-Range');
        ApiHttp::sendResponseHeaders(200, $headers);
        $this->streamFile($bodyPath, 0, $length);
    }

    private function streamFile(string $path, int $offset, int $length): void
    {
        $handle = @fopen($path, 'rb');
        if ($handle === false) {
            return;
        }
        if ($offset > 0) {
            @fseek($handle, $offset);
        }
        $remaining = $length;
        while ($remaining > 0 && !feof($handle)) {
            if (connection_aborted()) {
                break;
            }
            $chunk = @fread($handle, min(65536, $remaining));
            if ($chunk === false || $chunk === '') {
                break;
            }
            echo $chunk;
            ApiHttp::flushOutput();
            $remaining -= strlen($chunk);
        }
        @fclose($handle);
    }

    private function buildTargetUrl(array $repeater, string $remainder, string $queryString): ?string
    {
        $upstream = (string) $repeater['upstream'];
        $target = $upstream . $remainder . ($queryString !== '' ? '?' . $queryString : '');
        $targetParts = parse_url($target);
        $upstreamParts = parse_url($upstream);
        if (!is_array($targetParts) || !is_array($upstreamParts)) {
            return null;
        }
        $targetScheme = strtolower((string) ($targetParts['scheme'] ?? ''));
        $upstreamScheme = strtolower((string) ($upstreamParts['scheme'] ?? ''));
        $targetHost = strtolower((string) ($targetParts['host'] ?? ''));
        $upstreamHost = strtolower((string) ($upstreamParts['host'] ?? ''));
        $targetPort = (int) ($targetParts['port'] ?? ($targetScheme === 'https' ? 443 : 80));
        $upstreamPort = (int) ($upstreamParts['port'] ?? ($upstreamScheme === 'https' ? 443 : 80));
        if ($targetScheme !== $upstreamScheme || $targetHost !== $upstreamHost || $targetPort !== $upstreamPort) {
            return null;
        }
        return $target;
    }

    private function buildUpstreamHeaders(array $requestHeaders, bool $identityEncoding, bool $stripCacheHeaders): array
    {
        $result = [];
        foreach ($requestHeaders as $name => $value) {
            $lower = strtolower((string) $name);
            if (in_array($lower, self::RequestHeadersToDrop, true) ||
                str_starts_with($lower, 'cf-') ||
                str_starts_with($lower, 'x-forwarded-')) {
                continue;
            }
            if ($stripCacheHeaders && in_array($lower, ['range', 'if-range', 'if-none-match', 'if-modified-since'], true)) {
                continue;
            }
            if ($lower === 'content-length' || $lower === 'expect') {
                continue;
            }
            $result[] = $name . ': ' . ApiHttp::sanitizeHeaderValue((string) $value);
        }

        if ($identityEncoding) {
            $result[] = 'Accept-Encoding: identity';
        }
        $hasUserAgent = false;
        foreach ($result as $line) {
            if (stripos($line, 'User-Agent:') === 0) {
                $hasUserAgent = true;
                break;
            }
        }
        if (!$hasUserAgent) {
            $result[] = 'User-Agent: ' . self::UpstreamUserAgent;
        }
        $result[] = 'Expect:';
        return $result;
    }

    private function configureCurl(
        string $url,
        string $method,
        array $headers,
        ?string $body,
        bool $noBody,
        bool $followLocation,
        callable $headerCallback,
        callable $writeCallback
    ): mixed {
        $curl = curl_init();
        curl_setopt_array($curl, [
            CURLOPT_URL => $url,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_HEADER => false,
            CURLOPT_HEADERFUNCTION => $headerCallback,
            CURLOPT_WRITEFUNCTION => $writeCallback,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 0,
            CURLOPT_FOLLOWLOCATION => $followLocation,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_NOSIGNAL => true,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ]);

        if ($noBody || $method === 'HEAD') {
            curl_setopt($curl, CURLOPT_NOBODY, true);
        } elseif ($method === 'POST') {
            curl_setopt($curl, CURLOPT_POST, true);
            curl_setopt($curl, CURLOPT_POSTFIELDS, $body ?? '');
        } elseif ($method !== 'GET') {
            curl_setopt($curl, CURLOPT_CUSTOMREQUEST, $method);
            if ($body !== null) {
                curl_setopt($curl, CURLOPT_POSTFIELDS, $body);
            }
        } else {
            curl_setopt($curl, CURLOPT_HTTPGET, true);
        }

        return $curl;
    }

    private function executeCurl(mixed $curl, string &$errorMessage): bool
    {
        $result = curl_exec($curl);
        if ($result === false) {
            $errorMessage = curl_error($curl);
            return false;
        }
        return true;
    }

    private function headerValue(array $headers, string $name): ?string
    {
        $lower = strtolower($name);
        return isset($headers[$lower]) ? (string) $headers[$lower] : null;
    }
}
