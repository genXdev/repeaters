<?php

class FlvStreamParser
{
    private const MaxTagDataSize = 16 * 1024 * 1024;

    private string $mode = 'header';
    private string $buffer = '';
    private ?string $headerBytes = null;
    private array $initTags = [];

    public function reset(): void
    {
        $this->mode = 'header';
        $this->buffer = '';
        $this->headerBytes = null;
        $this->initTags = [];
    }

    public function getInitialBytes(): string
    {
        $result = $this->headerBytes ?? '';
        foreach ($this->initTags as $tag) {
            $result .= $tag;
        }
        return $result;
    }

    /**
     * Parses a chunk and returns ordered events:
     * ['kind' => 'header'|'tag'|'raw', 'bytes' => string, 'timestamp' => ?int]
     */
    public function feed(string $chunk): array
    {
        $events = [];
        if ($chunk === '') {
            return $events;
        }

        if ($this->mode === 'passthrough') {
            $events[] = ['kind' => 'raw', 'bytes' => $chunk];
            return $events;
        }

        $buffer = $this->buffer === '' ? $chunk : ($this->buffer . $chunk);
        $offset = 0;
        $length = strlen($buffer);

        if ($this->mode === 'header') {
            if ($length < 3) {
                $this->buffer = $buffer;
                return $events;
            }
            if (substr($buffer, 0, 3) !== 'FLV') {
                $this->mode = 'passthrough';
                $this->buffer = '';
                $events[] = ['kind' => 'raw', 'bytes' => $buffer];
                return $events;
            }
            if ($length < 9) {
                $this->buffer = $buffer;
                return $events;
            }
            $dataOffset = self::readUint32BE($buffer, 5);
            if ($dataOffset < 9 || $dataOffset > 1024 * 1024) {
                $this->mode = 'passthrough';
                $this->buffer = '';
                $events[] = ['kind' => 'raw', 'bytes' => $buffer];
                return $events;
            }
            $headerLength = $dataOffset + 4;
            if ($length < $headerLength) {
                $this->buffer = $buffer;
                return $events;
            }
            $headerBytes = substr($buffer, 0, $headerLength);
            $offset = $headerLength;
            $this->headerBytes = $headerBytes;
            $events[] = ['kind' => 'header', 'bytes' => $headerBytes];
            $this->mode = 'tags';
        }

        while ($this->mode === 'tags') {
            $remaining = $length - $offset;
            if ($remaining < 11) {
                break;
            }
            $tagType = ord($buffer[$offset]) & 0x1F;
            $dataSize = (ord($buffer[$offset + 1]) << 16) |
                (ord($buffer[$offset + 2]) << 8) |
                ord($buffer[$offset + 3]);
            if (!in_array($tagType, [8, 9, 18], true) || $dataSize > self::MaxTagDataSize) {
                $this->mode = 'passthrough';
                $events[] = ['kind' => 'raw', 'bytes' => substr($buffer, $offset)];
                $offset = $length;
                break;
            }
            $totalLength = 11 + $dataSize + 4;
            if ($remaining < $totalLength) {
                break;
            }
            $tagBytes = substr($buffer, $offset, $totalLength);
            $offset += $totalLength;
            $timestamp = self::readTagTimestamp($tagBytes);
            if (self::isInitTag($tagBytes)) {
                $normalized = $tagBytes;
                self::writeTagTimestamp($normalized, 0);
                $this->initTags[] = $normalized;
            }
            $events[] = ['kind' => 'tag', 'bytes' => $tagBytes, 'timestamp' => $timestamp];
        }

        if ($offset === 0) {
            $this->buffer = $buffer;
        } elseif ($offset >= $length) {
            $this->buffer = '';
        } else {
            $this->buffer = substr($buffer, $offset);
        }

        return $events;
    }

    public static function withTimestamp(string $tagBytes, int $timestamp): string
    {
        $copy = $tagBytes;
        self::writeTagTimestamp($copy, $timestamp);
        return $copy;
    }

    public static function readTagTimestamp(string $tagBytes): int
    {
        return ((ord($tagBytes[7]) << 24) |
            (ord($tagBytes[4]) << 16) |
            (ord($tagBytes[5]) << 8) |
            ord($tagBytes[6])) & 0xFFFFFFFF;
    }

    public static function writeTagTimestamp(string &$tagBytes, int $timestamp): void
    {
        $value = $timestamp & 0xFFFFFFFF;
        $tagBytes[4] = chr(($value >> 16) & 0xFF);
        $tagBytes[5] = chr(($value >> 8) & 0xFF);
        $tagBytes[6] = chr($value & 0xFF);
        $tagBytes[7] = chr(($value >> 24) & 0xFF);
    }

    public static function isInitTag(string $tagBytes): bool
    {
        $tagType = ord($tagBytes[0]) & 0x1F;
        if ($tagType === 18) {
            return true;
        }
        $dataSize = (ord($tagBytes[1]) << 16) | (ord($tagBytes[2]) << 8) | ord($tagBytes[3]);
        if ($dataSize < 2) {
            return false;
        }
        if ($tagType === 8) {
            $soundFormat = (ord($tagBytes[11]) >> 4) & 0x0F;
            return $soundFormat === 10 && ord($tagBytes[12]) === 0;
        }
        if ($tagType === 9) {
            $codecId = ord($tagBytes[11]) & 0x0F;
            return ($codecId === 7 || $codecId === 12) && ord($tagBytes[12]) === 0;
        }
        return false;
    }

    private static function readUint32BE(string $bytes, int $offset): int
    {
        return ((ord($bytes[$offset]) << 24) |
            (ord($bytes[$offset + 1]) << 16) |
            (ord($bytes[$offset + 2]) << 8) |
            ord($bytes[$offset + 3])) & 0xFFFFFFFF;
    }
}
