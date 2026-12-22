# Feature — Map status label

`RepeaterMapView` shows a small status label in the top-left corner of the map
area, offset past the site-info sidebar. The label stays hidden while no status
applies and remains hidden until the map finishes its initial setup.

- While the service worker is updating (`installing`, `installed`, or
  `activating`) for an existing controller, the label shows the localized
  `status.updatingApplication` message: `Updating application..`. First-time
  service worker installation is treated as application initialization and
  does not show the label.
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
  `[aprs, signal]`. Endpoint groups are `aprs` (`aprsEvents`, `aprsStations`),
  `signal` (`events`), `timeline` (`history`, `telemetryHistory`,
  `historyIndex`, `historyRoot`, `recordings`), `audio` (`whep`, `flv`),
  `profile`, `info`, and `config`.
- When both conditions apply, the updating message takes precedence.

Endpoint health is tracked per repeater:

- The SharedWorker tracks worker-observed endpoints (`config`, `info`,
  `profile`, `events`, `history`, `telemetryHistory`, `historyIndex`,
  `historyRoot`, and optional `aprsEvents`/`aprsStations`) with
  `RepeaterEndpointStatusTracker`. Changes are sent to clients as
  `endpoint-status` worker messages and included in subscribe snapshots as
  `offlineEndpoints`.
- Renderer-observed media endpoints (`whep`, `flv`, `recordings`) report through
  `RepeaterEndpointStatus`. `RepeaterSignalClient` merges the worker statuses
  into the same per-repeater notification event.
- Successful responses or reconnects clear the corresponding offline endpoint.

The label uses the `--repeater-color-status-*` tokens in `RepeaterStyles.ts`
for both the default dark theme and the `pc7x-blue` theme. The `pc7x-blue`
label uses a blue background with light text.
