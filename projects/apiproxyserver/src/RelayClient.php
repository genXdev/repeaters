<?php

class RelayClient
{
    public static function stream(array $config, string $type, string $repeaterId): void
    {
        $listen = (string) ($config['relay']['listen'] ?? '127.0.0.1:8098');
        $socket = @stream_socket_client('tcp://' . $listen, $errno, $errstr, 3);
        if ($socket === false) {
            ApiHttp::sendError(502, 'relay unavailable');
        }

        try {
            stream_set_timeout($socket, 20);
            $request = strtoupper($type) . ' ' . $repeaterId . "\n";
            $written = @fwrite($socket, $request);
            if ($written === false || $written < strlen($request)) {
                ApiHttp::sendError(502, 'relay unavailable');
            }

            $line = @fgets($socket);
            if ($line === false) {
                ApiHttp::sendError(502, 'relay unavailable');
            }
            $line = rtrim($line, "\r\n");

            if (!str_starts_with($line, 'OK')) {
                $status = 502;
                $message = 'upstream unavailable';
                if (preg_match('/^ERR\s+(\d{3})(?:\s+(.*))?$/', $line, $matches) === 1) {
                    $status = (int) $matches[1];
                    $message = trim((string) ($matches[2] ?? '')) ?: $message;
                }
                ApiHttp::sendError($status, $message);
            }

            $contentType = strtoupper($type) === 'LIVE' ? 'text/event-stream' : 'video/x-flv';
            if (strtoupper($type) === 'FLV' && preg_match('/^OK\s+(.+)$/', $line, $matches) === 1) {
                $upstreamType = trim($matches[1]);
                if ($upstreamType !== '') {
                    $contentType = $upstreamType;
                }
            }

            ApiHttp::disableOutputBuffering();
            http_response_code(200);
            header('Content-Type: ' . $contentType);
            header('Cache-Control: no-cache, no-transform');
            header('X-Accel-Buffering: no');
            ApiHttp::flushOutput();

            stream_set_blocking($socket, true);
            stream_set_timeout($socket, 3600);
            while (!feof($socket)) {
                if (connection_aborted()) {
                    break;
                }
                $chunk = @fread($socket, 8192);
                if ($chunk === false) {
                    break;
                }
                if ($chunk !== '') {
                    echo $chunk;
                    ApiHttp::flushOutput();
                    continue;
                }
                $meta = stream_get_meta_data($socket);
                if (!empty($meta['timed_out']) || !empty($meta['eof'])) {
                    break;
                }
            }
        } finally {
            if (is_resource($socket)) {
                @fclose($socket);
            }
        }
        exit;
    }
}
