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
  corners, a soft panel shadow, and compact row padding.
- Live EchoLink clients come from EchoLink client lists. The most recent client
  is remembered and appended to the list when not already present
  (case-insensitive comparison).
- EchoLink reception marks the active client while receiving; any other receive
  state clears the active client. Active matching trims and compares uppercase
  callsigns. Replacing the client list does not change the active client.
- APRS QRV calls come from the APRS station list and live QRV/QRT updates.
  Display uses the base call without SSID; duplicate base calls are skipped.
  Rows without a resolvable icon are omitted.
- QRV row icons come from tracked stations matching the base call: first
  preference is a tracked station with a mobile symbol; otherwise any tracked
  station with a position is accepted. QRV rows have no active state.
- Row order is EchoLink clients first (including the recent client), then QRV
  stations in insertion order. Both use QRZ links.
- During historical playback outside parrot mode, the sidebar shows only the
  historical active EchoLink client when the historical audio source is
  EchoLink; otherwise the sidebar is empty/hidden. Parrot playback keeps the
  live stations sidebar. APRS markers and tracks continue using live state.
- Live EchoLink and APRS state continues updating while historical; ending
  history restores the live sidebar.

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
  link. Callsign labels are uppercase; aircraft-like symbols also show altitude
  and speed.
- Track lines use a distinct QRV color when the station’s base call is in the
  QRV list, otherwise the normal track color. Theme changes refresh track colors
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
