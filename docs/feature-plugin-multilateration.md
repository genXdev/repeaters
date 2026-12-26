# Feature — Multilateration plugin

`RepeaterMultilaterationPlugin` estimates a transmitter location from
open/active receiver signal levels and displays an estimate circle, crosshair,
and tooltip.

## Contents

- [Functionality](#functionality)

## Functionality

- The plugin uses live receiver state and connection state for live estimates.
  Historical playback uses available historical receiver state and ignores
  live connection state; ending history restores live mode.
- Estimates use receivers with usable signal state, location, and a computed
  distance estimate. Only open or active receivers participate by default;
  closed receivers can be included by configuration. At least two participants
  are required.
- With two receivers, the estimate is placed between them according to their
  estimated distances. With three or more receivers, the estimate is solved
  from the receiver locations and distance estimates. The displayed method name
  reflects the participant count: “Two-receiver estimate”, “Trilateration”,
  “Multilateration”, or “Waiting”. Failed or degenerate geometry produces no
  estimate.
- When an estimate exists, the plugin shows:
  - A purple circle around the estimated transmitter location with a 3 px
    stroke.
  - A purple crosshair through the estimate with 3 px strokes. Circle and
    crosshair use `--repeater-color-multilateration-circle`.
  - A tooltip labeled “Estimated transmitter (uncalibrated signal-level
    heuristic)”; its pointer arrow uses the same purple multilateration color.
- Hovering the estimate circle shows the tooltip; leaving hides it unless
  pinned. Clicking pins the tooltip; clicking a pinned circle hides and unpins
  it. Map clicks outside 10 km of the estimate hide and unpin the tooltip;
  clicks inside 10 km leave it visible.
- When state disappears or no estimate exists:
  - With no existing estimate, all estimate visuals hide.
  - Otherwise the estimate lingers for 5 seconds, then fades over 600 ms before
    hiding. A new estimate cancels the linger/fade; repeated scheduling while
    lingering/fading has no effect.
- Redraws are throttled; theme changes redraw immediately. Detaching removes
  map objects, tooltip/overlay, listeners, and timers.
