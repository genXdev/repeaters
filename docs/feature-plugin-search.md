# Feature — Search plugin

`RepeaterSearchPlugin` provides a search panel for profile locations,
receivers, and transmitters.

## Contents

- [Functionality](#functionality)

## Functionality

- The Settings menu contains the “Show search” menu item without a checkbox,
  next to “Measure distances”.
- The panel shows a localized title, a search input with localized placeholder,
  the same magnify menu icon (`magnify.png`) as the search menu item, masked
  in the same panel text color as the close (`×`) button, and a results list.
  Both square buttons use the same inner padding and matching symbol sizes.
  The search button focuses the input and refreshes results. Input keydown
  events stop propagation so typing is not captured by global timeline
  shortcuts. ArrowDown/ArrowUp move the active result through the list with
  wrapping and scroll it into view; Enter applies the active result and closes
  the search plugin. Clicking a result makes it the active result and returns
  focus to the search input, so ArrowDown/ArrowUp continue from the clicked
  result instead of scrolling the list; ArrowDown/ArrowUp pressed while a
  result button has focus also move the active result and return focus to the
  input. The close button disables the search plugin, persists the
  disabled state for the current orientation, and does not move the map.
- The panel starts one quarter of the map area down from the map top, clamped
  below the map status label when that label is active, and is left-aligned
  with the map status panel, 0.6em right of the site-info sidebar. The results
  list extends downward and ends half the timeline height plus 1em above the
  map bottom, or above the visible HAMNET status panel plus a 0.5em gap when
  that panel is shown, scrolling when it has more results than fit. On mobile platforms with
  the site-info sidebar active, the search input is 5em narrower so the close
  button stays on screen. Enabling the search plugin focuses the input field.
- Search entries are built in this order:
  1. Profile locations, labeled as location names.
  2. Receivers with a resolvable location, labeled as receiver names.
  3. Transmitters with a resolvable location, labeled as transmitter names.
  4. APRS tracked stations that are visible on the map, labeled as
     `APRS: CALL` with an uppercase callsign, only while the stations plugin is
     enabled for the current orientation. When the Stations “Tracks and QRV
     only” setting is enabled for the current orientation, stations with one or
     fewer waypoints are omitted unless they are reported QRV on the repeater.
     QRV-only stations without a tracked position are not listed. Toggling the
     stations plugin, the “Tracks and QRV only” setting, or QRV state rebuilds
     entries and re-filters the active query.
  5. HAMNET point sites and links from the SharedWorker HAMNET service,
     labeled as `HAMNET: CALL` or `HAMNET: CALL ↔ CALL`, only while the HAMNET
     plugin is enabled for the current orientation. Point features use their
     coordinate; link features use the middle `LineString` coordinate as their
     pan target. HAMNET search respects the “All HAMNET sites and links”
     (`showAll`) setting: the matched receiver points and shortest-path links
     are searched by default, and all HAMNET features when `showAll` is enabled.
- Search demands the worker `aprs` feed only while the stations plugin is
  enabled for the current orientation, and the `hamnet` feed only while the
  HAMNET plugin is enabled. Toggling either plugin refreshes the subscription,
  clears data when disabled, rebuilds entries, and re-filters the active query.
  HAMNET data comes from the shared worker service; failed or missing data
  leaves HAMNET entries empty. Changing the `showAll` setting rebuilds HAMNET
  search entries and re-filters the active query. Detaching releases the feed
  demands.
- Profile location and APRS positions are translated through configured APRS
  relocations before panning, matching the relocated map positions. Station-list
  updates replace the stored APRS positions; track updates add or update them;
  QRV station events update QRV state; all rebuild entries and re-filter the
  active search query.
- Entries are sorted by result group: APRS stations whose callsign starts with
  `P` or that are reported QRV for the active repeater (matched by full
  callsign including SSID) come first, followed by transmitters, receivers,
  profile locations, HAMNET entries, and the remaining APRS stations. Order
  within a group follows entry build order.
- Filtering is a case-insensitive substring match against the full label after
  trimming the query. An empty query shows all entries in sorted order. A
  non-empty query shows at most the first 30 matching entries in sorted order.
- Each result is clickable, highlights the clicked result immediately while
  clearing the previous highlight, cancels any pending debounced selection,
  and centers the map on the entry’s location, then sets zoom level 12.
  ArrowDown/ArrowUp walk through the result list and, after a 500 ms debounce,
  center and zoom the map to the selected result. Pressing
  Enter applies and centers the active result immediately if one is selected
  (even while the debounce is still pending), then closes the search plugin.
  Selecting a result pauses map position/zoom persistence, flashes the center
  button icon while paused, and marks the next Center Map click to restore the
  persisted view from before the search selection instead of resetting to the
  default view. Closing or disabling the search plugin keeps that paused state
  and one-time Center Map restore behavior. The pause state, restore snapshot,
  and paused view are stored in `sessionStorage` per repeater so they survive
  an application reload or service-worker update reload; Center Map, manually
  moving the map (drag/pan or pan keys), or map teardown clears them. Zooming
  while paused keeps the restore snapshot so the previous position and zoom can
  still be restored with Center Map.
- Language changes update the title and placeholder, rebuild translated labels,
  and re-filter the current query.
- Search is orientation-keyed: disabled by default in portrait and landscape,
  with enabled state stored separately for each orientation.
- Detaching unsubscribes and clears entries, APRS stations, HAMNET entries,
  context, and result buttons.
