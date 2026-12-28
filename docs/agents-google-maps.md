# Agent guide — Map providers and Google Maps

Read this guide when the task or question touches the map system, Google Maps,
OpenFreeMap, MapLibre, the map context, markers, shapes, overlays, map layout,
or map options.

## Contents

- [Map provider rules](#map-provider-rules)

## Map provider rules

- Keep provider details behind the map abstractions:
  - [`RepeaterMapContext.ts`](../projects/repeaters/src/typescript/maps/RepeaterMapContext.ts)
    is the plugin-facing map contract.
  - [`RepeaterMapProvider.ts`](../projects/repeaters/src/typescript/maps/RepeaterMapProvider.ts)
    defines provider capabilities and creation options.
  - [`MapProviders.ts`](../projects/repeaters/src/typescript/maps/MapProviders.ts)
    is the provider registry selected through `repeaters.json` `mapProvider`
    (default `openfreemap`).
  - `GoogleMapContext` / `GoogleMapProvider` and
    `MapLibreMapContext` / `OpenFreeMapProvider` are the provider
    implementations.
  - `GoogleMapsSdk.ts` and `MapLibreSdk.ts` define the typed local SDK surface
    used by the provider implementations; extend those interfaces rather than
    using `any`.
- Plugins must use only `IMapContext` methods for markers, shapes, polylines,
  image overlays, DOM overlays, layer overlays, bounds overlays, and events.
  Provider-specific code belongs in the owning provider or style adapter.
- Keep both providers behaviorally aligned: same overlay semantics and
  stacking order, same default view (fitted to the Netherlands KML bounds plus
  always-visible logo overlays, with the western boundary extended by 20 km),
  same theme list, top-right zoom controls with
  matching placement, and overlays clear of panels and buttons. See
  [feature-map-providers.md](./feature-map-providers.md).
- Do not introduce deprecated APIs; use the documented context/overlay
  abstractions. Detailed overlay behavior is in
  [feature-plugins.md](./feature-plugins.md).
- Preserve loader configuration and vendored asset references. Update map
  options and objects in place; avoid tearing down or recreating map resources
  unless the repeater changes.
- Components that render colors or map styles must respond to theme changes;
  see [agents-theming.md](./agents-theming.md).
- For signal shape behavior, offsets, and status colors, see
  [feature-plugin-receiver-bars.md](./feature-plugin-receiver-bars.md) and
  [feature-plugin-receiver-circles.md](./feature-plugin-receiver-circles.md).
