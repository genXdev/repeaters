# Repeaters PWA — Agent Guide

This project is the PI2NOS / PI3UTR repeater status PWA. It is a Web Component
rewrite of the old PC7X AngularJS status map. Visual behavior and UX should
match the old client, except for intentionally removed features: statistics,
fingerprints, accounts/callsign validation, EchoLink OAuth, old repeaters, and
the full EchoLink varified and authenticated client features.

The sibling APRS server lives in `PWA.Projects/projects/aprsserver`.

## Build and deployment

- Do **not** run `Build-PWAProject`, `Build-PWAProjects`, or `dotnet build`.
  The user runs builds and deployments.
- Normal build command used by the user:
  `Build-PWAProjects -UnOptimized repeaters -deploy`
- Build output is under `PWA.Projects/build/projects/repeaters/`.
- For a quick type check without building:
  - `tsc --noEmit -p src/typescript/tsconfig.json`
  - `tsc --noEmit -p src/apiworker/tsconfig.json`
- APRS server deployment uses `PWA.Projects/projects/aprsserver/.powershell/Deploy-AprsServer.ps1`.
  The Pi password comes from `APRS_DEPLOY_PASSWORD` or an interactive prompt.
  Never store the password, API keys, or other secrets in the repository or in
  logs. Do not print values from `repeaters.json` that contain API keys.

## Project layout

- `src/typescript/` — main browser app, `RepeaterMapView`, `RepeaterMenu`,
  `RepeaterStyles.ts`, `RepeaterTheme.ts`, `RepeaterSignalComponentBase.ts`,
  and `plugins/`.
- `src/apiworker/` — SharedWorker (`RepeaterSignalWorker`, sessions, live SSE,
  APRS feed, history service, IndexedDB cache).
- `src/serviceworker/` — service worker. It bypasses non-GET, cross-origin,
  `/api/`, `/history/`, `repeater-info.json`, and `repeaters.json`.
- `assets/images/` — bundled images. `assets/images/image-manifest.json` is
  generated during build; never edit it by hand.
- `assets/data/nederland013.kml` — country highlight data.
- `repeaters.json` — repeater registry, endpoints, Google Maps key, optional
  `profileOverrides`.
- `.PWA-configuration.json` — build plugins, MIME types, reverse proxy rules,
  CSP, and `FixedFilenames`. `AGENTS.md` is excluded from deployment.

Never hand-edit generated files such as `WorkerLocations.ts`,
`ApplicationConfiguration.ts`, `image-manifest.json`, module manifests
(`.psd1`/`.psm1`), or build output.

## Configuration and profile data

- Repeater profile data comes from `repeater-info.json` (live endpoint:
  `/repeater-info.json` or `/pi3utr/repeater-info.json`).
- Do not hardcode profile data, coordinates, overlays, or translations in
  TypeScript. Use `profile.raw` fields and resolved profile helpers.
- `profileOverrides` in `repeaters.json` is only for data that the upstream
  profile no longer carries. Example: `map.aprs.relocations` for the Curacao /
  Aruba / Bonaire overlay relocation.
- `RepeaterProfileService.resolve` merges `profileOverrides` with
  `deepMergeProfile` and resolves image URLs through `RepeaterImageResolver`.
  Coverage maps absent from the manifest are omitted; do not fabricate missing
  asset URLs.
- The country KML is a normal cache-busted asset. The double-quoted path
  constant `assets/data/nederland013.kml` is rewritten to the hashed filename at
  build time. The web server configuration must keep `.kml` in the MIME type
  list.
- Reverse proxy rules in `.PWA-configuration.json` forward `api/`, `history/`,
  `repeater-info.json`, and their `pi3utr/` variants. APRS endpoints proxy to
  `http://192.168.1.14:8099/api/aprs/{R:1}`.

## Architecture rules

### Components and worker events

- Components extend `RepeaterSignalComponentBase` or
  `RepeaterMapPluginComponentBase`.
- `RepeaterSignalClient` is a singleton client for the SharedWorker. Components
  subscribe to worker topics and request APIs through it.
- Map plugins attach/detach through `attachPlugin` / `detachPlugin`. Worker
  snapshots and events can arrive **before** the plugin is attached. Always
  guard context access with `isPluginAttached` and buffer state/events until
  attach when necessary. Do not access `pluginContext`, `mapContext`,
  `resolvedProfile`, or `repeaterInfo` while unattached.
- `RepeaterSignalWorker` keeps cached live/APRS state and broadcasts events.
  `applyAprsEventToState` keeps APRS snapshot state current for QRV/QRT/track
  updates.
- Current live event topics include `Voter:sql_state`, `Logic:transmit`,
  `EchoLink:is_receiving`, `Audio:level`, and `digital:session`. APRS topics are
  `Proxy:stationList`, `Proxy:qrvStation`, `Proxy:qrtStation`, and
  `Proxy:trackUpdate`. `EchoLink:clients` is handled if a backend emits it.

### Map context and Google Maps

- Keep Google Maps details behind `IMapContext` (`shared/RepeaterMapContext.ts`
  and `GoogleMapContext.ts`). Plugins use context methods for markers, shapes,
  polylines, image overlays, DOM overlays, and bounds DOM overlays.
- Do not use deprecated `google.maps.Marker`; markers are DOM overlays.
- Android and iOS detection lives in `RepeaterPlatform.ts`. Site info is
  disabled by default on those platforms. The timeline uses native horizontal
  scrolling there instead of iScroll.
- Google Maps is loaded with `&loading=async`. Do not remove it.
- Map style, country highlight, map type, and theme changes must refresh map
  options without tearing down the map unless the repeater changes.
- When adding shape behavior, reuse existing shapes with `setOptions` instead of
  removing and recreating them. Removing/recreating on every status update
  causes visible flicker.

### Repeater data and timeline

- Static history buckets are the primary history source because `/api/history`
  can be very slow. `RepeaterHistoryService` combines static buckets with an
  IndexedDB cache; telemetry history is requested in 5-minute buckets.
- `reconstructTelemetryState` builds the state at a timeline cursor and expires
  stale state after 65 seconds.
- Timeline playback dispatches `RepeaterHistoryStateEventName`
  (`repeater-history-state`) with `{ repeaterId, active, state, at }`. Plugins
  that show live state (signal presenters, TX circles, site info, audio levels)
  must listen for this event, apply historical state while active, and restore
  live state when playback stops.
- Timeline audio and live audio share `RepeaterAudioService` patterns. Map
  segments between wall time and audio offsets so seeking starts close to the
  clicked moment.
- Parrot mode waits for live activity to end, polls recent static history
  buckets, and replays recordings created since parrot was enabled.

### Signal presenters (bars and circles)

- These must match the old PC7X plugins visually and behaviorally:
  - Bars: inner base rectangle plus north-extending rectangle proportional to
    level, status colors, label overlay, offset circle/line for non-`moveIt`
    `barOffset`, active receivers drawn last, zoom >= 12 hidden, idle collapse
    after 2 seconds.
  - Circles: inner and outer circles with old radius formulas, old status
    colors, labels, and active-last ordering.
- Both presenters throttle redraws to one draw per 500 ms (leading and trailing)
  and reuse map shapes and label overlays. Keep the throttle when changing
  drawing logic.
- The live profile has multiple receivers at the same site (for example
  C4FM/DMR/FM). Presenters draw one representative per location: active beats
  open, then highest level. Duplicate labels at one site must not be drawn.
- Hovering or clicking a bar/circle/label dispatches `repeater-receiver-hover`
  or `repeater-receiver-click`; the site-info sidebar shows that receiver's
  location image while hovered or pinned.
- Circle/bar `barOffset.moveIt` moves the receiver location; non-`moveIt` offsets
  shift the drawn shape and draw an offset circle and connector.
- Signal presenter colors are intentionally the old presenter palettes; do not
  replace them with generic theme colors unless asked.

### Site info and audio levels

- The site-info sidebar background shows the strongest active/open receiver for
  live audio, and the strongest receiver from reconstructed historical telemetry
  while replaying a recording. Manual transmitter selection overrides the
  automatic image; deselecting returns to the current auto image.
- Coverage images are shown only when present in the generated image manifest.
- Audio levels use `RepeaterAudioLevelMeter` (WebAudio `AnalyserNode`) for both
  live streams and timeline recordings. It supports WebRTC/MediaStream
  `srcObject`, HTTP-FLV/media elements, and recording elements. `AudioContext`
  is prepared during the user click because suspended contexts do not meter
  live streams. Levels are RMS/peak in 16-bit scale mapped to −60..0 dBFS.
- Do not assume live audio is a plain URL element; WHEP uses `srcObject` with a
  `MediaStream`, and FLV is a fallback.

### Theming and styles

- All UI colors live in CSS custom properties in `RepeaterStyles.ts`.
  Default theme is `dark` (dark grey palette matching the current site).
  The opt-in `pc7x-blue` theme restores the old PC7X blue/light palette and
  old Google Map styles. The theme switch is a menu item in the layers/plugins
  menu, persisted in `localStorage` under `repeaters.theme`.
- Use `RepeaterTheme.ts`: `getRepeaterTheme`, `setRepeaterTheme`,
  `applyRepeaterTheme`, `getRepeaterThemeColor`, and `RepeaterThemeEventName`.
  Components that draw to canvas or pass colors to Google Maps must listen for
  `repeater-theme-changed` and redraw/restyle.
- Do not add hardcoded colors to component CSS; add or use a token instead.
- Keep old component styles in line with the old PC7X look where required.

### Images and assets

- Resolve images through `RepeaterImageResolver` / the image manifest. Do not
  hand-build asset URLs except for fixed filenames such as the KML.
- Missing coverage map images should simply not be requested.
- SVG-map icons must use a `data:` URI, not a raw `<svg>` string.

### APRS server (`../aprsserver`)

- `public/index.php` serves `GET /api/aprs/events` (SSE), `/stations`
  (snapshot), and `/health`.
- `config/config.sample.php` has APRS-IS source filters and per-repeater QRV
  rules. QRV/QRT messages are APRS message packets, so message packet filtering
  must not exclude them. The sample filters intentionally include messages.
- `AprsStationTracker.php` normalizes QRV callsigns, matches case-insensitively,
  and keeps tracked station state. Ingest keeps state in memory and writes the
  state file at most every 200 ms when dirty; reads use `LOCK_SH`; writes use
  `LOCK_EX` with a timeout. Keep the ring buffer small (500 events). The client
  shows tracked APRS stations with at least one position.
- SSE connections are capped by `sseMaxDurationSeconds` and clients reconnect
  with `Last-Event-ID` (`SseStream.ts`). Do not remove event ID tracking.
- Deploying the APRS server requires deploying both PHP source and updating the
  remote config; restart Apache and the ingest service after deployment.

## Coding rules

- Make minimal changes. Do not take unasked initiatives.
- Finish a move/rename/replacement in one pass: update all consumers and remove
  the old implementation. No dead helpers or disabled originals.
- Ask/report before working around a real bug; do not hide failures or add
  speculative fallbacks.
- Do not write bug-fix explanation comments in source. Describe fixes in the
  response/commit/changelog instead.
- Use simplified technical English in comments and docs. Comments should be
  short what-comments, not historical explanations.
- One rule, one place. Look facts up from metadata/config rather than
  reconstructing them with string surgery.
- Do not edit generated files or module manifests.
- Never call `EnsureGenXdev` (it installs software/elevates).
- Use editor file/search tools rather than terminal commands for reading files,
  listings, or searches. Use the terminal for commands that do something
  (type checks, git, etc.) and follow the workspace terminal command template.
- Never post on the user's behalf (no PR comments, reviews, issues, or API
  writes).
- Respect existing workspace rules from the root `AGENTS.md` when working in
  the GenXdev workspace.
