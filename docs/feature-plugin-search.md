# Feature — Search plugin

`RepeaterSearchPlugin` provides a search panel for profile locations,
receivers, and transmitters.

## Contents

- [Functionality](#functionality)

## Functionality

- The panel shows a localized title, a search input with localized placeholder,
  Unicode-symbol search (`🔍`) and close (`×`) buttons, and a results list.
  The search button focuses the input and refreshes results; pressing Enter in
  the input also refreshes results. Input keydown events stop propagation so
  typing is not captured by global timeline shortcuts. The close button resets
  the map to its default view, disables the search plugin, and persists the
  disabled state.
- The panel is vertically centered in the map area above the timeline and
  left-aligned with the map status panel, 0.6em right of the site-info sidebar.
  Enabling the search plugin focuses the input field.
- Search entries are built in this order:
  1. Profile locations, labeled as location names.
  2. Receivers with a resolvable location, labeled as receiver names.
  3. Transmitters with a resolvable location, labeled as transmitter names.
  4. APRS tracked stations with a position, labeled as `APRS: CALL` with an
     uppercase callsign. QRV-only stations without a tracked position are not
     listed.
  5. HAMNET point sites and links from the repeater's `hamnet` endpoint, labeled
     as `HAMNET: CALL` or `HAMNET: CALL ↔ CALL`. Point features use their
     coordinate; link features use the middle `LineString` coordinate as their
     pan target. HAMNET search respects the “All HAMNET sites and links”
     (`showAll`) setting: the matched receiver points and shortest-path links
     are searched by default, and all HAMNET features when `showAll` is enabled.
- HAMNET data is fetched once on attach using the configured `hamnet` endpoint;
  invalid or failed responses leave HAMNET entries empty. Changing the `showAll`
  setting rebuilds HAMNET search entries and re-filters the active query.
  Detaching aborts an in-flight HAMNET request.
- APRS positions are translated through configured APRS relocations before
  panning, matching the station map markers. Station-list updates replace the
  stored APRS positions; track updates add or update them; both rebuild entries
  and re-filter the active search query.
- Filtering is a case-insensitive substring match against the full label after
  trimming the query. An empty query returns no results. At most the first 30
  matching entries are shown, in entry order without sorting.
- Each result is clickable and centers the map on the entry’s location, then
  sets zoom level 12. Clicking a result does not close the panel or clear the
  query.
- Language changes update the title and placeholder, rebuild translated labels,
  and re-filter the current query.
- Detaching unsubscribes and clears entries, APRS stations, HAMNET entries,
  context, and result buttons.
