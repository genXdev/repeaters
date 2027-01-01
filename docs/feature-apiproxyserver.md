# API proxy server (PHP 8, Apache/Linux)

The `apiproxyserver` project in
[`../projects/apiproxyserver`](../projects/apiproxyserver) is a PHP 8 +
Apache/Linux companion service that provides the same public API surface as the
[Cloudflare Worker](./feature-cloudflare-worker.md):

1. The APRS server: APRS-IS ingest, packet parsing, QRV/QRT tracking,
   station/track state, and the APRS endpoints under each configured repeater prefix.
2. Proxies for the repeater API, history, metadata, profile, and WHEP live-audio
   signaling endpoints for every configured repeater prefix.
3. Shared live SSE fan-out (`api/events`) and FLV live-audio fan-out
   (`api/live/flv`) through one upstream connection per repeater.
4. A disk cache with the same TTLs and audio window as the Cloudflare Worker,
   with byte-range support and automatic cleanup of expired entries.
5. Configurable CORS origins and Referer allowlists, defaulting to the official
   HAMNET and GenXdev hosts.

Because both projects expose the same paths and behavior, the apiproxyserver can
act as an independent fallback origin for Cloudflare-fronted sites via a DNS
change. See [Failover and infrastructure independence](#failover-and-infrastructure-independence).

## Contents

- [Architecture](#architecture)
- [Endpoints and routing](#endpoints-and-routing)
- [Live SSE fan-out](#live-sse-fan-out)
- [FLV relay](#flv-relay)
- [Caching and audio window](#caching-and-audio-window)
- [CORS and referer allowlists](#cors-and-referer-allowlists)
- [APRS server behavior](#aprs-server-behavior)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Install on Linux (Debian/Raspbian)](#install-on-linux-debianraspbian)
  - [Prerequisites](#prerequisites)
  - [First-time installation](#first-time-installation)
  - [Installer options and side effects](#installer-options-and-side-effects)
  - [After installation](#after-installation)
  - [Upgrade, rollback, and removal](#upgrade-rollback-and-removal)
  - [Troubleshooting](#troubleshooting)
- [Failover and infrastructure independence](#failover-and-infrastructure-independence)
- [Verification](#verification)
- [Migration](#migration)

## Architecture

| Component | Files | Purpose |
| --- | --- | --- |
| Apache vhost + front controller | `public/index.php`, `public/.htaccess` | Serves every path through `index.php`, applies CORS/Referer policy, routes APRS, live SSE, FLV, and proxied endpoints. |
| APRS ingest daemon | `bin/aprs-ingest.php`, `src/AprsIngest.php`, `src/AprsFeedStore.php`, `src/AprsPacketParser.php`, `src/AprsStationTracker.php` | Owns the APRS-IS TCP connections, parses packets, tracks stations, writes `var/aprs-state.json`. |
| Relay daemon | `bin/api-relay.php`, `src/ApiRelayDaemon.php`, `src/SseParser.php`, `src/FlvStreamParser.php` | Owns the single upstream `api/events` SSE and `api/live/flv` connections per repeater and fans them out over an internal loopback listener. |
| HTTP/proxy/cache | `src/ApiConfig.php`, `src/ApiHttp.php`, `src/ApiProxy.php`, `src/ApiCache.php`, `src/RelayClient.php` | Configuration defaults, CORS/Referer checks, cURL streaming proxy, disk cache, and streaming relay-client bridge. |
| Configuration and deployment | `config/config.sample.php`, `config/deployment.defaults.json`, `apache/genxdev-apiproxyserver.conf`, `systemd/*.sample`, `install-apache-php.sh`, `.PWA-configuration.json`, `.powershell/` | Runtime configuration, deployment defaults/override generation, Apache/systemd samples, installer, and GenXdev.PWA packaging/deployment hooks. |

The relay daemon listens on `relay.listen` (default `127.0.0.1:8098`) and accepts
tiny internal commands `LIVE <repeaterId>` and `FLV <repeaterId>`. The front
controller connects to that loopback listener and copies the stream to the HTTP
client. The listener is bound to loopback and is not a public API.

## Endpoints and routing

The front controller matches the longest configured `apiRepeaters` prefix first
(`/pi2nos/` for PI2NOS and `/pi3utr/` for PI3UTR by default).

| Public path under a repeater prefix | Handler |
| --- | --- |
| `api/aprs/events` | APRS SSE stream (snapshot first, then events; `Last-Event-ID`/`since`). |
| `api/aprs/stations` | APRS current station snapshot JSON. |
| `api/aprs/health` | APRS source and ingest health JSON. |
| `api/events` | Live SSE stream from the relay daemon (GET). |
| `api/live/flv` | FLV live-audio stream from the relay daemon (GET). |
| `api/*` | Proxied to the repeater upstream origin (GET, HEAD, POST), including `api/config`, `api/info`, `api/history`, `api/telemetry/history`, `api/recordings/{id}`, and `api/live/whep`. |
| `history/*` | Proxied to the repeater upstream origin (GET, HEAD). |
| `metadata/*` | Proxied to the repeater upstream origin (GET, HEAD). |
| `repeater-info.json` | Proxied to the repeater upstream origin (GET, HEAD). |

Proxy requests preserve method, query string, request body (including the WHEP
`POST` SDP body), and streaming responses. Hop-by-hop, `Origin`,
`Accept-Encoding`, Cloudflare, and forwarded-address headers are dropped before
the upstream request; a `User-Agent` is always sent. Cacheable fetches use
`Accept-Encoding: identity` and strip `Range`/conditional headers so full
responses can be stored. Paths with `.`/`..` segments are rejected and only the
routes above are proxied.

`OPTIONS` preflight requests are answered with `204`; allowed origins receive
CORS headers and allowed methods/headers.

## Live SSE fan-out

The relay daemon maintains at most one upstream `api/events` connection per
repeater and keeps its own latest full-state frame:

- Upstream frames are validated as JSON objects with an `events` object and
  broadcast to all connected clients unchanged (`data: <json>\n\n`). A new
  client immediately receives the latest known full-state frame.
- If the upstream stream disconnects or errors, clients stay connected and the
  daemon reconnects with exponential backoff (default 1 second to 30 seconds),
  resetting backoff after a valid frame. SSE `id:` fields are remembered and
  sent back as `Last-Event-ID` on reconnect.
- Each live client receives a `: keepalive` comment every
  `relay.heartbeatSeconds` (default 15 seconds).
- The latest frame and SSE event id are persisted (throttled, default 2
  seconds) to `relay.statePath` (`var/live-events-state.json`), so the daemon
  can serve the last known full state immediately after a restart or cold
  connection and resume upstream with `Last-Event-ID`.
- The upstream connection starts on client demand and stops after
  `relay.idleGraceSeconds` (default 60 seconds) without live clients.
- Slow live clients skip new frames when their output queue reaches
  `relay.liveMaxClientBufferedBytes`; later full-state frames catch them up.

Matching the Cloudflare Worker, the client stream keeps `Content-Type:
text/event-stream`, `Cache-Control: no-cache, no-transform`, and
`X-Accel-Buffering: no`.

## FLV relay

`GET api/live/flv` uses one upstream FLV connection per repeater for all
listeners:

- The FLV stream is parsed into the FLV header and complete FLV tags (partial
  tags are buffered across network chunks). Only complete tags are forwarded.
- The FLV header, script/metadata tags, and codec sequence headers (AAC audio
  sequence header, AVC/HEVC video sequence header) are cached. A client joining
  mid-stream receives the cached header/init tags before current live tags.
- Every client has its own timestamp baseline: cached init tags are sent with
  timestamp zero and the first live tag for each client becomes its zero point.
- Clients with more than `relay.flvMaxClientBufferedBytes` (default 512 KiB)
  queued are disconnected as slow consumers.
- If the upstream fails before connecting, waiting clients receive `502` JSON
  `{"error":"upstream unavailable"}`. If an active upstream ends, clients are
  closed so players reconnect to a fresh upstream stream.
- The upstream connection stops `relay.idleGraceSeconds` after the last FLV
  client disconnects.

WHEP (`api/live/whep`) is only proxied for SDP signaling; WebRTC audio flows
directly between browser and the Hobbyscoop media server.

## Caching and audio window

The front controller caches successful `GET` responses on disk under
`cache.path` (default `var/cache`) using a SHA-256 key of the public path and
query string. Upstream cache directives are overridden so responses can be
stored with these lifetimes:

| Endpoint | TTL | Notes |
| --- | --- | --- |
| `api/config`, `api/info`, `repeater-info.json` | `cache.profileTtlSeconds` (300) | 5 minute profile/config cache. |
| `metadata/hamnet.json`, other `metadata/*` | `cache.metadataTtlSeconds` (300) | 5 minute metadata cache. |
| `api/history`, `api/telemetry/history`, other non-live `api/*` GET/HEAD | `cache.apiTtlSeconds` (10) | Short cache for history API fallbacks and other API GET/HEAD responses; the query string is part of the cache key. `api/events`, `api/live/*`, and `api/aprs/*` are never cached. |
| `history/index.json` | `cache.historyIndexTtlSeconds` (30) | Short cache for the growing history index. |
| `history/frozen/*` | `cache.historyFrozenTtlSeconds` (2592000) | 30 day immutable historical buckets. |
| other `history/*` | `cache.historyRecentTtlSeconds` (10) | Short cache for recently written buckets. |
| `history/audio/*`, audio extensions (`.mp3`, `.m4a`, `.aac`, `.ogg`, `.opus`, `.wav`, `.flac`) | `cache.audioWindowSeconds` (28800 = 8 hours), capped by content age | Audio cache window with byte ranges. |
| `api/recordings/{id}` | `cache.audioWindowSeconds` (8 hours), capped by content age | Recording cache with byte ranges. |

Audio window behavior:

- Audio older than `cache.audioWindowSeconds` is **not cached**. The age is
  taken from a timestamp in a history bucket/audio path when present
  (`history/frozen/<epoch>/...`, `history/audio/<epoch>...`), otherwise from the
  upstream `Last-Modified` header. When the content is too old and the request
  has a `Range`, the request is streamed transparently from upstream so seeking
  still works; without `Range`, the response is returned with `Cache-Control:
  no-store`. When the path timestamp already shows that the content is older
  than the window, the proxy proxies the request directly in one upstream
  request (with its `Range` header preserved) instead of probing the full
  resource first; `Last-Modified`-only paths still check the headers before
  falling back.
- Audio within the window is cached with a TTL capped at its remaining lifetime
  (`window - age`) and `Cache-Control: public, max-age=<remaining>, immutable`.
  A path without a timestamp and without `Last-Modified` falls back to the full
  window.
- Set `cache.audioWindowSeconds` to `0` to disable audio/recording caching
  entirely (audio is still proxied).
- Only `200` GET responses without a non-identity `Content-Encoding` are stored;
  errors, redirects, POST, SSE, and FLV are never cached.
- Stale cache headers are stripped and `Vary` is removed; CORS is applied per
  request.
- `HEAD` serves headers from a cached entry; an uncached `HEAD` is proxied
  directly. Conditional `If-None-Match` (including weak `W/` tags) returns
  `304 Not Modified`.
- Range requests: a cache miss fetches the full response into the cache, then
  returns `206 Partial Content` for the requested slice. Cache hits serve from
  disk with `Content-Range`, `Content-Length`, and `Accept-Ranges: bytes`.
  Unsupported/multiple ranges fall back to a full `200`; out-of-range requests
  return `416` with `Content-Range: bytes */<length>`.
- Cache writes are streamed to a temporary file and atomically renamed; a lock
  per key prevents duplicate concurrent upstream fetches. On failure the
  temporary file is removed.
- Cleanup: expired entries are deleted lazily on access and by
  `purgeExpired()`, which scans the cache, removes expired metadata/body files
  and orphan temp/body files, and runs every `cache.cleanupIntervalSeconds`
  (default 300) from the relay daemon. Front-controller requests call
  `maybePurge()`, which uses a last-cleanup stamp and non-blocking lock so at
  most one cleanup runs per interval. Manual cleanup is safe while running:
  delete `var/cache`.

## CORS and referer allowlists

Both projects use two configuration lists with the same official defaults:

```php
'allowedOrigins' => [
    'https://pi2nos.hamnet.nl/',
    'https://pi3utr.hamnet.nl/',
    'https://source-repeaters.genxdev.net/',
    'https://repeaters.genxdev.net/',
],
'allowedReferers' => [
    'https://pi2nos.hamnet.nl/',
    'https://pi3utr.hamnet.nl/',
    'https://source-repeaters.genxdev.net/',
    'https://repeaters.genxdev.net/',
],
```

- Origin matching ignores trailing slashes and host case; `*` allows any origin.
  When an allowed `Origin` is present, responses include
  `Access-Control-Allow-Origin` (wildcard or echoed origin plus `Vary: Origin`)
  and `Access-Control-Expose-Headers: Content-Range, Content-Length,
  Accept-Ranges, ETag, Last-Modified`. Upstream CORS headers are always removed
  and replaced.
- A request with a non-empty `Referer` is rejected with `403 {"error":"forbidden"}`
  when it does not match `allowedReferers`. Configured entries are matched on
  origin, plus path prefix when a path other than `/` is configured. Requests
  without a `Referer` (curl, server-to-server, referrer-stripping browsers) are
  allowed. `*` disables Referer filtering; an empty list also allows all
  referers. Preflight `OPTIONS` requests are handled before the Referer check.
- Add local/staging origins to both lists when developing against the server,
  for example `http://localhost:8123/`. Because DNS failover keeps the public
  hostnames, keeping the official hosts in both lists means CORS and Referer
  checks keep working after switching DNS from Cloudflare to this server.
- New contributors who do not need new upstream endpoints can use the shared
  deployed Cloudflare Worker endpoints (`https://repeaters.genxdev.net/`) as their `ApiProxyServerUrl`; the
  official `https://pi2nos.hamnet.nl/` and `https://pi3utr.hamnet.nl/` origins
  are already allowlisted for the live sites. Prototype website origins must be
  added to both allowlists in the API proxy server and Cloudflare Worker
  configurations. The tracked allowlist files are
  [`config/config.sample.php`](../projects/apiproxyserver/config/config.sample.php),
  [`config/deployment.defaults.json`](../projects/apiproxyserver/config/deployment.defaults.json),
  [`.PWA-configuration.json`](../projects/apiproxyserver/.PWA-configuration.json),
  `projects/apiproxyserver/.private/deployment/profiles/`,
  [`projects/cloudflareWorker/config/worker.defaults.json`](../projects/cloudflareWorker/config/worker.defaults.json),
  [`projects/cloudflareWorker/.PWA-configuration.json`](../projects/cloudflareWorker/.PWA-configuration.json),
  and `projects/cloudflareWorker/.private/deployment/profiles/`. Send the
  prototype origin to PA1KOS at [pa1kos@proton.me](mailto:pa1kos@proton.me) or
  [info@genxdev.net](mailto:info@genxdev.net) so the allowlists can be updated
  and deployed.
- The Cloudflare Worker has the same lists in `WORKER_CONFIG`
  (`allowedOrigins`, `allowedReferers`), configured through its deployment
  questionnaire.

## APRS server behavior

The APRS ingest daemon and front controller keep the existing APRS contract:

- `GET api/aprs/events`: `retry: 1000`, current snapshot with `id:
  <latestEventId>`, replay of events after `Last-Event-ID` or `?since=`, live
  events, `: keepalive` comments, station expiry filtering, and connections
  closing after `sseMaxDurationSeconds` (default 25 seconds).
- `GET api/aprs/stations`: current `Proxy:stationList` snapshot filtered by
  `stationExpiryMilliseconds`.
- `GET api/aprs/health`: `updatedAt`, `ingestAliveAt`,
  `ingestAliveAgeSeconds`, `eventCount`, `hasSnapshot`, and `sources` state.

[`AprsStationTracker.php`](../projects/apiproxyserver/src/AprsStationTracker.php)
normalizes QRV callsigns, matches them case-insensitively, and keeps tracked
station state per full callsign (SSIDs remain separate). Mobile track waypoints
require at least `minimumWaypointChangeMeters` (20m) of movement
(`waypointAppendDistanceMeters`, 50m once multiple waypoints exist); smaller
changes replace the last point instead of creating a new waypoint. A move
larger than `maxWaypointJumpMeters` (3000m; `0` disables) resets only that
station's track. Non-mobile symbols keep only the latest position. QRV snapshot
entries and live QRV/QRT events include the configured `repeater` id so the
repeaters SharedWorker can filter QRV state per repeater; callsign matching
there preserves SSIDs.

The SSE response uses exact `Content-Type: text/event-stream` without a charset
parameter and `Cache-Control: no-cache, no-transform`; the front controller
clears PHP `default_charset`, disables output compression/buffering, and Apache
sets `AddDefaultCharset Off` and `no-gzip` so proxies do not buffer or compress
streams.

## Configuration

`config/config.php` is ignored and never committed. The installer and
OpenSSH deployment create it from
[`config/config.sample.php`](https://github.com/genXdev/repeaters/blob/main/projects/apiproxyserver/config/config.sample.php)
when missing. Both daemons and the front controller read it through
`ApiConfig::load()`, which accepts `APIPROXYSERVER_CONFIG` (preferred), the
legacy `APRS_CONFIG`, or `config/config.php`, and fills safe defaults for new
keys on upgraded servers.

Deployments also generate a non-secret `config/deployment.json` next to
`config.php` from the deployment profile
(`0.5_Process_DeploymentSettings.ps1` using
`config/deployment.defaults.json`). `ApiConfig::load()` merges it over
`config/config.php`: it overrides `allowedOrigins`, `allowedReferers`,
`cache.audioWindowSeconds`, `apiRepeaters`, and APRS `sources`
(host/port/filter/callsign). Other server settings such as `relay`,
cache TTLs, timeouts, and paths remain in `config/config.php`. Removing
`deployment.json` makes those shared values fall back to `config.php`.

| Key | Default | Notes |
| --- | --- | --- |
| `sources` | `rotate.aprs2.net:14580` filters `r/52/05/300` and `r/12/-69/165` | APRS-IS sources merged by one ingest process. Connections use receive-only login (passcode -1); keep filters broad enough to include QRV/QRT packets. |
| `storagePath` | `var/aprs-state.json` | APRS state file. |
| `heartbeatSeconds` / `sseMaxDurationSeconds` | `5` / `25` | APRS SSE heartbeat and maximum connection duration. |
| `stationExpiryMilliseconds` | `900000` | Snapshot/SSE station expiry (15 minutes). |
| `ringBufferSize` | `500` | APRS event ring buffer size. |
| `repeaters` | `pi2nos`, `pi6nos`, `pi3utr`, `pi3goe`, `pi1dft`, `meetnet`, `pi2non` | APRS QRV/QRT matching rules (`qrRules`). |
| `minimumWaypointChangeMeters`, `waypointAppendDistanceMeters`, `maxWaypointJumpMeters` | `20`, `50`, `3000` | Waypoint minimum change, append threshold, and maximum jump before resetting that station's track (`0` disables the jump reset). |
| `bannedAPRSStationsFile`, `bannedAPRSTrackStationsFile` | `config/bannedAPRSStations.json`, `config/bannedAPRSTrackStations.json` | Banned callsign lists. |
| `allowedOrigins` | Official four hosts | CORS origins (trailing slash accepted; `*` allowed). |
| `allowedReferers` | Official four hosts | Referer allowlist (origin plus optional path prefix; `*` allowed; requests without Referer pass). |
| `apiRepeaters` | `pi2nos` prefix `/pi2nos/` upstream `https://pi2nos.hamnet.nl/`; `pi3utr` prefix `/pi3utr/` upstream `https://pi3utr.hamnet.nl/` | Repeaters proxied by the server. Longest prefix wins. |
| `cache.enabled` | `true` | Enable the disk cache. |
| `cache.path` | `var/cache` | Cache directory; group-writable by web and daemon users. |
| `cache.profileTtlSeconds`, `cache.metadataTtlSeconds` | `300` | Profile/config and metadata cache TTL. |
| `cache.apiTtlSeconds` | `10` | Short cache TTL for `api/history`, `api/telemetry/history`, and other non-live `api/*` GET/HEAD responses. |
| `cache.historyIndexTtlSeconds`, `cache.historyRecentTtlSeconds`, `cache.historyFrozenTtlSeconds` | `30`, `10`, `2592000` | History cache TTLs. |
| `cache.audioWindowSeconds` | `28800` (8 hours) | Audio/recording cache window and maximum TTL; `0` disables audio caching. |
| `cache.cleanupIntervalSeconds` | `300` | Expired-cache cleanup interval. |
| `relay.listen` | `127.0.0.1:8098` | Internal loopback listener for live SSE/FLV fan-out. |
| `relay.statePath` | `var/live-events-state.json` | Persisted latest live-state frame per repeater. |
| `relay.heartbeatSeconds`, `relay.upstreamIdleTimeoutSeconds` | `15`, `45` | Live SSE keepalive and upstream stall timeout. |
| `relay.reconnectBackoffSeconds`, `relay.reconnectBackoffMaximumSeconds` | `1`, `30` | Live upstream reconnect backoff. |
| `relay.idleGraceSeconds` | `60` | Time to keep an upstream connection after the last client leaves. |
| `relay.persistIntervalSeconds` | `2` | Live-state persistence throttle. |
| `relay.liveMaxClientBufferedBytes`, `relay.flvMaxClientBufferedBytes` | `262144`, `524288` | Client output buffer limits. |

The sample also holds the remaining APRS connection, cleanup, timeout, and
track-size defaults.

## Deployment

The API proxy server is a separate `GenXdev.PWA` project with its own deployment
profiles under `projects/apiproxyserver/.private/deployment/`. Config and
secrets are never shared with the repeaters project.

```powershell
build -Project apiproxyserver -ChangeDeployProfile
build -Project apiproxyserver -DeployProfile apis -Deploy
```

`DeploymentPlugin` asks its enabled standard questions first: `Transport`
(`None`, `Local`, `OpenSsh`, `Custom`); the standard `Cloudflare` question is
disabled through `PluginConfiguration.StandardQuestions`. The project adds
the same shared runtime questions as the Cloudflare Worker:

| Question | Default | Maps to |
| --- | --- | --- |
| `Repeaters` wizard: `PI2NOS` / `PI3UTR`, `LocalApiProxyPrefix`, `UpstreamOrigin` | both enabled; `pi2nos/` and `pi3utr/`; HAMNET upstream origins | `apiRepeaters` |
| `AllowedOrigins` | official four hosts | `allowedOrigins` |
| `AllowedReferers` | official four hosts | `allowedReferers` |
| `AudioCacheWindowHours` | `8` | `cache.audioWindowSeconds` |
| `Aprs` wizard: `Host`, `Port`, `Callsign`, `NetherlandsFilter`, `CaribbeanFilter` | `rotate.aprs2.net`, `14580`, `pc7x`, `r/52/05/300`, `r/12/-69/165` | APRS `sources` |

The `0.5_Process_DeploymentSettings.ps1` hook writes the answers (with
defaults from `config/deployment.defaults.json`) to
`config/deployment.json`, which is packaged and uploaded with the server
files. Individual endpoint paths are fixed and derived from the configured
repeater prefixes; there are no per-endpoint questions.

[`4_CopyToOutput.ps1`](../projects/apiproxyserver/.powershell/4_CopyToOutput.ps1)
packages `src`, `bin`, `public`, `apache`, `systemd`, and `config` (excluding
`config/config.php`, `config/deployment.defaults.json`, and logs, while
including the generated `config/deployment.json`) plus root `README.md` when
present and
[`install-apache-php.sh`](../projects/apiproxyserver/install-apache-php.sh) into
`build/projects/apiproxyserver/`. The declarative `Transports.PostDeploy.OpenSsh`
recipe in
[`projects/apiproxyserver/.PWA-configuration.json`](../projects/apiproxyserver/.PWA-configuration.json)
uploads those files, creates `var/cache`, creates `config/config.php` from the
sample when missing, keeps server config/state, fixes permissions (including
`config/deployment.json`), and attempts
`sudo -n sh -c 'systemctl restart genxdev-apiproxyserver-ingest
genxdev-apiproxyserver-relay'`. A restart failure is a warning because files
are already deployed.

PHP `curl` (`php-curl`) is required for upstream proxying and the relay daemon;
the installer installs and checks it. The deployment recipe only uploads files
and restarts existing services; it does not run the installer, so a new server
needs the installer run once (see [Install on Linux](#install-on-linux-debianraspbian)).

## Install on Linux (Debian/Raspbian)

The installer configures Apache, PHP, the runtime files, and both systemd
daemons on the server. Normal deployments after the first install update the
uploaded files and restart the daemons without running it again.

### Prerequisites

- Debian 12 (Bookworm) or newer, or Raspbian/Raspberry Pi OS with PHP 8 or
  newer. Older releases that install PHP 7.4 are rejected by the installer.
- Root access through `sudo` or a root shell. The installer changes packages,
  Apache configuration, systemd units, and file ownership.
- Apache 2 with the default Debian module/site layout and systemd. The script
  uses `a2enmod`, `a2ensite`, `a2dissite`, `systemctl`, and
  `/etc/apache2/ports.conf`.
- Outbound network access from the server to the Hobbyscoop upstream origins
  over HTTPS and to the configured APRS-IS host/port (default
  `rotate.aprs2.net:14580`).
- A reachable TCP port for clients: `8099` on the LAN/HAMNET for the default
  setup, or an HTTPS reverse proxy/TLS vhost for a public DNS-failover host.
  The installer itself writes an HTTP `ServerName localhost` vhost; TLS and
  public `ServerName` configuration remain a separate Apache step (see
  [Failover and infrastructure independence](#failover-and-infrastructure-independence)).
- The deployed application directory containing `install-apache-php.sh`,
  `bin/api-relay.php`, `public/index.php`, and `config/config.sample.php`.

### First-time installation

After the files are deployed to the server (the default profile target is
`/home/<user>/apiproxyserver`), run the installer once on the server. The
default `--app-dir` is the directory containing the script:

```bash
cd /home/<user>/apiproxyserver
sudo bash ./install-apache-php.sh --port 8099
```

You can also run it from elsewhere with an explicit path:

```bash
sudo bash /home/<user>/apiproxyserver/install-apache-php.sh \
  --app-dir /home/<user>/apiproxyserver \
  --port 8099
```

The deployment `PostCommands` do not run the installer, create the Apache
vhost, or create the systemd units. Run it once per new server; later profile
deployments upload updated files and try to restart the existing services.

### Installer options and side effects

| Option | Default | Meaning |
| --- | --- | --- |
| `--app-dir PATH` | Directory containing the script | Application root to configure; must contain the deployed files. Relative paths are canonicalized. |
| `--port PORT` | `8099` | Apache vhost port and generated systemd configuration port. Must be 1–65535. |
| `--service-user USER` | `www-data` | User for the `genxdev-apiproxyserver-ingest` and `genxdev-apiproxyserver-relay` systemd units. The Apache worker user remains `www-data`; the user must already exist. |
| `--skip-apt` | off | Skip `apt-get update` and package installation; Apache, PHP, and `php-curl` must already be present. |
| `--shared-apache` | off | Do not modify `/etc/apache2/ports.conf` or disable `000-default`; only write the `genxdev-apiproxyserver.conf` vhost and services. Apache must already listen on `PORT`. |
| `-h`, `--help` | — | Print usage and exit without requiring root. |

| Action | Detail |
| --- | --- |
| Packages | Unless `--skip-apt` is set, installs `apache2`, `php-cli`, `php-json`, `php-curl`, and `libapache2-mod-php`. Verifies Apache/PHP exist, PHP is at least version 8, PHP curl is available, the Apache user exists, and the service user exists. |
| Group | Creates the `genxdev-apiproxyserver` group and adds Apache (`www-data`), the invoking `sudo` user when non-root, and a distinct `--service-user` to it. Group changes for interactive users take effect on the next login. |
| Apache (managed mode) | Enables `rewrite`, `headers`, and `alias`; disables `000-default`; changes `Listen 80` in `/etc/apache2/ports.conf` to `Listen <PORT>` (and appends `Listen <PORT>` when absent); writes `genxdev-apiproxyserver.conf` on `<PORT>` with `DocumentRoot <app-dir>/public`, `AllowOverride All`, `AddDefaultCharset Off`, `no-gzip`, PHP output buffering off, and streaming headers for all repeater prefixes. |
| Apache (`--shared-apache`) | Leaves `/etc/apache2/ports.conf` and `000-default` unchanged and only writes/enables the `genxdev-apiproxyserver.conf` vhost; make sure Apache already listens on `<PORT>`. |
| Runtime data | Creates `<app-dir>/var/cache`, creates `config/config.php` from the sample when missing, and sets group ownership/mode 640 on `config/config.php` and, when present, `config/deployment.json`. Existing config files and cache/state are preserved. |
| Traversal | Ensures Apache and the service user can traverse every ancestor of the app root. |
| Services | Installs, enables, and starts `genxdev-apiproxyserver-ingest.service` (`bin/aprs-ingest.php`) and `genxdev-apiproxyserver-relay.service` (`bin/api-relay.php`), both with `APIPROXYSERVER_CONFIG=<app-dir>/config/config.php`, `User=<service-user>`, `Group=genxdev-apiproxyserver`, and `ReadWritePaths=<app-dir>/var`. |
| Upgrade cleanup | Disables and removes legacy `genxdev-aprs` site and service definitions when present, then installs the new vhost and services on the same port and API paths. |

If an existing Apache server is used instead of the installer, merge
[`apache/genxdev-apiproxyserver.conf`](../projects/apiproxyserver/apache/genxdev-apiproxyserver.conf)
into the Apache configuration, point its `DocumentRoot` at the deployed
`public` folder, keep `AddDefaultCharset Off`, `SetEnv no-gzip 1`, and the
`Cache-Control`/`X-Accel-Buffering` location headers, keep `public/.htaccess`
active (or merge its rewrite rules), and install/start both systemd units from
the `systemd/` samples. Bind the vhost to the public host or port used by DNS.
The installer-generated units use the same runtime layout as the samples and
are overwritten on each installer run.

### After installation

1. Review `<app-dir>/config/config.php` and, when deployed through a profile,
   `<app-dir>/config/deployment.json`. Set machine-specific `cache`, `relay`,
   and path settings in `config.php`; the profile-generated `deployment.json`
   overrides `allowedOrigins`, `allowedReferers`, `cache.audioWindowSeconds`,
   `apiRepeaters`, and APRS `sources`. Keep `config/config.php` out of version
   control.
2. Restart the daemons after configuration changes:
   ```bash
   sudo systemctl restart genxdev-apiproxyserver-ingest genxdev-apiproxyserver-relay
   ```
3. Verify locally using the commands in [Verification](#verification), then
   check the same URLs from another machine on the reachable network/port.
4. In the repeaters deployment profile set `ConfigureApiProxyServer = Yes` and
   `ApiProxyServerUrl` to this server (for example
   `http://192.168.1.14:8099/` or `http://127.0.0.1:8099/` when the website and
   proxy run on the same host), with matching `LocalApiProxyPrefix` values.
5. For a public hostname such as `pi2nos.hamnet.nl` or a GenXdev host, configure
   Apache TLS and a matching `ServerName`/certificate (or place the server
   behind an HTTPS reverse proxy), then follow
   [DNS failover from Cloudflare to the API proxy server](#dns-failover-from-cloudflare-to-the-api-proxy-server).

### Upgrade, rollback, and removal

- **Re-run/upgrade:** re-running the installer is supported. It updates the
  Apache vhost and both systemd units and restarts/reloads Apache and the
  daemons. It preserves `config/config.php`, `config/deployment.json`,
  `var/cache`, and APRS/live relay state, and does not uninstall packages or
  delete cached/recorded files.
- **Rollback:** back up `config/config.php` and the Apache/systemd files before
  changing the server. To return to the previous application version, restore
  the previous deployed files and config, then restart both daemons and
  Apache.
- **Removal:** disable and stop the services and site, remove their units/vhost,
  then reload systemd and Apache; optionally remove the application directory
  and packages:
  ```bash
  sudo systemctl disable --now genxdev-apiproxyserver-ingest genxdev-apiproxyserver-relay
  sudo rm -f /etc/systemd/system/genxdev-apiproxyserver-ingest.service \
    /etc/systemd/system/genxdev-apiproxyserver-relay.service
  sudo a2dissite genxdev-apiproxyserver
  sudo rm -f /etc/apache2/sites-available/genxdev-apiproxyserver.conf
  sudo systemctl daemon-reload
  sudo apache2ctl configtest && sudo systemctl restart apache2
  ```
  Confirm other Apache sites/ports before removing `000-default` or changing
  `ports.conf` back.

### Troubleshooting

| Symptom | Check / fix |
| --- | --- |
| Installer exits with `PHP 8 or newer is required` | Upgrade the OS/PHP packages (Debian 12/Bookworm or newer) or point to a PHP 8 CLI; PHP 7.4 cannot run the server code. |
| `The PHP curl extension is required` | Install `php-curl` (`sudo apt-get install php-curl`) or run the installer without `--skip-apt`. |
| `Application directory not found` or `required files are missing` | Deploy the project first or pass `--app-dir` pointing at the directory containing `bin/api-relay.php`, `public/index.php`, and `config/config.sample.php`. |
| `Invalid port` or `Service user not found` | Use a numeric port 1–65535 and an existing Unix user for `--service-user` (or omit it to use `www-data`). |
| Port already in use / Apache fails to start | Choose another `--port`, or use `--shared-apache` with an Apache instance already listening on that port. Run `sudo apache2ctl configtest` and check `/var/log/apache2/`. |
| `403`/permission errors or config unreadable | Check `sudo -u www-data test -r <app-dir>/config/config.php`, recalc ancestor traversal by re-running the installer, and re-login after group membership changes. |
| Services do not restart after a later deployment | The deploy recipe uses `sudo -n systemctl restart ...`; either grant passwordless sudo for that restart command or restart the two units manually. `sudo systemctl status` and `sudo journalctl -u genxdev-apiproxyserver-ingest -u genxdev-apiproxyserver-relay` show errors. |
| Streaming endpoints buffer or fail | Confirm the Apache vhost includes the `no-gzip` setting and streaming headers, and that `mod_rewrite`, `mod_headers`, and `public/.htaccess` are active; restart Apache after configuration changes. |
| `upstream unavailable` / `502` responses | Check outbound network access to the configured Hobbyscoop upstreams and APRS-IS, and inspect `var/cache`/systemd logs; the relay and ingest services must be running. |

## Failover and infrastructure independence

The intended operational model is that HAMNET services keep working when other
internet infrastructure (including Cloudflare) is unavailable. The Cloudflare
Worker and this API proxy server implement the same contract:

- Same public paths for every configured repeater prefix (`api/*`, `history/*`,
  `metadata/*`, `repeater-info.json`, `api/events`, `api/live/flv`,
  `api/live/whep`, `api/aprs/*`).
- Same shared upstream behavior: one upstream live SSE connection and one
  upstream FLV connection per repeater, shared APRS ingest, and no per-client
  upstream chatter.
- Same cache behavior, including the configurable audio window and expired-cache
  cleanup.
- Same CORS and Referer defaults for the official HAMNET and GenXdev hosts.

### DNS failover from Cloudflare to the API proxy server

When Cloudflare is unavailable, or when a direct origin is preferred during an
incident, switching DNS for the public hostname is enough when the API proxy
server is reachable and has valid TLS for that hostname:

1. **Prepare before an incident.** Lower the DNS TTL for the host (for example
   to 60 seconds) while things are calm. Install the apiproxyserver on an
   independent network/power path from the Cloudflare-fronted origin. Give the
   Apache vhost a matching `ServerName`/TLS certificate for
   `pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`, `repeaters.genxdev.net`. Keep the official hostnames in
   `allowedOrigins` and `allowedReferers` (the defaults already do), and ensure
   `apiRepeaters` prefixes and upstream origins match the public topology.
2. **Test without changing DNS.** Add the apiproxyserver IP to a hosts file or
   use `curl --resolve <host>:443:<ip>` for the endpoints in
   [Verification](#verification), including a live SSE stream and an audio range
   request.
3. **Switch DNS.** Change the host's A/AAAA record to the apiproxyserver IP (or
   switch the nameservers if the zone itself is affected). Clients keep using
   the same URLs, so the PWA registry, CSP, service worker, and CORS/Referer
   configuration stay valid.
4. **Verify.** Check `pi2nos/api/info`, `pi2nos/metadata/hamnet.json`,
   `pi2nos/repeater-info.json`, `pi2nos/api/events`, `pi2nos/api/live/flv`,
   `pi2nos/api/aprs/health`, and cached/range audio responses. Remember that
   `allowedReferers` rejects
   unexpected Referer hosts, and `allowedOrigins` controls which browser origins
   receive CORS headers.
5. **Return.** Point DNS back to Cloudflare when it recovers and let the lowered
   TTL expire.

### What can still fail

The apiproxyserver is an independent front tier, not a replacement for the
upstream Hobbyscoop services. Both the Worker and apiproxyserver fetch repeater
data and live streams from the configured upstream origins. If those upstreams
are unreachable:

- Cached metadata, history, recordings, and audio within the cache TTL/audio
  window can still be served.
- Live SSE/FLV and fresh APRS packets require their upstream/receiver sources.
- Deploy the API proxy server and the upstream services on independent power,
  DNS, and network paths where possible, so a Cloudflare or web-tier outage does
  not take both away.

The official public hostnames are in both allowlists by default, so a DNS switch
between the Cloudflare Worker and the apiproxyserver requires no client change.
Add any additional custom or staging hostnames to both `allowedOrigins` and
`allowedReferers` in the relevant configuration (or Cloudflare Worker profile
questions).

## Verification

From the server:

```bash
curl http://localhost:8099/pi2nos/api/aprs/health
curl http://localhost:8099/pi2nos/api/aprs/stations
curl -N http://localhost:8099/pi2nos/api/aprs/events
curl http://localhost:8099/pi2nos/api/info
curl -N http://localhost:8099/pi2nos/api/events
curl -N http://localhost:8099/pi2nos/api/live/flv
curl -s -D - http://localhost:8099/pi2nos/metadata/hamnet.json -o /dev/null
```

Expected behavior:

- `pi2nos/api/aprs/health` reports configured APRS-IS sources as connected and
  a recent `updatedAt`/`ingestAliveAt`.
- `pi2nos/api/events` sends one full-state `data:` frame per upstream frame; a
  new client immediately receives the cached latest frame.
- `pi2nos/api/live/flv` returns `video/x-flv` (or the upstream FLV type) and
  starts with an FLV header + init tags, including for a second client joining
  while the first is streaming.
- `pi2nos/metadata/hamnet.json`, `pi2nos/api/info`, `pi2nos/api/config`, and
  `pi2nos/repeater-info.json` return `Cache-Control: public, max-age=300`; a
  repeated request is served
  from `var/cache`.
- Audio under `history/audio/` within `cache.audioWindowSeconds` returns
  `Accept-Ranges: bytes`; `Range: bytes=0-99` returns `206` with
  `Content-Range`, and repeated requests are served from disk cache. Audio older
  than the window is proxied with `Cache-Control: no-store`.
- Requests with `Origin` from an allowed host get
  `Access-Control-Allow-Origin`; disallowed origins get no CORS header.
  Requests with a `Referer` from an allowed host pass; an unrelated Referer gets
  `403`.
- `var/cache` shrinks as entries expire according to their TTL/audio window.

## Migration

The project folder, documentation, build scripts, VS Code task, Apache vhost
sample, systemd samples, and installer use the `apiproxyserver` /
`genxdev-apiproxyserver` names.

### Automatic contributor workspace migration

`ensuretoolchain.ps1` (run automatically by `build.ps1`, `make.cmd`, and the
VS Code bootstrap) detects ignored workspace data left behind by the previous
project folder and runs
[`buildscripts/migrate-apiproxyserver-workspace.ps1`](../buildscripts/migrate-apiproxyserver-workspace.ps1).
It migrates:

- the previous project's `.private` folder (deployment profiles, drafts,
  settings, and DPAPI secrets) to `projects/apiproxyserver/.private`;
- the previous project's `.powershell/deploy.settings.psd1` and
  `.powershell/local` to the new project;
- the previous project's local `config/config.php` to
  `projects/apiproxyserver/config/config.php` when the destination is missing.

Rules: existing destination files are never overwritten; identical files are
just marked as present; conflicting old files are preserved under the ignored
`projects/apiproxyserver/.private/aprs-legacy-migration-backup/` folder with a
warning. Legacy deployment path values ending in the previous project folder
name in profile, draft, and deployment settings files are rewritten to
`apiproxyserver`. `.dpapi` secret files are copied byte-for-byte without
content rewriting. The old project folder is removed when it contains no
remaining files (unrelated files and custom deployment scripts are left in
place with a warning). If the migrated local `config/config.php` still contains
the old `'allowedOrigins' => ['*']` setting, the script prints a warning to
review the new CORS/Referer allowlists.

When the previous project's `.private` folder is detected, the same one-time
migration archives outdated repeaters deployment profiles and drafts (profiles
without the new `UseCloudflareWorker` topology answer) under
`projects/repeaters/.private/deployment/legacy-profile-backup-<timestamp>/`.
DPAPI secret files stay in place, so a recreated profile with the same name and
key reuses them. Current-format profiles, custom scripts, and the other
projects' `.private` folders are left untouched. Because the previous project's
`.private` folder is consumed by the migration, this archive runs only once on
that workspace migration. Run `build -Project repeaters -ChangeDeployProfile`
after the migration to create the new questionnaire profiles.

On an existing server:

1. Deploy the new `apiproxyserver` project (profiles/secrets were local to the
   previous project's `.private` folder and moved with the folder in this
   repository).
2. Update `config/config.php`: add `allowedOrigins`, `allowedReferers`,
   `apiRepeaters`, `cache`, and `relay` from the updated sample, and change
   `allowedOrigins` from `['*']` to the official host list (or include your
   development hosts). Existing config files are preserved by deployment; the
   workspace migration copies an old local config into the new project but does
   not rewrite its PHP contents. Profile `RemotePath` values ending in the
   previous project folder name were updated to `apiproxyserver` by the
   workspace migration; adjust them if your server keeps the old application
   directory.
3. Install `php-curl` (`apt-get install php-curl`) and run
   `install-apache-php.sh`; it creates the new vhost and both services and
   disables previous installation site and service names when present.
4. Verify the endpoints above, especially the new live SSE/FLV and cache
   behavior.
