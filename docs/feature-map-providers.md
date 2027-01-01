# Feature — Map providers

The map layer is provider-neutral. Plugins render against the
`IMapContext` contract, while `RepeaterMapView` selects a provider from
`repeaters.json` through the provider registry.

## Contents

- [Providers](#providers)
- [Runtime selection](#runtime-selection)
- [Map context contract](#map-context-contract)
- [Google Maps provider](#google-maps-provider)
- [OpenFreeMap provider](#openfreemap-provider)
- [Themes and map styles](#themes-and-map-styles)
- [Layout and controls](#layout-and-controls)
- [Deployment and CSP](#deployment-and-csp)
- [Assets and licensing](#assets-and-licensing)
- [Adding a provider](#adding-a-provider)

## Providers

- `IRepeaterMapProvider` (`maps/RepeaterMapProvider.ts`) exposes the provider
  `id`, `capabilities`, and `createMap(options): Promise<IMapContext>`.
- `MapProviders.ts` is the registry: `getRepeaterMapProvider(id)` returns the
  provider implementation and `getRepeaterMapProviderCapabilities(id)` exposes
  capabilities to the menu without creating a map.
- Supported ids are `google` and `openfreemap`. Unknown ids fall back to
  OpenFreeMap.
- `RepeaterMapView` depends only on the provider registry and `IMapContext`;
  it does not import Google Maps classes or loaders directly.

## Runtime selection

- The top-level `repeaters.json` field `mapProvider` selects the provider:
  - `openfreemap` (default): MapLibre GL with OpenFreeMap vector basemaps.
  - `google`: Google Maps JavaScript API.
- When the field is absent, `RepeaterConfigLoader` and `RepeaterAPIClient`
  default it to `openfreemap`. The tracked registry template and the deployment
  question also default to OpenFreeMap.
- Only the Google provider uses `googleMapsApiKey`; OpenFreeMap deployments
  remove it from generated repeater entries.
- The SharedWorker registry is exposed to the client through
  `RepeaterAPIClient.getMapProvider()`, which `RepeaterMapView` and
  `RepeaterMenu` read.
- The menu shows the map-type menu only when the selected provider reports
  `supportsMapTypes`.

## Map context contract

`IMapContext` (`maps/RepeaterMapContext.ts`) is the single contract used by
all map plugins. It covers center/zoom/bounds/projection, markers, polylines,
circles, rectangles, image overlays, DOM overlays, layer overlays, bounds
overlays, map events, cursor changes, map types, `refreshTheme()`, and
`destroy()`. DOM overlays with `abovePlugins: true` render in the map view's
top overlay layer above plugin panels; both providers support this for HAMNET
tooltips and popups. Shared helpers:

- `maps/RepeaterMapDefaults.ts` — fallback center/zoom plus the default-view
  bounds calculation (country KML bounds merged with always-visible overlay
  bounds such as the repeater logo).
- `maps/RepeaterKml.ts` — KML polygon parsing loaded by `RepeaterMapView`
  and passed to both providers for the Netherlands country highlight.
- `maps/RepeaterMapUserInteraction.ts` — shared DOM gesture detector used by
  both providers to emit `user_view_changed` with a `move` or `zoom` kind for
  manual drags/panning, wheel/pinch zooms, double-click zooms, keyboard
  navigation, and zoom-control clicks without treating programmatic camera
  changes or single clicks as manual.
- `maps/GoogleMapsSdk.ts` and `maps/MapLibreSdk.ts` — typed local SDK surfaces
  for the Google Maps and MapLibre provider implementations.
- `theming/RepeaterTheme.ts` — app theme list and `isRepeaterThemeDark` used by
  both style adapters.

## Google Maps provider

- `GoogleMapProvider` loads the Google Maps JavaScript API with the repeater
  API key and creates `GoogleMapContext`.
- Capabilities: requires API key, supports map types (`terrain`, `satellite`,
  `roadmap`, `hybrid`), default `terrain`.
- Zoom buttons are rendered by Google Maps in the top-right corner (large
  control style).
- Styling uses `maps/GoogleMapStyles.ts`; satellite and hybrid map types use
  unstyled tiles.

## OpenFreeMap provider

- `OpenFreeMapProvider` loads the vendored MapLibre GL runtime from
  `assets/scripts/maplibre-gl.js` (plus worker and stylesheet) and creates
  `MapLibreMapContext`.
- Capabilities: no API key, no map-type switcher; the menu hides the map-type
  menu. Internally the current map type defaults to `terrain` so plugin
  terrain highlighting matches the Google default; `satellite` and `hybrid`
  saved values are ignored.
- MapLibre renders the vector basemap and Netherlands highlight layer;
  `MapLibreMapContext` draws plugin polylines, circles, and rectangles on one
  canvas overlay with z-index ordering, canvas/SVG layer overlays for tracks,
  DOM overlays and markers for labels and tooltips, and style image sources
  for coverage overlays. Its DOM stacking matches Google Maps: `belowVectors`
  overlays and layer overlays (APRS tracks/stations) sit below the vector
  shape canvas, regular DOM overlays and markers sit above it, and MapLibre
  controls stay above both. `abovePlugins` DOM overlays use the shared top
  overlay layer above plugin panels rather than the map container's overlay
  layer.
- The default map view fits the Netherlands KML bounds plus always-visible
  repeater logo overlays, centered and fully visible in the map area, with the
  western boundary extended by 20 km. The same bounds are used by the Center
  Map button; persisted map-area views still win over the default view when
  restoring.
- OpenFreeMap provides vector basemaps only; it has no built-in satellite
  imagery or terrain elevation source, so Google's terrain/satellite/roadmap/
  hybrid map-type menu is hidden for that provider.
- Both providers render configured image overlay frames as crisp 1 px
  rectangles aligned to device pixels; MapLibre canvas strokes use integer
  device-pixel widths and rectangle strokes snap to device-pixel boundaries
  with a minimum one-device-pixel span so 1 px outlines stay sharp at any
  display scaling.
- Shape hit testing drives the same `mouseover`, `mouseout`, and `click`
  listeners as Google Maps. Rotation and pitch gestures are disabled to match
  Google's 2D behavior.
- A compact attribution control is placed bottom-left; zoom buttons are placed
  top-right.

## Themes and map styles

- The theme list in the Settings menu is shared by both providers. The default
  follows `prefers-color-scheme`: `positron` unless dark is preferred, in which
  case `dark`.
- `maps/MapLibreMapStyles.ts` maps themes to OpenFreeMap styles:
  - `positron`, `bright`, `liberty`, `fiord` use the matching OpenFreeMap
    style.
  - `openfreemap-dark` uses the OpenFreeMap `dark` style unchanged.
  - `pc7x-blue` loads `bright` and applies the legacy PC7X blue restyle
    (`background`, fills, lines, symbols, and hidden layers).
  - `dark` loads `dark` with a dark-grey restyle matching the Google default
    dark map palette.
- Theme changes call `refreshTheme()` on the active context. The MapLibre
  context reloads the style, re-applies the theme restyle, re-adds image
  overlays, and restores the country highlight.

## Layout and controls

- Google Maps renders its native zoom control in the top-right corner.
  MapLibre's zoom control uses 2.4em buttons with a 0.6em top/right inset,
  matching the app's scaled map buttons and the Google zoom-control footprint.
  `RepeaterMapView`'s center and fullscreen buttons keep their existing offsets
  to the left of the zoom controls so they do not overlap. Their white icons
  sit on the per-theme, semi-transparent `--repeater-color-map-button-bg`
  background, tuned per theme's map tint so the icons stay visible. Hover
  overlays the theme button hover color on top of that background. On OpenFreeMap the
  stations sidebar starts 0.5em below the zoom-out button instead of using the
  larger Google Maps zoom-control offset.
- MapLibre controls are styled inside the `RepeaterMapView` shadow root; the
  MapLibre stylesheet is injected as a shadow-root `<style>` element and
  re-inserted if the map view rerenders, so the top-right zoom buttons keep
  their styling across repeater changes. The map container retains the app's
  `.map` absolute layout through `.map.maplibregl-map`, with font sizing set
  from the app's scaled root font-size so em-based control sizes follow dynamic
  scaling.
- The plugin layer, site-info sidebar, timeline reservation, status label,
  and plugin panels remain provider-neutral; regular MapLibre overlays are
  positioned inside the same `.map` container, while `abovePlugins` overlays
  use the shared top overlay layer aligned to the map area.

## Deployment and CSP

- The deployment questionnaire asks `MapProvider` (`OpenFreeMap` default or
  `Google`). The optional `MapsApiKey` secret question is a child branch of the
  `Google` choice, so the wizard skips it for `OpenFreeMap` and secret
  resolution ignores secrets in unselected branches. The `0.5` hook writes
  `mapProvider` to `repeaters.json`, validates the value, and requires the
  Google Maps API key only for `Google`.
- OpenFreeMap deployments add `https://tiles.openfreemap.org` to the CSP
  `connect-src`/`media-src` origins. The tracked default CSP also includes the
  origin in `connect-src` so plain builds can use either provider.
- The vendored MapLibre assets are served from the application origin;
  existing `worker-src 'self' blob:` permits the module worker.

## Assets and licensing

- Vendored MapLibre GL JS 6.23.0 files live in
  `projects/repeaters/assets/scripts/`:
  - `maplibre-gl.js` (ESM entry, source map comment stripped)
  - `maplibre-gl-worker.js` (ESM worker, source map comment stripped)
  - `maplibre-gl.css`
  - `maplibre-gl.LICENSE.txt` (BSD-3-Clause)
- `maps/MapLibreLoader.ts` loads the stylesheet into the shadow root,
  dynamically imports the module, and sets the worker URL before creating the
  map.

## Adding a provider

1. Implement `IRepeaterMapProvider` and an `IMapContext`.
2. Register the provider id and implementation in `MapProviders.ts`.
3. Extend `RepeaterMapProviderId` and `RepeaterConfigLoader` validation.
4. Add deployment question choices and hook validation in
   `RepeaterDeploymentSettings.ps1`.
5. Add CSP origins if the provider uses external origins.
6. Document the provider in this guide.
