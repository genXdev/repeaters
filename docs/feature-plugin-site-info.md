# Feature — Site info plugin

`RepeaterSiteInfoPlugin` renders the left side-info sidebar. It shows
callsign/name/homepage, frequency, CTCSS, EchoLink node, radio transmitters,
coverage map selection, smart receiver values, and timeline shortcut rows.
The sidebar is 22em wide on desktop in landscape orientation and is scaled down
by 0.6 (to 13.2em) on mobile platforms (including landscape) and in portrait
orientation on all platforms; its content scales and resizes with the sidebar
width when the orientation changes.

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
  - The selected image is drawn over a per-theme top-to-bottom gradient from
    `--repeater-color-site-info-bg-top` to
    `--repeater-color-site-info-bg-bottom` with the theme site-info tint
    overlay. The `pc7x-blue` theme uses a `#055eb8` to `#4288ce` gradient and
    legacy `rgba(220, 220, 223, 0.23)` tint from the old web client.
  - Theme sidebar gradients: `dark` `#3c4045`→`#191b1e`, `positron`
    `#5f6f7b`→`#3a4650`, `bright` `#995c22`→`#5d3110`, `liberty`
    `#3a73a5`→`#1b3f66`, `fiord` `#3d5670`→`#1e2c3a`, `openfreemap-dark`
    `#3a3f47`→`#121417`.
- Hovering a receiver signal or smart receiver-list row updates the hovered
  receiver (including clearing hover) and refreshes the background.
- Clicking a receiver signal or smart receiver-list row toggles its pin.
  Pinning persists across hover. Hover and pin clicks while a transmitter is
  selected are stored but do not change the background until the transmitter is
  deselected. Closing the smart receiver list clears the pinned receiver and
  restores the automatic background.
- During historical playback with available state, the historical active
  receiver comes from historical voter state and is used for the automatic
  background when no hover, pin, or manual transmitter overrides it. Live
  receiver updates continue during history.
- Selecting a transmitter applies its background and coverage overlay, keeps
  the previously selected coverage set when it belongs to the new transmitter
  or selects the first set, pans the map to the transmitter location (including
  APRS relocation), and rerenders. Coverage overlay bounds are translated
  through configured APRS relocations like the other map drawing plugins.
  Selecting a transmitter pauses map position/zoom persistence while it is
  selected, flashes the center button icon while paused, and marks the next
  Center Map click to restore the persisted view from before the selection;
  deselecting or detaching the plugin resumes persistence while keeping that
  one-time Center Map restore behavior until Center Map is clicked or the user
  manually moves or zooms the map.
- Clicking the selected transmitter again deselects it, clears coverage,
  restores the automatic background, and rerenders.
- A coverage-set dropdown appears when the selected transmitter has multiple
  coverage sets. Changing it reapplies the selected coverage overlay. Missing
  coverage images create no overlay.
- Smart values are toggled by a clickable row. While active, it lists receivers
  with voter state, showing names and levels in white text with a dark text
  shadow (`--repeater-color-site-info-receiver-list-text` and
  `--repeater-color-site-info-receiver-list-text-shadow`) without replacing the
  sidebar background image. Smart values update on live voter
  events/snapshots, switch to the historical `Voter:sql_state` receiver values
  during historical playback, and return to live values when playback stops.
  The open state of the smart receiver list is persisted in `localStorage`
  through the plugin settings, so the list is shown again when the site-info
  plugin attaches until it is closed. The active/open receiver row is
  highlighted with bold text and the
  `--repeater-color-site-info-column-selected` background while the repeater
  has a live active/open receiver or while historical playback has an available
  historical active/open receiver.
- Timeline shortcut rows are hidden unless the timeline is visible. Rows provide
  advance (spacebar), pause (`P`), stop (`Q`), center (`C`), next (`Z`), prior
  (`X`), next block (`A`), and prior block (`S`) controls.
- Language changes rerender the sidebar content and smart values; background
  selection is preserved.
- Site info is orientation-keyed: enabled by default in landscape and disabled
  by default in portrait, with enabled state stored separately for each
  orientation.
- Detaching removes listeners, clears hover/pinned state, and removes the
  coverage overlay.
