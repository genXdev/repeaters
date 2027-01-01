<?php

class AprsPacketTypes
{
    public const Unknown = 0;
    public const Depricated = 1;
    public const Unsupported = 2;
    public const Position = 3;
    public const InvalidPosition = 4;
}

class FormatException extends Exception
{
}

class WayToUnprecise extends Exception
{
}

class AprsPacketBase
{
    public string $Station = '';
    public float $Mom = 0.0;

    public function StationNoSSID(): string
    {
        $i = strpos($this->Station, '-');

        if ($i !== false) {
            if ($i < strlen($this->Station) - 1) {
                $i2 = strpos($this->Station, '-', $i + 1);
                if ($i2 !== false && $i2 > 0) {
                    $i++;
                    return substr($this->Station, $i, $i2 - $i);
                }
                $ssid = substr($this->Station, $i + 1);
                if (!is_numeric($ssid) || (string) (int) $ssid !== $ssid) {
                    return $ssid;
                }
            }

            return substr($this->Station, 0, $i);
        }

        return $this->Station;
    }
}

class PositionPacket extends AprsPacketBase
{
    public float $Lat = 0.0;
    public float $Lon = 0.0;
    public float $Prc = -1.0;
    public int $SymC = 0;
    public bool $SymA = false;
    public ?string $SymO = null;
    public ?float $Alt = null;
    public ?float $Crs = null;
    public ?float $Spd = null;
    public ?string $Cmt = null;

    private const AlternateMobileSymbols = [29, 45, 49, 50, 72, 73, 82, 83, 85, 61, 74, 58, 62, 64, 77];
    private const PrimaryMobileSymbols = [0, 3, 6, 7, 8, 9, 10, 11, 25, 26, 27, 28, 29, 31, 33, 34, 36, 37, 46, 47, 51, 52, 54, 55, 57, 58, 61, 62, 63, 64, 65, 66, 67, 68, 69, 71, 72, 77, 73, 79, 82, 83, 84, 85];
    private const AlternateTrackSymbols = [29, 58, 61, 74, 82, 84, 85];
    private const PrimaryTrackSymbols = [0, 6, 9, 25, 27, 28, 29, 34, 46, 47, 52, 53, 55, 56, 58, 61, 64, 65, 67, 68, 69, 71, 73, 74, 79, 82, 84, 85];

    public function isMobileStation(): bool
    {
        return ($this->SymA && in_array($this->SymC, self::AlternateMobileSymbols, true)) ||
            (!$this->SymA && in_array($this->SymC, self::PrimaryMobileSymbols, true));
    }

    public function isMobileTrackSymbol(): bool
    {
        return self::isMobileTrackCode($this->SymC, $this->SymA);
    }

    public static function isMobileTrackCode(int $symbolCode, bool $isAlternateSymbolTable): bool
    {
        return $isAlternateSymbolTable
            ? in_array($symbolCode, self::AlternateTrackSymbols, true)
            : in_array($symbolCode, self::PrimaryTrackSymbols, true);
    }
}

class PacketDecoder
{
    private static array $overlayableAlterateSymbolCodes = [2, 5, 15, 29, 32, 54, 61, 62, 64, 66, 77, 82, 84, 85, 89];

    public static function decodePacket(string $packetWithAddressHeader, ?AprsPacketBase &$decodedPacket = null): int
    {
        $decodedPacket = null;

        try {
            $idxEnd = strpos($packetWithAddressHeader, ':');

            if ($idxEnd !== false && $idxEnd > 0) {
                $idx = strpos($packetWithAddressHeader, '>');
                if ($idx === false) return AprsPacketTypes::Unknown;

                $fromAddress = substr($packetWithAddressHeader, 0, $idx);
                $idx++;

                $idxNext = strpos($packetWithAddressHeader, ',', $idx);
                if ($idxNext === false) $idxNext = $idxEnd;

                $toAddress = substr($packetWithAddressHeader, $idx, $idxNext - $idx);
                $digipeaters = '';

                if ($idxNext !== $idxEnd) {
                    $idxNext++;
                    $digipeaters = substr($packetWithAddressHeader, $idxNext, $idxEnd - $idxNext);
                }

                return self::decodePacketParts(
                    $fromAddress,
                    $toAddress,
                    $digipeaters,
                    substr($packetWithAddressHeader, $idxEnd + 1),
                    $decodedPacket
                );
            }
        } catch (Throwable $error) {
        }

        $decodedPacket = null;
        return AprsPacketTypes::Unknown;
    }

    public static function decodePacketParts(string $fromAddress, string $toAddress, string $digipeaters, string $packet, ?AprsPacketBase &$decodedPacket = null): int
    {
        $decodedPacket = null;

        try {
            if (trim($packet) !== '') {
                $first = $packet[0];
                switch ($first) {
                    case '!':
                    case '=':
                    case '/':
                    case '@':
                    case "'":
                    case '`':
                    case "\xE2\x88\x9F":
                    case "\xE2\x86\x94":
                        return self::decodePositionPacket($fromAddress, $toAddress, $digipeaters, $packet, $decodedPacket);
                }
            }
        } catch (Throwable $error) {
        }

        $decodedPacket = null;
        return AprsPacketTypes::Unknown;
    }

    private static function decodePositionPacket(string $fromAddress, string $toAddress, string $digipeaters, string $packet, ?AprsPacketBase &$decodedPacket): int
    {
        $decodedPacket = null;

        try {
            if (strlen($packet) > 1) {
                $first = $packet[0];
                $isMicE = $first === "'" || $first === '`' || $first === "\xE2\x88\x9F" || $first === "\xE2\x86\x94";

                if ($isMicE) {
                    return self::decodeMicEPositionPacket($fromAddress, $toAddress, $digipeaters, $packet, $decodedPacket);
                }

                $isCompressed = strpos('0123456789', $packet[1]) === false;

                if ($isCompressed && strlen($packet) >= 14) {
                    return self::decodeCompressedPositionPacket($fromAddress, $toAddress, $digipeaters, $packet, $decodedPacket);
                }

                if (!$isCompressed && strlen($packet) >= 25) {
                    return self::decodeUncompressedPositionPacket($fromAddress, $toAddress, $digipeaters, $packet, $decodedPacket);
                }
            }
        } catch (Throwable $error) {
        }

        $decodedPacket = null;
        return AprsPacketTypes::InvalidPosition;
    }

    // Mike-E positions

    private static function decodeMicEPositionPacket(string $fromAddress, string $toAddress, string $digipeaters, string $packet, ?AprsPacketBase &$decodedPacket): int
    {
        if (strlen($packet) < 9) {
            $decodedPacket = null;
            return AprsPacketTypes::InvalidPosition;
        }

        self::getMicESymbol($fromAddress, $toAddress, $packet, $symbolCode, $isAlternateSymbolTable, $overlayCode);

        $precision = -1.0;
        $latitude = self::getMicELatitude($toAddress, $packet, $precision);
        $longitude = self::getMicELongitude($toAddress, $packet, $precision);
        $comment = self::gettMicEComment($packet);

        $position = new PositionPacket();
        $position->Station = $fromAddress;
        $position->Lat = $latitude;
        $position->Lon = $longitude;
        $position->Prc = $precision;
        $position->Mom = self::utcNowMilliseconds();
        $position->SymC = $symbolCode;
        $position->SymA = $isAlternateSymbolTable;
        $position->SymO = $overlayCode;
        $position->Alt = self::getUncompressedAltitude($comment);
        $position->Crs = self::getMicECourse($packet);
        $position->Spd = self::getMicESpeed($packet);
        $position->Cmt = trim($comment);

        $decodedPacket = $position;
        return AprsPacketTypes::Position;
    }

    private static function getMicESpeed(string $packet): ?float
    {
        $sp = self::min28($packet[4]);
        $dc = self::min28($packet[5]);
        $se = self::min28($packet[6]);

        $speedInTensOfKnots = $sp;
        $unitOfSpeed = $dc / 10.0;
        $speed = $speedInTensOfKnots * $unitOfSpeed;
        if ($speed >= 800) $speed -= 800.0;

        return self::roundHalfEven($speed * 1.852, 1);
    }

    private static function getMicECourse(string $packet): ?float
    {
        $sp = self::min28($packet[4]);
        $dc = self::min28($packet[5]);
        $se = self::min28($packet[6]);

        $courseInHundredsOfDegrees = ($dc % 10) / 100.0;
        $course = $se + $courseInHundredsOfDegrees;
        if ($course >= 400) $course -= 400.0;

        return self::roundHalfEven($course, 1);
    }

    private static function gettMicEComment(string $packet): string
    {
        $offset = 9;

        if ($offset >= strlen($packet) - 1) {
            return '';
        }

        $comment = substr($packet, $offset);

        if (str_starts_with($comment, '[')) {
            $i = strpos($comment, ']');
            if ($i !== false && $i > 0) {
                if ($i < strlen($comment) - 1) {
                    $comment = substr($comment, $i + 1);
                } else {
                    $comment = '';
                }
            }
        }

        return $comment;
    }

    private static function getMicELongitude(string $toAddress, string $packet, float &$precision): float
    {
        $offset = self::charIndex('PQRSTUVWXYZ', self::charAt($toAddress, 4)) >= 0 ? 100.0 : 0.0;
        $direction = self::charIndex('PQRSTUVWXYZ', self::charAt($toAddress, 5)) >= 0 ? -1.0 : 1.0;
        $degrees = self::min28(self::charAt($packet, 1)) + $offset;
        if ($degrees >= 180 && $degrees <= 189) {
            $degrees -= 80.0;
        } elseif ($degrees >= 190 && $degrees <= 199) {
            $degrees -= 190.0;
        }

        $minutes = self::min28(self::charAt($packet, 2));
        if ($minutes >= 60) $minutes -= 60.0;

        $seconds = self::min28(self::charAt($packet, 3)) / 100.0;

        return self::convertDegreeAngleToDouble($degrees, $minutes + $seconds, 0) * $direction;
    }

    private static function getMicELatDigit(string $c): string
    {
        $o = ord($c);
        if ($o >= 48 && $o <= 57) return $c;
        if ($o >= 65 && $o <= 74) return chr(48 + ($o - 65));
        if ($o >= 80 && $o <= 89) return chr(48 + ($o - 80));
        return ' ';
    }

    private static function getMicELatitude(string $toAddress, string $packet, float &$precision): float
    {
        $sb = self::getMicELatDigit(self::charAt($toAddress, 0)) . self::getMicELatDigit(self::charAt($toAddress, 1));
        $degrees = self::parseDouble($sb);

        $sb = self::getMicELatDigit(self::charAt($toAddress, 2)) . self::getMicELatDigit(self::charAt($toAddress, 3));
        $minutes = self::parseDouble($sb);

        $sb = self::getMicELatDigit(self::charAt($toAddress, 4)) . self::getMicELatDigit(self::charAt($toAddress, 5));
        $seconds = self::parseDouble($sb) / 100.0;

        $direction = self::charIndex('0123456789L', self::charAt($toAddress, 3)) >= 0 ? -1.0 : 1.0;

        return self::convertDegreeAngleToDouble($degrees, $minutes + $seconds, 0) * $direction;
    }

    private static function getMicESymbol(string $fromAddress, string $toAddress, string $packet, ?int &$symbolCode, ?bool &$isAlternateSymbolTable, ?string &$overlayCode): void
    {
        $tableChar = self::charAt($packet, 8);
        $isAlternateSymbolTable = $tableChar !== '/';
        $symbolCode = self::min33(self::charAt($packet, 7));
        $overlayCode = null;

        if (!$isAlternateSymbolTable) return;

        if ($tableChar !== '\\') {
            $overlayCode = $tableChar;
            return;
        }

        $overlayableAlterateSymbolCode = array_search($symbolCode, self::$overlayableAlterateSymbolCodes, true);
        $isOverlayableCode = $overlayableAlterateSymbolCode !== false;

        if ($isOverlayableCode) {
            $overlayCode = self::getUnCompressedCommentSymbolCode(9, $packet);
        }
    }

    // Uncompressed positions

    private static function decodeUncompressedPositionPacket(string $fromAddress, string $toAddress, string $digipeaters, string $packet, ?AprsPacketBase &$decodedPacket): int
    {
        $hasTimestamp = $packet[0] === '/' || $packet[0] === '@';
        self::getUnCompressedSymbol($fromAddress, $toAddress, $hasTimestamp, $packet, $symbolCode, $isAlternateSymbolTable, $overlayCode);

        $precision = -1.0;
        $latitude = self::getUncompressedLatitude($packet, $hasTimestamp, $precision);
        $longitude = self::getUncompressedLongitude($packet, $hasTimestamp, $precision);
        $comment = self::getUnCompressedComment($hasTimestamp, $packet);

        $position = new PositionPacket();
        $position->Station = $fromAddress;
        $position->Lat = $latitude;
        $position->Lon = $longitude;
        $position->Prc = $precision;
        $position->Mom = $hasTimestamp ? self::getUncompressedTimestamp($packet) : self::utcNowMilliseconds();
        $position->SymC = $symbolCode;
        $position->SymA = $isAlternateSymbolTable;
        $position->SymO = $overlayCode;
        $position->Alt = self::getUncompressedAltitude($comment);
        $position->Crs = self::getUncompressedCourse($comment);
        $position->Spd = self::getUncompressedSpeed($comment);
        $position->Cmt = trim($comment);

        $decodedPacket = $position;
        return AprsPacketTypes::Position;
    }

    private static function getUnCompressedSymbol(string $fromAddress, string $toAddress, bool $hasTimestamp, string $packet, ?int &$symbolCode, ?bool &$isAlternateSymbolTable, ?string &$overlayCode): void
    {
        $hasLongtimeStamp = $hasTimestamp && self::charIndex('01234567890', self::charAt($packet, 7)) >= 0;
        $offset = $hasTimestamp ? ($hasLongtimeStamp ? 17 : 16) : 9;

        $tableChar = self::charAt($packet, $offset);
        $isAlternateSymbolTable = $tableChar !== '/';
        $symbolCode = self::min33(self::charAt($packet, $offset + 10));
        $overlayCode = null;

        if (!$isAlternateSymbolTable) return;

        if ($tableChar !== '\\') {
            $overlayCode = $tableChar;
            return;
        }

        $overlayableAlterateSymbolCode = array_search($symbolCode, self::$overlayableAlterateSymbolCodes, true);
        $isOverlayableCode = $overlayableAlterateSymbolCode !== false;

        if ($isOverlayableCode) {
            $overlayCode = self::getUnCompressedCommentSymbolCode($offset + 11, $packet);
        }
    }

    private static function getUnCompressedCommentSymbolCode(int $offset, string $packet): ?string
    {
        if ($offset >= strlen($packet) - 1) {
            return null;
        }

        $comment = substr($packet, $offset);

        if (str_starts_with($comment, '[')) {
            $i = strpos($comment, ']');
            if ($i !== false && $i > 0) {
                return substr($comment, 1, $i - 1);
            }
        }

        return null;
    }

    private static function getUnCompressedComment(bool $hasTimestamp, string $packet): string
    {
        $hasLongtimeStamp = $hasTimestamp && self::charIndex('01234567890', self::charAt($packet, 7)) >= 0;
        $offset = $hasTimestamp ? ($hasLongtimeStamp ? 28 : 27) : 20;

        if ($offset >= strlen($packet) - 1) {
            return '';
        }

        $comment = substr($packet, $offset);

        if (str_starts_with($comment, '[')) {
            $i = strpos($comment, ']');
            if ($i !== false && $i > 0) {
                if ($i < strlen($comment) - 1) {
                    $comment = substr($comment, $i + 1);
                } else {
                    $comment = '';
                }
            }
        }

        return $comment;
    }

    private static function getUncompressedSpeed(string &$comment): ?float
    {
        if (strlen($comment) >= 7 && $comment[3] === '/') {
            $parsed = self::tryParseDouble(substr($comment, 4, 3), $speed);
            if ($parsed) {
                if (strlen($comment) > 7) {
                    $comment = substr($comment, 7);
                } else {
                    $comment = '';
                }

                return self::roundHalfEven($speed * 1.852, 1);
            }
        }

        return null;
    }

    private static function getUncompressedCourse(string &$comment): ?float
    {
        if (strlen($comment) >= 7 && $comment[3] === '/') {
            $parsed = self::tryParseDouble(substr($comment, 0, 3), $course);
            if ($parsed) {
                return self::roundHalfEven($course, 1);
            }
        }

        return null;
    }

    private static function getUncompressedAltitude(string &$comment): ?float
    {
        $i = strpos($comment, '/A=');
        if ($i !== false && ($i + 9 <= strlen($comment))) {
            $digits = substr($comment, $i + 3, 6);
            if (strlen($digits) === 6 && ctype_digit($digits)) {
                $feet = (int) $digits;
                $meters = self::roundHalfEven($feet * 0.3048, 1);
                if ($meters >= -500.0 && $meters <= 30000.0) {
                    $comment = substr($comment, 0, $i) . substr($comment, $i + 9);
                    return $meters;
                }
            }
        }

        return null;
    }

    private static function getUncompressedTimestamp(string $packet): float
    {
        $day = (int) substr($packet, 1, 2);

        switch ($packet[7]) {
            case 'z':
            case '/':
                $hour = (int) substr($packet, 3, 2);
                $minute = (int) substr($packet, 5, 2);
                if ($day < 1 || $day > 31 || $hour > 23 || $minute > 59) {
                    return self::utcNowMilliseconds();
                }
                $now = $packet[7] === 'z' ? self::utcNow() : new DateTimeImmutable('now');
                $date = self::resolveDayOfMonth($now, $day, $hour, $minute);
                if ($packet[7] === '/') {
                    $date = $date->setTimezone(new DateTimeZone('UTC'));
                }
                return self::dateTimeToMilliseconds($date);

            case 'h':
                $hour = (int) substr($packet, 1, 2);
                $minute = (int) substr($packet, 3, 2);
                $second = (int) substr($packet, 5, 2);
                if ($hour > 23 || $minute > 59 || $second > 59) {
                    return self::utcNowMilliseconds();
                }
                $nowZ = self::utcNow();
                $date = $nowZ->setTime($hour, $minute, $second);
                if ($date->getTimestamp() > $nowZ->getTimestamp() + 300) {
                    $date = $date->modify('-1 day');
                }
                return self::dateTimeToMilliseconds($date);

            default:
                if (self::charIndex('01234567890', $packet[7]) >= 0) {
                    $nowZ3 = self::utcNow();
                    $month = (int) substr($packet, 1, 2);
                    $day = (int) substr($packet, 3, 2);
                    $hour = (int) substr($packet, 5, 2);
                    $minute = (int) substr($packet, 7, 2);
                    $year = (int) $nowZ3->format('Y');
                    if (!checkdate($month, $day, $year) || $hour > 23 || $minute > 59) {
                        return self::utcNowMilliseconds();
                    }
                    $date = new DateTimeImmutable(sprintf('%04d-%02d-%02d %02d:%02d:00', $year, $month, $day, $hour, $minute), new DateTimeZone('UTC'));
                    if ($date->getTimestamp() > $nowZ3->getTimestamp() + 300) {
                        $date = $date->modify('-1 day');
                    }
                    return self::dateTimeToMilliseconds($date);
                }
                return self::utcNowMilliseconds();
        }
    }

    private static function resolveDayOfMonth(DateTimeImmutable $now, int $day, int $hour, int $minute): DateTimeImmutable
    {
        $year = (int) $now->format('Y');
        $month = (int) $now->format('n');
        $base = $now->setTime($hour, $minute, 0);
        $candidates = [];

        foreach ([-1, 0, 1] as $monthOffset) {
            $monthStart = (new DateTimeImmutable('now', $now->getTimezone()))
                ->setDate($year, $month, 1)
                ->setTime($hour, $minute, 0)
                ->modify(($monthOffset >= 0 ? '+' : '') . $monthOffset . ' months');
            $candidate = $monthStart->modify('+' . ($day - 1) . ' days');
            if ((int) $candidate->format('j') === $day) {
                $candidates[] = $candidate;
            }
        }

        if (count($candidates) === 0) {
            return $base;
        }

        usort($candidates, function (DateTimeImmutable $a, DateTimeImmutable $b) use ($base): int {
            return abs($a->getTimestamp() - $base->getTimestamp()) <=> abs($b->getTimestamp() - $base->getTimestamp());
        });

        return $candidates[0];
    }

    private static function getUncompressedLongitude(string $packet, bool $hasTimestamp, float &$precision): float
    {
        $hasLongtimeStamp = $hasTimestamp && self::charIndex('01234567890', self::charAt($packet, 7)) >= 0;
        $offset = $hasTimestamp ? ($hasLongtimeStamp ? 18 : 17) : 10;
        $direction = self::charAt($packet, $offset + 8) === 'W' ? -1.0 : 1.0;
        $nrOfSpaces = 0;
        for ($i = $offset; $i < $offset + 8; $i++) {
            if (self::charAt($packet, $i) === ' ') $nrOfSpaces++;
        }
        if ($nrOfSpaces > 1) throw new WayToUnprecise();
        $longitudeStr = str_replace(' ', '0', substr($packet, $offset, 8));
        return self::convertDegreeAngleToDouble(
            self::parseDouble(substr($longitudeStr, 0, 3)),
            self::parseDouble(substr($longitudeStr, 3, 2)) + (self::parseDouble(substr($longitudeStr, 6, 2)) / 100.0),
            0
        ) * $direction;
    }

    private static function getUncompressedLatitude(string $packet, bool $hasTimestamp, float &$precision): float
    {
        $hasLongtimeStamp = $hasTimestamp && self::charIndex('01234567890', self::charAt($packet, 7)) >= 0;
        $offset = $hasTimestamp ? ($hasLongtimeStamp ? 9 : 8) : 1;
        $direction = self::charAt($packet, $offset + 7) === 'S' ? -1.0 : 1.0;
        $nrOfSpaces = 0;
        for ($i = $offset; $i < $offset + 7; $i++) {
            if (self::charAt($packet, $i) === ' ') $nrOfSpaces++;
        }
        if ($nrOfSpaces > 1) throw new WayToUnprecise();
        $latitudeStr = str_replace(' ', '0', substr($packet, $offset, 7));
        return self::convertDegreeAngleToDouble(
            self::parseDouble(substr($latitudeStr, 0, 2)),
            self::parseDouble(substr($latitudeStr, 2, 2)) + (self::parseDouble(substr($latitudeStr, 5, 2)) / 100.0),
            0
        ) * $direction;
    }

    // Compressed position

    private static function decodeCompressedPositionPacket(string $fromAddress, string $toAddress, string $digipeaters, string $packet, ?AprsPacketBase &$decodedPacket): int
    {
        $c = self::min33(self::charAt($packet, 11));
        $s = self::min33(self::charAt($packet, 12));
        $t = self::min33(self::charAt($packet, 13));
        $hasAltitude = ($t & 16) === 16;
        $hasCourseAndSpeed = !$hasAltitude && ($c < 90);
        self::getCompressedSymbol($packet, $symbolCode, $isAlternateSymbolTable, $overlayCode);
        $comment = self::getCompressedComment($packet);

        $position = new PositionPacket();
        $position->Station = $fromAddress;
        $position->Lat = self::getCompressedLatitude($packet);
        $position->Lon = self::getCompressedLongitude($packet);
        $position->Mom = self::utcNowMilliseconds();
        $position->Prc = 0.12192;
        $position->SymC = $symbolCode;
        $position->SymA = $isAlternateSymbolTable;
        $position->SymO = $overlayCode;
        $position->Alt = $hasAltitude ? self::getCompressedAltitude($c, $s) : self::getUncompressedAltitude($comment);
        $position->Crs = $hasCourseAndSpeed ? self::getCompressedCourse($c) : self::getUncompressedCourse($comment);
        $position->Spd = $hasCourseAndSpeed ? self::getCompressedSpeed($s) : self::getUncompressedSpeed($comment);
        $position->Cmt = trim($comment);

        $decodedPacket = $position;
        return AprsPacketTypes::Position;
    }

    private static function getCompressedCourse(int $c): float
    {
        return self::roundHalfEven($c * 4.0, 1);
    }

    private static function getCompressedSpeed(int $s): float
    {
        return self::roundHalfEven(pow(1.08, $s) * 1.852, 1);
    }

    private static function getCompressedComment(string $packet): string
    {
        if (strlen($packet) < 15) {
            return '';
        }

        $comment = substr($packet, 14);

        if (str_starts_with($comment, '[')) {
            $i = strpos($comment, ']');
            if ($i !== false && $i > 0) {
                if ($i < strlen($comment) - 1) {
                    $comment = substr($comment, $i + 1);
                } else {
                    $comment = '';
                }
            }
        }

        return $comment;
    }

    private static function getCompressedCommentSymbolCode(string $packet): ?string
    {
        if (strlen($packet) < 26) {
            return null;
        }

        $comment = substr($packet, 25);

        if (str_starts_with($comment, '[')) {
            $i = strpos($comment, ']');
            if ($i !== false && $i > 0) {
                return substr($comment, 1, $i - 1);
            }
        }

        return null;
    }

    private static function getCompressedSymbol(string $packet, ?int &$symbolCode, ?bool &$isAlternateSymbolTable, ?string &$overlayCode): void
    {
        $tableChar = self::charAt($packet, 1);
        $isAlternateSymbolTable = $tableChar !== '/';
        $symbolCode = self::min33(self::charAt($packet, 10));
        $overlayCode = null;

        if (!$isAlternateSymbolTable) return;

        if ($tableChar !== '\\') {
            $overlayCode = $tableChar;
            return;
        }

        $overlayableAlterateSymbolCode = array_search($symbolCode, self::$overlayableAlterateSymbolCodes, true);
        $isOverlayableCode = $overlayableAlterateSymbolCode !== false;

        if ($isOverlayableCode) {
            $overlayCode = self::getCompressedCommentSymbolCode($packet);
        }
    }

    private static function getCompressedAltitude(int $c, int $s): float
    {
        return self::roundHalfEven(pow(1.002, (($c * 91) + $s)) * 0.3048, 1);
    }

    private static function getCompressedLatitude(string $packet): float
    {
        $y1 = self::min33(self::charAt($packet, 2));
        $y2 = self::min33(self::charAt($packet, 3));
        $y3 = self::min33(self::charAt($packet, 4));
        $y4 = self::min33(self::charAt($packet, 5));

        return self::roundHalfEven(90.0 - ((($y1 * 91.0 * 91.0 * 91.0) + ($y2 * 91.0 * 91.0) + ($y3 * 91.0) + $y4) / 380926.0), 9);
    }

    private static function getCompressedLongitude(string $packet): float
    {
        $y1 = self::min33(self::charAt($packet, 6));
        $y2 = self::min33(self::charAt($packet, 7));
        $y3 = self::min33(self::charAt($packet, 8));
        $y4 = self::min33(self::charAt($packet, 9));

        return self::roundHalfEven(-180.0 + ((($y1 * 91.0 * 91.0 * 91.0) + ($y2 * 91.0 * 91.0) + ($y3 * 91.0) + $y4) / 190463.0), 9);
    }

    // misc helpers

    private static function min33(string $character): int
    {
        $v = ord($character) - 33;
        if ($v >= 0 && $v < 256) return $v;
        return 255;
    }

    private static function min28(string $character): int
    {
        $v = ord($character) - 28;
        if ($v >= 0 && $v < 256) return $v;
        return 255;
    }

    private static function convertDegreeAngleToDouble(float $degrees, float $minutes, float $seconds): float
    {
        return self::roundHalfEven(
            $degrees + ($minutes > 0 ? $minutes / 60.0 : 0) + ($seconds > 0 ? $seconds / 3600.0 : 0),
            9
        );
    }

    private static function charAt(string $value, int $index): string
    {
        if ($index < 0 || $index >= strlen($value)) {
            throw new OutOfBoundsException('Index out of range');
        }
        return $value[$index];
    }

    private static function charIndex(string $haystack, string $needle): int
    {
        if ($needle === '') return -1;
        $index = strpos($haystack, $needle);
        return $index === false ? -1 : $index;
    }

    private static function utcNow(): DateTimeImmutable
    {
        return new DateTimeImmutable('now', new DateTimeZone('UTC'));
    }

    private static function utcNowMilliseconds(): float
    {
        return self::dateTimeToMilliseconds(self::utcNow());
    }

    private static function dateTimeToMilliseconds(DateTimeInterface $dateTime): float
    {
        return (float) $dateTime->format('U') * 1000.0 + (float) $dateTime->format('v');
    }

    private static function tryParseDouble(string $value, ?float &$result): bool
    {
        $trimmed = trim($value);
        if ($trimmed === '') return false;
        if (!preg_match('/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/', $trimmed)) {
            return false;
        }
        $result = (float) $trimmed;
        return true;
    }

    private static function parseDouble(string $value): float
    {
        if (!self::tryParseDouble($value, $result)) {
            throw new FormatException('Input string was not in a correct format: ' . $value);
        }
        return $result;
    }

    private static function roundHalfEven(float $value, int $digits): float
    {
        if (!is_finite($value)) return $value;
        $factor = 10 ** $digits;
        $scaled = $value * $factor;
        $floor = floor($scaled);
        $diff = $scaled - $floor;
        if ($diff > 0.5) {
            $rounded = $floor + 1;
        } elseif ($diff < 0.5) {
            $rounded = $floor;
        } else {
            $rounded = (fmod($floor, 2.0) === 0.0) ? $floor : $floor + 1;
        }
        return $rounded / $factor;
    }
}

class SymbolEnum
{
    public const Police = 1;
    public const DigiGreenStarWhiteCenter = 3;
    public const Phone = 4;
    public const DXCluster = 4;
    public const HFGateway = 6;
    public const SmallAircraft = 7;
    public const MobileSatelliteGroundStation = 8;
    public const SnowMobile = 10;
    public const RedCross = 11;
    public const BoyScouts = 12;
    public const HouseQth = 13;
    public const X = 14;
    public const Dot = 15;
    public const Num0 = 16;
    public const Num1 = 17;
    public const Num2 = 18;
    public const Num3 = 19;
    public const Num4 = 20;
    public const Num5 = 21;
    public const Num6 = 22;
    public const Num7 = 23;
    public const Num8 = 24;
    public const Num9 = 25;
    public const Fire = 26;
    public const Campground = 27;
    public const Motorcycle = 28;
    public const RailroadEngine = 29;
    public const Car = 30;
    public const FileServer = 31;
    public const HurricaneFuturePredication = 32;
    public const AidStation = 33;
    public const BBS = 34;
    public const Canoe = 35;
    public const Jet = 1234;
    public const Emergency = 101;
    public const DigiGreenStar = 103;
    public const BankOrAtm = 104;
    public const HFGatewayDiamond = 106;
    public const CrashSite = 107;
    public const Cloudy = 108;
    public const Snow = 110;
    public const Curch = 111;
    public const GirlScouts = 112;
    public const HouseHf = 113;
    public const UnknownPosition = 114;
    public const Circle1 = 116;
    public const Circle2 = 117;
    public const Circle3 = 118;
    public const Circle4 = 119;
    public const Circle5 = 120;
    public const Circle6 = 121;
    public const Circle7 = 122;
    public const Circle8 = 123;
    public const Circle9 = 124;
    public const GasStation = 125;
    public const Hail = 127;
    public const ParkPicnicArea = 128;
    public const NWSAdvisory = 129;
    public const CarWithOverlay = 130;
    public const InformationKiosk = 131;
    public const HurricaneTropicalStorm = 132;
    public const Box = 133;
    public const BlowingSnow = 134;
    public const Coastguard = 135;
}

class legacy
{
    public static function CreateCompressedLocationPacket(string $info, float $latitude, float $longitude, float $altitudeInMeters, int $symbol): string
    {
        $lat = (int) round(380926.0 * (90.0 - $latitude), 0, PHP_ROUND_HALF_EVEN);
        $lat1 = intdiv($lat, 91 * 91 * 91);
        $lat1d = $lat % (91 * 91 * 91);
        $lat2 = intdiv($lat1d, 91 * 91);
        $lat2d = $lat1d % (91 * 91);
        $lat3 = intdiv($lat2d, 91);
        $lat3d = $lat2d % 91;

        $lon = (int) round(190463.0 * (180.0 + $longitude), 0, PHP_ROUND_HALF_EVEN);
        $lon1 = intdiv($lon, 91 * 91 * 91);
        $lon1d = $lon % (91 * 91 * 91);
        $lon2 = intdiv($lon1d, 91 * 91);
        $lon2d = $lon1d % (91 * 91);
        $lon3 = intdiv($lon2d, 91);
        $lon3d = $lon2d % 91;

        $cs = log($altitudeInMeters * 3.28084, 1.002);
        $c = $cs / 91;
        $s = fmod($cs, 91);

        $bytes = [
            61,
            $symbol < 100 ? 47 : 92,
            33 + $lat1, 33 + $lat2, 33 + $lat3, 33 + $lat3d,
            33 + $lon1, 33 + $lon2, 33 + $lon3, 33 + $lon3d,
            $symbol < 100 ? 32 + $symbol : 32 + ($symbol - 100),
            33 + (int) $c,
            33 + (int) $s,
            33 + 16,
        ];

        return implode('', array_map(fn(int $value): string => chr($value & 0xFF), $bytes)) . $info;
    }
}
