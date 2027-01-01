# Cloudflare Worker (APRS, API proxy, live SSE/FLV fan-out, and caching)

The `cloudflareWorker` project in
[`../projects/cloudflareWorker`](../projects/cloudflareWorker) is a
dependency-free Cloudflare Worker (ES modules) that combines four roles in one
deployment:

1. It implements the [API proxy server's APRS behavior](./feature-apiproxyserver.md) in
   JavaScript, including APRS-IS ingest, packet parsing, QRV/QRT tracking,
   station/track state, and the APRS endpoints under each configured repeater prefix.
2. It proxies the repeater API, history, metadata, profile, and live-audio
   endpoints to the Hobbyscoop upstream origins for each enabled repeater.
3. It fans out the repeater live event SSE stream (`api/events`) and the live
   FLV audio stream (`api/live/flv`) through one upstream connection per
   repeater, keeping its own state and serving every client a stream that behaves
   like a direct connection to the Hobbyscoop backend.
4. It caches metadata, profile data, history, recordings, and audio files at the
   Cloudflare edge, with byte-range support for audio seeking.

## Contents

- [Architecture](#architecture)
- [HTTP routing and endpoints](#http-routing-and-endpoints)
- [Live event SSE fan-out](#live-event-sse-fan-out)
- [FLV live audio fan-out](#flv-live-audio-fan-out)
- [Edge caching](#edge-caching)
- [APRS server behavior](#aprs-server-behavior)
- [Configuration bindings](#configuration-bindings)
- [Deployment questionnaire](#deployment-questionnaire)
- [Deploying and updating the Worker](#deploying-and-updating-the-worker)
- [Worker routes](#worker-routes)
- [Verification](#verification)
- [API proxy server comparison and failover](#api-proxy-server-comparison-and-failover)

## Architecture

The Worker has one entry module and three Durable Object classes:

| Component | Binding / class | Purpose |
| --- | --- | --- |
| Worker entry | `src/worker.js` | Routes requests, applies CORS and preflight handling, proxies non-streaming endpoints, and dispatches to Durable Objects. |
| Live events Durable Object | `LIVE_EVENTS` / `LiveEventsDurableObject` | One object per repeater (`idFromName(repeaterId)`). Owns the single upstream `api/events` SSE connection, keeps the latest full-state frame, and broadcasts it to all connected clients. |
| APRS Durable Object | `APRS` / `AprsDurableObject` | One shared object (`idFromName("aprs")`). Owns the APRS-IS TCP source connections via `cloudflare:sockets`, the station tracker state, the event ring buffer, and the APRS SSE clients. |
| FLV relay Durable Object | `FLV_RELAY` / `FlvRelayDurableObject` | One object per repeater (`idFromName(repeaterId)`). Owns the single upstream `api/live/flv` stream, parses FLV tags, replays cached FLV init tags to new clients, and broadcasts live tags to all connected clients. |

Worker source modules are flat under
[`projects/cloudflareWorker/src/`](../projects/cloudflareWorker/src):

- `worker.js` — entry point, routing, proxying, cache integration, CORS.
- `http.js` — JSON/SSE headers, hop-by-hop headers, CORS headers, and preflight responses.
- `cache.js` — edge cache policies, cache key creation, cache headers, byte-range handling, and conditional-request helpers.
- `flv-relay-do.js` — FLV relay Durable Object, including FLV tag framing and per-client timestamp rebasing.
- `sse.js` — incremental SSE parser and SSE formatters.
- `config.js` — `WORKER_CONFIG` / APRS config parsing, origin normalization, ISO timestamps.
- `live-events-do.js` — live event Durable Object.
- `aprs-do.js` — APRS Durable Object.
- `aprs-packet-parser.js` — uncompressed, compressed, and Mic-E packet decoder ported from the PHP parser.
- `aprs-station-tracker.js` — QRV/QRT rules, station/track state, snapshot building, and cleanup ported from the PHP tracker.
- `aprs-filter.js` — station expiry filtering for snapshots.

Tracked deployment defaults live in
[`projects/cloudflareWorker/config/`](../projects/cloudflareWorker/config):
`worker.defaults.json`, `bannedAPRSStations.json`, and
`bannedAPRSTrackStations.json`.

## HTTP routing and endpoints

The Worker matches the most specific configured repeater prefix first
(`/` for a root repeater, `/pi3utr/` for a subpath repeater). Paths use the same
names as the repeaters runtime registry endpoints.

| Public path under a repeater prefix | Handler |
| --- | --- |
| `api/aprs/events` | APRS Durable Object SSE stream. |
| `api/aprs/stations` | APRS Durable Object current station snapshot JSON. |
| `api/aprs/health` | APRS Durable Object source and ingest status JSON. |
| `api/aprs/*` (other paths) | APRS Durable Object `404` JSON (`{"error":"not found"}`). |
| `api/events` | Live events Durable Object SSE stream for that repeater. |
| `api/live/flv` | FLV relay Durable Object live audio stream for that repeater (GET). |
| `api/*` | Proxied to the repeater upstream origin (GET, HEAD, POST), including `api/config`, `api/info`, `api/history`, `api/telemetry/history`, `api/recordings/{id}`, and `api/live/whep`. |
| `history/*` | Proxied to the repeater upstream origin (GET, HEAD). |
| `metadata/*` | Proxied to the repeater upstream origin (GET, HEAD). |
| `repeater-info.json` | Proxied to the repeater upstream origin (GET, HEAD). |

Proxy requests preserve the method, query string, request body (including the
WHEP `POST` SDP body), and streaming responses (WHEP). Hop-by-hop,
Cloudflare-specific, `Host`, `Origin`, and `Accept-Encoding` headers are dropped
before calling the upstream; a `User-Agent` is always sent (the incoming one, or
`RepeatersCloudflareWorker/1.0`). Cacheable requests are fetched with
`Accept-Encoding: identity` and without `Range` or conditional headers so the
full response can be stored and served with ranges. Upstream paths are restricted
to the table above so the Worker cannot be used as an open proxy.

CORS and Referer filtering are applied centrally to every response:

- `allowedOrigins` defaults to the official hosts
  `https://pi2nos.hamnet.nl/`, `https://pi3utr.hamnet.nl/`,
  `https://source-repeaters.genxdev.net/`, and
  `https://repeaters.genxdev.net/` (trailing slashes and host case are
  normalized; `*` allows any origin). When an `Origin` header is present,
  allowed origins receive `Access-Control-Allow-Origin` (plus `Vary: Origin`
  for exact origins) and `Access-Control-Expose-Headers: Content-Range,
  Content-Length, Accept-Ranges, ETag, Last-Modified`. Upstream CORS headers are
  always removed and replaced.
- `allowedReferers` uses the same official defaults. A request with a non-empty
  `Referer` that does not match an allowed configured URL (origin plus optional
  path prefix) is rejected with `403 {"error":"forbidden"}`. Requests without a
  `Referer` are allowed; `*` disables Referer filtering.
- `OPTIONS` requests are answered with `204` and preflight headers
  (`GET, HEAD, POST, OPTIONS`) without contacting upstreams, which covers
  cross-origin WHEP preflight when the Worker is used as a CORS-enabled backend.
- New contributors who do not need new upstream endpoints can use the shared
  deployed Worker hosts (`https://source-repeaters.genxdev.net/` or
  `https://repeaters.genxdev.net/`) as their repeaters profile
  `ApiProxyServerUrl`; the official `https://pi2nos.hamnet.nl/` and
  `https://pi3utr.hamnet.nl/` origins are already allowlisted for the live
  sites. Prototype website origins must be added to both `allowedOrigins` and
  `allowedReferers` for the Worker and API proxy server. The tracked allowlist files are
  [`config/worker.defaults.json`](../projects/cloudflareWorker/config/worker.defaults.json),
  [`.PWA-configuration.json`](../projects/cloudflareWorker/.PWA-configuration.json),
  `projects/cloudflareWorker/.private/deployment/profiles/`,
  [`projects/apiproxyserver/config/config.sample.php`](../projects/apiproxyserver/config/config.sample.php),
  [`projects/apiproxyserver/config/deployment.defaults.json`](../projects/apiproxyserver/config/deployment.defaults.json),
  [`projects/apiproxyserver/.PWA-configuration.json`](../projects/apiproxyserver/.PWA-configuration.json),
  and `projects/apiproxyserver/.private/deployment/profiles/`. Send the
  prototype origin to PA1KOS at [pa1kos@proton.me](mailto:pa1kos@proton.me) or
  [info@genxdev.net](mailto:info@genxdev.net) so the allowlists can be updated
  and deployed.

## Live event SSE fan-out

Each repeater has exactly one `LiveEventsDurableObject`. Only that object opens
the upstream stream (`<UpstreamOrigin>api/events`); clients never open their own
upstream connections.

- **Single upstream connection:** while at least one client is connected (plus a
  60 second idle grace period), the object maintains one upstream `GET
  api/events` request with `Accept: text/event-stream`, `Cache-Control:
  no-cache`, and `User-Agent: RepeatersCloudflareWorker/1.0`.
- **State built from full-state frames:** the upstream sends JSON frames in the
  form `{"connected":true,"events":{...},"updated":"..."}`. Every received frame
  is stored as the latest full state (validated to be a JSON object with an
  `events` object) and forwarded to all connected clients unchanged
  (`data: <json>\n\n`), so clients see the same frame stream as a direct
  upstream connection.
- **Initial state on connect:** a new client immediately receives the latest
  known full-state frame, then every subsequent upstream frame as it arrives.
  When no state exists yet, the stream opens and waits for the first upstream
  frame. Frame delivery never fabricates values.
- **Full recovery on disconnect:** an upstream error, non-200 response, stream
  close, or 45 second idle stall closes the upstream request and reconnects with
  exponential backoff (1 second up to 30 seconds, or the upstream `retry:`
  value when provided), resetting the backoff after a valid frame. If the
  upstream stream ever sends SSE `id:` fields, the last id is sent back as
  `Last-Event-ID` when reconnecting.
- **Persisted state:** the latest frame and SSE event id are persisted to
  Durable Object storage (throttled to every 2 seconds), so a cold object can
  send the last known full state to a new client immediately and resume
  upstream with `Last-Event-ID` while reconnecting.
- **Client stream behavior:** responses use exact `Content-Type:
  text/event-stream`, `Cache-Control: no-cache, no-transform`, and
  `X-Accel-Buffering: no`, mirroring the upstream framing (`data:` messages, no
  retry/id fields unless the upstream sent them). A `: keepalive` comment is
  sent every 15 seconds. Slow clients skip frames when their stream queue is
  full; later frames are full state again. Each client has its own connection.
- **Idle shutdown:** when the last client disconnects, an alarm fires after 60
  seconds; if no client reconnected, the upstream request is aborted and the
  object becomes idle until the next client request starts it again.

Client-side it matches `RepeaterLiveConnection` expectations: every message is
a `LiveSnapshotFrame`, and the existing stale-frame timeout (5 seconds) still
marks the feed disconnected while the upstream is unreachable.

## FLV live audio fan-out

Each repeater has exactly one `FlvRelayDurableObject`. `GET api/live/flv`
(either repeater prefix) never opens an upstream connection per client; all
clients of a repeater share one upstream `<UpstreamOrigin>api/live/flv`
connection while at least one client is connected.

- **FLV framing:** the relay parses the upstream byte stream into the FLV header,
  complete FLV tags (audio, video, and script tags), and trailing
  `PreviousTagSize` fields. Only complete tags are forwarded to clients, and
  partial tags are buffered across upstream network chunks.
- **Init tags for late joiners:** the FLV header, script/metadata tags, and codec
  sequence headers (AAC audio sequence header, AVC/HEVC video sequence header)
  are cached. A new client immediately receives the cached header and init tags
  before the current live tags, so players can start mid-stream.
- **Per-client timestamps:** each client has its own timestamp baseline. Live
  tags are re-written so the first live tag a client receives starts near zero,
  while the cached init tags are sent with timestamp zero. Every client therefore
  sees a valid, monotonic FLV stream regardless of when it joined.
- **Client handling:** responses use `Content-Type: video/x-flv` (or the
  upstream FLV content type), `Cache-Control: no-cache, no-transform`, and
  `X-Accel-Buffering: no`. Clients with more than 512 KiB of queued, unread FLV
  data are disconnected as slow consumers. Each client stream cancels
  independently; the last client disconnecting starts a 60 second idle alarm
  after which the upstream request is aborted.
- **Upstream recovery:** if the upstream stream ends or errors, connected clients
  are closed so players reconnect to a fresh upstream stream with a new FLV
  header and init tags. If the upstream responds with an error status (for
  example 502 `stream unavailable`), the relay returns `502` JSON
  `{"error":"upstream unavailable"}`.
- **WHEP remains direct:** `api/live/whep` only proxies the SDP signaling
  request; its WebRTC audio media flows directly between browser and the
  Hobbyscoop media server and is not relayed or cached by the Worker.

## Edge caching

Cacheable GET/HEAD requests are served through the Cloudflare Cache API
(`caches.default`) using the public request URL as the cache key. The Worker
overrides upstream cache directives with its own Cache-Control header so the
Cache API can store responses that upstream marks `no-cache`:

| Endpoint | Cache-Control at the edge | Notes |
| --- | --- | --- |
| `api/config`, `api/info`, `repeater-info.json` | `public, max-age=300` | 5 minute profile/config cache. |
| `metadata/hamnet.json`, other `metadata/*` | `public, max-age=300` | 5 minute metadata cache. |
| `api/history`, `api/telemetry/history`, other non-live `api/*` GET/HEAD | `public, max-age=10` | Short cache for history API fallbacks and other API GET/HEAD responses; the query string is part of the cache key. `api/events`, `api/live/*`, and `api/aprs/*` are never cached. |
| `history/index.json` | `public, max-age=30` | Short cache for the growing history index. |
| `history/audio/*`, audio file extensions (`.mp3`, `.m4a`, `.aac`, `.ogg`, `.opus`, `.wav`, `.flac`) | `public, max-age=<audio window>, immutable` | Audio cache window with byte-range support; default 8 hours. |
| `history/frozen/*` | `public, max-age=2592000` | 30 day immutable historical bucket cache. |
| other `history/*` | `public, max-age=10` | Short cache for recently written buckets. |
| `api/recordings/{id}` | `public, max-age=<audio window>, immutable` | Recording cache window with byte-range support; default 8 hours. |

Behavior details:

- Only `200` GET responses without a non-identity `Content-Encoding` are stored;
  errors (`4xx`/`5xx`), redirects, POST responses, SSE, WHEP, and FLV are never
  cached. `Vary` is removed from stored responses; CORS is applied per request
  afterwards.
- Concurrent cache misses for the same URL in a Worker isolate are coalesced
  into one upstream fetch; the other requests wait for the cache fill and serve
  from the stored entry. The Cache API is local to the Cloudflare data centre
  handling the request, so each entry is fetched at most once per TTL per data
  centre.
- Cacheable upstream fetches use `Accept-Encoding: identity` and strip
  `Range`, `If-Range`, `If-None-Match`, and `If-Modified-Since` so the cached
  entry is a complete response.
- **Audio window and cleanup:** `cache.audioWindowSeconds` (default `28800`,
  8 hours; configurable with `AudioCacheWindowHours` in the questionnaire) is the
  maximum TTL and age window for audio and recordings. Audio older than the
  window, based on a timestamp in the history/audio path
  (`history/frozen/<epoch>/...`, `history/audio/<epoch>...`) or the upstream
  `Last-Modified` header, is not cached: range requests are proxied directly
  with their `Range` header and non-range responses get `Cache-Control:
  no-store`. When the path timestamp already shows that the content is older
  than the window, the Worker proxies directly in one upstream request instead
  of probing the full resource first; `Last-Modified`-only paths still check
  the headers before falling back. Audio inside the window gets `max-age` capped to its remaining
  lifetime. Cloudflare's Cache API expires entries according to that
  `Cache-Control` TTL, so older audio caches are removed automatically;
  `cache.audioWindowSeconds = 0` disables audio caching. Set the same window
  in the API proxy server (`cache.audioWindowSeconds`) to keep both caches
  aligned.
- Audio and recording range requests on a cache miss fetch and cache the full
  response without a range, then return a `206 Partial Content` slice from the
  buffered full body. Subsequent `Range` requests are served from cache with
  `Content-Range`, `Content-Length`, and `Accept-Ranges: bytes`. Multiple or
  unsupported range formats fall back to a full `200` response, and
  out-of-range requests return `416` with `Content-Range: bytes */<length>`.
- `HEAD` serves headers from a cached entry when present; an uncached `HEAD`
  is proxied directly. Conditional `If-None-Match` requests matching a cached
  `ETag` (including weak `W/` comparison) return `304 Not Modified`.
- Cache writes use `ctx.waitUntil()` so clients do not wait for storage. If the
  Cache API is unavailable (for example on `workers.dev` without a zone route),
  lookups and writes fail silently and requests fall back to direct proxying.
- Static PWA files (`index.html`, `assets/*`, images, styles) do not match the
  Worker routes and keep using the normal Cloudflare cache rules, browser cache,
  and service worker precache. The PWA service worker bypasses `api`,
  `history`, and `metadata` path segments and `repeater-info.json`.

## APRS server behavior

The APRS Durable Object implements the same HTTP contract as the PHP server
(`<prefix>/api/aprs/events` SSE stream, `<prefix>/api/aprs/stations` JSON snapshot,
and `<prefix>/api/aprs/health` JSON status) under every enabled repeater prefix.

- **Ingest:** each configured source opens an outbound TCP socket with
  `cloudflare:sockets` `connect()` to `host:port`, writes the receive-only
  APRS-IS login `user <callsign> -1 pc7x.repeaters 1.0 filter <filter>\r\n`, reads
  complete lines, and reconnects with the configured exponential backoff. Source
  health tracks connection state, connect time, last data time, and last error;
  sources are recycled on the configured idle and maximum-age timeouts.
- **Parsing and tracking:** `aprs-packet-parser.js` and
  `aprs-station-tracker.js` port the PHP packet decoder (uncompressed,
  compressed, and Mic-E positions) and station tracker (per-repeater QRV/QRT
  keyword rules, banned callsign lists, 20 m/50 m mobile waypoints, non-mobile
  single-position replacement, North Sea restricted area filtering, expiry,
  cleanup, and snapshot building). The tracked banned lists and QRV rules come
  from the tracked `config/` files merged at deploy time.
- **Events and SSE:** new tracker events get monotonically increasing ids and are
  kept in a ring buffer; cleanup replaces the ring with a full
  `Proxy:stationList` snapshot event. SSE clients receive `retry: 1000\n\n`,
  the current snapshot as `id: <latestEventId>`, replay of events after the
  `Last-Event-ID` header (or `?since=`) cursor, live events while connected, and
  `: keepalive` comments. Connections close after `sseMaxDurationSeconds`
  (default 25 seconds) so clients reconnect with `Last-Event-ID`; station lists
  are filtered by `stationExpiryMilliseconds` on every send.
- **Sliding state:** tracker state, snapshot, event ring, `nextEventId`,
  `updatedAt`, `ingestAliveAt`, `ingestDesired`, `lastDemandAtMs`, and source
  status are stored in Durable Object storage (JSON under `aprsState`) and loaded
  on demand. When ingest starts or resumes after a restart, the object
  initializes tracker state, runs cleanup, rebuilds the snapshot, updates
  `updatedAt`, and persists the cleaned state.
- **Demand lifecycle:** ingest starts on the first APRS request and keeps the
  object alive with storage alarms while active (5 second worker tick for source
  health, alive timestamps, cleanup every 30 seconds, flush, and persistence).
  The desired active state and last demand timestamp are persisted. If the
  Durable Object is restarted or evicted while ingest should be active, the
  stored alarm resumes ingest on wake unless the idle shutdown window has
  already elapsed. After `idleShutdownMilliseconds` (default 5 minutes) without
  APRS requests or SSE clients, it clears the desired state, persists, and
  deletes the alarm. A later request restarts it from the persisted state.
- **Waypoint maintenance and cleanup:** while active, `AprsStationTracker`
  appends/replaces mobile waypoints using the configurable
  `minimumWaypointChangeMeters` (20) and `waypointAppendDistanceMeters` (50)
  rules, replaces non-mobile positions, and resets only that callsign/SSID
  track when a move exceeds `maxWaypointJumpMeters` (3000, `0` disables the jump
  reset). Callsigns with different SSIDs remain separate tracks. Existing
  stored tracks are sanitized at the last jump boundary, each track is limited
  to `maxTrackPositionsPerStation` (default 720), and expired QRV/tracked
  stations plus non-last waypoints older than one hour are cleaned up on
  startup and every 30 seconds while running. Cleanup is also performed on the
  next request after an idle period, and snapshots/SSE responses filter expired
  stations.
- **Health observability:** `api/aprs/health` includes current ingest state
  (`ingestActive`, `ingestDesired`, `ingestAliveAt`, `lastDemandAt` and ages),
  source status, last cleanup and successful persistence timestamps/ages,
  `lastPersistError`, next scheduled alarm (`nextAlarmAt`,
  `nextAlarmInSeconds`), event/snapshot status, and tracker counts
  (`trackedStationCount`, `waypointCount`, `qrvStationCount`).

The tracked `worker.defaults.json` holds the same defaults as the PHP sample
config, plus Worker timings:

| Key | Default | Purpose |
| --- | --- | --- |
| `aprs.heartbeatSeconds` | `5` | SSE keepalive comment interval. |
| `aprs.sseMaxDurationSeconds` | `25` | Maximum APRS SSE connection lifetime; `0` disables the limit. |
| `aprs.ringBufferSize` | `500` | Retained event ring size. |
| `aprs.stationExpiryMilliseconds` | `900000` | Snapshot/SSE station expiry (15 minutes). |
| `aprs.connectTimeoutSeconds` | `5` | APRS-IS TCP connect timeout. |
| `aprs.sourceIdleTimeoutSeconds` | `300` | Recycle a source with no data for this long; `0` disables. |
| `aprs.sourceMaxAgeSeconds` | `21600` | Recycle a source connection after this age; `0` disables. |
| `aprs.reconnectBackoffSeconds` / `reconnectBackoffMaximumSeconds` | `5` / `60` | APRS-IS reconnect backoff. |
| `aprs.maxTrackPositionsPerStation` | `720` | Maximum waypoints per tracked station. |
| `aprs.minimumWaypointChangeMeters` | `20` | Minimum movement to replace a waypoint; smaller moves keep updating the last position. |
| `aprs.waypointAppendDistanceMeters` | `50` | Minimum distance from the previous waypoint to append a new waypoint. |
| `aprs.maxWaypointJumpMeters` | `3000` | Maximum movement between consecutive waypoints before resetting that station's track; `0` disables the reset. |
| `aprs.flushIntervalMilliseconds` | `200` | Snapshot rebuild throttle. |
| `aprs.workerTickMilliseconds` | `5000` | Durable Object health tick alarm interval. |
| `aprs.storagePersistIntervalMilliseconds` | `2000` | Minimum interval between storage writes. |
| `aprs.idleShutdownMilliseconds` | `300000` | Stop ingest after this long without APRS requests/clients; `0` keeps it running. |

## Configuration bindings

Deployment creates these Worker environment bindings from the profile and the
tracked defaults:

| Binding | Type | Contents |
| --- | --- | --- |
| `WORKER_CONFIG` | plain text JSON | `allowedOrigins`, `allowedReferers`, `cache.audioWindowSeconds`, the enabled `repeaters` array (`id`, normalized `prefix`, `upstream`), and the `aprs` configuration (sources, tracker rules, banned lists, timings). |
| `LIVE_EVENTS` | Durable Object namespace | Binds `LiveEventsDurableObject`. |
| `APRS` | Durable Object namespace | Binds `AprsDurableObject`. |
| `FLV_RELAY` | Durable Object namespace | Binds `FlvRelayDurableObject`. |

The Worker reads configuration from `env` on each start; the Durable Objects
re-read it, so an updated deployment is picked up without code changes beyond
the upload.

## Deployment questionnaire

The project registers its own `DeploymentPlugin` question tree in
[`projects/cloudflareWorker/.PWA-configuration.json`](../projects/cloudflareWorker/.PWA-configuration.json).
Its `PluginConfiguration.StandardQuestions` disables the standard `Transport`,
`Cloudflare`, and `Optimized` questions, so only the project questions appear:

- Nothing is copied to a web server; the project's post-deployment hook uploads
  the Worker and manages its routes.
- The standard cache purge/URL warming step is not used for this project; the
  Worker handles its own edge caching.

The project questions collect everything needed to install or update the
Worker and create its routes:

| Wizard | Question | Default | Notes |
| --- | --- | --- | --- |
| `Worker` | `WorkerName` | `repeaters-worker` | Cloudflare Worker script name (1–63 lowercase letters, digits, hyphens, underscores). Reusing a name updates that Worker; use a new name to create a separate one. |
| `Worker` | `AccountId` | — | Cloudflare account ID that owns the Worker. |
| `Worker` | `DeploymentApiToken` (secret) | — | Cloudflare API token stored DPAPI-encrypted in `projects/cloudflareWorker/.private/deployment/secrets/`. Required permissions: Account Workers Scripts: Edit, Zone Workers Routes: Edit, Zone Zone: Read. |
| `Worker` | `CreateWorkerRoutes` | yes | On yes asks `ZoneName` and comma-separated `HostNames`. Creates/updates the Worker routes listed under [Worker routes](#worker-routes) for every host; all hosts must be inside that Cloudflare zone. On no only uploads the Worker. |
| `Worker` | `HostNames` | — | One or more comma-separated host names, for example `repeaters.genxdev.net, source-repeaters.genxdev.net` or `pi2nos.hamnet.nl, pi3utr.hamnet.nl`. Every host must have a proxied DNS record in `ZoneName`; duplicates are ignored. |
| `Worker` | `EnableWorkersDev` | no | When yes, enables the script's `workers.dev` subdomain during deployment (best-effort warning if the API call fails). |
| `Worker` | `AllowedOrigins` | official hosts | Comma-separated CORS origins; defaults to `https://pi2nos.hamnet.nl/`, `https://pi3utr.hamnet.nl/`, `https://source-repeaters.genxdev.net/`, `https://repeaters.genxdev.net/`. Trailing slashes are accepted; `*` allows any origin. |
| `Worker` | `AllowedReferers` | official hosts | Comma-separated Referer URLs (origin plus optional path prefix); defaults to the same official hosts. Requests with a non-empty Referer outside the list get `403`; requests without Referer pass; `*` allows all. |
| `Worker` | `AudioCacheWindowHours` | `8` | Maximum audio/recording cache age window in hours; audio older than the window is not cached and expires from the edge cache within the window. `0` disables audio caching. |
| `Repeaters` | `PI2NOS` | yes | On yes asks `LocalApiProxyPrefix` (`pi2nos/`) and `UpstreamOrigin` (`https://pi2nos.hamnet.nl/`). |
| `Repeaters` | `PI3UTR` | yes | On yes asks `LocalApiProxyPrefix` (`pi3utr/`) and `UpstreamOrigin` (`https://pi3utr.hamnet.nl/`). |
| `Aprs` | `Host` | `rotate.aprs2.net` | APRS-IS server hostname or IP address. |
| `Aprs` | `Port` | `14580` | APRS-IS server TCP port (1-65535). |
| `Aprs` | `Callsign` | `pc7x` | APRS-IS receive-only login callsign. |
| `Aprs` | `NetherlandsFilter` | `r/52/05/300` | First APRS-IS source filter; leave empty to skip that source. |
| `Aprs` | `CaribbeanFilter` | `r/12/-69/165` | Second APRS-IS source filter; leave empty to skip that source. |

Repeater `LocalApiProxyPrefix` values must be relative and unique; at least one
repeater must be enabled, and at least one APRS filter must be set. The profile
file itself never stores secret values; `-ChangeDeployProfile` preserves stored
DPAPI secrets when editing answers.

## Deploying and updating the Worker

From the repository root:

```powershell
build -Project cloudflareWorker -ChangeDeployProfile
build -Project cloudflareWorker -DeployProfile <profile> -Deploy
```

The build packages `src/` and `config/` into `build/projects/cloudflareWorker/`
through
[`4_CopyToOutput.ps1`](../projects/cloudflareWorker/.powershell/4_CopyToOutput.ps1).
During `-Deploy`, the project post-deployment hook
[`9_PostDeployment.ps1`](../projects/cloudflareWorker/.powershell/9_PostDeployment.ps1)
runs [`Publish-CloudflareWorker.ps1`](../projects/cloudflareWorker/.powershell/Publish-CloudflareWorker.ps1),
which:

1. Validates the profile settings and merges them with
   `config/worker.defaults.json` and the tracked banned-callsign lists into the
   `WORKER_CONFIG` JSON.
2. Lists the account Worker scripts to determine whether this is an install or
   an update. The first upload includes the Durable Object migration
   (`new_tag: "v1"`, `new_sqlite_classes: ["LiveEventsDurableObject",
   "AprsDurableObject", "FlvRelayDurableObject"]`); later uploads omit migrations
   so existing Durable Object storage is preserved. When updating a Worker that
   was installed before the FLV relay class existed, a failed upload caused by the
   missing class triggers a retry with migration `old_tag: "v1"`,
   `new_tag: "v2"`, `new_sqlite_classes: ["FlvRelayDurableObject"]`.
3. Uploads all `src/*.js` modules to
   `PUT /accounts/{AccountId}/workers/scripts/{WorkerName}` as a multipart ES
   module Worker (`main_module: "worker.js"`, `compatibility_date` `2026-12-01`)
   with the bindings above. The API token
   is used only in the `Authorization` header and is never logged or stored in
   build output.
4. When `CreateWorkerRoutes` is enabled, resolves the zone id from `ZoneName`
   inside the account, lists the zone's Worker routes, and creates missing route
   patterns or repoints existing routes with the same pattern to this Worker
   for every `HostNames` host. Existing routes pointing to the Worker are left
   unchanged; routes outside the configured patterns are not deleted.
5. When `EnableWorkersDev` is enabled, calls the script subdomain endpoint to
   enable `workers.dev`; failures are reported as warnings because the upload
   and routes are already applied.

The script prints the Worker name, account id (not the token), module count,
whether the Worker was created or updated, and route create/update counts. It
does not print secret values.

## Worker routes

For each configured host name in `HostNames` and each enabled repeater,
`CreateWorkerRoutes` manages these route patterns using `LocalApiProxyPrefix`:

| Repeater prefix | Route patterns |
| --- | --- |
| `/pi2nos/` | `<host>/pi2nos/api/*`, `<host>/pi2nos/history/*`, `<host>/pi2nos/metadata/*`, `<host>/pi2nos/repeater-info.json` |
| `/pi3utr/` | `<host>/pi3utr/api/*`, `<host>/pi3utr/history/*`, `<host>/pi3utr/metadata/*`, `<host>/pi3utr/repeater-info.json` |

The APRS endpoints are covered by `api/*` under each prefix
(`api/aprs/*`). Cloudflare route patterns have no scheme and match the entire
URL including query strings, so the trailing `*` is required. Every host must
be on the configured zone and have a proxied DNS record; routes leave static PWA
files to the normal site origin while sending only API paths to the Worker.

Enter multiple hosts separated by commas, for example
`repeaters.genxdev.net, source-repeaters.genxdev.net` or
`pi2nos.hamnet.nl, pi3utr.hamnet.nl`. To serve the same Worker on hosts in
another Cloudflare zone, deploy the same `WorkerName` with another profile
whose `ZoneName` and `HostNames` match that zone; updating routes for one
zone leaves routes in other zones untouched.

To make the repeaters PWA use the Worker through the same host, answer the
repeaters deployment profile's `UseCloudflareWorker` question with `Yes` and
keep its `LocalApiProxyPrefix` values matching the Worker questionnaire. The
Worker routes serve the same-origin API paths at the edge. The optional
`ConfigureApiProxyServerFallback` question chooses the origin reverse-proxy
fallback target when Worker routing is unavailable: `Yes` uses the shared
`ApiProxyServerUrl` (for example `http://192.168.1.14:8099/` or
`http://127.0.0.1:8099/` for a Hobbyscoop live deployment on the same host),
and `No` uses the official HAMNET origins. APRS paths are derived
automatically; no separate APRS base URL question is needed.

## Verification

Run the Worker unit and integration tests with Node.js from the project folder
(no dependencies or installs required):

```powershell
node --test projects/cloudflareWorker/tests/
```

After deployment, check the endpoints through the routed host:

```bash
curl https://<host>/pi2nos/api/aprs/health
curl https://<host>/pi2nos/api/aprs/stations
curl -N https://<host>/pi2nos/api/aprs/events
curl https://<host>/pi2nos/api/info
curl -N https://<host>/pi2nos/api/events
curl -N https://<host>/pi3utr/api/events
```

Expected behavior:

- `pi2nos/api/aprs/health` reports configured sources as connected with recent
  `updatedAt`/`ingestAliveAt` and `ingestAliveAgeSeconds`, plus
  `ingestActive`/`ingestDesired`, `lastDemandAt`/`lastDemandAgeSeconds`,
  `lastCleanupAt`/`lastCleanupAgeSeconds`,
  `lastPersistAt`/`lastPersistAgeSeconds`, `lastPersistError`,
  `nextAlarmAt`/`nextAlarmInSeconds`, and tracker station/waypoint/QRV counts
  (after the first APRS request starts ingest).
- `pi2nos/api/aprs/stations` returns a `Proxy:stationList` object with QRV and
  tracked lists.
- `pi2nos/api/aprs/events` starts with `retry: 1000` and an `id:`/`data:`
  snapshot frame, followed by events and `: keepalive` comments; connections
  close after `sseMaxDurationSeconds`.
- `pi2nos/api/events` sends one full-state `data:` frame per upstream frame,
  and a new client immediately receives the latest full-state frame.
- `pi2nos/api/live/flv` returns an FLV stream (`video/x-flv`) that starts with
  the FLV header and init tags, even when a second client connects while the
  first is already streaming; upstream connection count stays at one per
  repeater.
- `pi2nos/api/config`, `pi2nos/api/info`, `pi2nos/history/*`,
  `pi2nos/metadata/*`, and `pi2nos/repeater-info.json` return the upstream
  responses with the edge `Cache-Control` values above; a
  repeated request for the same URL is served from the edge cache and
  `Range: bytes=0-99` on audio returns `206` with `Content-Range`.
- Audio within the configured window returns `Cache-Control: public,
  max-age=<remaining>, immutable`; a repeated `Range` request is served from the
  edge cache without another upstream request. Audio older than the window is
  returned with `Cache-Control: no-store` (or proxied directly for `Range`
  requests). Cached audio expires automatically according to its `max-age`.
- A request with an allowed `Origin` gets CORS headers; a request with a
  non-empty `Referer` outside `allowedReferers` gets `403`.
- `api/live/whep` accepts `POST` with `Content-Type: application/sdp` and returns
  the upstream answer.

## API proxy server comparison and failover

The Worker serves the same API/APRS/cache/fan-out contract as the PHP API proxy
server in [`../projects/apiproxyserver`](../projects/apiproxyserver). Because
the public paths, cache behavior, and CORS/Referer defaults match, the API proxy
server can be used as an independent fallback origin for Cloudflare-fronted
hosts by changing DNS; see
[Failover and infrastructure independence](./feature-apiproxyserver.md#failover-and-infrastructure-independence)
for the DNS switch procedure. The Worker has these operational differences:

- Ingest and state live in Durable Objects with storage instead of a JSON file
  and a systemd daemon; ingest runs on demand and stops after the configured
  idle period.
- Caching uses the Cloudflare Cache API at the edge instead of the PHP disk
  cache; both use the same TTLs, audio window, range handling, and ETag rules.
- APRS configuration is supplied through profile answers merged with the
  tracked defaults rather than `config/config.php`; APRS-IS connections use
  the receive-only `-1` login.
- There is no Apache/PHP installer; deployment uploads the Worker and manages
  Cloudflare Worker routes.
