# Feature — Repeater profile data

Runtime repeater profile data describes a repeater's identity, frequencies,
locations, antennas, receivers, transmitters, map overlays, images,
translations, and client plugin settings. It is separate from the
deployment profile system, which configures how the app is built and deployed
([buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md)).

## Contents

- [Runtime profile in the PWA](#runtime-profile-in-the-pwa)
  - [Source and loading](#source-and-loading)
  - [profileOverrides](#profileoverrides)
  - [pluginDefaults](#plugindefaults)
  - [Image resolution](#image-resolution)
- [repeater-info.json reference](#repeater-infojson-reference)
  - [Top-level fields](#top-level-fields)
  - [URI object](#uri-object)
  - [Map object](#map-object)
  - [Overlays](#overlays)
  - [APRS relocations](#aprs-relocations)
  - [Layer provider plugin settings](#layer-provider-plugin-settings)
  - [Locations](#locations)
    - [bar offset semantics](#bar-offset-semantics)
  - [Antennas](#antennas)
  - [Receivers](#receivers)
  - [Transmitters](#transmitters)
  - [Coverage maps](#coverage-maps)
  - [Transmitter range rings](#transmitter-range-rings)
- [Related documentation](#related-documentation)
- [Appendix — missing image assets in the solution](#appendix--missing-image-assets-in-the-solution)
  - [PI2NOS assets](#pi2nos-assets)
  - [PI3UTR assets](#pi3utr-assets)
- [Appendix — missing profile data in repeater-info.json](#appendix--missing-profile-data-in-repeater-infojson)
  - [PI2NOS](#pi2nos)
    - [PI2NOS receivers](#pi2nos-receivers)
    - [PI2NOS antennas](#pi2nos-antennas)
    - [PI2NOS locations](#pi2nos-locations)
  - [PI3UTR](#pi3utr)
    - [PI3UTR receivers](#pi3utr-receivers)
    - [PI3UTR transmitters](#pi3utr-transmitters)
    - [PI3UTR locations](#pi3utr-locations)

## Runtime profile in the PWA

### Source and loading

- Repeater profile data comes from `repeater-info.json` (live endpoint examples:
  `/repeater-info.json` and `/pi3utr/repeater-info.json`). The endpoint path or
  URL is configured per repeater in the runtime registry.
- The profile endpoint is fetched with `cache: "no-store"`. The API client
  caches the request promise in memory and clears the cache on failure so a
  later attempt can retry.
- Do not hardcode profile data, coordinates, overlays, images, or translations
  in TypeScript. Read the fields from the fetched profile and use the resolved
  profile helpers.
- The PWA uses the fetched profile as-is, apart from optional `profileOverrides`
  and image resolution. There is no client-side default-profile merge, so fields
  that must exist should be present in the fetched profile or supplied through
  `profileOverrides`.
- The profile is separate from the runtime API config and live info endpoints.
  See the runtime registry sections in
  [README.md](../README.md#what-you-configure-with-the-wizzard) and
  [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md#49-runtime-api-definitions-repeatersjson).

### profileOverrides

- `profileOverrides` is an optional object in each runtime registry entry in
  `repeaters.json` (the tracked template that generates the deployed runtime
  registry).
- Use it only for profile data that the fetched `repeater-info.json` does not
  carry or that must be corrected locally. Example: `map.aprs.relocations` for
  the Curacao / Aruba / Bonaire overlay relocation.
- Overrides are merged deeply: plain objects are merged recursively, while
  arrays, strings, numbers, booleans, and `null` replace the fetched value.
  `undefined` values do not replace anything.
- An override can replace any profile field, including image names, overlays,
  locations, antennas, receivers, transmitters, coverage sets, and translations.
  It cannot remove an upstream object key by setting it to `undefined`; use an
  explicit replacement value instead.
- Overrides are also used for event-day theming. The standard background is
  `map.defLocImageUrl`, and a selected receiver or transmitter uses its
  location's `map.imageUrl`. Overriding one of those fields changes the
  displayed background for an event without editing the fetched profile (for
  example, an event-specific image instead of the repeater's standard
  background, such as a ballonvossejacht background). The replacement image
  must exist in the `stations` image manifest.

### pluginDefaults

- `pluginDefaults` is an optional object in each runtime registry entry in
  `repeaters.json`, keyed by plugin ID. It supplies a repeater-specific default
  for plugin enablement when the user has no persisted plugin setting.
- A persisted user setting overrides `pluginDefaults`. A non-boolean value falls
  back to the plugin definition's built-in default.
- The timeline/audiostream menu decision reads
  `pluginDefaults.timelineLayerProvider`; see
  [feature-plugins.md](./feature-plugins.md) and
  [feature-plugin-timeline.md](./feature-plugin-timeline.md).
- Unlike `profileOverrides`, `pluginDefaults` does not change profile data. It
  only selects the default state of client plugins for a repeater.

### Image resolution

- Fetched profiles contain logical image names such as `hilversum.jpg`,
  `pi2nos.png`, or `pi2nos_3_hilversumh_0.png`, not the deployed cache-busted
  filenames. The PWA resolves these names through `image-manifest.json`.
- Lookup uses the filename only: any directory part is stripped and matching is
  case-insensitive. The profile base URLs (`uri.map.*BaseUrl`) are not used to
  build image URLs.
- Image categories:

| Profile field | Manifest category | Missing-entry behavior |
| --- | --- | --- |
| `location[id].map.imageUrl` | `stations` | No location-specific image; the default location image is used. |
| `map.defLocImageUrl` | `stations` | Resolver fallback (`unknown.png` where available, otherwise the expected asset path). |
| `tx[id].map.coverage.set[id].imageUrl` | `coveragemaps` | Coverage maps absent from the manifest are omitted; do not fabricate asset URLs. |
| `map.overlays[].imageUrl` | `images` | Resolver fallback without failing profile loading. |

- `unknown.jpg` and `unknown.png` location names are treated as missing rather
  than as selectable location images.
- See [feature-images-and-assets.md](./feature-images-and-assets.md) for the
  asset pipeline and manifest rules.

## repeater-info.json reference

This reference documents the fields found in `repeater-info.json`.

Current live PI2NOS and PI3UTR profiles include additional fields not present
in the repository sample profiles: `band`, `rc_rxlist`, receiver-level
frequency, CTCSS, and altitude data, and transmitter-level `output_freq`. These
are documented in the tables below.

### Top-level fields

| Field | Type | Meaning |
| --- | --- | --- |
| `callsign` | string | Repeater callsign and profile identity. |
| `band` | string | Radio band label, for example `2m` or `70cm`. |
| `name` | string | Default display name. |
| `input_freq` | number | Input frequency in Hz. |
| `output_freq` | number | Output frequency in Hz. |
| `ctcss_in` | number | Input CTCSS tone in Hz; `0` means no input tone. |
| `ctcss_out` | number | Output CTCSS tone in Hz; `0` means no output tone. |
| `echolink_id` | number | EchoLink node number. |
| `uri` | object | Links, endpoints, and profile image base URLs. See [URI object](#uri-object). |
| `map` | object | Map presentation: fallback image, translations, overlays, APRS relocations, and layer-provider settings. See [Map object](#map-object). |
| `locationlist` | string[] | Optional location ID list found in some profile files. |
| `location` | object | Map keyed by location ID. See [Locations](#locations). |
| `antennalist` | string[] | Optional antenna ID list found in some profile files. |
| `antenna` | object | Map keyed by antenna ID. See [Antennas](#antennas). |
| `rxlist` | string[] | Ordered receiver IDs. |
| `rx` | object | Map keyed by receiver ID. See [Receivers](#receivers). |
| `txlist` | string[] | Ordered transmitter IDs. |
| `tx` | object | Map keyed by transmitter ID. See [Transmitters](#transmitters). |
| `rc_rxlist` | string[] | Ordered receiver ID list present in current live profiles. In the live PI2NOS and PI3UTR profiles it contains the same receiver IDs as `rxlist` in a different order. |

`rxlist` exists in two TypeScript models: `RepeaterProfile.rxlist` (the profile
field documented here) and `RepeaterInfoResponse.rxlist` (from the `/api/info`
endpoint). The receiver plugins read the profile `rxlist` first and fall back to
`RepeaterInfoResponse.rxlist` when the profile field is absent. `rc_rxlist` is
a separate, currently unused field.

### URI object

| Field | Type | Meaning |
| --- | --- | --- |
| `homepage` | string | External homepage URL. |
| `signalEventStream` | string | Live event endpoint present in live profiles. |
| `signalEventStreamTLS` | string | TLS event endpoint variant present in some client configuration data. |
| `signalWebsocketStream` | string | WebSocket event endpoint present in live profiles. |
| `audiostream` | string | Live audio stream URL present in live profiles. |
| `menuIcon` | string | Repeater menu icon URL found in client configuration data. |
| `map.locationImageBaseUrl` | string | Base URL for location images. |
| `map.coverageImageBaseUrl` | string | Base URL for coverage images. |

### Map object

| Field | Type | Meaning |
| --- | --- | --- |
| `defLocImageUrl` | string | Default location background image. |
| `translations` | object | Map keyed by language code; each entry has `name` and `menuItem` strings. |
| `overlays` | object[] | Map image overlays. See [Overlays](#overlays). |
| `overlayFrames` | object | Optional map keyed by overlay image filename with normalized frame rectangles for crisp 1 px borders. See [Overlays](#overlays). |
| `overlayBounds` | object | Optional map keyed by overlay image filename overriding the overlay `bounds` rectangle. See [Overlays](#overlays). |
| `aprs` | object | APRS presentation settings; contains `relocations`. See [APRS relocations](#aprs-relocations). |
| `plugins` | object | Layer-provider plugin settings; contains `layerProviders`. See [Layer provider plugin settings](#layer-provider-plugin-settings). |

### Overlays

Each overlay entry describes an image pinned to a geographic rectangle.

| Field | Type | Meaning |
| --- | --- | --- |
| `type` | string | Overlay type; the model declares `"Image"`. |
| `bounds.southWest` | object | `{ lat, lon }` of the overlay's south-west corner in decimal degrees. |
| `bounds.northEast` | object | `{ lat, lon }` of the overlay's north-east corner in decimal degrees. |
| `imageUrl` | string | Overlay image name. |
| `mapType` | string | Optional semicolon-separated list of map types on which the overlay is shown: `roadmap`, `hybrid`, `terrain`, `satellite`. Omit to show on all map types. |
| `frame` | object | Optional crisp frame outline in normalized image coordinates: `{ left, top, right, bottom, color?, strokeWeight? }`, with fractions from `0` to `1` and default stroke weight `1`. |
| `category` | string | Optional overlay category present in older configuration data. |
| `mapTarget` | string | Optional Google Maps pane name present in older configuration data (`overlayLayer` or `overlayShadow`). |

Current live profiles use `type`, `bounds`, `imageUrl`, and optional `mapType`.
Overlays are added with opacity `0.75`.

The `map.overlayFrames` object can supply frames keyed by overlay image filename
(case-insensitive basename); it is deep-merged through `profileOverrides`. An
explicit overlay `frame` takes precedence over the filename lookup. Frames are
drawn by both providers as a 1 px crisp rectangle using Web Mercator
interpolation inside the overlay bounds, independent of image downscaling.
Frame colors default to the active theme's `--repeater-color-curacao-border`
token (matching Wim's Curacao inset palette) and update on theme changes.

The `map.overlayBounds` object overrides an overlay's `bounds` rectangle by
image filename; it is deep-merged through `profileOverrides`. The Pi2NOS
Curacao overlays use it to position the inset 28 km true south-east while
keeping the original image metadata in the live profile.

### APRS relocations

`map.aprs.relocations` is an array of rectangle-to-rectangle translations used
to show tracked APRS stations from another geographic region on a compacted or
re-projected map overlay. Current live profiles do not include `map.aprs`; the
PWA supplies the Caribbean relocations through `profileOverrides` (see
[profileOverrides](#profileoverrides)).

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | Optional descriptive name (for example `aruba`, `curacao`, `bonaire`). |
| `source.latMin`, `source.latMax` | number | Inclusive southern/northern latitude bounds of the source rectangle in decimal degrees. |
| `source.lonMin`, `source.lonMax` | number | Inclusive western/eastern longitude bounds of the source rectangle in decimal degrees. |
| `destination.latMin`, `destination.latMax` | number | Latitude bounds of the target rectangle. |
| `destination.lonMin`, `destination.lonMax` | number | Longitude bounds of the target rectangle. |

Current TypeScript behavior:

- Relocations are checked in array order. A position inside the inclusive source
  bounds is linearly mapped into the destination rectangle, preserving its
  relative latitude and longitude position.
- Matching does not stop after the first relocation; later relocations whose
  source bounds contain the already-translated position can translate it again.
- APRS station and track positions pass through this translation in the stations
  plugin.
- Receiver and transmitter display locations pass through this translation for
  receiver bars, receiver circles, TX circles, and search result panning. Site
  info uses the same translation when panning to a selected transmitter
  location. Relocated locations skip profile `barOffset` values, so the
  relocation is not combined with the Curacao antenna's large `moveIt` offset.
  Multilateration excludes receivers whose locations are relocated so island
  receivers do not distort the main geographic estimate.

### Layer provider plugin settings

`map.plugins.layerProviders` is declared in `RepeaterProfileMapConfig`, but no
current TypeScript code reads it. Current plugin enablement defaults come from
`pluginDefaults` in `repeaters.json` (see [pluginDefaults](#plugindefaults) and
[feature-plugins.md](./feature-plugins.md)). Live profiles do not include
`map.plugins`.

| Field | Type | Meaning |
| --- | --- | --- |
| `disabledPlugins` | string[] | Plugin IDs excluded from availability. |
| `enabledPlugins` | string[] | Plugin IDs allowed to be available. |
| `autoActivatedPlugins` | string[] | Plugin IDs enabled by default. |
| `configs` | object | Optional per-plugin configuration data found in client configuration sources. |

### Locations

`location` is an object keyed by location ID. Receiver and transmitter
`location` fields reference these keys.

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | Human-readable place name. |
| `lat` | number | Latitude in decimal degrees. |
| `lon` | number | Longitude in decimal degrees. |
| `map.imageUrl` | string | Location background image filename. |
| `map.barOffset` | object | Optional default bar offset for receivers and transmitters at this location. |

#### bar offset semantics

`barOffset` can appear at `antenna[id].map.barOffset` or
`location[id].map.barOffset`. Current TypeScript resolves the antenna value
first and falls back to the location value through the nullish chain
`antenna?.[id]?.map?.barOffset ?? location?.[id]?.map?.barOffset`.

| Field | Type | Meaning |
| --- | --- | --- |
| `heading` | number | Direction of the offset in degrees. |
| `distanceMeters` | number | Offset distance in meters. |
| `moveIt` | boolean | Controls whether the offset also moves the map location used by graphics. |

- For locations not translated by APRS relocations, `applyBarOffset` is used
  for receiver and transmitter map locations, including circles,
  multilateration, and transmitter ring centers. It returns the original
  location unless `moveIt` is true and `distanceMeters` is positive.
- The bars plugin has two offset modes when `distanceMeters > 0`:
  - `moveIt: true`: bars are placed at the offset position and no connector
    anchor/line is drawn.
  - `moveIt` false or absent: bars are drawn at the offset position while an
    anchor circle and connector line are drawn from the real location.
- Transmitter range rings use the map-location helper, so their center shifts
  only when `moveIt` is true.

### Antennas

`antenna` is an object keyed by antenna ID. Receiver and transmitter `antenna`
fields reference these keys.

| Field | Type | Meaning |
| --- | --- | --- |
| `description` | string | Antenna description. |
| `infoUrl` | string | Optional external information URL for the antenna. |
| `agl` | number | Height above ground level in meters. |
| `asl` | number | Height above sea level in meters. |
| `map.barOffset` | object | Optional per-antenna bar offset overriding the location offset. |

### Receivers

`rx` is an object keyed by receiver ID, and `rxlist` is the ordered list of
receiver IDs processed by the PWA.

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | Receiver display name. |
| `description` | string | Receiver description. Optional in newer live entries. |
| `make` | string | Receiver make. Optional in newer live entries. |
| `model` | string | Receiver model. Optional in newer live entries. |
| `infoUrl` | string | Optional hardware information URL. |
| `antenna` | string | Antenna ID referenced in `antenna`. |
| `location` | string | Location ID referenced in `location`. |
| `type` | string | `"radio"` for a physical receiver, or `"virtual"` for a virtual/internet link. |
| `input_freq` | number | Optional receiver-specific input frequency in Hz, added in current live profiles. |
| `ctcss_in` | number | Optional receiver-specific input CTCSS tone in Hz; `0` means none. Present on many live receivers. |
| `agl`, `asl` | number | Optional receiver-level antenna heights in meters. Present only on the orphan `rx.GoesH` entry in live PI2NOS. |
| `map` | object | Optional receiver-level map object. Live PI2NOS contains `map.barOffset` inside the orphan `rx.GoesH` entry. |

Receiver order and lookup in current TypeScript:

- Bars, circles, and multilateration build their receiver order from
  `profile.rxlist ?? info.rxlist ?? []`, filtered to known receiver IDs, and
  append any remaining receiver IDs from profile or live info sorted
  alphabetically.
- Site info automatic background selection uses `profile.raw.rxlist ??
  info.rxlist ?? []` followed by additional receiver IDs from profile `rx`,
  live info `rx`, and live voter state. Site info smart values use
  `profile.raw.rxlist ?? info.rxlist ?? Object.keys(rxState)`.
- Search iterates all keys of `profile.raw.rx`; it does not use `rxlist`.
- `rc_rxlist` is not read by any current TypeScript code.
- Receiver lookups generally prefer the profile `rx` entry and fall back to the
  live info response when the profile entry is missing. Locations and antennas
  follow the same profile-first fallback in the shared helpers.
- The live PI2NOS profile contains an `rx.GoesH` entry with antenna-style fields
  (`description`, `infoUrl`, `agl`, `asl`, `map.barOffset`) but no `location` or
  `type`, and it is absent from both `rxlist` and `rc_rxlist`. Treat it as a
  data anomaly rather than a usable receiver entry.

### Transmitters

`tx` is an object keyed by transmitter ID, and `txlist` is the ordered list of
transmitter IDs processed by the PWA.

| Field | Type | Meaning |
| --- | --- | --- |
| `name` | string | Transmitter display name. A name of `?` hides the transmitter row. |
| `output_freq` | number | Optional transmitter-specific output frequency in Hz, added in current live profiles. Live PI2NOS sets it on `Tx_PJ2`. |
| `description` | string | Transmitter description. |
| `make` | string | Transmitter make. |
| `model` | string | Transmitter model. |
| `infoUrl` | string | Optional hardware information URL. |
| `antenna` | string | Antenna ID referenced in `antenna`. |
| `location` | string | Location ID referenced in `location`. |
| `type` | string | `"radio"` for a physical RF transmitter, or `"audiostream"` for a web audio stream source. |
| `uri` | string | Present on live `Tx_Stream` with the value `"audiostream"`. |
| `map` | object | Optional map presentation containing `coverage` and/or `txCircles`. |

Transmitter behavior in current TypeScript:

- Site info walks `profile.txlist` and shows only `type === "radio"`
  transmitters whose name is not `?` and whose antenna exists in the profile.
- Search iterates all profile `tx` entries and uses each transmitter's `name`
  and resolved location.
- `txlist` also determines which transmitters receive range-ring setup; no live
  info fallback is used for `txlist`.

### Coverage maps

`map.coverage` describes selectable coverage projections for a radio
transmitter.

| Field | Type | Meaning |
| --- | --- | --- |
| `bounds.southWest` | object | `{ lat, lon }` of the coverage rectangle's south-west corner. |
| `bounds.northEast` | object | `{ lat, lon }` of the coverage rectangle's north-east corner. |
| `setList` | string[] | Ordered coverage-set IDs offered in the coverage selector. |
| `set` | object | Map keyed by coverage-set ID. |
| `set[id].type` | string | Coverage type label, for example `"Handheld"`, `"Mobile"`, or `"Base"`. |
| `set[id].agl` | number | Receiver antenna height above ground in meters. |
| `set[id].gaindBi` | number | Receiver antenna gain in dBi. |
| `set[id].imageUrl` | string | Coverage image filename. |
| `overlayProjectionCategories` | string[] | Optional category list found in older configuration data. |

- Profile resolution resolves every coverage `set[id].imageUrl` against the
  `coveragemaps` manifest category. Images absent from the manifest are omitted
  from the resolved map.
- Site info shows the coverage selector for the selected radio transmitter when
  `coverage.set` exists and `setList` is non-empty. Options show the type label,
  gain, and AGL height. If the selected set ID is missing from `set`, site info
  falls back to `setList[0]`.
- The selected coverage image is added as an image overlay over `bounds` with
  opacity `1`. If its image URL is missing from the resolved map, no overlay is
  added.
- Coverage is only applied for a transmitter selected from the site-info
  transmitter rows.

### Transmitter range rings

`map.txCircles` is an array of ring settings for a radio transmitter.

| Field | Type | Meaning |
| --- | --- | --- |
| `type` | string | `"Circle"` for full circles or `"Polyline"` for partial arc rings. |
| `distanceKm` | number | Outer ring radius in kilometers. |
| `startHeading` | number | For `Polyline` only: starting heading of the arc in degrees. |
| `degrees` | number | For `Polyline` only: angular span of the arc in degrees. |

- Range rings walk `profile.txlist`, include only `tx.type === "radio"`, and
  read `tx.map.txCircles`.
- Each entry creates five concentric rings at one-fifth increments of
  `distanceKm`, using the resolved map location for the transmitter. The ring
  center follows the antenna/location offset only when `moveIt` is true.
- Rings are created while the repeater is transmitting (`Logic:transmit` with
  `tx === "1"`) and pulse while transmitting. Ring groups are removed when the
  plugin detaches.

## Related documentation

- [feature-images-and-assets.md](./feature-images-and-assets.md) — image
  manifest, asset rewriting, and missing image behavior.
- [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md#49-runtime-api-definitions-repeatersjson)
  — runtime API definitions and generated `repeaters.json`.
- [README.md](../README.md#what-you-configure-with-the-wizzard) — runtime
  configuration overview.

## Appendix — missing image assets in the solution

Images referenced by `repeater-info.json` but absent from
`projects/repeaters/assets/images/`.

### PI2NOS assets

- Missing `stations` images: `Wormer` (`wormer.jpg`), `Portabel`
  (`portabel.jpg`), `Den Bosch` (`denbosch.jpg`), `Tilburg` (`tilburg.jpg`),
  `Vlissingen.UK` (`vlissingenuk.jpg`), `Riemst` (`riemst.jpg`).
- Missing `coveragemaps` images:
  - `Tx_Lls`: `pi2nos_3_lelystad_0.png`–`pi2nos_3_lelystad_8.png`.
  - `Tx_Smd`, `Tx_PJ2`, `Tx_Stream`: `pi2nos_0_pi2nos_0.png`.
- Ten of 37 distinct coverage images referenced by PI2NOS transmitters are
  missing.

### PI3UTR assets

- Missing `stations` images: `Den Bosch` (`denbosch.jpg`), `Tilburg`
  (`tilburg.jpg`), `Wormer` (`wormer.jpg`).
- Missing `coveragemaps` image: `Tx_Smd` (`pi2nos_0_pi2nos_0.png`).

## Appendix — missing profile data in repeater-info.json

| Repeater | Locations | Antennas | Receiver entries in `rx` | Receivers in `rxlist` | Transmitters in `txlist` |
| --- | --- | --- | --- | --- | --- |
| PI2NOS | 27 | 28 | 60 | 46 | 7 |
| PI3UTR | 19 | 19 | 49 | 42 | 5 |

### PI2NOS

#### PI2NOS receivers

- `Rx_Rjv` is reported in live voter state but is absent from `rx` and
  `location`/`antenna`.
- Missing `antenna` field: `Rx_Lpk_DMR`, `Rx_Rsd_FM`, `Rx_Rsd_C4FM`,
  `Rx_Rsd_DMR`, `70cm-C4FM`, `70cm-DMR`.
- `GoesH` lacks `location` and `type` and is not in `rxlist`.
- Not in `rxlist`: `Rx_Lpk`, `Rx_LpkD`, `Rx_Asd`, `Rx_Gnt`, `Rx_Wor`, `Rx_Lls`,
  `Rx_Kp`, `Rx_Ems`, `Rx_Std`, `Rx_Rie`, `Rx_Nm`, `Rx_Bd`, `Rx_Porto`.

#### PI2NOS antennas

- Referenced but undefined: `TilburgM` (`Rx_Tbg_C4FM`; `Tilburg` exists),
  `Amsterdam` (`Rx_Asd`), `Gent` (`Rx_Gnt`), `pi2nos` (`Tx_Stream`).

#### PI2NOS locations

- Placeholder `unknown.jpg`: `pi2nos`, `Almere`.
- No `map.imageUrl`: `Geertruidenberg`, `Roosendaal`, `Test`.
- Referenced but undefined locations: `Amsterdam` (`Rx_Asd`), `Gent` (`Rx_Gnt`).

### PI3UTR

#### PI3UTR receivers

- `Rx_Rjv` is reported in live voter state but is absent from `rx` and
  `location`/`antenna`.
- Missing `antenna` field: `Rx_Lpk_DMR`, `Rx_Rsd_FM`, `Rx_Rsd_C4FM`,
  `Rx_Rsd_DMR`, `Rx_Lls_FM`, `Rx_Lls_C4FM`, `Rx_Lls_DMR`, `70cm-C4FM`,
  `70cm-DMR`, `70cm-F`, `70cm-D`.
- Not in `rxlist`: `Rx_Lpk`, `Rx_Utr`, `Rx_Gs`, `Rx_Wor`, `Rx_Kp`, `70cm-F`,
  `70cm-D`.

#### PI3UTR transmitters

- `Tx_Smd`: `coverage.setList` has `pi2nos` but `set` has only `pi3utr`, so no
  coverage set matches.
- `Tx_Gs`: `coverage` has `bounds` only; `setList` and `set` are absent.
- `Tx_Stream` (`audiostream`): `antenna`, `location`, and `map` are absent.

#### PI3UTR locations

- Placeholder `unknown.jpg`: `Almere`.
- No `map.imageUrl`: `PI4Z`, `Geertruidenberg`, `Test`, `Roosendaal`,
  `Lelystad`.
