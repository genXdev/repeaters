# Feature — Stations plugin

`RepeaterStationsPlugin` shows APRS and EchoLink stations in a right-hand
sidebar and shows tracked APRS stations and their tracks on the map.

## Contents

- [Sidebar functionality](#sidebar-functionality)
- [APRS tracked stations and tracks functionality](#aprs-tracked-stations-and-tracks-functionality)

## Sidebar functionality

- The sidebar is hidden when it has no rows. Each row shows an icon and a QRZ
  link; active EchoLink rows use active styling. Rows have hover highlighting
  and keyboard focus outlines.
- The sidebar is an inset floating card with a 1 px theme border, rounded
  corners, a soft panel shadow, compact row padding, and the same
  semi-transparent per-theme background as the map center and fullscreen
  buttons. It starts at the
  Google Maps large zoom-control offset (`8.5em` from the top) or, with
  OpenFreeMap, 0.5em below the zoom buttons.
- Live EchoLink clients come from EchoLink client lists. The most recent client
  is remembered and appended to the list when not already present
  (case-insensitive comparison).
- EchoLink reception marks the active client while receiving; any other receive
  state clears the active client. Active matching trims and compares uppercase
  callsigns. Replacing the client list does not change the active client.
- APRS QRV calls come from the APRS station list and live QRV/QRT updates for
  the active repeater (filtered in the SharedWorker using the repeater tag from
  the APRS server). Callsign matching always includes the SSID; duplicate
  callsigns are skipped. Rows without a resolvable icon are omitted.
- QRV row icons come from tracked stations matching the full callsign
  including SSID: first preference is a tracked station with a mobile symbol;
  otherwise any tracked station with a position is accepted. QRV rows show the
  full callsign and have no active state.
- Row order is EchoLink clients first (including the recent client), then QRV
  stations in insertion order. Both use QRZ links.
- During historical playback outside parrot mode, the sidebar shows only the
  historical active EchoLink client when the historical audio source is
  EchoLink; otherwise the sidebar is empty/hidden. Parrot playback keeps the
  live stations sidebar. APRS markers and tracks continue using live state.
- Live EchoLink and APRS state continues updating while historical; ending
  history restores the live sidebar.
- Stations is orientation-keyed: enabled by default in portrait and landscape,
  with enabled state stored separately for each orientation. While disabled for
  the current orientation, search omits APRS tracked-station results.
- Stations declares `live` and `aprs` worker feed demand. The SharedWorker APRS
  SSE connection and `aprsStations` snapshot run only while at least one
  consumer (Stations or an enabled Search with Stations enabled) demands the
  APRS feed.

## APRS tracked stations and tracks functionality

- APRS station updates replace EchoLink clients and QRV calls, add or update
  tracked stations with positions, and remove entries no longer present in the
  station list.
- Track identity includes callsign and APRS symbol information, so the same
  callsign with a different symbol type is a separate tracked entry.
- Positions are translated through configured APRS relocations. Track updates
  can reset the path, replace the last point, or append a new point. A jump of
  15 km or more from the last point starts a fresh path.
- Each tracked station shows a map marker with an APRS symbol icon and a QRZ
  link. Map marker labels are uppercase base calls without SSID (the APRS
  symbol distinguishes multiple stations with the same base call); aircraft-like
  symbols also show altitude and speed.
- The Layers menu has a “Tracks and QRV only” option immediately after the
  Stations item, using the same menu icon. It defaults to disabled and is
  stored separately per orientation. When enabled, map markers and tracks are
  shown only for stations with more than one position waypoint or stations
  reported QRV on the repeater (matched by full callsign including SSID
  through `aprsQrvList`, `Proxy:qrvStation`, and `Proxy:qrtStation`), and
  search shows the same stations. The callsign sidebar is unchanged.
- Track lines use a distinct QRV color when the station’s full callsign
  including SSID is in the QRV list, otherwise the normal track color. Theme changes refresh track colors
  and icons.
- APRS/EchoLink icon artwork is white-on-transparent; it is rendered as a CSS
  alpha mask so the icon color comes from the theme.
  `--repeater-color-stations-icon-color` is dark blue (`#0d47a1`) on the light
  themes (`positron`, `bright`, `liberty`) and white on dark and PC7X blue
  themes for map markers. Sidebar icons use `--repeater-color-stations-text`
  to stay legible on the dark sidebar card. Light themes draw no grey map icon
  backdrop.
- APRS symbol codes map to the configured `aprs*` image set, with a fallback to
  `aprsUnknown` and then an empty image when unresolved.
- Events arriving before attach are buffered or queued and applied in order
  once the plugin attaches.
- Detaching clears tracked stations, QRV calls, EchoLink lists, historical
  state, pending updates, overlays, tracks, and hides the sidebar.
