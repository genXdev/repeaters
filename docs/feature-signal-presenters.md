# Feature — Signal presenters (bars and circles)

Signal presenters draw receiver signal strength and activity on the map.

## Visual and behavioral contract

- These must match the old PC7X plugins visually and behaviorally:
  - Bars: inner base rectangle plus north-extending rectangle proportional to
    level, status colors, label overlay, offset circle/line for non-`moveIt`
    `barOffset`, and active receivers drawn last.
  - Circles: inner and outer circles with old radius formulas, old status
    colors, labels, and active-last ordering.
- Both presenters throttle redraws and reuse map shapes and label overlays.
  Keep the throttle when changing drawing logic.
- The live profile has multiple receivers at the same site (for example
  C4FM/DMR/FM). Presenters draw one representative per location: active beats
  open, then highest level. Duplicate labels at one site must not be drawn.
- Circle/bar `barOffset.moveIt` moves the receiver location; non-`moveIt`
  offsets shift the drawn shape and draw an offset circle and connector.
- Signal presenter colors are intentionally the old presenter palettes; do not
  replace them with generic theme colors unless asked. See
  [agents-theming.md](./agents-theming.md).

## Receiver interaction

- Hovering or clicking a bar, circle, or label dispatches
  `repeater-receiver-hover` or `repeater-receiver-click`.
- The site-info sidebar shows that receiver's location image while hovered or
  pinned; see [feature-site-info-and-audio.md](./feature-site-info-and-audio.md).

## Implementation constraints

- Use the shared map context for markers, shapes, overlays, and map options; see
  [agents-google-maps.md](./agents-google-maps.md).
- Apply historical state while timeline playback is active and restore live
  state when playback stops; see
  [feature-repeater-timeline.md](./feature-repeater-timeline.md).
