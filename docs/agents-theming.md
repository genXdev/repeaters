# Agent guide — Theming and styles

Read this guide when the task or question touches colors, theme selection,
component styles, CSS custom properties, or canvas/map restyling.

## Contents

- [Theme and styling rules](#theme-and-styling-rules)

## Theme and styling rules

- All UI colors live in CSS custom properties in
  [`RepeaterStyles.ts`](../projects/repeaters/src/typescript/theming/RepeaterStyles.ts).
  The default theme follows `prefers-color-scheme`: `dark` (dark grey palette
  matching the current site) when dark is preferred, otherwise `positron`. An
  explicit stored choice overrides the OS/browser preference. The theme list in
  the Settings menu contains `dark`, `positron`, `bright`, `liberty`,
  `openfreemap-dark`, `fiord`, and `pc7x-blue`. The `pc7x-blue`
  theme restores the old PC7X blue/light palette and old Google Map styles;
  the other OpenFreeMap-derived themes follow their basemap palettes. Each theme
  also defines `--repeater-color-curacao-*` tokens matching Wim's Curacao inset
  palette and `--repeater-color-rx-circle` for receiver circle outlines
  (white on `dark`, `openfreemap-dark`, `fiord`, and `pc7x-blue`; black on
  `positron`, `bright`, and `liberty`). Google map styles live in
  [`GoogleMapStyles.ts`](../projects/repeaters/src/typescript/maps/GoogleMapStyles.ts)
  and MapLibre/OpenFreeMap style mapping and restyles live in
  [`MapLibreMapStyles.ts`](../projects/repeaters/src/typescript/maps/MapLibreMapStyles.ts).
  The selected theme is persisted in `localStorage` under `repeaters.theme`.
  The site-info sidebar background uses each theme's
  `--repeater-color-site-info-bg-top` and
  `--repeater-color-site-info-bg-bottom` gradient tokens. Its smart receiver
  list uses `--repeater-color-site-info-receiver-list-text` and
  `--repeater-color-site-info-receiver-list-text-shadow`; the active receiver
  row uses `--repeater-color-site-info-column-selected` as its background.
- Use
  [`RepeaterTheme.ts`](../projects/repeaters/src/typescript/theming/RepeaterTheme.ts)
  for theme access, theme metadata (`RepeaterThemes`), dark-theme checks, and
  updates. Components that render colors or canvas/map styles must respond to
  theme changes.
- Do not add hardcoded colors to component CSS; add or use a token instead.
  Fixed map-data symbology colors, such as HAMNET RSSI colors, may live as
  named constants in the owning plugin.
- Keep component styles in line with the documented visual design where
  required.
- Preserve documented legacy palette exceptions unless the task explicitly
  asks to modernize them. See
  [feature-plugin-receiver-bars.md](./feature-plugin-receiver-bars.md) and
  [feature-plugin-receiver-circles.md](./feature-plugin-receiver-circles.md).
- Map style/theme refresh constraints are in
  [agents-google-maps.md](./agents-google-maps.md).
