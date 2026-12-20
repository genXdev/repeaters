# APRS server (PHP 8, Apache/Linux)

The APRS server ingests APRS-IS packets, caches QRV/QRT lists and tracked
stations/trails, and exposes an SSE feed of the `Proxy:*` JSON events. It lives
in [`../projects/aprsserver`](../projects/aprsserver).

## Runtime behavior

`public/index.php` serves:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/aprs/events` | SSE stream with the current station snapshot and live `Proxy:*` events |
| `GET /api/aprs/stations` | Current station snapshot as JSON |
| `GET /api/aprs/health` | Source connection and ingest status (`updatedAt`, `ingestAliveAt`, `sources`) |

- `AprsStationTracker.php` normalizes QRV callsigns, matches them
  case-insensitively, and keeps tracked station state. The client shows tracked
  APRS stations with at least one position.
- SSE connections are capped by `sseMaxDurationSeconds`. Clients use
  `EventSource` (`projects/repeaters/src/apiworker/SseStream.ts`), which
  reconnects automatically and sends `Last-Event-ID`; keep event ID tracking
  working.

## Configuration

`config/config.php` is ignored and never committed. `Sftp` and `OpenSsh`
deployments create it from
[`config/config.sample.php`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/config/config.sample.php)
when missing; `Custom` scripts and manual deployments must create it
themselves. Set at least:

| Key | Default / sample | Notes |
| --- | --- | --- |
| `sources` | `rotate.aprs2.net:14580`, filters `r/52/05/300` and `r/12/-69/165` | One ingest process merges both sources (Netherlands and Netherlands Antilles). Set a valid APRS-IS callsign/passcode; message packet filtering must not exclude APRS messages (QRV/QRT). |
| `storagePath` | `var/aprs-state.json` | State file; |
| `repeaters` | `pi2nos`, `pi6nos`, `pi3utr`, `pi3goe`, `pi1dft`, `meetnet`, `pi2non` | Per-repeater `qrRules` for QRV/QRT keyword matching. |
| `bannedAPRSStationsFile`, `bannedAPRSTrackStationsFile` | `config/bannedAPRSStations.json`, `config/bannedAPRSTrackStations.json` | Banned callsign lists. |
| `stationExpiryMilliseconds` | `900000` (15 minutes) | Expired stations are filtered from snapshots and SSE. |
| `sseMaxDurationSeconds` | `25` | Maximum SSE connection lifetime. |
| `allowedOrigins` | `['*']` | CORS origins allowed for API and SSE responses. |

The sample also holds heartbeat, polling, ring-buffer, timeout, and track-size
defaults.

## Install on Linux (Debian/Raspbian)

After files are deployed on the server, run the installer:

```bash
sudo bash /home/<user>/aprsserver/install-apache-php.sh \
  --app-dir /home/<user>/aprsserver \
  --port 8099
```

| Action | Detail |
| --- | --- |
| Packages | Installs `apache2`, `php-cli`, `php-json`, and `libapache2-mod-php` |
| Apache | Enables `rewrite`, `headers`, and `alias`; configures Apache on `--port` (default `8099`, avoiding a conflict with Pi-hole lighttpd on port 80) |
| Vhost | Creates a dedicated vhost/document root at `<app-dir>/public`, group `genxdev-aprs`, writable `var`, and protected `config/config.php` (mode 640) |
| Traversal | Checks every ancestor directory of the app root and adds `o+x` where the web/ingest user cannot traverse it (including a home directory such as `/home/<user>`) |
| Service | Installs, enables, and starts `genxdev-aprs-ingest.service` (systemd) with `APRS_CONFIG=<app-dir>/config/config.php` |
| Apache restart | Enables and restarts Apache |

If an existing Apache server is used instead of the installer, merge
[`apache/genxdev-aprs.conf`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/apache/genxdev-aprs.conf)
into the Apache configuration, adjust the alias path (the sample points at
`/var/www/genxdev-aprs/aprs-handler/public`), ensure `public/.htaccess`
applies or merge its rewrite rules into the vhost, keep the SSE settings, and
place it before any generic `/api/` proxy rule. Reload or restart Apache.

## Verification

From the server:

```bash
curl http://localhost:8099/api/aprs/health
curl http://localhost:8099/api/aprs/stations
curl -N http://localhost:8099/api/aprs/events
```

Through the frontend proxy:

```bash
curl https://<app-host>/api/aprs/health
curl https://<app-host>/api/aprs/stations
curl -N https://<app-host>/api/aprs/events
```

The health response should show the configured APRS-IS sources as connected and
a recent `updatedAt`/`ingestAliveAt`. On the PWA side, the APRS routes
(`api/aprs/`, `pi3utr/api/aprs/`) must be proxied before the generic `api/`
route; see [README.md](./README.md#verification-checklist) for the full
checklist.