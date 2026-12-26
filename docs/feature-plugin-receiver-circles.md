# Feature — Receiver circles plugin

`RepeaterCirclesPlugin` draws inner and outer receiver range circles and a
level label on the map.

## Contents

- [Functionality](#functionality)

## Functionality

- Receiver ordering, status normalization, duplicate-site representative
  selection, active-last drawing order, idle collapse after 2 seconds, zoom and
  redraw behavior, historical/live state handling, hover clearing, and cleanup
  match the receiver bars plugin.
- Only `moveIt` bar offsets relocate receiver circles; non-`moveIt` offsets are
  ignored for circle positioning. Locations translated by APRS relocations skip
  profile bar offsets.
- Circles scale with receiver level and map zoom. Virtual/internet-link
  receivers use a fixed virtual range; non-active virtual links hide both
  circles. Idle collapse hides the outer circle when no receiver is active.
- Inner and outer circle outlines use the theme receiver-circle color from
  `--repeater-color-rx-circle`: white on `dark`, `openfreemap-dark`, `fiord`,
  and `pc7x-blue`, and black on `positron`, `bright`, and `liberty`, matching
  Wim's receiver circles. Circle fills and labels distinguish active, open,
  closed, and unknown states, and account for terrain versus non-terrain map
  types.
- Inner and outer circles use a 3 px stroke in every theme and stack above TX
  circles on both map providers.
- Inner and outer circles are hidden at zoom level 12 and above, or when
  receiver/state data is unavailable.
- Labels appear below the receiver for open, active, and unknown statuses;
  labels are hidden for closed and off statuses, unlike the bars plugin.
- Labels use the same status colors as the circle fills and are clickable.
- Hovering or clicking either circle or its label emits the receiver
  interaction events used by site info.
- Detaching removes all shapes, overlays, listeners, and timers.
