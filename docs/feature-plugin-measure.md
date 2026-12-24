# Feature — Measure plugin

`RepeaterMeasurePlugin` measures a two-point distance on the map.

## Contents

- [Functionality](#functionality)

## Functionality

- The plugin is enabled by default but excluded from the layers menu. The
  “Measure distances” settings item and shared measure-toggle events control
  measuring.
- Activating measure mode shows a draggable crosshair cursor and caption.
  The caption prompts the user to draw a line until a measurement exists.
- Measurement interaction:
  - The first map click starts a red measurement line.
  - Moving the pointer updates the second endpoint and live distance caption.
  - The second click finishes the line and updates the final distance.
  - A further click clears the finished line and starts a new measurement at
    that clicked point.
  - Toggling measure mode off or clicking the close button cancels, removes the
    line, clears the cursor, and exits measure mode.
  - Map clicks while measure mode is inactive are ignored.
- The caption shows the distance in kilometres, localized and rounded to two
  decimal places, without a space before the localized suffix.
- Language changes refresh an active caption. Detaching removes subscriptions,
  map objects, cursor, caption state, and the active state.
