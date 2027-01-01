#!/usr/bin/env php
<?php

require_once __DIR__ . '/../src/ApiConfig.php';
require_once __DIR__ . '/../src/AprsIngest.php';

$configFile = getenv('APIPROXYSERVER_CONFIG');
if (!is_string($configFile) || $configFile === '') {
    $configFile = getenv('APRS_CONFIG');
}
if (!is_string($configFile) || $configFile === '') {
    $configFile = __DIR__ . '/../config/config.php';
}
if (!file_exists($configFile)) {
    fwrite(STDERR, "Config file not found: {$configFile}\n");
    exit(1);
}

try {
    $config = ApiConfig::load($configFile);
} catch (Throwable $error) {
    fwrite(STDERR, '[' . gmdate('c') . '] Config error: ' . $error->getMessage() . "\n");
    exit(1);
}
$storagePath = $config['storagePath'] ?? (__DIR__ . '/../var/aprs-state.json');
$lockDirectory = dirname($storagePath . '.ingest.lock');
if (!is_dir($lockDirectory)) {
    @mkdir($lockDirectory, 0770, true);
}
$lock = @fopen($storagePath . '.ingest.lock', 'c');
if ($lock === false || !@flock($lock, LOCK_EX | LOCK_NB)) {
    fwrite(STDERR, '[' . gmdate('c') . "] Another APRS ingest instance is already running\n");
    exit(1);
}

$ingest = null;

while (true) {
    try {
        if ($ingest === null) {
            $ingest = new AprsIngest($config);
        }
        $ingest->run();
    } catch (Throwable $error) {
        fwrite(STDERR, '[' . gmdate('c') . '] ingest error: ' . $error->getMessage() . "\n");
        sleep(5);
    }
}
