# Feature — Map status label

`RepeaterMapView` shows a small status label in the top-left corner of the map
area, offset past the site-info sidebar. The offset and maximum width follow
the reserved site-info width, including the mobile 0.6 sidebar scale, so the
label stays clear of the sidebar and map buttons. On mobile devices in portrait
orientation with the site-info sidebar active, the label starts 0.5em below the
bottom of the center and fullscreen buttons instead of at the top map inset. The label stays
hidden while no status applies and remains hidden until the map finishes its
initial setup.

On mobile platforms, the status label uses a slightly larger font (`0.9em`).
When the label is below the center and fullscreen buttons, its maximum width
extends to stay 1em left of the OpenFreeMap zoom buttons or 4em left of the
larger Google Maps zoom buttons.

## Contents

- [Status label and service worker updates](#status-label-and-service-worker-updates)
- [Endpoint health](#endpoint-health)
- [Styling](#styling)

## Status label and service worker updates

- While the service worker is updating (`installing`, `installed`, or
  `activating`) for an existing controller, the label shows the localized
  `status.updatingApplication` message: `Updating application..`. First-time
  service worker installation is treated as application initialization and
  does not show the label. Auto-reload on service worker update is likewise
  limited to updates of an already-controlled page; the initial installation
  does not reload the page. From the moment the 5-second auto-reload timer
  starts, the label switches to the localized `status.reloadingApplication`
  message (`Application will now reload`), which takes precedence over the
  updating and offline messages.
- Endpoint failures must be confirmed before they appear: stream endpoints
  (`events`, `aprsEvents`) must stay disconnected for 8 seconds without a
  successful connection, request endpoints report offline after two consecutive
  failures confirmed for 2 seconds, and request/media endpoints report offline
  only after two consecutive failures. Success clears the failure state
  immediately.
- Client-observed endpoint states are cleared when the map tears down or the
  repeater changes, so stale statuses are not reused.
- When one or more endpoints are failing for the current repeater, the label
  shows the localized `status.servicesOffline` message:
  `Some services are currently offline`. Below the message, the affected
  service groups appear in brackets, for example `[aprs]` or
  `[aprs, signal]`. Service groups are `aprs` (`aprsEvents`, `aprsStations`),
  `signal` (`events`), `timeline` (`history`, `telemetryHistory`,
  `historyIndex`, `historyRoot`, `recordings`), `audio` (`whep`, `flv`),
  `audiolevel` (synthetic client-observed status), `hamnet`, `profile`, `info`,
  and `config`.
- Each bracketed service is a translated `<span>` with a translated `title`
  tooltip:
  - The tooltip describes its technical endpoint keys and default paths
    relative to the repeater `apiBase`.
  - For example `signal` shows `Signal endpoint: api/events (SSE)` and
    `audiolevel` shows
    `Audio-level telemetry: Audio:level event on api/events (SSE)`.
  - Service spans override the label's `pointer-events: none` so the browser
    tooltip appears on mouseover, and use a help cursor.
- When both conditions apply, the updating message takes precedence.

## Endpoint health

Endpoint health is tracked per repeater:

- The SharedWorker tracks worker-observed endpoints (`config`, `info`,
  `profile`, `events`, `history`, `telemetryHistory`, `historyIndex`,
  `historyRoot`, the optional `hamnet` endpoint, and optional
  `aprsEvents`/`aprsStations`) with `RepeaterEndpointStatusTracker`. Changes
  are sent to clients as `endpoint-status` worker messages and included in
  subscribe snapshots as `offlineEndpoints`. Endpoint status for a stopped
  service is cleared when its last consumer releases demand.
- Renderer-observed media endpoints (`whep`, `flv`, `recordings`) report
  through `RepeaterEndpointStatus` as documented UI-thread media exceptions.
  A successful live-audio transport clears failure state for both `whep` and
  `flv`, so one working transport keeps the `audio` group online.
  `RepeaterAPIClient` merges the worker statuses into the same per-repeater
  notification event.
- `audiolevel` is a client-observed synthetic group, not an endpoint. The
  audio-levels plugin reports it through `setRepeaterAudioLevelOffline` when:
  - The plugin is attached to the active repeater.
  - The effective live audiostream is disabled.
  - No measured audio is active.
  - Historical playback is not active.
  - No live `Audio:level` event has been received for 8 seconds (including
    never receiving one).
  A zero level is valid data and does not trigger this status. Receiving an
  `Audio:level`, enabling the stream, measured audio becoming active, entering
  historical playback, detaching the plugin, or tearing down/changing the
  repeater clears it. The status is always enabled; it has no `repeaters.json`
  switch.
- Successful responses or reconnects clear the corresponding offline endpoint.
  Resetting client endpoint statuses on map teardown/repeater change also
  clears the synthetic `audiolevel` status.

## Styling

The label uses the `--repeater-color-status-*` tokens in
[`RepeaterStyles.ts`](../projects/repeaters/src/typescript/theming/RepeaterStyles.ts)
for every configured theme: `dark`, `positron`, `bright`, `liberty`,
`openfreemap-dark`, `fiord`, and `pc7x-blue`. The `pc7x-blue` label uses a blue
background with light text.
