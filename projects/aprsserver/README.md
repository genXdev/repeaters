# APRS server (PHP 8, Apache/Linux)

Replacement for the old C# APRS backend. It ingests APRS-IS packets, caches QRV/QRT lists and tracked stations/trails with the old semantics, and exposes an SSE feed of the old `Proxy:*` JSON events.

## Layout

- `public/index.php` — `GET /api/aprs/events` (SSE), `GET /api/aprs/stations` (snapshot JSON), `GET /api/aprs/health`
- `bin/aprs-ingest.php` — long-running CLI ingest daemon
- `src/AprsPacketParser.php`, `src/AprsStationTracker.php`, `src/AprsFeedStore.php`, `src/AprsIngest.php`
- `config/config.sample.php` — copy to `config/config.php` (outside webroot preferably) and fill APRS-IS callsign/passcode, filters, banned lists, repeater QRV rules
- `apache/genxdev-aprs.conf` — alias `/api/aprs` before any generic `/api/` rule
- `systemd/genxdev-aprs-ingest.service.sample` — ingest service unit

## Environment / requirements

Server headers observed on `https://pi2nos.hamnet.nl` (2026-12-16): `Server: Apache` (no version/PHP banner, no `X-Powered-By`), `Vary: Accept-Encoding` (so mod_deflate is likely enabled), static and JSON responses served by Apache, `/api/live/whep` proxied through an internal nginx (502 when media upstream is down). PHP version, loaded PHP modules and available `AllowOverride` cannot be determined remotely.

Requirements for the APRS handler on Hobbyscoop's Apache:
- Apache 2.4 with `mod_rewrite` enabled (for `public/.htaccess`) and either `mod_php` or `mod_proxy_fcgi`/PHP-FPM (PHP 8 CLI + web with standard `json`; SQLite is not required by this implementation — the store is a lock-protected JSON file with an event ring buffer).
- `AllowOverride FileInfo Options` (or equivalent `Alias`/vhost snippet from `apache/genxdev-aprs.conf`) so the provided `.htaccess` applies; if overrides are not allowed, merge the `.htaccess` rules into the vhost.
- Writable state directory outside the webroot (`storagePath` in config; default `var/aprs-state.json`), writable by both the ingest service user and the web PHP user (or both run under the same group).
- Outbound TCP access to APRS-IS port 14580 for the two amateur sources (Netherlands `r/52/05/300` and Netherlands Antilles `r/12/-69/165`, both `rotate.aprs2.net:14580`, merged by one ingest process), plus a valid APRS-IS callsign/passcode in config. CB is no longer used.
- On PHP-FPM, `php_flag`/`php_value` in `.htaccess` do not apply; set `output_buffering=0`, `zlib.output_compression=0`, `request_terminate_timeout` in the pool instead.
- QRV/QRT keyword rules and banned station lists live in `config/config.sample.php`, `config/bannedAPRSStations.json` and `config/bannedAPRSTrackStations.json` (per-repeater rules, no hardcoded PHP branches).

## Stability and recovery

The ingest daemon uses non-blocking socket reads and reconnects automatically when a source disconnects, stops sending data, or reaches its maximum connection age. Reconnects use exponential backoff; a dead source never blocks the other source, timers, or state flushes. One malformed packet or parser error is logged and skipped without dropping the connection.

Optional config keys (defaults shown; existing configs work without them):

- `connectTimeoutSeconds` (5), `reconnectBackoffSeconds` (5), `reconnectBackoffMaximumSeconds` (60)
- `sourceIdleTimeoutSeconds` (300): reconnect when a source sends no data for this long; `0` disables.
- `sourceMaxAgeSeconds` (21600): rotate connections after this age; `0` disables.
- `maxTrackPositionsPerStation` (720): cap stored trail points per station.
- `flushIntervalMilliseconds` (200): state flush debounce.

`GET /api/aprs/health` reports `ingestAliveAt`, `ingestAliveAgeSeconds`, and per-source `connected`, `connectedAt`, `lastDataAt`, and `lastError`. A stale `ingestAliveAgeSeconds` or an old `lastDataAt` shows which side is stalled.

## Automated deployment (SFTP) and install

Local script `.powershell\Deploy-AprsServer.ps1` uploads the project over SFTP (Posh-SSH) to the remote app directory, creates directories and a missing `config/config.php`, and protects existing banned-list files. The password is prompted or read from `APRS_DEPLOY_PASSWORD`; it is not stored in the script.

```powershell
# From the aprsserver project folder:
.\.powershell\Deploy-AprsServer.ps1 -ComputerName 192.168.1.14 -UserName rene -RemotePath /home/rene/aprsserver
```

For the build hook, copy `.powershell\deploy.settings.sample.psd1` to `.powershell\deploy.settings.psd1`; `.powershell\8_Deployment.ps1` calls the deploy script when that settings file exists.

Linux server installer (Debian/Raspbian) `install-apache-php.sh`:
- installs `apache2`, `php-cli`, `php-json`, `libapache2-mod-php`;
- enables `rewrite`, `headers`, `alias`; configures Apache on port **8099** by default so it does not collide with Pi-hole lighttpd on port 80;
- creates a dedicated vhost/document root for the app, group `genxdev-aprs`, writable `var`, protected `config/config.php`;
- checks every ancestor directory of the app root and grants directory traversal (`o+x`) where the web/ingest user cannot reach it;
- installs and starts `genxdev-aprs-ingest.service` (systemd) with `APRS_CONFIG` pointing at the deployed config.

```bash
sudo bash /home/rene/aprsserver/install-apache-php.sh --app-dir /home/rene/aprsserver --port 8099
```

Then check `http://<host>:8099/api/aprs/health` and `http://<host>:8099/api/aprs/events`.

## Deploy outline

1. Copy `public/`, `src/`, `bin/` to `/opt/genxdev-aprs/` and config to `/etc/genxdev-aprs/config.php`; set `APRS_CONFIG=/etc/genxdev-aprs/config.php`.
2. Create a writable `/var/lib/genxdev-aprs` state directory; point `storagePath` there.
3. Install systemd unit and enable `genxdev-aprs-ingest`.
4. Add Apache alias snippet; ensure no output buffering/compression on `/api/aprs/`.
5. Verify `curl https://host/api/aprs/health` and `curl -N https://host/api/aprs/events`.
