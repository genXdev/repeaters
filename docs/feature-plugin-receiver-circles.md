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
  ignored for circle positioning.
- Circles scale with receiver level and map zoom. Virtual/internet-link
  receivers use a fixed virtual range; non-active virtual links hide both
  circles. Idle collapse hides the outer circle when no receiver is active.
- Colors distinguish active, open, closed, and unknown states, and account for
  terrain versus non-terrain map types.
- Inner and outer circles are hidden at zoom level 12 and above, or when
  receiver/state data is unavailable.
- Labels appear below the receiver for open, active, and unknown statuses;
  labels are hidden for closed and off statuses, unlike the bars plugin.
- Labels use the same status colors as the circles and are clickable.
- Hovering or clicking either circle or its label emits the receiver
  interaction events used by site info.
- Detaching removes all shapes, overlays, listeners, and timers.
