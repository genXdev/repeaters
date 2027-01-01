<?php

class AprsFeedStore
{
    private string $path;
    private int $ringBufferSize;
    private ?string $lastSavedHash = null;

    public function __construct(string $path, int $ringBufferSize = 500)
    {
        $this->path = $path;
        $this->ringBufferSize = $ringBufferSize;
        $directory = dirname($path);
        if (!is_dir($directory) && !@mkdir($directory, 0770, true) && !is_dir($directory)) {
            throw new RuntimeException('Unable to create APRS store directory: ' . $directory);
        }
    }

    public function getPath(): string
    {
        return $this->path;
    }

    public function read(): array
    {
        return $this->withLock(function (array $data): array {
            return $data;
        }, LOCK_SH, 8000);
    }

    public function save(array $data): bool
    {
        if (count($data['events'] ?? []) > $this->ringBufferSize) {
            $data['events'] = array_slice($data['events'], -$this->ringBufferSize);
        }

        $encoded = json_encode($data, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($encoded === false) {
            throw new RuntimeException('Unable to encode APRS store');
        }

        $hash = hash('sha256', $encoded);
        if ($hash === $this->lastSavedHash) {
            return false;
        }

        $this->withRawLock(function () use ($encoded): void {
            $tmp = $this->path . '.tmp';
            $written = @file_put_contents($tmp, $encoded);
            if ($written === false || $written !== strlen($encoded)) {
                @unlink($tmp);
                throw new RuntimeException('Unable to write APRS store');
            }
            if (!@rename($tmp, $this->path)) {
                @unlink($tmp);
                throw new RuntimeException('Unable to replace APRS store');
            }
        }, LOCK_EX, 10000);

        $this->lastSavedHash = $hash;
        return true;
    }

    private function withLock(callable $callback, int $lockType, int $timeoutMilliseconds): mixed
    {
        return $this->withRawLock(function () use ($callback): mixed {
            return $callback($this->load());
        }, $lockType, $timeoutMilliseconds);
    }

    private function withRawLock(callable $callback, int $lockType, int $timeoutMilliseconds): mixed
    {
        $lockPath = $this->path . '.lock';
        $lock = @fopen($lockPath, 'c');
        if ($lock === false) {
            throw new RuntimeException('Unable to open APRS store lock');
        }
        @chmod($lockPath, 0660);

        $deadline = microtime(true) + ($timeoutMilliseconds / 1000.0);
        $locked = false;

        try {
            while (true) {
                if (flock($lock, $lockType | LOCK_NB)) {
                    $locked = true;
                    break;
                }

                if (microtime(true) >= $deadline) {
                    throw new RuntimeException('Timed out waiting for APRS store lock');
                }

                usleep(5000);
            }

            return $callback();
        } finally {
            if ($locked) flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    private function load(): array
    {
        if (!file_exists($this->path)) {
            return ['snapshot' => null, 'events' => [], 'nextEventId' => 1, 'updatedAt' => null, 'ingestAliveAt' => null, 'sources' => []];
        }

        $raw = file_get_contents($this->path);
        $data = $raw === false ? null : json_decode($raw, true);
        if (!is_array($data)) {
            return ['snapshot' => null, 'events' => [], 'nextEventId' => 1, 'updatedAt' => null, 'ingestAliveAt' => null, 'sources' => []];
        }

        return array_merge(['snapshot' => null, 'events' => [], 'nextEventId' => 1, 'updatedAt' => null, 'ingestAliveAt' => null, 'sources' => []], $data);
    }
}
