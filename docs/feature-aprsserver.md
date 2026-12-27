# APRS server (PHP 8, Apache/Linux)

The APRS server ingests APRS-IS packets, caches QRV/QRT lists and tracked
stations/trails, and exposes an SSE feed of the `Proxy:*` JSON events. It lives
in [`../projects/aprsserver`](../projects/aprsserver).

## Contents

- [Runtime behavior](#runtime-behavior)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Install on Linux (Debian/Raspbian)](#install-on-linux-debianraspbian)
- [Verification](#verification)

## Runtime behavior

[`public/index.php`](../projects/aprsserver/public/index.php) serves:

| Endpoint | Purpose |
| --- | --- |
| `GET /api/aprs/events` | SSE stream with the current station snapshot and live `Proxy:*` events |
| `GET /api/aprs/stations` | Current station snapshot as JSON |
| `GET /api/aprs/health` | Source connection and ingest status (`updatedAt`, `ingestAliveAt`, `sources`) |

- [`AprsStationTracker.php`](../projects/aprsserver/src/AprsStationTracker.php)
  normalizes QRV callsigns, matches them case-insensitively, and keeps tracked
  station state. Mobile track waypoints require at least 20m of movement
  (50m once multiple waypoints exist); smaller changes replace the last point
  instead of creating a new waypoint. Non-mobile symbols keep only the latest
  position. QRV snapshot entries and live QRV/QRT events include the
  configured `repeater` id so the repeaters SharedWorker can filter QRV state
  per repeater; callsign matching there preserves SSIDs. The client shows
  tracked APRS stations with at least one position.
- SSE connections are capped by `sseMaxDurationSeconds`. Clients use
  `EventSource`
  ([`SseStream.ts`](../projects/repeaters/src/apiworker/SseStream.ts)), which
  reconnects automatically and sends `Last-Event-ID`; keep event ID tracking
  working.
- The SSE response must use exact `Content-Type: text/event-stream` without a
  charset parameter and `Cache-Control: no-cache, no-transform`. Some reverse
  proxies (including IIS/ARR) buffer responses with the charset form until the
  connection closes instead of streaming chunks. The SSE path clears PHP
  `default_charset` with `ini_set('default_charset', '')` before sending the
  header, and the APRS Apache configuration sets `AddDefaultCharset Off` so
  Apache does not append `charset=UTF-8` to `text/*` responses.

## Configuration

`config/config.php` is ignored and never committed. `OpenSsh`
deployment creates it from
[`config/config.sample.php`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/config/config.sample.php)
when missing; `Custom` scripts and manual deployments must create it
themselves. See [Deployment](#deployment) for the profile settings and
post-deploy recipe. Set at least:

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

## Deployment

The APRS server is a separate `GenXdev.PWA` project with its own deployment
profiles under `projects/aprsserver/.private/deployment/`. Config and secrets
are never shared with the repeaters project. Legacy solution-root
`.private/deployment` profiles are converted into both project stores on the
first `ensuretoolchain.ps1` run. See
[buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md) for the shared
profile engine and migration.

Create or edit an APRS profile:

```powershell
build -Project aprsserver -ChangeDeployProfile
build -Project aprsserver -DeployProfile aprs -Deploy
```

`DeploymentPlugin` always asks its standard questions first:
`Transport` (`None`, `Local`, `OpenSsh`, `Custom`) and `Cloudflare` (`Do you
use Cloudflare?` → clear cache and warm urls? → `ApiToken` secret, `ZoneId`,
and optional `UserAgent` secret).

Transport-specific questions:

- `OpenSsh` asks `Server`, `Port` (default 22), `UserName`, `RemotePath`,
  optional `IdentityFile`, optional `Password` (stored as a DPAPI secret in the
  APRS project's `.private/deployment/secrets/`), and `Mirror` (default false).
  Leaving `Password` empty uses non-interactive SSH config, ssh-agent, key, or
  certificate authentication (`BatchMode=yes`); an unset optional password is
  not prompted again during deployment.
- `Custom` asks for `Script`, optional `Arguments`, and `Mirror`; the script
  receives the packaged build output as `SourcePath`.

The APRS project has no custom project questions and no `PWAMetaPlugin`, so
Cloudflare cache purge can run when enabled while URL warming skips without a
site URL.

`Optimized` is not asked by the normal deploy wizard; it is included in
`-ChangeDeployProfile`, and an existing profile `Optimized` value is applied
when present (explicit build switches win).

[`4_CopyToOutput.ps1`](../projects/aprsserver/.powershell/4_CopyToOutput.ps1)
packages `src`, `bin`, `public`, `apache`, `systemd`, `config` (excluding
`config/config.php` and logs) plus `README.md` when present and
[`install-apache-php.sh`](../projects/aprsserver/install-apache-php.sh) into
`build/projects/aprsserver/`. The declarative `Transports.PostDeploy.OpenSsh`
recipe in
[`projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json)
then:

1. Uploads the configured folders and root files, including the tracked
   `config/banned*.json` ban lists, overwriting the remote copies.
2. Runs the post-deploy commands that create `var/`, create
   `config/config.php` from
   [`config/config.sample.php`](../projects/aprsserver/config/config.sample.php)
   when missing, tune the APRS filters/ring buffer, and fix execute/read
   permissions.
3. Attempts `sudo -n systemctl restart genxdev-aprs-ingest`; a restart failure
   is reported as a warning because files are already deployed (passwordless
   sudo is required for automatic restart).

APRS OpenSSH deployment does not mirror the remote directory (the standard
`Mirror` default is false and existing APRS profiles omit it), so server
configuration and runtime state are kept. It does not install Apache/systemd
by itself; run `install-apache-php.sh` on the server once when needed.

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
