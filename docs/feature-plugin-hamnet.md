# Feature — HAMNET plugin

`RepeaterHamnetPlugin` shows the HAMNET receiver network overlay from the
repeater's HAMNET GeoJSON feed, with site markers, link lines, RSSI legend,
tooltips, popups, and a data panel.

## Contents

- [Data source and refresh](#data-source-and-refresh)
- [Filtering](#filtering)
- [Rendering and interaction](#rendering-and-interaction)
- [Status panel and health](#status-panel-and-health)
- [Lifecycle and menu](#lifecycle-and-menu)

## Data source and refresh

- The SharedWorker `hamnet` service fetches the repeater's configured `hamnet`
  endpoint (`metadata/hamnet.json` in the tracked registry), which is exposed
  through the same `metadata/` reverse-proxy path as the other repeater API
  data in Proxy mode. The HAMNET plugin and Search consume the same worker
  service and cached data through their `hamnet` feed demand.
- A response must be a `FeatureCollection` with a `features` array. Features
  without a callsign or with an invalid geometry are discarded:
  - `Point` needs a valid `[lon, lat]` coordinate within ±180°/±90°.
  - `LineString` needs at least two valid coordinates.
- Invalid or empty data is treated as a failed request.
- Requests start when the service has at least one consumer, abort after
  15 seconds, and repeat every 5 minutes while demanded. A successful response
  with a missing, invalid, or older than 15-minute `generatedAt` timestamp is
  marked stale; the data panel shows the update line derived from
  `generatedAt`.
- Failed refreshes keep the last successful data and retry after 5 minutes.
  Successful collections are persisted in IndexedDB (7-day retention); when
  demand starts, the last known-good collection is sent immediately while the
  refresh runs, so the overlay appears quickly and remains available while
  offline. When the last consumer releases demand, the worker stops refreshing
  and clears in-memory data; the persistent last-known copy remains for the
  next start.

## Filtering

- Receiver locations come from the repeater profile `rxlist`, resolving each
  receiver's `location` name through the profile `location` table. Duplicate
  location names count once.
- Each receiver location is matched to the nearest HAMNET point feature within
  1000 m. The matched count and total unique receiver location count drive the
  data panel statistics.
- In the default filtered mode, the overlay keeps:
  - Every matched point.
  - The points and links on the shortest paths between matched points, using a
    graph whose edges are `LineString` features with an `a:b` callsign pair
    where both `a` and `b` are point features.
- The “All HAMNET sites and links” option bypasses the route filter and shows
  every valid feature while keeping the matched/total statistics.

## Rendering and interaction

- Point features are drawn as 10 px circles above links and below receiver
  presenters. Point colors use the style suffix: `-green` (`#48bd42`), `-blue`
  (`#368ce9`), `-red` (`#e74242`), otherwise grey (`#aeafb4`), with a
  `#334155` outline.
- Line features use the HAMNET RSSI palette: `hf1`–`hf7` use their RSSI colors
  with 3 px strokes and 0.8 opacity. Other styles are purple for ISM, blue for
  radio, or grey otherwise, with 2 px strokes. Tunnel styles are not dashed.
- Hovering a point or link shows a tooltip with the uppercase callsign
  (`:` becomes ` ↔ `) and, for links, the RSSI label or
  `No RSSI measurement`. Tooltips and popups render in the top map overlay
  layer above other plugin panels.
- Clicking a point or link opens a popup with the same label and a
  `HamnetDB details / RSSI` link to
  `https://www.hamnetdb.net/?q=<callsign>`. The popup closes from its close
  button or a map click.

## Status panel and health

- The data panel sits at the bottom-left of the visible map, offset past the
  site-info sidebar, timeline, and map attribution area. It is hidden until a
  successful response is loaded and while the `showInfoPanel` setting is
  disabled; the map status label handles service health instead of duplicating
  a second status message. Its measured height is reported to the map view so
  the search results list stops above the panel (with a 0.5em gap) when both
  plugins are enabled; hiding the panel reports zero height. With data loaded
  it shows:
  - The matched/total receiver location statistic and map element count.
  - The update time derived from `generatedAt` when data is stale.
  - An RSSI legend for the ≥ −65, −75…−70, and < −85 dBm color bands.
  - The `HamnetDB` and `CC BY-NC-SA 3.0` attribution.
- The SharedWorker `hamnet` service reports fetch success and failure through
  the worker endpoint status tracker, so repeated failures appear as the
  `hamnet` service in the map status label. Stopping the service clears its
  endpoint status.

## Lifecycle and menu

- The plugin is registered as `hamnetLayerProvider`, uses the `hamnet.png`
  menu icon, requires map, profile, and info contexts, and is disabled by
  default in portrait and landscape. It is orientation-keyed, with enabled
  state stored separately for each orientation.
- The Layers menu contains the plugin item followed by the “All HAMNET sites
  and links” option and then the “Show info panel” option, both using the same
  HAMNET menu icon. They are stored as the plugin's `showAll` and
  `showInfoPanel` settings through `PluginEnablementService` and announce
  changes with the `repeater-plugin-setting-changed` event. `showInfoPanel`
  defaults to enabled and shows or hides the data panel.
- The overlay redraws when `showAll` changes or worker data arrives. Detaching
  releases the plugin's `hamnet` feed demand, removes listeners, markers,
  links, tooltips, and popups; the worker stops the service when no consumer
  remains.
