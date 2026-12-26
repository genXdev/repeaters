# Feature — Receiver bars plugin

`RepeaterBarsPlugin` draws receiver signal bars, optional offset markers,
distance estimate circles, and level labels on the map.

## Contents

- [Functionality](#functionality)

## Functionality

- Receiver order follows the profile/info receiver list, filtered to known
  receivers, with any remaining known receiver IDs appended alphabetically.
  Receivers without profile/info data or location are skipped.
- Bars show receiver status and level: colors distinguish open, active, closed,
  and unknown states. The display level is clamped to 0–100.
- An `"off"` status above a high level is presented as `"open"`; other unknown
  statuses display their raw status text.
- When no receiver is active, level display collapses after 2 seconds of idle
  time; new voter state resets that idle timer.
- Bars, offset circles, and labels are hidden at zoom level 12 and above, or
  when receiver/state data is unavailable. Zoom also scales the bar offset
  radius.
- Optional offsets come from antenna or location map configuration:
  - `moveIt` relocates the receiver to the offset map position.
  - Non-`moveIt` keeps the receiver at its raw location and visually offsets the
    bar, with an offset circle and connector line showing the relationship.
  - Locations translated by APRS relocations skip these profile offsets.
- Receivers sharing a location (or rounded coordinates when no location name
  exists) are grouped to one representative: active beats open, then higher
  level; the first receiver in order wins ties. Non-representative receivers
  and their circles are hidden.
- Open and active receivers with a valid distance estimate show a
  theme-colored distance-estimate circle at the visual location with a 3 px
  stroke; the outline is white on `dark`, `openfreemap-dark`, `fiord`, and
  `pc7x-blue` and black on `positron`, `bright`, and `liberty`, matching Wim's
  receiver circles. Offset circles also use a 3 px stroke.
- Active receivers are drawn last so their bars appear on top. Each bar shows
  its level or raw status text in a label; labels are shown even at level 0.
- Hovering or clicking a bar, outline, offset circle, or label selects that
  receiver for the site-info plugin. Hover clearing avoids flicker when moving
  between a bar and its label.
- Activity updates redraw at a throttled rate. Theme changes and map zoom or map
  type changes redraw immediately. During historical playback, historical voter
  state drives the display; live events update stored live state without
  redrawing until history ends.
- Detaching removes all shapes, overlays, listeners, and timers while retaining
  stored live state.
