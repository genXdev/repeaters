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

- The plugin fetches the repeater's configured `hamnet` endpoint
  (`metadata/hamnet.json` in the tracked registry), which is exposed through
  the same `metadata/` reverse-proxy path as the other repeater API data in
  Proxy mode.
- A response must be a `FeatureCollection` with a `features` array. Features
  without a callsign or with an invalid geometry are discarded:
  - `Point` needs a valid `[lon, lat]` coordinate within ±180°/±90°.
  - `LineString` needs at least two valid coordinates.
- Invalid or empty data is treated as a failed request.
- Requests start when the plugin attaches, abort after 15 seconds, and repeat
  every 5 minutes. A successful response with a missing, invalid, or older than
  15-minute `generatedAt` timestamp is marked stale; the data panel shows the
  update line derived from `generatedAt`.
- Failed refreshes keep the last successful data and retry after 5 minutes.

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
  successful response is loaded; the map status label handles service health
  instead of duplicating a second status message. With data loaded it shows:
  - The matched/total receiver location statistic and map element count.
  - The update time derived from `generatedAt` when data is stale.
  - An RSSI legend for the ≥ −65, −75…−70, and < −85 dBm color bands.
  - The `HamnetDB` and `CC BY-NC-SA 3.0` attribution.
- Fetch success and failure are reported through
  `setRepeaterClientEndpointOffline` for the `hamnet` endpoint, so repeated
  failures appear as the `hamnet` service in the map status label. Detaching
  clears the plugin's endpoint status.

## Lifecycle and menu

- The plugin is registered as `hamnetLayerProvider`, uses the `hamnet.png`
  menu icon, requires map, profile, and info contexts, and is disabled by
  default.
- The Layers menu contains the plugin item followed by the “All HAMNET sites
  and links” option. That option is stored as the plugin's `showAll` setting
  through `PluginEnablementService` and announces changes with the
  `repeater-plugin-setting-changed` event.
- The overlay redraws when `showAll` changes or data refreshes. Detaching
  aborts requests, clears timers and listeners, removes markers, links,
  tooltips, and popups, and clears the endpoint health status.
