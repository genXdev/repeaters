#!/usr/bin/env php
<?php

require_once __DIR__ . '/../src/AprsIngest.php';

$configFile = getenv('APRS_CONFIG') ?: (__DIR__ . '/../config/config.php');
if (!file_exists($configFile)) {
    fwrite(STDERR, "Config file not found: {$configFile}\n");
    exit(1);
}

$config = require $configFile;
$storagePath = $config['storagePath'] ?? (__DIR__ . '/../var/aprs-state.json');
$lockDirectory = dirname($storagePath . '.ingest.lock');
if (!is_dir($lockDirectory)) {
    @mkdir($lockDirectory, 0770, true);
}
$lock = @fopen($storagePath . '.ingest.lock', 'c');
if ($lock === false || !@flock($lock, LOCK_EX | LOCK_NB)) {
    fwrite(STDERR, "Another APRS ingest instance is already running\n");
    exit(1);
}

$ingest = new AprsIngest($config);

while (true) {
    try {
        $ingest->run();
    } catch (Throwable $error) {
        fwrite(STDERR, '[' . gmdate('c') . '] ingest error: ' . $error->getMessage() . "\n");
        sleep(5);
    }
}
