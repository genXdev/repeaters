# Feature — Site info plugin

`RepeaterSiteInfoPlugin` renders the left side-info sidebar. It shows
callsign/name/homepage, frequency, CTCSS, EchoLink node, radio transmitters,
coverage map selection, smart receiver values, and timeline shortcut rows.
The sidebar is 22em wide on desktop and is scaled down by 0.6 (to 13.2em) on
mobile platforms, including landscape mode; its content scales with the
sidebar width.

## Contents

- [Functionality](#functionality)

## Functionality

- The header always shows the uppercase callsign, translated name, and a
  homepage link when configured. Links open in a new tab with `noopener`.
- Frequency rows appear only when positive, formatted in MHz with three
  decimals. CTCSS input/output rows appear when positive; otherwise a localized
  “CTCSS disabled” row appears. The EchoLink node row appears when configured.
- Radio transmitters with a name other than `?` and an existing antenna are
  listed with their name, ASL altitude, description title, and selected state.
- Active receiver selection considers declared receiver order first, then
  profile receiver keys, info receiver keys, and live state keys. Active ranks
  above open, then higher level; closed, off, and unknown receivers are ignored,
  and the first receiver wins ties. Live receiver state updates from voter
  updates and snapshots.
- Background image selection:
  - If a transmitter is manually selected, automatic, hover, and pinned
    background changes are ignored while that transmitter owns the background.
  - Otherwise the background uses the hovered receiver, then pinned receiver,
    then historical active receiver during history, then live active receiver.
  - A receiver’s image comes from its location image; missing images fall back
    to the profile default location image.
  - The selected image is drawn over the theme site-info background color with
    the theme site-info tint overlay. The `pc7x-blue` theme uses the legacy
    `rgba(220, 220, 223, 0.23)` tint from the old web client.
- Hovering a receiver updates the hovered receiver (including clearing hover)
  and refreshes the background.
- Clicking a receiver toggles its pin. Pinning persists across hover. Hover and
  pin clicks while a transmitter is selected are stored but do not change the
  background until the transmitter is deselected.
- During historical playback with available state, the historical active
  receiver comes from historical voter state and is used for the automatic
  background when no hover, pin, or manual transmitter overrides it. Live
  receiver updates continue during history.
- Selecting a transmitter applies its background and coverage overlay, keeps
  the previously selected coverage set when it belongs to the new transmitter
  or selects the first set, pans the map to the transmitter location (including
  APRS relocation), and rerenders.
- Clicking the selected transmitter again deselects it, clears coverage,
  restores the automatic background, and rerenders.
- A coverage-set dropdown appears when the selected transmitter has multiple
  coverage sets. Changing it reapplies the selected coverage overlay. Missing
  coverage images create no overlay.
- Smart values are toggled by a clickable row. While active, it lists receivers
  with live voter state, showing names, levels, and status styling. Smart values
  update on live voter events/snapshots and continue showing live values during
  historical playback.
- Timeline shortcut rows are hidden unless the timeline is visible. Rows provide
  advance (spacebar), pause (`P`), stop (`Q`), center (`C`), next (`Z`), prior
  (`X`), next block (`A`), and prior block (`S`) controls.
- Language changes rerender the sidebar content and smart values; background
  selection is preserved.
- Site info is orientation-keyed: enabled by default only in landscape, with
  enabled state stored separately for each orientation.
- Detaching removes listeners, clears hover/pinned state, and removes the
  coverage overlay.
