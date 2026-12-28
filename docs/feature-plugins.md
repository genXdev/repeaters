# Feature — Repeater map plugins

This guide documents the shared map plugin framework, plugin lifecycle,
menu behavior, and shared layout. Every plugin has its own functionality guide:

| Plugin | Document |
| --- | --- |
| Receiver bars | [feature-plugin-receiver-bars.md](./feature-plugin-receiver-bars.md) |
| Receiver circles | [feature-plugin-receiver-circles.md](./feature-plugin-receiver-circles.md) |
| TX circles | [feature-plugin-tx-circles.md](./feature-plugin-tx-circles.md) |
| Stations (APRS/EchoLink) | [feature-plugin-stations.md](./feature-plugin-stations.md) |
| HAMNET | [feature-plugin-hamnet.md](./feature-plugin-hamnet.md) |
| Site info | [feature-plugin-site-info.md](./feature-plugin-site-info.md) |
| Audio levels | [feature-plugin-audio-levels.md](./feature-plugin-audio-levels.md) |
| Multilateration | [feature-plugin-multilateration.md](./feature-plugin-multilateration.md) |
| Measure | [feature-plugin-measure.md](./feature-plugin-measure.md) |
| Search | [feature-plugin-search.md](./feature-plugin-search.md) |
| Timeline and parrot | [feature-plugin-timeline.md](./feature-plugin-timeline.md) |

## Contents

- [Plugin registry and lifecycle](#plugin-registry-and-lifecycle)
- [Enablement and persistence](#enablement-and-persistence)
- [Mount, attach, and detach](#mount-attach-and-detach)
- [Plugin menu and shared UI](#plugin-menu-and-shared-ui)
- [Shared layout and plugin behavior](#shared-layout-and-plugin-behavior)

## Plugin registry and lifecycle

Plugins are registered in `RepeaterMapPlugins`. Each entry defines its id,
title, icon, element, default enabled state, optional orientation-keyed
per-orientation defaults, required contexts, and a factory that creates a fresh
plugin instance on every mount.

| Plugin | Plugin id | Default | Requires | Notes |
| --- | --- | --- | --- | --- |
| Receiver bars | `barsRxStatusPresenter` | enabled | map, profile, info | Exclusive with receiver circles. |
| Receiver circles | `circlesRxStatusPresenter` | disabled | map, profile, info | Exclusive with receiver bars. |
| TX circles | `txcirclesLayerProvider` | enabled | map, profile, info | |
| Audio levels | `audioLevelsLayerProvider` | enabled | none | Can mount before map, profile, and info are ready. |
| Measure | `measureLayerProvider` | enabled | map, profile | Excluded from the layers menu plugin list. |
| Search | `searchLayerProvider` | disabled (both orientations) | map, profile, info | Orientation-keyed; enabled state is stored per orientation. |
| Site info | `siteInfoOverlayProvider` | landscape only | map, profile, info | Orientation-keyed; enabled state is stored per orientation. |
| Multilateration | `multilaterationLayerProvider` | enabled | map, profile, info | |
| Stations | `stationsLayerProvider` | enabled (both orientations) | map, profile | Orientation-keyed; enabled state is stored per orientation. |
| HAMNET | `hamnetLayerProvider` | disabled (both orientations) | map, profile, info | Orientation-keyed; see [feature-plugin-hamnet.md](./feature-plugin-hamnet.md). |
| Timeline | `timelineLayerProvider` | enabled | none | See [feature-plugin-timeline.md](./feature-plugin-timeline.md). |

## Enablement and persistence

- Plugin enabled state and settings persist per plugin. Non-orientation plugins
  have one enabled flag; orientation-keyed plugins (site info, stations, HAMNET,
  and search) store separate enabled state for portrait and landscape.
- A persisted value overrides the registry default. Orientation-keyed plugins
  define separate built-in defaults for portrait and landscape. When no
  persisted value exists, a repeater entry may supply
  `pluginDefaults[<pluginId>]` as the fallback default for either orientation.
- The menu checkbox state uses the registry default and persisted state. The
  timeline-enabled check for the Audiostream item reads
  `pluginDefaults.timelineLayerProvider`.
- Changing orientation invalidates the menu’s cached checkbox values.
  Orientation-keyed plugins mount and unmount on orientation change using the
  newly resolved state.
- Receiver bars and receiver circles are mutually exclusive:
  - If both are enabled when the map mounts, circles are disabled and bars win.
  - The menu also disables circles when it builds its representation items
    while both are enabled.
  - Representation items behave like radio buttons: clicking the already-active
    representation does nothing; choosing the other disables it, dispatches its
    toggle, then enables the chosen representation.
  - Mounting one presenter unmounts the opposite presenter.

## Mount, attach, and detach

- The plugin layer and plugin context are created lazily after the active
  repeater entry is known. Map context, resolved profile, and repeater info
  become ready independently.
- A plugin mounts only when all contexts it requires are ready. Audio levels
  and timeline require no context and can mount before the map, profile, and
  info are ready.
- Plugins must not access mount-time context before attach. Worker snapshots and
  events can arrive before attach; plugins guard context access and buffer
  state/events until attached.
- Components declare `subscribedTopics` and `requiredFeeds` (`live`, `aprs`,
  `hamnet`). `RepeaterAPIClient` aggregates consumer demand per repeater with
  idempotent reference-counted subscriptions; the SharedWorker starts and stops
  each service only when at least one session demands it.
- Attach provides context (map, repeater entry, resolved profile, repeater
  info, and active map provider id) and triggers plugin attach behavior. Plugins
  can register window listeners and cleanup callbacks through the base class;
  detach triggers plugin cleanup, disposes registered cleanups, and clears
  context.
- Changing the repeater or tearing down the map detaches and removes every
  mounted plugin and clears the mounted set; setup creates fresh plugin
  instances. Toggling a plugin off detaches/removes it; toggling it on creates a
  fresh instance.
- Mounting or unmounting any plugin recalculates shared layout.

## Plugin menu and shared UI

The header menu is built after icons load from the image manifest.

- **Repeater menu:** lists configured repeaters as checkbox items with
  uppercase callsigns; the active repeater is checked. Selecting one activates
  it and updates the route.
- **Audiostream item:** appears in the repeater menu only while the timeline
  plugin is disabled for the active repeater. Its checked state follows the
  effective live stream state, and clicking toggles the stream.
- **Map type menu:** appears only when the active map provider supports map
  types (Google Maps) and offers terrain, satellite, roadmap, and hybrid. The
  selected map type is persisted per repeater.
- **Representations menu:** contains receiver bars and receiver circles as
  exclusive radio items.
- **Layers menu:** contains every registry plugin except the presenters,
  measure, and search, in registry order. Clicking a plugin item persists the
  toggled state and updates the map. The Stations item is followed by “Tracks
  and QRV only”, stored per orientation as the `showOnlyTracks` setting of
  `stationsLayerProvider` and announcing changes with `repeater-plugin-setting-changed`.
  The HAMNET item is followed by the “All HAMNET sites and links” option, which
  uses the HAMNET menu icon, persists the `showAll` setting of
  `hamnetLayerProvider`, and dispatches `repeater-plugin-setting-changed` with
  `{ pluginId: "hamnetLayerProvider", key: "showAll", value }`. It is followed
  by the “Show info panel” option, which uses the same HAMNET menu icon,
  persists the `showInfoPanel` setting (default enabled), dispatches the same
  event with key `showInfoPanel`, and shows or hides the HAMNET data panel.
- **Settings menu:** contains measure distances, search, fullscreen, country
  highlight, and the theme list. Country highlight is enabled by default; only
  the literal value `"false"` disables it. The theme list is a radio list of `dark`,
  `positron`, `bright`, `liberty`, `openfreemap-dark`, `fiord`, and
  `pc7x-blue`; the default follows `prefers-color-scheme` (`positron` or
  `dark`). Theme item titles are prefixed with the localized `Theme: ` label.
  Selecting an item calls `setRepeaterTheme` and persists the selection in
  `localStorage` under `repeaters.theme`.
- Clicking a menu item performs its action and rerenders. Clicking an item in
  the Layers menu keeps that menu open so toggles can be changed in sequence,
  and clicking a theme in the Settings menu also keeps that menu open; other
  menu items close their menu. Clicking the open menu button again or anywhere
  outside the menu component or on empty header space closes the open menu.
  Menu buttons toggle open/closed state. Rerenders preserve the scroll
  position of the open menu's dropdown.
- The header title shows `<CALLSIGN> LIVE` and switches to `<CALLSIGN> REC`
  while timeline history state is active for that repeater (including parrot
  playback). Changing repeaters resets it to `LIVE`.
- Language buttons (`en`, `nl`, `de`) switch the active language and rerender
  the menu.
- Fullscreen toggles the document root. The map fullscreen button is always
  shown, including on mobile installed PWAs.
- Center map resets the view to the default and persists the current viewport.
  After selecting a search result or a site-info transmitter, the next Center
  Map click instead restores the persisted view from before that selection for
  the current viewport and resumes persistence, even if the originating plugin
  was closed first. Multiple persistence-pausing sources are tracked
  independently. While at least one source pauses persistence, the center
  button icon flashes between white and red once per second. Manually moving
  the map (dragging/panning or pan keys) clears all pause sources and the
  pending Center Map restore snapshot, so the manually chosen view is persisted
  normally. Zooming (wheel/pinch zoom, double-click zoom, zoom keys, or
  zoom-control clicks) keeps the pause sources and restore snapshot intact. The pause sources, pending
  Center Map restore snapshot, and paused current view are stored per repeater
  in `sessionStorage`, so an application reload (including a service-worker
  update reload) restores the paused view and pending restore without
  overwriting the persisted `localStorage` view. Map type changes and map
  movement updates persist the view after a one-second debounce while not
  paused. View state is stored per map area, keyed by the map element's width
  and height after sidebar and timeline reservation, so layouts with different
  active plugins persist separate views. Persisted views and paused persistence
  state use separate storage keys from the old viewport-keyed data, so old
  viewport settings are ignored. Initial plugin mounts are applied immediately
  when the map activates and later layout changes restore the saved view for
  that map area or reset it after a short debounce (100 ms for plugin layout
  changes, 500 ms for window resize or orientation changes), once layout
  changes settle.
- Country highlight loads the Netherlands coverage boundary from
  `assets/data/nederland013.kml`, defaults enabled, and toggles through the map
  context. Theme and language changes refresh map styles and labels.

## Shared layout and plugin behavior

- The map view reserves space for the site-info sidebar and timeline so mounted
  plugins shrink the map rather than covering it. The reserved site-info width
  is 22em on desktop landscape and 13.2em on mobile platforms and in portrait
  orientation on all platforms, matching the sidebar's 0.6 compact scale, so
  the map starts at the sidebar's right edge.
- When timeline and audio levels are both visible:
  - Audio levels normally appears as a full-width strip above the timeline.
  - In landscape, audio levels moves to a side layout beside the map and the
    timeline reserves matching space for it.
- The timeline’s visibility is exposed to other plugins. Site info uses it to
  show timeline shortcut rows.
- Plugin hosts overlay the map; the plugin layer itself ignores pointer events
  while individual plugin elements accept them.
- Shared interaction behavior:
  - Receiver hover and click events drive site-info image and pin selection.
  - Timeline control events drive playback and navigation from site-info
    shortcuts.
  - Plugin toggles, plugin setting changes, map-type changes,
    country-highlight changes, fullscreen, theme, language, and audio-stream
    changes update affected plugins and UI.
- Feature behavior contracts for individual plugins are in the linked
  `feature-plugin-*.md` documents.
