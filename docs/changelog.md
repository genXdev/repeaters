# Changelog

</hr>

## Cloudflare Worker + apiproxyserver

| Date | Author |
|---|---|
| 2027-01-01 | genXdev |

- Added `projects/cloudflareWorker`, a dependency-free Cloudflare Worker
  project with a shared APRS server implementation ported from the PHP server:
  APRS-IS TCP ingest via `cloudflare:sockets`, packet parsing, QRV/QRT and
  track tracking, persisted Durable Object state, `api/aprs/events` SSE with
  `Last-Event-ID`/`since` replay, `api/aprs/stations`, and
  `api/aprs/health`. APRS ingest desired state and last demand are persisted so
  the Durable Object alarm resumes ingestion after eviction/restart when still
  within the idle window, idle shutdown clears the desired state, cleanup covers
  waypoint age/cap pruning, and health exposes ingest/cleanup/persist/alarm and
  tracker/waypoint metrics. Added lifecycle integration tests and tracker
  waypoint cleanup/cap tests. Waypoint tracking now exposes configurable
  `minimumWaypointChangeMeters`, `waypointAppendDistanceMeters`, and
  `maxWaypointJumpMeters` (default 3000); jumps over the maximum reset only that
  callsign/SSID track, existing tracks are sanitized at the last jump boundary,
  and stored snapshot waypoints keep `repl: false` like the PHP tracker.
- Added same-origin proxies for all repeater endpoints (`api/*`, `history/*`,
  `metadata/*`, `repeater-info.json`, WHEP signaling, and FLV live audio) for
  each enabled repeater, with configurable repeater prefixes and upstream
  origins.
- Added configurable CORS and Referer allowlists to both the Cloudflare Worker
  and API proxy server. The official default hosts are
  `https://pi2nos.hamnet.nl/`, `https://pi3utr.hamnet.nl/`,
  `https://repeaters.genxdev.net/`; allowed origins receive
  `Access-Control-Allow-Origin` and exposed range/cache headers, preflights
  return `204`, upstream CORS headers are replaced, and requests with a
  non-empty disallowed `Referer` return `403`. Contributor guidance documents
  using the shared Cloudflare Worker endpoints from prototype websites and
  requesting allowlist updates from PA1KOS via `pa1kos@proton.me` or
  `info@genxdev.net`; the root README now keeps only a short routing overview
  and links to the detailed guides.
- Added shared live SSE fan-out: one upstream `api/events` connection per
  repeater Durable Object with full-state capture, reconnect and
  `Last-Event-ID` recovery, throttled state persistence, idle shutdown, and
  per-client SSE streams that immediately receive the full state and then every
  upstream frame with keepalives.
- Added edge caching through the Cloudflare Cache API for profile/config and
  metadata (5 minutes), API fallbacks and other non-live API GET/HEAD
  responses (`api/history`, `api/telemetry/history`, 10 seconds), history
  indexes/recent buckets (short TTL), immutable frozen history (30 days), and
  audio/recordings (configurable `audioWindowSeconds`, default 8 hours, with
  `Range`/`206`, `416`, and ETag `304` handling). Audio older than the window
  is not cached and old entries expire automatically according to their TTL;
  expired audio with a path timestamp is proxied directly without a header
  probe, and concurrent cache misses in a Worker isolate coalesce into one
  upstream request.
- Added a shared FLV relay Durable Object per repeater: one upstream
  `api/live/flv` stream, FLV tag framing with cached header/metadata/codec init
  tags replayed to late joiners, per-client timestamp rebasing, slow-client
  disconnection, idle shutdown, and the `FLV_RELAY` deployment binding with a
  migration path for existing Workers. The PWA now tries the shared HTTP-FLV
  relay first and falls back to WHEP/WebRTC when FLV is unavailable or fails;
  either working live-audio transport keeps the shared audio status online.
  WHEP remains a per-session signaling proxy (one upstream SDP `POST` per
  listener) because its WebRTC media connects the browser directly to
  Hobbyscoop and cannot be fanned out by the HTTP proxies.
- Added the `cloudflareWorker` deployment questionnaire (Worker name, account
  id, DPAPI API token secret, zone and multiple route host names, workers.dev,
  CORS origins and Referers, audio cache window, repeater prefixes/upstreams, APRS
  callsign/filters), with the module-owned standard `Transport`,
  `Cloudflare`, and `Optimized` questions disabled through
  `PluginConfiguration.StandardQuestions`, and a post-deployment publisher that uploads
  modules and bindings, applies the first-deploy Durable Object migration,
  creates or updates Worker routes, and optionally enables the workers.dev
  subdomain.
- Renamed `projects/aprsserver` to `projects/apiproxyserver` and expanded it
  into the full PHP companion server: repeater endpoint proxies, disk cache with
  `Range`/`304` support for profile/config, metadata, history, audio, recordings,
  and API fallback/other GET API responses (`cache.apiTtlSeconds`, 10 seconds),
  the audio age window with expired-cache cleanup and direct old-audio range
  proxying when a path timestamp proves expiry, a `bin/api-relay.php` systemd
  daemon that shares one upstream SSE and one
  upstream FLV connection per repeater with persisted state and per-client
  streams, the same CORS/Referer allowlists, shared deployment profile
  questions for repeaters/origins/audio window/APRS (host, port, callsign,
  filters) with a generated `config/deployment.json` override,
  configuration defaults, Apache vhost,
  systemd samples (ingest and relay), and an updated installer that migrates
  old `genxdev-aprs` services/sites. The installer now defaults `--app-dir` to
  its own directory, validates PHP 8, `php-curl`, port, Apache/service users,
  and the sample config, supports `--shared-apache` to leave
  `/etc/apache2/ports.conf` and `000-default` untouched, sets
  `config/deployment.json` group permissions, and prints next-step guidance.
  Documentation now covers first-time installation, all installer options and
  side effects, post-install configuration, upgrade/rollback/removal, and
  troubleshooting across `docs/feature-apiproxyserver.md`, `docs/README.md`,
  root `README.md`, and `docs/buildtools-plugins-deployment.md`. Build scripts,
  VS Code tasks, and agent documentation were renamed accordingly.
- Changed the default PI2NOS local proxy prefix from root to `pi2nos/` across
  the repeaters registry template, default reverse-proxy map and deployment
  questions, Cloudflare Worker defaults/questions/fallback and route examples,
  and API proxy server defaults/questions/verification paths.
- Reworked the repeaters deployment questionnaire around deployment topology:
  `UseCloudflareWorker` first, then optional API proxy server/fallback with one
  shared `ApiProxyServerUrl` (default `http://192.168.1.14:8099/`; Hobbyscoop
  same-host example `http://127.0.0.1:8099/`), or official HAMNET origins;
  `Direct` is asked only when no Cloudflare Worker or API proxy server is
  selected. API and APRS paths are derived from the selected backend, removing
  the separate per-repeater `UpstreamOrigin` and `AprsBaseUrl` wizard questions;
  legacy profile shapes remain readable by the hook. Marked the Google
  `MapsApiKey` secret optional for the OpenFreeMap branch and fixed
  `GenXdev.PWA` secret resolution to skip secrets in unselected selection and
  boolean branches. Added
  `PluginConfiguration.StandardQuestions.OpenSshMirrorDefault` to
  `GenXdev.PWA` and enabled it for repeaters so new OpenSSH deployment profiles
  default to replacing remote content (`Mirror = $true`).
- Documented the shared contract and DNS failover between the Cloudflare Worker
  and the API proxy server in `docs/feature-apiproxyserver.md`,
  `docs/feature-cloudflare-worker.md`, and the root `README.md` (replacing the
  old CORS limitation story with the allowlist configuration and failover
  procedure), and added a Cloudflare Worker overview and deployment summary to
  `docs/README.md` alongside the API proxy server section. Added Node
  unit/integration tests for the Worker.
- Improved PWA client caching: the service worker now bypasses dynamic
  `metadata` paths; `api/config`, `api/info`, and `repeater-info.json` are
  persisted in IndexedDB with a 5-minute fresh TTL and stale fallback;
  history/API fallback and HAMNET metadata caches use origin-scoped keys,
  retention expiry, periodic pruning, and an entry cap; HAMNET overlays load
  from a persisted last-known-good copy while refreshing; and content-hashed
  `repeaters.json` no longer forces revalidation.
- Added `buildscripts/migrate-apiproxyserver-workspace.ps1` and wired it into
  `ensuretoolchain.ps1`: contributor workspaces automatically move ignored
  `projects/aprsserver` deployment profiles/secrets/drafts, local
  `config/config.php`, and VS Code deployment settings to
  `projects/apiproxyserver`, rewrite legacy `/aprsserver` deployment paths
  in profile/settings files, keep newer destination files, back up conflicts,
  and remove the old folder when empty. When the old project `.private` folder
  is detected, outdated repeaters deployment profiles/drafts are archived once
  under `projects/repeaters/.private/deployment/legacy-profile-backup-*` while
  DPAPI secrets, current profiles, custom scripts, and other project `.private`
  folders remain untouched.

</hr>

## Curacao coverage, relocation, and transmitter panning

| Date | Author |
|---|---|
| 2026-12-31 | genXdev |

- Restored the PI2NOS `Tx_PJ2` coverage maps to their original ABC-region
  geographic bounds and stopped translating coverage overlay bounds through
  APRS relocations, so the coverage renders at the real Caribbean location with
  its original round shape and scale.
- Removed the Aruba and Bonaire APRS relocations so Caribbean stations and
  tracks stay at their real coordinates instead of appearing over the
  Netherlands, and moved the Curacao relocation destination onto the current
  single-Curacao overlay frame.
- Selecting a transmitter in site info now pans the map to its real geographic
  location without APRS relocation, so selecting the Curacao transmitter moves
  the map to the Caribbean coverage area.
- Fixed the deployment `0.5` hook's setting copy so single-element arrays such
  as `map.aprs.relocations` stay JSON arrays instead of becoming objects in the
  generated `repeaters.json`.

</hr>

## Code style improvement + minor UI fixes

| Date | Author |
|---|---|
| 2026-12-28 | genXdev |

- Converted component and map-plugin DOM rendering from `h()` factory calls
  to inline TSX markup and renamed the affected source files from `.ts` to
  `.tsx`, without changing behavior.
- Added typed JSX intrinsic element and event declarations in the shared JSX
  runtime, a shared `classNames` helper, and a shared `ListenerScope` used by
  the web component base class and plugin cleanup handling to remove repeated
  manual listener bookkeeping.
- Simplified repeated DOM builders and menu item factories, centralized map
  view persistence pause events in the plugin base class, and split timeline
  time helpers, waveform rendering, and session persistence into separate
  modules.
- Replaced avoidable `any`/`unknown` annotations with concrete event, payload,
  config, plugin setting, worker request/response, media, map SDK, and map
  style types.
- Centralized custom event names and detail contracts with typed dispatch and
  listener helpers, added safe storage and JSON field helpers, shared
  voter/history-state helpers, a throttled action helper, and a numeric clamp
  helper.
- Kept keyboard focus in the search input after clicking a search result and
  made ArrowUp/ArrowDown from a focused result button move the active result
  and return focus to the input instead of only scrolling the result list.
- Grouped the repeaters TypeScript sources into `app/`, `core/`, `maps/`,
  `audio/`, `theming/`, `plugins/support/`, and `plugins/timeline/` folders,
  keeping `main.tsx`, generated files, and cross-domain `shared/` helpers at
  the source root.
- Shortened repeater deep-link routes to `#/map/<repeaterId>`, redirecting
  legacy `#/map/google/<repeaterId>` and `#/map/reload/<repeaterId>` links to
  the canonical form, and updated PWA shortcut URLs.

</hr>

## Portrait sidebar, active receiver highlight, and map-area view persistence

| Date | Author |
|---|---|
| 2026-12-27 | genXdev |

- Scaled the site-info sidebar down by 0.6 (to 13.2em wide) in portrait
  orientation on all platforms, matching the mobile layout, and updated its
  scale when the orientation changes.
- Persisted the site-info smart receiver list open state in plugin settings so
  the receiver names panel is restored when the site-info plugin attaches until
  it is closed.
- Highlighted the active/open receiver row in the site-info smart receiver list
  with bold text and the selected-column background while the repeater has a
  live active/open receiver or historical playback has an available active/open
  receiver.
- Keyed persisted and restored map views on the map area's width and height
  after sidebar and timeline reservation instead of the window viewport, using
  new local and session storage keys so old viewport settings are ignored, and
  debounced restoration when resizing, orientation changes, or plugin layout
  changes alter that area.
- Fixed missing OpenFreeMap zoom buttons after the map view rerendered (for
  example when switching repeaters) by re-inserting the MapLibre stylesheet
  when it is no longer present in the shadow root.
- Changed the `pc7x-blue` site-info sidebar gradient to `#055eb8`→`#4288ce`.

</hr>

## Tracks and QRV only filter and map view persistence

| Date | Author |
|---|---|
| 2026-12-27 | genXdev |

- Renamed the Stations “Show only tracks” filter to “Tracks and QRV only” and
  kept stations reported QRV on the repeater visible on the map and in search
  results alongside tracks, matching the QRV callsign sidebar behavior. QRV
  stations are sorted with the `P`-prefixed APRS stations at the top of search
  results.
- Moved per-repeater QRV filtering and callsign normalization into the
  SharedWorker API worker, preserved SSIDs in callsign matching (map marker
  labels still show the uppercase base call), tagged APRS server QRV
  entries/events with their repeater, and stopped QRT events from removing
  tracked stations by base callsign.
- Map view persistence pause after a search/site-info selection is now cleared
  only by manually moving the map; zooming keeps the pause and restore snapshot
  so Center Map still restores the previous position and zoom.
- Adjusted the search panel’s search icon and close symbol to share the same
  inner padding and matching symbol sizing without enlarging the buttons.
- Raised the APRS track minimum waypoint change filter to 20m (50m for
  additional waypoints) so stationary GPS jitter replaces the last point
  instead of creating spurious waypoints.
- Limited the lowered portrait map status label position to mobile devices;
  desktop portrait now keeps the normal top inset.

</hr>

## Map UI, orientation plugins, and API client refactor

| Date | Author |
|---|---|
| 2026-12-27 | genXdev |

- Closing the smart receiver list in the site-info sidebar now clears the
  pinned receiver so the sidebar background resumes following the active
  receiver or default image.
- Closing the search panel no longer resets the map view.
- Search result panning for profile locations now applies configured APRS
  relocations, so selecting a relocated location such as Curacao centers the map
  on its relocated position.
- The map fullscreen button is now always shown, including on mobile installed
  PWAs.
- Added small bottom-aligned hour labels (`HH:00`) centered on each exact hour
  to the timeline canvas on mobile platforms, using the audio-levels label font
  and text color token.
- Made the map status label use a slightly larger font on mobile and, when it
  sits below the center and fullscreen buttons, let it extend to stay 1em left
  of the OpenFreeMap zoom buttons or 4em left of the Google Maps zoom buttons.
- Sized the audio-levels `rms`/`peak` label and dBFS value columns to their
  measured text widths with small padding, maximizing the horizontal space
  available to the audio bars, added 1em outer padding on both sides,
  switched the row labels to lowercase, and right-aligned dBFS values in a
  fixed two-digit-width column so they do not shift while audio plays. The
  audio-levels background now matches the timeline background in every theme.
- Added per-theme semi-transparent map button backgrounds tuned to each map
  tint so the center and fullscreen button icons stay visible, with hover
  overlaying the theme hover color instead of replacing the background. The
  stations sidebar now shares the map button background token; the dark themes
  use `rgba(60, 66, 85, 0.8)` so the callsign labels stay readable. Theme menu
  items are now prefixed with the localized `Theme: ` label.
- Kept the Layers menu open after toggling its items and the Settings menu open
  after selecting a theme while still updating all toggle effects, preserved
  the open dropdown's scroll position across rerenders, and added
  close-on-outside-click handling for open header menus including empty header
  space.
- Sorted search results so APRS stations with callsigns starting with `P`
  appear first, followed by transmitters, receivers, profile locations, HAMNET
  entries, and remaining APRS stations.
- Switched the map status label to “Application will now reload” from the
  moment the service worker auto-reload timer starts, keeping the 5-second
  reload delay unchanged.
- Delayed live worker event delivery by 0.3 seconds on the UI thread while
  the live audiostream is effectively enabled, with ordered flushing on stream
  suppression/snapshot delivery and timer cleanup on unsubscribe, transport
  failure, and page hide.
- Added a “Show info panel” HAMNET menu item after “All HAMNET sites and
  links” with the same icon; it defaults to enabled, persists the
  `showInfoPanel` setting, and shows or hides the HAMNET data panel.
- Made the stations, HAMNET, and search plugins orientation-keyed with separate
  portrait and landscape enablement persistence, matching site info: stations
  defaults to enabled in both orientations, HAMNET and search default to
  disabled in both orientations. The search panel close button persists the
  orientation-keyed search plugin disabled state.
- Extended the default map view and Center Map bounds 20 km to the west.
- Moved the map status label 0.5em below the center and fullscreen buttons in
  portrait orientation while the site-info sidebar is active.
- Positioned the stations sidebar 0.5em below the OpenFreeMap zoom-out button
  while keeping the Google Maps zoom-control offset for that provider.
- Narrowed the search input by 5em on mobile when the site-info sidebar is
  active so the close button stays visible.
- Search now omits APRS tracked stations while the stations plugin is disabled.
- Moved the “Show search” menu item from the Layers menu to the Settings menu
  next to “Measure distances”.
- Added a per-orientation “Show only tracks” Stations setting (default
  disabled) that limits map markers and tracks to stations with more than one
  waypoint without changing the callsign sidebar. Search omits APRS stations
  without a visible map marker or track and rebuilds results when the setting
  or orientation changes.
- Changed the “All HAMNET sites and links” menu item to use the HAMNET menu
  icon.
- Removed the checkbox from the “Show search” Settings menu item.
- Renamed `RepeaterSignalClient` to `RepeaterAPIClient` and added UI-side
  reference-counted, idempotent subscriptions that aggregate component topic
  and feed demand per repeater.
- Added SharedWorker per-repeater service reference counting for `live` and
  `aprs` feeds, so APRS SSE and snapshot requests start only when demanded;
  components now declare explicit subscribed topics and required feeds instead
  of using blanket `AllTopics` subscriptions.
- Moved HAMNET fetching, caching, 5-minute refresh, and endpoint health into
  the SharedWorker `hamnet` service shared by the HAMNET and Search plugins;
  Search omits HAMNET data while the HAMNET plugin is disabled.
- Routed timeline recording URL resolution through the worker RPC and
  documented WHEP/FLV/recording audio playback as UI-thread media exceptions.
- Enabled PI2NOS `Tx_PJ2` Curacao coverage via `profileOverrides` using the
  `pi2nos_3_curacao_0.png`–`pi2nos_3_curacao_8.png` maps, and translated
  coverage overlay bounds through configured APRS relocations.
- Added keyboard navigation to search results: ArrowDown/ArrowUp walk the
  active result and center/zoom the map to it after a 500 ms debounce; Enter
  applies the active result and closes the search plugin. Clicking a result
  moves the active highlight to it immediately and cancels pending debounced
  selection.
- Search now lists all entries before a query is typed, making filtering
  optional, and uses the magnify menu icon, masked in the same color as the
  close button, for its search button instead of a Unicode symbol.
- Fixed the site-info “Show open receiver names” toggle so clicking it shows
  the smart receiver list and clicking “hide” returns to the normal view.
- Positioned the search panel one quarter of the map height from the top,
  clamped below the map status label, and allowed its results list to extend
  down to half the timeline height plus 1em above the map bottom, clear of the
  OpenFreeMap attribution label. When the HAMNET status panel is visible, the
  search results list stops above it with a 0.5em gap.
- Paused map position/zoom persistence after a search result or site-info
  transmitter selection until it is deselected/closed; the next Center Map
  click restores the persisted view from before that selection and resumes
  persistence even after the originating plugin is closed. Overlapping pause
  sources are reference-counted. The center button icon flashes between white
  and red while persistence is paused. Manual map drags, zooms, keyboard
  navigation, and zoom-control clicks clear the pause and pending Center Map
  restore snapshot, and map movement updates now persist after a one-second
  debounce instead of waiting for the map idle event. The paused state, restore
  snapshot, and paused view are stored in `sessionStorage` so they survive
  application reloads and service-worker update reloads; closing the search
  plugin keeps the pause state active.
- Added asynchronous Cloudflare trace IP detection for Caribbean IPv4 ranges,
  switching PI2NOS branding to PJ2NOS (map overlay logo, browser tab title,
  menu/header labels, and site-info sidebar header) without delaying the
  default PI2NOS UI or changing the `#` deep-link hash.
- Refactored shared helpers and long methods without changing behavior:
  consolidated geospatial, APRS key, application-root, placeholder, HAMNET
  location-source, and plugin-default helpers; added plugin cleanup scopes for
  window and map listeners; and split the menu, map setup, site-info,
  stations list/tracking, bars drawing, and timeline lifecycle methods into
  focused helpers.

</hr>

## Station images, sidebar gradients, and receiver list

| Date | Author |
|---|---|
| 2026-12-26 | genXdev |

- Added PI2NOS and PI3UTR `profileOverrides` in `.defaults-config/repeaters.json`
  for location `map.imageUrl` and `map.defLocImageUrl` values, using the
  deployed `.png` station assets and covering locations without an image URL in
  the live profiles.
- Replaced the flat site-info sidebar background with per-theme top-to-bottom
  gradients, including the legacy sky-blue `#87ceeb` to `#5f90a5` gradient for
  `pc7x-blue`.
- Styled the smart receiver list with white receiver names and levels and a
  dark text shadow across all themes, leaving the sidebar image visible.
- Added hover and click selection for smart receiver-list rows so they update
  the sidebar background like receiver map signals, and made the receiver values
  follow historical `Voter:sql_state` telemetry during historical playback.
- Let site-info row captions use the available width instead of a fixed 50%
  split, preventing long captions such as the smart receiver list toggle from
  being truncated prematurely.
- Moved the search plugin panel to vertical center in the map area and aligned
  its left edge with the map status panel, added Unicode-symbol search and close
  buttons, added APRS tracked stations to search results with APRS relocation
  translation on pan, and added HAMNET point sites and links from the `hamnet`
  endpoint, respecting the HAMNET `showAll` setting and shared HAMNET GeoJSON
  filtering.
- Stopped timeline keyboard shortcuts from intercepting typing inside the
  search input by checking the event's composed path for editable elements and
  buttons and stopping propagation on the search input.
- Fixed search result selection to center the map with `setCenter` before
  zooming; the previous MapLibre `panTo` animation was canceled by the
  immediate zoom and left the map centered on the previous location.
- Reset the map to its default view when closing the search panel and focus the
  search input when the search panel is enabled.

</hr>

## MapLibre assets in optimized builds

| Date | Author |
|---|---|
| 2026-12-26 | genXdev |

- Fixed the `/assets/scripts/maplibre-gl.css` 404 in optimized builds. The
  vendored MapLibre module, worker, and stylesheet are emitted as
  content-hashed assets, `MapLibreLoader` references the hashed filenames, and
  the service worker precaches them.

</hr>

## With help of AI, adopted more of Wim's improvements

| Date | Author |
|---|---|
| 2026-12-26 | genXdev |

- Added the `hamnetLayerProvider` plugin, matching the PI2NOS HAMNET receiver
  network overlay: `/metadata/hamnet.json` feed fetch and validation, 5-minute
  refresh with 15-minute staleness detection, receiver-location matching,
  shortest-path route filtering, show-all option, RSSI legend, tooltips,
  HamnetDB/CC attribution popups, and a status panel.
- Added `metadata/` reverse-proxy routes, the optional `hamnet` repeater
  endpoint, and `hamnet` endpoint health reporting in the map status label.
- Added the Positron, Bright, Liberty, Dark, and Fiord themes with matching
  map styles, and moved the theme selection from the Layers menu into a radio
  theme list in the Settings menu.
- Updated plugin, theming, map status, API proxy, and deployment
  documentation, including the new [HAMNET plugin guide](./feature-plugin-hamnet.md).
- Added a map provider abstraction with Google Maps and OpenFreeMap/MapLibre GL
  providers selected through `repeaters.json` `mapProvider` (OpenFreeMap
  default), a `MapProvider` deployment question, conditional Google Maps API
  key validation, vendored MapLibre GL assets, theme-to-OpenFreeMap style
  mapping, matching zoom controls and attribution layout, and the new
  [map provider guide](./feature-map-providers.md).
- Added crisp 1 px image overlay frames (`map.overlayFrames` / overlay `frame`)
  for the Curaçao map overlays, device-pixel snapping for MapLibre canvas
  rectangle strokes and integer stroke widths, and normalized remaining 2 px UI
  borders to 1 px.
- Updated legacy deployment migration to always write
  `MapProvider = 'OpenFreeMap'` on converted repeaters profiles and drafts
  while still migrating the legacy Maps API key secret for later Google use.
  Migration now also runs over legacy profiles, drafts, inline `Profiles`, and
  secret files already stored under `projects/*/.private/deployment`, including
  plaintext `GoogleMapsApiKey`/`MapsApiKey` values at profile, `Repeaters`, or
  per-repeater entry level.
- Added theme-aware Curaçao overlay frame colors from Wim's Curaçao inset
  palette, `map.overlayBounds` overrides moving the Pi2NOS Curaçao overlays
  28 km true south-east (with matching APRS relocation destinations), and
  fixed MapLibre stacking so `belowVectors`/track layers (APRS) render beneath
  receiver vector shapes.
- Made the default theme follow `prefers-color-scheme` (`positron`, or `dark`
  when dark is preferred) with live OS preference updates when no explicit
  theme is stored.
- Replaced the fixed default map center/zoom with a fitted default view of the
  Netherlands KML bounds plus always-visible repeater logo overlays, reused by
  the Center Map button.
- Changed TX circles to near-red `#ff1a1a` with a 1 px stroke and transparency
  toggling between 0.9 and 0 (only visible red rings are shown); receiver
  circles now use a 3 px stroke in every theme and stack above TX circles on
  both map providers; receiver distance-estimate and offset circles in the bars
  representation also use a 3 px stroke.
- Applied APRS relocation destinations to receiver and transmitter display
  locations (bars, circles, TX circles, search panning), while multilateration
  excludes relocated receivers. Relocated locations skip profile `barOffset`
  values so the Curacao antenna's large `moveIt` offset is not applied twice.
- Removed top corner rounding from the timeline panel in all themes.
- Changed the multilateration estimate circle, crosshair, and tooltip arrow to
  purple through `--repeater-color-multilateration-circle` (`#9575cd` on dark
  themes and `#5e35b1` on light themes) with 3 px strokes.
- Restyled the stations sidebar as an inset floating card with a 1 px border,
  rounded corners, soft shadow, row hover and keyboard focus states; sidebar
  APRS/EchoLink icons now use the station text color for contrast on the dark
  card.
- Added a shared top map overlay layer above plugin panels for `abovePlugins`
  DOM overlays, and moved HAMNET station tooltips and popups into it so other
  plugins no longer cover them on Google Maps or OpenFreeMap. Scaled HAMNET
  station tooltips and popups up by 1.5×.
- Removed 156 unreferenced assets (about 17 MB) after auditing code references
  and both live PI2NOS/PI3UTR profiles: 99 obsolete root UI icons, legacy
  overlays, and removed-repeater logos, plus 57 unreferenced station images.
  All coverage maps were left untouched, and the station fallback
  `unknown.png` was retained.
- Recolored APRS/EchoLink icons through CSS alpha masks and themeable
  `--repeater-color-stations-icon-color` tokens (dark blue `#0d47a1` on light
  themes, white on dark and PC7X blue themes), with transparent icon backdrops
  on light themes.
- Matched receiver circle outline colors to Wim's theme palette through the
  `--repeater-color-rx-circle` token: white on `dark`, `openfreemap-dark`,
  `fiord`, and `pc7x-blue`, black on `positron`, `bright`, and `liberty`,
  applied to both receiver circles and bars distance-estimate circles.
- Added the History and Motivation and vision sections to the root README,
  crediting Hobbyscoop and Wim (PA0WJF) and explaining the project's shared,
  opt-in direction.

</hr>

## Skip builds for Markdown-only changes

| Date | Author |
|---|---|
| 2026-12-25 | genXdev |

- Added a lightweight changed-file check to the Build workflow. Markdown-only
  pushes and pull requests skip the Windows build while preserving the required
  `build` check; any non-Markdown file change still runs the build..
- Set `dorny/paths-filter` to `predicate-quantifier: every` so the broad
  include pattern and Markdown exclusion are both applied..

</hr>

## Git workflow guide restructure

| Date | Author |
|---|---|
| 2026-12-25 | genXdev |

- Split the four Git workflow guides into three clearly separated methods:
  `VS Code tasks` first, `PowerShell cmdlets` through `.\opencli.cmd` second,
  and `Manual Git commands` last, with `<hr/>` separators between each method.
- Moved the branch helper parameter reference into the `PowerShell cmdlets`
  section and showed the `-Topic`, `-Remote`, and other parameters in the
  example commands.
- Updated the workflow links in `README.md` and `docs/vscode.md` for the renamed
  sections.
- Changed the `New Branch`, `Publish Branch`, and `Cleanup Branch` VS Code tasks
  to share one terminal panel so each task reuses the same terminal instead of
  opening another panel beside it.

</hr>

## Publish and cleanup branch safety checks

| Date | Author |
|---|---|
| 2026-12-25 | genXdev |

- `Publish-Branch` now checks the latest remote default branch before building
  and again before pushing. It warns when the branch contains commits already
  merged into the default branch, lists files that would conflict, and
  interactively offers to merge the default branch into the branch locally so
  conflicts can be resolved in VS Code before publishing.
- `Cleanup-Branch` now compares the branch against the latest remote default
  branch and detects squash-merged branches whose changes are already there. It
  shows a safe-to-delete success panel instead of the unmerged warning in that
  case, and only asks for the loss confirmation when the branch changes are not
  confirmed to be in the default branch.
- Added the wizard prompt rule to `docs/agents-user-interaction.md`.

</hr>

## VS Code branch task fixes

| Date | Author |
|---|---|
| 2026-12-25 | genXdev |

- Fixed the `New Branch`, `Publish Branch`, and `Cleanup Branch` VS Code tasks
  by moving toolchain bootstrap and helper invocation into
  `buildscripts/branch.ps1`. Each task now uses a profile-free PowerShell task
  shell, which avoids nested-quote failures and the terminal profile
  bootstrap's `build -?` output. `Cleanup Branch` runs directly for the current
  branch without a VS Code input prompt.
- Added the changelog update rule to `docs/agents-documentation-editing.md`.

</hr>

## Map status label and site-info sidebar fixes

| Date | Author |
|---|---|
| 2026-12-24 | genXdev |

- Fixed the map status label overlapping the site-info sidebar. The label is
  now positioned through a wrapper at the host font size so its offset matches
  the reserved sidebar width, and its maximum width accounts for the sidebar
  and the right-side map buttons.
- Restored the legacy `pc7x-blue` site-info background tint
  (`rgba(220, 220, 223, 0.23)`) from the old web client styling.
- Scaled the site-info sidebar down by 0.6 on mobile platforms (22em to
  13.2em) and made the map reserve the scaled width so it widens and starts at
  the sidebar's right edge.
- `Publish-Branch` opens the pull request page side by side without restoring
  focus to the terminal. The GenXdev side-by-side window helper now keeps a
  maximized host window restored while splitting and respects an explicit
  `-RestoreFocus:$false`.
- Added PI2NOS and PI3UTR profile data gap appendices to
  `docs/feature-repeater-profile-data.md`: one for missing image assets in the
  solution and one for missing data in `repeater-info.json` (limited to fields
  read by the current code). Updated the feature guide table of contents,
  linked both appendices from the root `README.md` Documentation table, and
  moved `nymegen.jpg` into `projects/repeaters/assets/images/stations/`.
- Added the `.vscode/tasks.json` tasks `New Branch`, `Publish Branch`, and
  `Cleanup Branch`. Each bootstraps the toolchain, imports
  `buildscripts/build.psm1`, and runs `New-Branch`, `Publish-Branch`, or
  `Cleanup-Branch` in a dedicated interactive terminal.

</hr>

## Map plugin guides, branch wizards, and VS Code workspace

| Date | Author |
|---|---|
| 2026-12-24 | genXdev |

- Added the optional `New-Branch`, `Publish-Branch`, and `Cleanup-Branch`
  helpers to `buildscripts/build.psm1` and reworked them into guided
  Spectre.Console wizards with colored panels, plain-language explanations,
  preflight checks, and abort choices:
  - Each helper prepares Git and GitHub CLI through
    `GenXdev\EnsureGithubCLI -AutoConsent -AutoConsentAllPackages` when invoked,
    not during `ensuretoolchain.ps1`.
  - Preflight checks detect in-progress Git operations, index locks, detached
    HEAD, owner resolution problems, invalid ref names, and branch collisions.
  - Preflight checks also detect uncommitted tracked changes, untracked files,
    partial staging, default-branch divergence, remote branches behind or
    diverged from local, unmerged branches, remote-only branches, worktree
    checkouts, and working-tree changes made while a wizard is open.
- `New-Branch` validates topics with `git check-ref-format`, validates the
  remote default branch before switching, warns about committed work on the
  current branch, and offers a safe stash-and-restore flow for uncommitted
  changes (including untracked files) with branch/stash restoration on failure.
- `Publish-Branch` no longer stages files before final confirmation. It shows a
  categorized change report, offers commit-all, commit-staged-only,
  push-existing-only, or abort choices, warns before replacing partial staging,
  backs up and restores the Git index on abort or commit failure, checks commit
  author identity, commits messages via stdin (`git commit -F -`), supports
  clipboard and pasted multiline messages, and uses an explicit expected SHA
  for `-ForceWithLease`.
- `Cleanup-Branch` warns for branches that do not look merged (explaining
  squash merges), defaults confirmation to No, deletes the remote branch with
  `--force-with-lease` against the inspected remote commit, and explains
  partial failure states and next steps.
- `Invoke-RepeatersGit` now uses a process wrapper with exact argument passing,
  separate stdout/stderr capture, UTF-8 encoding, and optional stdin.
- Branch wizard text prompts no longer pass PowerShell validator script blocks
  to Spectre.Console; input validation remains on the main PowerShell thread,
  avoiding worker-thread runspace errors.
- Added `-Optimized` and `-UnOptimized` switches to `build` as mutually
  exclusive parameter sets. Interactive `-Deploy` runs use the selected
  profile's `Optimized` value; non-interactive `-Deploy` runs without
  `-DeployProfile` default to unoptimized unless `-Optimized` is supplied.
  Non-deploy builds remain optimized unless `-UnOptimized` is passed.
- Added `openide.cmd` and `buildscripts/ensureVsCode.ps1` to ensure Visual
  Studio Code is installed and open the solution:
  - When VS Code was not installed before the call, the script installs the
    workspace recommendations from `.vscode/extensions.json`.
  - Added installed VS Code `bin` directories to `PATH`, fixed VS Code
    installation detection and post-install verification for
    `code`/`code-insiders`, and selected the workspace PowerShell terminal
    profile with PowerShell 7 discovered from standard locations.
- Added or updated the `.vscode/tasks.json` tasks: `Run Typescript Compiler
  Watchmode`, `Build Projects` (`make.cmd`), `Deploy Repeaters`,
  `Deploy APRSServer`, `Edit Staging Deployment Profiles`, and
  `Edit Production Deployment Profiles`. Reworked `.configs/watchmode.ps1` to
  watch the real repeaters, service worker, and API worker tsconfigs with
  `tsc --noEmit --pretty false -w`, removed the stale `.configs/tsconfig.*.json`
  files, and added watchmode background patterns to the `tsc-static` problem
  matcher.
- Updated `ensuretoolchain.cmd` to install PowerShell 7.7+ into
  `%ProgramFiles%\PowerShell\7` using an elevated helper, request UAC when
  needed, report first-run elevation guidance, and resolve only the standard
  Program Files installation while leaving installations in other locations
  untouched; if that Program Files installation is in use during an upgrade,
  the launcher uses a temporary per-user copy for that run instead of
  disturbing the running installation. Updated `ensuretoolchain.ps1` to pin
  `GenXdev.PWA` 3.49.0, place
  the running PowerShell directory first in the user `PATH`, put
  `$PSHOME\Modules` first in `PSModulePath`, import `build.psm1`, and maintain
  the VS Code terminal bootstrap profile hook at the top of the user profile.
  Console clearing is skipped when `CI` is set or console input/output is
  redirected, so redirected CI builds do not fail on invalid console handles.
  Added `docs/vscode.md` and moved VS Code workspace details there.
- Limited service worker auto-reload to updates of already-controlled pages so
  first-time installation no longer reloads the page; updated the service
  worker status and PWAMetaPlugin option documentation.
- Extended the map status label with translated service tooltips and a
  synthetic `audiolevel` offline service group reported by the audio-levels
  plugin. Added English, Dutch, and German translations and updated
  `docs/feature-map-status.md`.
- Changed TX circles to follow `Logic:transmit` only so autonomous transmissions
  show rings when the transmitter is keyed.
- Added `docs/feature-plugins.md` for the plugin framework, menu, and
  shared layout; and split each map plugin’s functionality into its own
  `docs/feature-plugin-*.md` guide, including `docs/feature-plugin-timeline.md`.
  Merged the previous signal-presenter and site-info/audio guides and updated
  documentation indexes and cross-references.
- Fixed the PC7X blue theme menu icon by pointing the menu header at the root
  `assets/images/7x.png` image.

</hr>

## APRS ban list deployment

| Date | Author |
|---|---|
| 2026-12-22 | genXdev |

- Removed the `Preserve` rule for `config/banned*.json` from the APRS
  OpenSSH post-deploy recipe so the tracked ban lists are uploaded and
  overwrite the remote copies.

</hr>

## APRS SSE streaming compatibility + Application status indicator

| Date | Author |
|---|---|
| 2026-12-22 | genXdev |

- Changed the APRS SSE response to exact `Content-Type: text/event-stream` and
  `Cache-Control: no-cache, no-transform`, cleared PHP `default_charset` for the
  SSE path, and set Apache `AddDefaultCharset Off` in the APRS `.htaccess`,
  vhost sample, and installer. Reverse proxies then stream chunks instead of
  buffering the response and adding `Content-Length`.
- Added a themed status label in the top-left corner of the map for service
  worker updates/caching (`Updating application..`) and failing endpoints
  (`Some services are currently offline`), with English, Dutch, and German
  translations.
- Added per-repeater endpoint health tracking in the SharedWorker for API,
  live, history, and APRS endpoints, sent to clients through
  `endpoint-status` worker messages and subscribe snapshots. Media endpoints
  (`whep`, `flv`, `recordings`) report from the renderer through
  `RepeaterEndpointStatus`.
- Added `ServiceWorkerHelper` update-state events for the service worker
  install/caching lifecycle.
- Added the `.map` (`application/json`) MIME mapping to the repeaters
  `WebServer.MimeTypes` configuration.
- Showed the failing endpoint groups below the offline message, for example
  `[aprs, signal]`, and restyled the `pc7x-blue` label with a blue background.
- Added a status label: it stays hidden during map initialization, stream
  failures require sustained disconnection, request/media failures require
  consecutive failures, statuses reset on map teardown, and first-time service
  worker installation does not show the updating message.
- Documented the feature in `docs/feature-map-status.md`.

</hr>

## Generalized Deployment functionality into GenXdev.PWA

| Date | Author |
|---|---|
| 2026-12-22 | genXdev |

### Deployment system migration

- Replaced the solution-root deployment module with the `GenXdev.PWA`
  `DeploymentPlugin` engine. Removed `buildscripts/deployment.psm1`, the
  solution-root OpenSSH askpass scripts, and the project `8_Deployment.ps1`
  hooks.
- Deployment profiles, drafts, settings, and DPAPI secrets are now stored per
  project under `projects/<project>/.private/deployment/`. Added
  `projects/*/.private/` to `.gitignore`; the solution-root `.private/` folder
  remains ignored for contributor scripts and other private files.
- Added the repeaters `DeploymentPlugin` configuration with project-specific
  questions for site identity, robots, redirects, Maps API key, and repeater
  API topology. Standard `Transport` and `Cloudflare` questions are provided by
  the module.
- Added `0.5_Process_DeploymentSettings.ps1` and
  `RepeaterDeploymentSettings.ps1`. During deployment they apply profile
  metadata to the live `PWAMetaPlugin` configuration, build the repeater API
  plan, resolve the Maps API key, and write the working `repeaters.json`.
  Repeater topology now also maps `ExtraRepeaters` entries and supports manual
  per-repeater endpoint overrides.
- APRS now uses standard `DeploymentPlugin` questions and a declarative
  `Transports.PostDeploy.OpenSsh` recipe for file selection, preserves, post
  commands, and the `genxdev-aprs-ingest` restart. There is no APRS
  `8_Deployment.ps1` hook.
- Added standard Cloudflare cache purge and URL warming after deployment when
  enabled. API token and optional user-agent are DPAPI secrets; warming uses
  the configured agent or a random `GenXDevWarmBot` agent. Cloudflare failures
  and missing zone IDs are warnings and do not fail deployment.
- Build mode is selected from `-Optimized`/`-Unoptimized` or the project
  configuration; an existing profile `Optimized` value is applied when present
  with explicit switches taking precedence. `Optimized` is only asked in the
  `-ChangeDeployProfile` editor.
- Simplified `build.psm1` to prepare working project files and delegate to the
  module `DeploymentPlugin`, including `-KeepProjectsBased`. `build.ps1` and
  `cli.ps1` no longer import the removed deployment module.
- Hardcoded `.private\*` and `*\.private\*` exclusions in `GenXdev.PWA` build
  and `PWAAssetsDeployment` baseline rules, and kept the same wildcards in
  repeaters and APRS configurations so deployment profiles, drafts, and DPAPI
  secret files cannot enter build output or public URL warming lists.
- Updated project and module documentation for the new deployment profiles,
  question tree, Cloudflare handling, secrets, transports, repeaters runtime
  registry, and APRS deployment.
- Added `README-GenXdev.PWA.DeploymentPlugin`-compatible module behavior used
  here: standard deployment questions, Cloudflare handling, progress
  reporting, OpenSSH password askpass, and optional branch-level `Exclude` and
  `Preserve` arrays merged with project post-deploy settings.

### Legacy deployment migration

- Added `buildscripts/migrate-legacy-deployment.ps1`, invoked once by
  `ensuretoolchain.ps1` when solution-root `.private/deployment` state exists.
- Migrates legacy profiles and drafts into both project stores:
  - splits each legacy profile into repeaters and APRS project profiles;
  - includes legacy inline `Profiles` tables;
  - maps `BuildMode` to `Optimized`;
  - converts `Repeaters.Entries` to per-repeater profile entries and preserves
    `Endpoints`, `ExtraRepeaters`, site settings, CSP fields, and advanced
    fields;
  - maps `Repeaters.Deploy` and `AprsServer.Deploy` to standard transport
    branches, including legacy `Exclude`/`Preserve` patterns and repeaters
    default mirror behavior;
  - converts legacy `Sftp` transports to `OpenSsh`, including connection
    fields, mirror behavior, file patterns, and default password secret names.
- Copies DPAPI secret files without decryption or overwriting existing project
  files:
  - `maps-<normalized-profile>.dpapi` → `<profile>-mapsapikey.dpapi`;
  - referenced or Sftp-default password secrets → `<profile>-password.dpapi`
    in the relevant project store;
  - legacy plaintext Maps API keys are encrypted into the new secret file and
    removed from profiles.
- Preserves existing project profiles, drafts, settings, and secrets. Migrates
  the legacy default profile only when the target project has no default.
- Removes `.private/deployment` after a clean migration. Unparseable files,
  unreferenced secrets, and other unmigrated items are archived under
  `.private/deployment.migrated*` with a warning. The solution-root `.private`
  folder itself is never removed.

### Build and toolchain

- Pinned `GenXdev.PWA` to exact version `3.43.0` in `ensuretoolchain.ps1`
  (exact installed-module match, `-RequiredVersion` for install and import).
- The toolchain bootstrap now regenerates `docs/reference-genXdev.cmdlets.json`
  after installing the pinned module.
- Project hooks `7_PreDeployment.ps1` now accept the third `$Deployment`
  parameter.
- Repeaters `PWAMetaPlugin` configuration enables `RobotsTxt` generation,
  adds optimized/unoptimized robots.txt lines and sitemap settings, and uses
  dynamic fixed-filename registration (`FixedFilenames = []`).

### Timeline

- Fixed timeline Stop behavior when playback is already stopped and parrot is
  not active: the cursor moves to the timeline end, or back to the start when
  already at the end, and is centered. Updated the timeline feature guide.

### Documentation and agent guides

- Added new `GenXdev.PWA` reference documents for the build pipeline,
  CustomPowerShellPlugin, TypescriptCompile, PWAStyleBundlerPlugin,
  PWAMetaPlugin, PWAAssetsDeployment, and DeploymentPlugin; removed the
  superseded deployment and build-module feature documents.
- Updated root and documentation indexes, `AGENTS.md`, architecture and
  validation guides, contributor Git guides, APRS documentation, and links
  throughout the documentation set.
- Added `docs/changelog.md` and linked it from the documentation indexes.

</hr>
