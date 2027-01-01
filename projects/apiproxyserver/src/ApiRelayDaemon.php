<?php

require_once __DIR__ . '/ApiConfig.php';
require_once __DIR__ . '/ApiHttp.php';
require_once __DIR__ . '/ApiCache.php';
require_once __DIR__ . '/SseParser.php';
require_once __DIR__ . '/FlvStreamParser.php';

class ApiRelayDaemon
{
    private const UpstreamUserAgent = 'GenXdevApiProxyServer/1.0';

    private array $config;
    private array $relayConfig;
    private array $cacheConfig;
    private $server = null;
    private $multi = null;
    private array $clients = [];
    private array $socketClientMap = [];
    private int $nextClientId = 1;
    private array $repeaters = [];
    private array $live = [];
    private array $flv = [];
    private array $handleMap = [];
    private ApiCache $cache;
    private bool $running = true;
    private bool $liveStateDirty = false;
    private float $nextLivePersistAt = 0.0;
    private float $lastCachePurgeAt = 0.0;

    public function __construct(array $config)
    {
        $this->config = $config;
        $this->relayConfig = $config['relay'];
        $this->cacheConfig = $config['cache'];
        $this->cache = new ApiCache($this->cacheConfig);
    }

    public function run(): void
    {
        $this->initializeRepeaters();
        $this->loadLiveState();

        [$host, $port] = ApiConfig::parseListenAddress((string) $this->relayConfig['listen']);
        $context = stream_context_create([
            'socket' => [
                'so_reuseaddr' => true,
            ],
        ]);
        $this->server = @stream_socket_server(
            'tcp://' . $host . ':' . $port,
            $errno,
            $errstr,
            STREAM_SERVER_BIND | STREAM_SERVER_LISTEN,
            $context);
        if ($this->server === false) {
            throw new RuntimeException('Unable to listen on ' . $host . ':' . $port . ': ' . $errstr . ' (' . $errno . ')');
        }
        stream_set_blocking($this->server, false);

        $this->multi = curl_multi_init();

        if (function_exists('pcntl_async_signals') && function_exists('pcntl_signal')) {
            pcntl_async_signals(true);
            $stop = function (): void {
                $this->running = false;
            };
            pcntl_signal(SIGTERM, $stop);
            pcntl_signal(SIGINT, $stop);
        }

        register_shutdown_function(function (): void {
            $this->persistLiveState();
            foreach ($this->clients as $client) {
                if (is_resource($client['socket'])) {
                    @fclose($client['socket']);
                }
            }
            if (is_resource($this->server)) {
                @fclose($this->server);
            }
        });

        $this->log('API relay listening on ' . $host . ':' . $port . ' for repeaters: ' . implode(', ', array_keys($this->repeaters)));

        while ($this->running) {
            $this->processCurl();
            $this->flushClientOutputs();
            $this->tickTimers();
            $this->processCurl();

            $read = [];
            $write = [];
            if (is_resource($this->server)) {
                $read[] = $this->server;
            }
            foreach ($this->clients as $client) {
                if (!is_resource($client['socket'])) {
                    continue;
                }
                $read[] = $client['socket'];
                if ($client['output'] !== '') {
                    $write[] = $client['socket'];
                }
            }

            $except = null;
            if (count($read) === 0 && count($write) === 0) {
                usleep(10000);
                continue;
            }
            $changed = @stream_select($read, $write, $except, 0, 10000);
            if ($changed === false) {
                usleep(10000);
                continue;
            }
            if ($changed === 0) {
                continue;
            }

            foreach ($read as $stream) {
                if ($stream === $this->server) {
                    $this->acceptClients();
                    continue;
                }
                $clientId = $this->socketClientMap[(int) $stream] ?? null;
                if ($clientId !== null) {
                    $this->handleClientReadable($clientId);
                }
            }
            $this->flushClientOutputs();
        }

        $this->shutdown();
    }

    public function stop(): void
    {
        $this->running = false;
    }

    private function initializeRepeaters(): void
    {
        $this->repeaters = [];
        $this->live = [];
        $this->flv = [];
        foreach ($this->config['apiRepeaters'] as $repeaterId => $repeaterConfig) {
            $id = (string) $repeaterId;
            $upstream = (string) $repeaterConfig['upstream'];
            $this->repeaters[$id] = [
                'id' => $id,
                'prefix' => (string) $repeaterConfig['prefix'],
                'upstream' => $upstream,
            ];
            $this->live[$id] = [
                'id' => $id,
                'url' => $upstream . 'api/events',
                'handleId' => null,
                'connected' => false,
                'statusCode' => 0,
                'parser' => new SseParser(),
                'frameRaw' => null,
                'receivedAt' => 0,
                'lastEventId' => null,
                'backoff' => 0,
                'nextConnectAt' => 0.0,
                'demandUntil' => 0.0,
            ];
            $this->flv[$id] = [
                'id' => $id,
                'url' => $upstream . 'api/live/flv',
                'handleId' => null,
                'connected' => false,
                'statusCode' => 0,
                'headers' => [],
                'contentType' => 'video/x-flv',
                'parser' => new FlvStreamParser(),
                'demandUntil' => 0.0,
                'pendingClients' => [],
            ];
        }
    }

    private function loadLiveState(): void
    {
        $path = (string) $this->relayConfig['statePath'];
        if (!is_file($path)) {
            return;
        }
        $raw = @file_get_contents($path);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($decoded)) {
            return;
        }
        foreach ($decoded as $repeaterId => $entry) {
            if (!is_array($entry) || !is_string($entry['frameRaw'] ?? null)) {
                continue;
            }
            if (!isset($this->live[(string) $repeaterId])) {
                continue;
            }
            $this->live[(string) $repeaterId]['frameRaw'] = $entry['frameRaw'];
            $this->live[(string) $repeaterId]['receivedAt'] = (int) ($entry['receivedAt'] ?? 0);
            $lastEventId = $entry['lastEventId'] ?? null;
            if (is_string($lastEventId) && $lastEventId !== '') {
                $this->live[(string) $repeaterId]['lastEventId'] = $lastEventId;
            }
        }
    }

    private function persistLiveState(): void
    {
        $path = (string) $this->relayConfig['statePath'];
        $directory = dirname($path);
        if (!is_dir($directory)) {
            @mkdir($directory, 0775, true);
        }
        $state = [];
        foreach ($this->live as $repeaterId => $entry) {
            if (is_string($entry['frameRaw']) && $entry['frameRaw'] !== '') {
                $state[$repeaterId] = [
                    'frameRaw' => $entry['frameRaw'],
                    'receivedAt' => (int) $entry['receivedAt'],
                    'lastEventId' => is_string($entry['lastEventId'] ?? null) ? $entry['lastEventId'] : null,
                ];
            }
        }
        $encoded = json_encode($state, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($encoded === false) {
            return;
        }
        $tempPath = $path . '.tmp.' . getmypid() . '.' . bin2hex(random_bytes(4));
        if (@file_put_contents($tempPath, $encoded) !== false && @rename($tempPath, $path)) {
            $this->liveStateDirty = false;
            return;
        }
        @unlink($tempPath);
    }

    private function acceptClients(): void
    {
        while (true) {
            $socket = @stream_socket_accept($this->server, 0);
            if ($socket === false) {
                return;
            }
            stream_set_blocking($socket, false);
            $clientId = $this->nextClientId++;
            $this->clients[$clientId] = [
                'id' => $clientId,
                'socket' => $socket,
                'type' => null,
                'repeaterId' => null,
                'readBuffer' => '',
                'output' => '',
                'closeAfterFlush' => false,
                'handshakeComplete' => false,
                'baseTimestamp' => null,
                'nextHeartbeatAt' => 0.0,
            ];
            $this->socketClientMap[(int) $socket] = $clientId;
        }
    }

    private function handleClientReadable(int $clientId): void
    {
        if (!isset($this->clients[$clientId])) {
            return;
        }
        $socket = $this->clients[$clientId]['socket'];
        $data = @fread($socket, 4096);
        if ($data === false || $data === '') {
            if (feof($socket)) {
                $this->closeClient($clientId);
            }
            return;
        }

        $client = &$this->clients[$clientId];
        if ($client['handshakeComplete']) {
            return;
        }

        $client['readBuffer'] .= $data;
        if (strlen($client['readBuffer']) > 512) {
            $client['output'] .= "ERR 400 invalid request\n";
            $client['closeAfterFlush'] = true;
            return;
        }
        $newline = strpos($client['readBuffer'], "\n");
        if ($newline === false) {
            return;
        }
        $line = trim(substr($client['readBuffer'], 0, $newline));
        $client['readBuffer'] = '';
        unset($client);

        if (preg_match('/^(LIVE|FLV)\s+([A-Za-z0-9._-]+)$/', $line, $matches) !== 1) {
            $this->appendOutputAndClose($clientId, "ERR 400 invalid request\n");
            return;
        }
        $type = strtolower($matches[1]);
        $repeaterId = $matches[2];
        if (!isset($this->repeaters[$repeaterId])) {
            $this->appendOutputAndClose($clientId, "ERR 404 unknown repeater\n");
            return;
        }

        $now = microtime(true);
        $grace = (float) $this->relayConfig['idleGraceSeconds'];

        if ($type === 'live') {
            $state = &$this->live[$repeaterId];
            $wasIdle = $now >= $state['demandUntil'];
            $state['demandUntil'] = $now + $grace;
            if ($wasIdle && $state['handleId'] === null) {
                $state['nextConnectAt'] = 0.0;
                $state['backoff'] = 0;
            }
            unset($state);
            $this->clients[$clientId]['type'] = 'live';
            $this->clients[$clientId]['repeaterId'] = $repeaterId;
            $this->clients[$clientId]['handshakeComplete'] = true;
            $this->clients[$clientId]['nextHeartbeatAt'] = $now + (float) $this->relayConfig['heartbeatSeconds'];
            $this->clients[$clientId]['output'] .= "OK\n";
            $frameRaw = $this->live[$repeaterId]['frameRaw'];
            if (is_string($frameRaw) && $frameRaw !== '') {
                $this->clients[$clientId]['output'] .= 'data: ' . $frameRaw . "\n\n";
            }
            return;
        }

        $state = &$this->flv[$repeaterId];
        $state['demandUntil'] = $now + $grace;
        if ($state['connected']) {
            $contentType = $state['contentType'] !== '' ? $state['contentType'] : 'video/x-flv';
            $this->clients[$clientId]['output'] .= 'OK ' . $contentType . "\n" . $state['parser']->getInitialBytes();
            $this->clients[$clientId]['type'] = 'flv';
            $this->clients[$clientId]['repeaterId'] = $repeaterId;
            $this->clients[$clientId]['handshakeComplete'] = true;
        } else {
            $this->clients[$clientId]['type'] = 'flv';
            $this->clients[$clientId]['repeaterId'] = $repeaterId;
            $state['pendingClients'][] = $clientId;
        }
        unset($state);
    }

    private function appendOutputAndClose(int $clientId, string $text): void
    {
        if (!isset($this->clients[$clientId])) {
            return;
        }
        $this->clients[$clientId]['output'] .= $text;
        $this->clients[$clientId]['closeAfterFlush'] = true;
    }

    private function flushClientOutputs(): void
    {
        foreach (array_keys($this->clients) as $clientId) {
            if (!isset($this->clients[$clientId])) {
                continue;
            }
            $client = &$this->clients[$clientId];
            if ($client['output'] === '') {
                if ($client['closeAfterFlush']) {
                    unset($client);
                    $this->closeClient($clientId);
                    continue;
                }
                unset($client);
                continue;
            }
            if (!is_resource($client['socket'])) {
                unset($client);
                $this->closeClient($clientId);
                continue;
            }
            $written = @fwrite($client['socket'], $client['output']);
            if ($written === false) {
                unset($client);
                $this->closeClient($clientId);
                continue;
            }
            if ($written > 0) {
                $client['output'] = substr($client['output'], $written);
            }
            $shouldClose = $client['output'] === '' && $client['closeAfterFlush'];
            unset($client);
            if ($shouldClose) {
                $this->closeClient($clientId);
            }
        }
    }

    private function closeClient(int $clientId): void
    {
        if (!isset($this->clients[$clientId])) {
            return;
        }
        $client = $this->clients[$clientId];
        if ($client['type'] === 'flv' && $client['repeaterId'] !== null && isset($this->flv[$client['repeaterId']])) {
            $pending = &$this->flv[$client['repeaterId']]['pendingClients'];
            $pending = array_values(array_filter($pending, static fn(int $id): bool => $id !== $clientId));
            unset($pending);
        }
        if ($client['type'] === 'live' && $client['repeaterId'] !== null && isset($this->live[$client['repeaterId']])) {
            if ($this->countClients('live', $client['repeaterId'], $clientId) === 0) {
                $this->live[$client['repeaterId']]['demandUntil'] = microtime(true) + (float) $this->relayConfig['idleGraceSeconds'];
            }
        }
        if ($client['type'] === 'flv' && $client['repeaterId'] !== null && isset($this->flv[$client['repeaterId']])) {
            if ($this->countClients('flv', $client['repeaterId'], $clientId) === 0) {
                $this->flv[$client['repeaterId']]['demandUntil'] = microtime(true) + (float) $this->relayConfig['idleGraceSeconds'];
            }
        }
        if (is_resource($client['socket'])) {
            $this->socketClientMap[(int) $client['socket']] = null;
            unset($this->socketClientMap[(int) $client['socket']]);
            @fclose($client['socket']);
        }
        unset($this->clients[$clientId]);
    }

    private function countClients(string $type, string $repeaterId, ?int $excludeClientId = null): int
    {
        $count = 0;
        foreach ($this->clients as $client) {
            if ($excludeClientId !== null && $client['id'] === $excludeClientId) {
                continue;
            }
            if ($client['closeAfterFlush']) {
                continue;
            }
            if ($client['type'] !== $type || $client['repeaterId'] !== $repeaterId) {
                continue;
            }
            if ($type === 'flv' && !$client['handshakeComplete']) {
                $count++;
                continue;
            }
            if ($client['handshakeComplete']) {
                $count++;
            }
        }
        return $count;
    }

    private function tickTimers(): void
    {
        $now = microtime(true);
        $grace = (float) $this->relayConfig['idleGraceSeconds'];
        $heartbeat = (float) $this->relayConfig['heartbeatSeconds'];
        $liveMaxBuffered = (int) $this->relayConfig['liveMaxClientBufferedBytes'];

        foreach (array_keys($this->live) as $repeaterId) {
            $state = &$this->live[$repeaterId];
            $clientCount = $this->countClients('live', $repeaterId);
            if ($clientCount > 0) {
                $state['demandUntil'] = $now + $grace;
            }
            if ($state['handleId'] === null &&
                ($clientCount > 0 || $now < $state['demandUntil']) &&
                $now >= $state['nextConnectAt']) {
                unset($state);
                $this->connectLive($repeaterId);
                continue;
            }
            if ($state['handleId'] !== null && $clientCount === 0 && $now >= $state['demandUntil']) {
                unset($state);
                $this->stopLive($repeaterId);
                continue;
            }
            unset($state);
        }

        foreach (array_keys($this->flv) as $repeaterId) {
            $state = &$this->flv[$repeaterId];
            $clientCount = $this->countClients('flv', $repeaterId);
            if ($clientCount > 0) {
                $state['demandUntil'] = $now + $grace;
            }
            if ($clientCount > 0 && $state['handleId'] === null) {
                unset($state);
                $this->connectFlv($repeaterId);
                continue;
            }
            if ($state['handleId'] !== null && $clientCount === 0 && $now >= $state['demandUntil']) {
                unset($state);
                $this->stopFlv($repeaterId);
                continue;
            }
            unset($state);
        }

        foreach (array_keys($this->clients) as $clientId) {
            if (!isset($this->clients[$clientId])) {
                continue;
            }
            $client = &$this->clients[$clientId];
            if ($client['type'] === 'live' && $client['handshakeComplete'] && !$client['closeAfterFlush'] &&
                $now >= $client['nextHeartbeatAt']) {
                if (strlen($client['output']) < $liveMaxBuffered) {
                    $client['output'] .= ": keepalive\n\n";
                }
                $client['nextHeartbeatAt'] = $now + $heartbeat;
            }
            unset($client);
        }

        if ($this->liveStateDirty && $now >= $this->nextLivePersistAt) {
            $this->persistLiveState();
            $this->nextLivePersistAt = $now + (float) $this->relayConfig['persistIntervalSeconds'];
        }

        $cleanupInterval = max(1, (int) ($this->cacheConfig['cleanupIntervalSeconds'] ?? 300));
        if ($now - $this->lastCachePurgeAt >= $cleanupInterval) {
            $this->lastCachePurgeAt = $now;
            try {
                $this->cache->purgeExpired();
            } catch (Throwable $error) {
                $this->log('Cache cleanup failed: ' . $error->getMessage());
            }
        }
    }

    private function connectLive(string $repeaterId): void
    {
        $state = &$this->live[$repeaterId];
        if ($state['handleId'] !== null) {
            return;
        }
        $state['statusCode'] = 0;
        $state['connected'] = false;
        $state['parser'] = new SseParser();

        $curl = curl_init($state['url']);
        $handleId = self::handleId($curl);
        $state['handleId'] = $handleId;
        $this->handleMap[$handleId] = ['repeater' => $repeaterId, 'kind' => 'live', 'handle' => $curl];

        $timeoutSeconds = (int) $this->relayConfig['upstreamIdleTimeoutSeconds'];
        $upstreamHeaders = [
            'Accept: text/event-stream',
            'Cache-Control: no-cache',
            'User-Agent: ' . self::UpstreamUserAgent,
        ];
        $lastEventId = $state['lastEventId'] ?? null;
        if (is_string($lastEventId) && $lastEventId !== '') {
            $upstreamHeaders[] = 'Last-Event-ID: ' . ApiHttp::sanitizeHeaderValue($lastEventId);
        }
        curl_setopt_array($curl, [
            CURLOPT_HTTPGET => true,
            CURLOPT_HTTPHEADER => $upstreamHeaders,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 0,
            CURLOPT_LOW_SPEED_LIMIT => 1,
            CURLOPT_LOW_SPEED_TIME => $timeoutSeconds,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_NOSIGNAL => true,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HEADERFUNCTION => function ($handle, string $line) use ($repeaterId): int {
                return $this->onLiveHeader($repeaterId, $line);
            },
            CURLOPT_WRITEFUNCTION => function ($handle, string $data) use ($repeaterId): int {
                return $this->onLiveData($repeaterId, $data);
            },
        ]);
        curl_multi_add_handle($this->multi, $curl);
        unset($state);
    }

    private function onLiveHeader(string $repeaterId, string $line): int
    {
        if (!isset($this->live[$repeaterId])) {
            return 0;
        }
        $trimmed = trim($line);
        if (preg_match('/^HTTP\/\S+\s+(\d{3})/', $trimmed, $matches) === 1) {
            $this->live[$repeaterId]['statusCode'] = (int) $matches[1];
        }
        return strlen($line);
    }

    private function onLiveData(string $repeaterId, string $data): int
    {
        if (!isset($this->live[$repeaterId])) {
            return 0;
        }
        $statusCode = (int) $this->live[$repeaterId]['statusCode'];
        if ($statusCode !== 0 && $statusCode !== 200) {
            return strlen($data);
        }

        $parser = $this->live[$repeaterId]['parser'];
        $parser->feed($data, function (array $event) use ($repeaterId): void {
            $this->handleLiveEvent($repeaterId, $event);
        });

        if ($this->live[$repeaterId]['statusCode'] === 200) {
            $this->live[$repeaterId]['connected'] = true;
        }
        return strlen($data);
    }

    private function handleLiveEvent(string $repeaterId, array $event): void
    {
        if (!isset($this->live[$repeaterId])) {
            return;
        }
        if (isset($event['id']) && is_string($event['id']) && $event['id'] !== $this->live[$repeaterId]['lastEventId']) {
            $this->live[$repeaterId]['lastEventId'] = $event['id'];
            if (!$this->liveStateDirty) {
                $this->nextLivePersistAt = microtime(true) + (float) $this->relayConfig['persistIntervalSeconds'];
            }
            $this->liveStateDirty = true;
        }
        $payload = $event['data'] ?? null;
        if (!is_string($payload)) {
            return;
        }
        $decoded = json_decode($payload, true);
        if (!is_array($decoded) || !isset($decoded['events']) || !is_array($decoded['events'])) {
            return;
        }
        $raw = str_contains($payload, "\n")
            ? (string) json_encode($decoded, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE)
            : $payload;
        if ($raw === '') {
            return;
        }

        $state = &$this->live[$repeaterId];
        $state['connected'] = true;
        $state['backoff'] = 0;
        $state['nextConnectAt'] = 0.0;
        if ($state['frameRaw'] !== $raw) {
            $state['frameRaw'] = $raw;
            $state['receivedAt'] = self::nowMs();
            if (!$this->liveStateDirty) {
                $this->nextLivePersistAt = microtime(true) + (float) $this->relayConfig['persistIntervalSeconds'];
            }
            $this->liveStateDirty = true;
        }
        unset($state);
        $this->broadcastLiveFrame($repeaterId, $raw);
    }

    private function broadcastLiveFrame(string $repeaterId, string $raw): void
    {
        $maxBuffered = (int) $this->relayConfig['liveMaxClientBufferedBytes'];
        $message = 'data: ' . $raw . "\n\n";
        foreach ($this->clients as $clientId => $client) {
            if ($client['type'] !== 'live' || $client['repeaterId'] !== $repeaterId ||
                !$client['handshakeComplete'] || $client['closeAfterFlush']) {
                continue;
            }
            if (strlen($this->clients[$clientId]['output']) >= $maxBuffered) {
                continue;
            }
            $this->clients[$clientId]['output'] .= $message;
        }
    }

    private function onLiveFinished(string $repeaterId, int $resultCode): void
    {
        if (!isset($this->live[$repeaterId])) {
            return;
        }
        $state = &$this->live[$repeaterId];
        $state['handleId'] = null;
        $state['connected'] = false;
        $state['statusCode'] = 0;
        $state['parser'] = new SseParser();

        $base = (float) $this->relayConfig['reconnectBackoffSeconds'];
        $maximum = (float) $this->relayConfig['reconnectBackoffMaximumSeconds'];
        $previous = (float) $state['backoff'];
        $next = $previous > 0 ? min($maximum, $previous * 2) : $base;
        $state['backoff'] = $next;
        $state['nextConnectAt'] = microtime(true) + $next;
        unset($state);
        if ($resultCode !== CURLE_OK) {
            $this->log('Live events upstream ended for ' . $repeaterId . ' (curl ' . $resultCode . ')');
        }
    }

    private function stopLive(string $repeaterId): void
    {
        if (!isset($this->live[$repeaterId])) {
            return;
        }
        $handleId = $this->live[$repeaterId]['handleId'];
        if ($handleId !== null) {
            $this->removeHandle($handleId);
            $this->live[$repeaterId]['handleId'] = null;
        }
        $this->live[$repeaterId]['connected'] = false;
        $this->live[$repeaterId]['statusCode'] = 0;
        $this->live[$repeaterId]['parser'] = new SseParser();
    }

    private function connectFlv(string $repeaterId): void
    {
        $state = &$this->flv[$repeaterId];
        if ($state['handleId'] !== null) {
            return;
        }
        $state['statusCode'] = 0;
        $state['connected'] = false;
        $state['headers'] = [];
        $state['contentType'] = 'video/x-flv';
        $state['parser'] = new FlvStreamParser();

        $curl = curl_init($state['url']);
        $handleId = self::handleId($curl);
        $state['handleId'] = $handleId;
        $this->handleMap[$handleId] = ['repeater' => $repeaterId, 'kind' => 'flv', 'handle' => $curl];

        $connectTimeout = (int) $this->relayConfig['flvUpstreamConnectTimeoutSeconds'];
        $idleTimeout = (int) $this->relayConfig['upstreamIdleTimeoutSeconds'];
        curl_setopt_array($curl, [
            CURLOPT_HTTPGET => true,
            CURLOPT_HTTPHEADER => [
                'Accept: */*',
                'Cache-Control: no-cache',
                'User-Agent: ' . self::UpstreamUserAgent,
            ],
            CURLOPT_CONNECTTIMEOUT => $connectTimeout,
            CURLOPT_TIMEOUT => 0,
            CURLOPT_LOW_SPEED_LIMIT => 1,
            CURLOPT_LOW_SPEED_TIME => max($idleTimeout, 30),
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_NOSIGNAL => true,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_HEADERFUNCTION => function ($handle, string $line) use ($repeaterId): int {
                return $this->onFlvHeader($repeaterId, $line);
            },
            CURLOPT_WRITEFUNCTION => function ($handle, string $data) use ($repeaterId): int {
                return $this->onFlvData($repeaterId, $data);
            },
        ]);
        curl_multi_add_handle($this->multi, $curl);
        unset($state);
    }

    private function onFlvHeader(string $repeaterId, string $line): int
    {
        if (!isset($this->flv[$repeaterId])) {
            return 0;
        }
        $trimmed = trim($line);
        if (preg_match('/^HTTP\/\S+\s+(\d{3})/', $trimmed, $matches) === 1) {
            $this->flv[$repeaterId]['statusCode'] = (int) $matches[1];
            $this->flv[$repeaterId]['headers'] = [];
            return strlen($line);
        }
        if ($trimmed === '') {
            if ((int) $this->flv[$repeaterId]['statusCode'] === 200 && !$this->flv[$repeaterId]['connected']) {
                $contentType = ApiHttp::getHeaderValue($this->flv[$repeaterId]['headers'], 'Content-Type');
                if ($contentType !== null && stripos($contentType, 'flv') !== false) {
                    $this->flv[$repeaterId]['contentType'] = trim($contentType);
                } else {
                    $this->flv[$repeaterId]['contentType'] = 'video/x-flv';
                }
                $this->flv[$repeaterId]['connected'] = true;
                $this->activatePendingFlvClients($repeaterId);
            }
            return strlen($line);
        }
        $colon = strpos($line, ':');
        if ($colon !== false) {
            $name = trim(substr($line, 0, $colon));
            $value = trim(substr($line, $colon + 1));
            if ($name !== '') {
                $this->flv[$repeaterId]['headers'][] = [$name, $value];
            }
        }
        return strlen($line);
    }

    private function activatePendingFlvClients(string $repeaterId): void
    {
        if (!isset($this->flv[$repeaterId])) {
            return;
        }
        $state = &$this->flv[$repeaterId];
        $contentType = $state['contentType'] !== '' ? $state['contentType'] : 'video/x-flv';
        $initialBytes = $state['parser']->getInitialBytes();
        $pendingClients = $state['pendingClients'];
        $state['pendingClients'] = [];
        unset($state);

        foreach ($pendingClients as $clientId) {
            if (!isset($this->clients[$clientId])) {
                continue;
            }
            $this->clients[$clientId]['output'] .= 'OK ' . $contentType . "\n" . $initialBytes;
            $this->clients[$clientId]['handshakeComplete'] = true;
        }
    }

    private function onFlvData(string $repeaterId, string $data): int
    {
        if (!isset($this->flv[$repeaterId])) {
            return 0;
        }
        if ((int) $this->flv[$repeaterId]['statusCode'] !== 200) {
            return strlen($data);
        }

        $parser = $this->flv[$repeaterId]['parser'];
        $events = $parser->feed($data);
        foreach ($events as $event) {
            $kind = $event['kind'] ?? '';
            $bytes = $event['bytes'] ?? '';
            if (!is_string($bytes) || $bytes === '') {
                continue;
            }
            if ($kind === 'tag') {
                $this->broadcastFlvTag($repeaterId, $bytes, (int) ($event['timestamp'] ?? 0));
            } else {
                $this->broadcastFlvRaw($repeaterId, $bytes);
            }
        }
        return strlen($data);
    }

    private function broadcastFlvRaw(string $repeaterId, string $bytes): void
    {
        $maxBuffered = (int) $this->relayConfig['flvMaxClientBufferedBytes'];
        foreach (array_keys($this->clients) as $clientId) {
            if (!isset($this->clients[$clientId])) {
                continue;
            }
            $client = $this->clients[$clientId];
            if ($client['type'] !== 'flv' || $client['repeaterId'] !== $repeaterId ||
                !$client['handshakeComplete'] || $client['closeAfterFlush']) {
                continue;
            }
            if (strlen($client['output']) + strlen($bytes) > $maxBuffered) {
                $this->closeClient($clientId);
                continue;
            }
            $this->clients[$clientId]['output'] .= $bytes;
        }
    }

    private function broadcastFlvTag(string $repeaterId, string $tagBytes, int $timestamp): void
    {
        $maxBuffered = (int) $this->relayConfig['flvMaxClientBufferedBytes'];
        foreach (array_keys($this->clients) as $clientId) {
            if (!isset($this->clients[$clientId])) {
                continue;
            }
            $client = $this->clients[$clientId];
            if ($client['type'] !== 'flv' || $client['repeaterId'] !== $repeaterId ||
                !$client['handshakeComplete'] || $client['closeAfterFlush']) {
                continue;
            }
            if ($client['baseTimestamp'] === null) {
                $this->clients[$clientId]['baseTimestamp'] = $timestamp;
            }
            $relative = (($timestamp - (int) $this->clients[$clientId]['baseTimestamp']) & 0xFFFFFFFF);
            $copy = FlvStreamParser::withTimestamp($tagBytes, $relative);
            if (strlen($client['output']) + strlen($copy) > $maxBuffered) {
                $this->closeClient($clientId);
                continue;
            }
            $this->clients[$clientId]['output'] .= $copy;
        }
    }

    private function onFlvFinished(string $repeaterId, int $resultCode): void
    {
        if (!isset($this->flv[$repeaterId])) {
            return;
        }
        $state = &$this->flv[$repeaterId];
        $state['handleId'] = null;
        $state['connected'] = false;
        $state['statusCode'] = 0;
        $state['headers'] = [];
        $state['contentType'] = 'video/x-flv';
        $pendingClients = $state['pendingClients'];
        $state['pendingClients'] = [];
        $state['parser'] = new FlvStreamParser();
        unset($state);

        foreach ($pendingClients as $clientId) {
            if (!isset($this->clients[$clientId])) {
                continue;
            }
            $this->clients[$clientId]['output'] .= "ERR 502 upstream unavailable\n";
            $this->clients[$clientId]['closeAfterFlush'] = true;
        }
        foreach (array_keys($this->clients) as $clientId) {
            if (!isset($this->clients[$clientId])) {
                continue;
            }
            $client = $this->clients[$clientId];
            if ($client['type'] !== 'flv' || $client['repeaterId'] !== $repeaterId) {
                continue;
            }
            $this->clients[$clientId]['closeAfterFlush'] = true;
        }
        if ($resultCode !== CURLE_OK) {
            $this->log('FLV upstream ended for ' . $repeaterId . ' (curl ' . $resultCode . ')');
        }
    }

    private function stopFlv(string $repeaterId): void
    {
        if (!isset($this->flv[$repeaterId])) {
            return;
        }
        $handleId = $this->flv[$repeaterId]['handleId'];
        if ($handleId !== null) {
            $this->removeHandle($handleId);
            $this->flv[$repeaterId]['handleId'] = null;
        }
        $this->flv[$repeaterId]['connected'] = false;
        $this->flv[$repeaterId]['statusCode'] = 0;
        $this->flv[$repeaterId]['headers'] = [];
        $this->flv[$repeaterId]['contentType'] = 'video/x-flv';
        $this->flv[$repeaterId]['parser'] = new FlvStreamParser();
        $this->flv[$repeaterId]['pendingClients'] = [];
    }

    private function processCurl(): void
    {
        if ($this->multi === null) {
            return;
        }
        do {
            $status = curl_multi_exec($this->multi, $running);
        } while ($status === CURLM_CALL_MULTI_PERFORM);

        while (true) {
            $info = curl_multi_info_read($this->multi);
            if ($info === false) {
                break;
            }
            $handle = $info['handle'] ?? null;
            if ($handle === null) {
                continue;
            }
            $handleId = self::handleId($handle);
            $meta = $this->handleMap[$handleId] ?? null;
            if ($meta === null) {
                continue;
            }
            unset($this->handleMap[$handleId]);
            @curl_multi_remove_handle($this->multi, $handle);
            @curl_close($handle);
            $resultCode = (int) ($info['result'] ?? CURLE_OK);
            if ($meta['kind'] === 'live') {
                $this->onLiveFinished($meta['repeater'], $resultCode);
            } else {
                $this->onFlvFinished($meta['repeater'], $resultCode);
            }
        }
    }

    private function removeHandle(int $handleId): void
    {
        $meta = $this->handleMap[$handleId] ?? null;
        unset($this->handleMap[$handleId]);
        if ($meta === null) {
            return;
        }
        $handle = $meta['handle'] ?? null;
        if ($handle !== null) {
            @curl_multi_remove_handle($this->multi, $handle);
            @curl_close($handle);
        }
    }

    private function handleId($handle): int
    {
        return is_object($handle) ? spl_object_id($handle) : (int) $handle;
    }

    private function shutdown(): void
    {
        $this->persistLiveState();
        if (is_array($this->handleMap)) {
            foreach ($this->handleMap as $handleId => $meta) {
                // handles are closed by curl_multi_close below
            }
        }
        if ($this->multi !== null) {
            @curl_multi_close($this->multi);
            $this->multi = null;
        }
        foreach ($this->clients as $client) {
            if (is_resource($client['socket'])) {
                @fclose($client['socket']);
            }
        }
        $this->clients = [];
        $this->socketClientMap = [];
        if (is_resource($this->server)) {
            @fclose($this->server);
        }
        $this->server = null;
    }

    private function log(string $message): void
    {
        fwrite(STDERR, '[' . gmdate('c') . '] ' . $message . "\n");
    }

    private static function nowMs(): int
    {
        return (int) round(microtime(true) * 1000.0);
    }
}
