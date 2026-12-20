# Agent guide — Google Maps

Read this guide when the task or question touches Google Maps, the map context,
markers, shapes, overlays, or map options.

- Keep Google Maps details behind `IMapContext`
  (`src/typescript/shared/RepeaterMapContext.ts` and
  `src/typescript/GoogleMapContext.ts`). Plugins use context methods for
  markers, shapes, polylines, image overlays, DOM overlays, and bounds DOM
  overlays.
- Do not use deprecated `google.maps.Marker`; markers are DOM overlays.
- Google Maps is loaded with `&loading=async`. Do not remove it.
- Map style, country highlight, map type, and theme changes must refresh map
  options without tearing down the map unless the repeater changes.
- When adding shape behavior, reuse existing shapes with `setOptions` instead of
  removing and recreating them. Removing/recreating on every status update
  causes visible flicker.
- Components that draw to canvas or pass colors to Google Maps must listen for
  `repeater-theme-changed` and redraw/restyle; see
  [agents-theming.md](./agents-theming.md).
- For signal shape behavior, offsets, and status colors, see
  [feature-signal-presenters.md](./feature-signal-presenters.md).
