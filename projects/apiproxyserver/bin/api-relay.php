#!/usr/bin/env php
<?php

require_once __DIR__ . '/../src/ApiRelayDaemon.php';

if (!extension_loaded('curl')) {
    fwrite(STDERR, "The PHP curl extension is required for api-relay.php\n");
    exit(1);
}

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

$lockPath = (string) ($config['relay']['statePath'] ?? (__DIR__ . '/../var/live-events-state.json')) . '.relay.lock';
$lockDirectory = dirname($lockPath);
if (!is_dir($lockDirectory)) {
    @mkdir($lockDirectory, 0775, true);
}
$lock = @fopen($lockPath, 'c');
if ($lock === false || !@flock($lock, LOCK_EX | LOCK_NB)) {
    fwrite(STDERR, '[' . gmdate('c') . '] Another API relay instance is already running' . "\n");
    exit(1);
}

while (true) {
    try {
        $daemon = new ApiRelayDaemon($config);
        $daemon->run();
    } catch (Throwable $error) {
        fwrite(STDERR, '[' . gmdate('c') . '] relay error: ' . $error->getMessage() . "\n");
        sleep(5);
    }
}
