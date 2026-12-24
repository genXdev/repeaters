# Agent guide — Google Maps

Read this guide when the task or question touches Google Maps, the map context,
markers, shapes, overlays, or map options.

## Contents

- [Map context and rules](#map-context-and-rules)

## Map context and rules

- Keep Google Maps details behind the map context abstraction
  ([`RepeaterMapContext.ts`](../projects/repeaters/src/typescript/shared/RepeaterMapContext.ts)
  and
  [`GoogleMapContext.ts`](../projects/repeaters/src/typescript/GoogleMapContext.ts)).
  Plugins use context methods for markers, shapes, polylines, image overlays,
  DOM overlays, and bounds overlays.
- Do not introduce deprecated APIs; use the project’s documented
  context/overlay abstractions. Detailed overlay behavior is in
  [feature-plugins.md](./feature-plugins.md).
- Preserve loader configuration required by the mapping integration.
- Update map options and objects in place; avoid tearing down or recreating
  map resources unless the repeater changes.
- Components that render colors or map styles must respond to theme changes;
  see [agents-theming.md](./agents-theming.md).
- For signal shape behavior, offsets, and status colors, see
  [feature-plugin-receiver-bars.md](./feature-plugin-receiver-bars.md) and
  [feature-plugin-receiver-circles.md](./feature-plugin-receiver-circles.md).
