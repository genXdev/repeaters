<?php

class ApiHttp
{
    public const HopByHopHeaders = [
        'connection',
        'keep-alive',
        'proxy-authenticate',
        'proxy-authorization',
        'proxy-connection',
        'te',
        'trailer',
        'transfer-encoding',
        'upgrade',
    ];

    public static function requestMethod(): string
    {
        return strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    }

    public static function requestHeaders(): array
    {
        $headers = [];
        if (function_exists('getallheaders')) {
            $rawHeaders = getallheaders();
            if (is_array($rawHeaders)) {
                foreach ($rawHeaders as $name => $value) {
                    $normalized = strtolower((string) $name);
                    if ($normalized !== '') {
                        $headers[$normalized] = trim((string) $value);
                    }
                }
            }
        }

        foreach ($_SERVER as $key => $value) {
            if (!is_string($key) || !is_string($value) && !is_numeric($value)) {
                continue;
            }
            if (str_starts_with($key, 'HTTP_')) {
                $name = strtolower(str_replace('_', '-', substr($key, 5)));
                if (!isset($headers[$name])) {
                    $headers[$name] = trim((string) $value);
                }
            }
        }

        if (!isset($headers['content-type']) && isset($_SERVER['CONTENT_TYPE'])) {
            $headers['content-type'] = trim((string) $_SERVER['CONTENT_TYPE']);
        }
        if (!isset($headers['content-length']) && isset($_SERVER['CONTENT_LENGTH'])) {
            $headers['content-length'] = trim((string) $_SERVER['CONTENT_LENGTH']);
        }

        return $headers;
    }

    public static function normalizeOrigin(string $value): string
    {
        $value = trim($value);
        if ($value === '') {
            return '';
        }
        $parts = parse_url($value);
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) {
            return strtolower(rtrim($value, '/'));
        }
        $scheme = strtolower((string) $parts['scheme']);
        if ($scheme !== 'http' && $scheme !== 'https') {
            return strtolower(rtrim($value, '/'));
        }
        $host = strtolower((string) $parts['host']);
        $port = isset($parts['port']) ? ':' . (int) $parts['port'] : '';
        return $scheme . '://' . $host . $port;
    }

    public static function isOriginAllowed(string $origin, array $allowedOrigins): bool
    {
        if ($origin === '') {
            return false;
        }
        foreach ($allowedOrigins as $allowed) {
            if (trim((string) $allowed) === '*') {
                return true;
            }
            if (self::normalizeOrigin((string) $allowed) === self::normalizeOrigin($origin)) {
                return true;
            }
        }
        return false;
    }

    public static function isRefererAllowed(string $referer, array $allowedReferers): bool
    {
        if ($referer === '') {
            return true;
        }
        if (count($allowedReferers) === 0) {
            return true;
        }

        $refererParts = parse_url($referer);
        if (!is_array($refererParts) || !isset($refererParts['scheme'], $refererParts['host'])) {
            return false;
        }
        $refererScheme = strtolower((string) $refererParts['scheme']);
        if ($refererScheme !== 'http' && $refererScheme !== 'https') {
            return false;
        }
        $refererOrigin = self::normalizeOrigin($referer);
        $refererPath = (string) ($refererParts['path'] ?? '/');
        if ($refererPath === '') {
            $refererPath = '/';
        }

        foreach ($allowedReferers as $allowed) {
            $allowedText = trim((string) $allowed);
            if ($allowedText === '*') {
                return true;
            }
            if ($allowedText === '') {
                continue;
            }
            $allowedParts = parse_url($allowedText);
            if (!is_array($allowedParts) || !isset($allowedParts['scheme'], $allowedParts['host'])) {
                continue;
            }
            if (self::normalizeOrigin($allowedText) !== $refererOrigin) {
                continue;
            }
            $allowedPath = (string) ($allowedParts['path'] ?? '/');
            if ($allowedPath === '') {
                $allowedPath = '/';
            }
            if (!str_ends_with($allowedPath, '/')) {
                $allowedPath .= '/';
            }
            if ($allowedPath === '/' || $refererPath === $allowedPath || str_starts_with($refererPath, $allowedPath)) {
                return true;
            }
        }

        return false;
    }

    public static function sendCorsHeaders(array $allowedOrigins, array $headers): void
    {
        $origin = trim((string) ($headers['origin'] ?? ''));
        if ($origin === '' || !self::isOriginAllowed($origin, $allowedOrigins)) {
            return;
        }

        $wildcard = false;
        foreach ($allowedOrigins as $allowed) {
            if (trim((string) $allowed) === '*') {
                $wildcard = true;
                break;
            }
        }

        if ($wildcard) {
            header('Access-Control-Allow-Origin: *');
        } else {
            header('Access-Control-Allow-Origin: ' . $origin);
            header('Vary: Origin', false);
        }
        header('Access-Control-Expose-Headers: Content-Range, Content-Length, Accept-Ranges, ETag, Last-Modified');
    }

    public static function handlePreflight(array $allowedOrigins, array $headers): void
    {
        if (self::requestMethod() !== 'OPTIONS') {
            return;
        }

        $origin = trim((string) ($headers['origin'] ?? ''));
        if ($origin !== '' && self::isOriginAllowed($origin, $allowedOrigins)) {
            self::sendCorsHeaders($allowedOrigins, $headers);
            header('Access-Control-Allow-Methods: GET, HEAD, POST, OPTIONS');
            $requestedHeaders = trim((string) ($headers['access-control-request-headers'] ?? ''));
            header('Access-Control-Allow-Headers: ' . ($requestedHeaders !== ''
                ? $requestedHeaders
                : 'Content-Type, Range, Last-Event-ID, Accept'));
            header('Access-Control-Max-Age: 86400');
        }

        http_response_code(204);
        exit;
    }

    public static function sendJson($value, int $status = 200, array $extraHeaders = []): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=UTF-8');
        foreach ($extraHeaders as $name => $valueHeader) {
            header($name . ': ' . self::sanitizeHeaderValue((string) $valueHeader));
        }
        $encoded = json_encode($value, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        echo $encoded === false ? '{}' : $encoded;
        exit;
    }

    public static function sendError(int $status, string $error, ?string $detail = null): void
    {
        $payload = ['error' => $error];
        if ($detail !== null && $detail !== '') {
            $payload['detail'] = $detail;
        }
        self::sendJson($payload, $status);
    }

    public static function sendJsonBody($value, int $status = 200, array $extraHeaders = []): void
    {
        http_response_code($status);
        header('Content-Type: application/json; charset=UTF-8');
        foreach ($extraHeaders as $name => $valueHeader) {
            header($name . ': ' . self::sanitizeHeaderValue((string) $valueHeader));
        }
        $encoded = json_encode($value, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        echo $encoded === false ? '{}' : $encoded;
    }

    public static function sanitizeHeaderValue(string $value): string
    {
        return str_replace(["\r", "\n"], '', $value);
    }

    public static function cleanUpstreamHeaders(array $headers): array
    {
        $cleaned = [];
        foreach ($headers as $pair) {
            if (!is_array($pair) || count($pair) < 2) {
                continue;
            }
            $name = trim((string) $pair[0]);
            $value = self::sanitizeHeaderValue((string) $pair[1]);
            if ($name === '' || preg_match('/^[A-Za-z0-9!#$%&\'*+.^_`|~-]+$/', $name) !== 1) {
                continue;
            }
            $lower = strtolower($name);
            if (in_array($lower, self::HopByHopHeaders, true)) {
                continue;
            }
            if (str_starts_with($lower, 'access-control-')) {
                continue;
            }
            if ($lower === 'vary' && stripos($value, 'origin') !== false) {
                continue;
            }
            $cleaned[] = [$name, $value];
        }
        return $cleaned;
    }

    public static function getHeaderValue(array $headers, string $name): ?string
    {
        $lower = strtolower($name);
        foreach ($headers as $pair) {
            if (is_array($pair) && strtolower((string) ($pair[0] ?? '')) === $lower) {
                return (string) ($pair[1] ?? '');
            }
        }
        return null;
    }

    public static function setHeaderValue(array &$headers, string $name, string $value): void
    {
        $lower = strtolower($name);
        $result = [];
        $replaced = false;
        foreach ($headers as $pair) {
            if (is_array($pair) && strtolower((string) ($pair[0] ?? '')) === $lower) {
                if (!$replaced) {
                    $result[] = [$name, $value];
                    $replaced = true;
                }
                continue;
            }
            $result[] = $pair;
        }
        if (!$replaced) {
            $result[] = [$name, $value];
        }
        $headers = $result;
    }

    public static function removeHeaderValue(array &$headers, string $name): void
    {
        $lower = strtolower($name);
        $headers = array_values(array_filter(
            $headers,
            static fn($pair): bool => !is_array($pair) || strtolower((string) ($pair[0] ?? '')) !== $lower));
    }

    public static function sendResponseHeaders(int $status, array $headers): void
    {
        http_response_code($status);
        foreach ($headers as $pair) {
            if (!is_array($pair) || count($pair) < 2) {
                continue;
            }
            $name = trim((string) $pair[0]);
            $value = self::sanitizeHeaderValue((string) $pair[1]);
            if ($name === '') {
                continue;
            }
            $replace = !in_array(strtolower($name), ['set-cookie', 'www-authenticate', 'link', 'vary'], true);
            header($name . ': ' . $value, $replace);
        }
    }

    public static function disableOutputBuffering(): void
    {
        @ini_set('default_charset', '');
        @ini_set('output_buffering', '0');
        @ini_set('zlib.output_compression', '0');
        while (ob_get_level() > 0) {
            @ob_end_flush();
        }
    }

    public static function flushOutput(): void
    {
        if (ob_get_level() > 0) {
            @ob_flush();
        }
        flush();
    }

    public static function readRequestBody(): string
    {
        $body = file_get_contents('php://input');
        return is_string($body) ? $body : '';
    }
}
