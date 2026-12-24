# Agent guide — Theming and styles

Read this guide when the task or question touches colors, theme selection,
component styles, CSS custom properties, or canvas/Google Maps restyling.

## Contents

- [Theme and styling rules](#theme-and-styling-rules)

## Theme and styling rules

- All UI colors live in CSS custom properties in
  [`RepeaterStyles.ts`](../projects/repeaters/src/typescript/RepeaterStyles.ts).
  Default theme is `dark` (dark grey palette matching the current site). The
  opt-in `pc7x-blue` theme restores the old PC7X blue/light palette and old
  Google Map styles. The theme switch is a menu item in the layers/plugins
  menu, persisted in `localStorage` under `repeaters.theme`.
- Use
  [`RepeaterTheme.ts`](../projects/repeaters/src/typescript/RepeaterTheme.ts)
  for theme access and updates. Components that render colors or canvas/map
  styles must respond to theme changes.
- Do not add hardcoded colors to component CSS; add or use a token instead.
- Keep component styles in line with the documented visual design where
  required.
- Preserve documented legacy palette exceptions unless the task explicitly
  asks to modernize them. See
  [feature-plugin-receiver-bars.md](./feature-plugin-receiver-bars.md) and
  [feature-plugin-receiver-circles.md](./feature-plugin-receiver-circles.md).
- Map style/theme refresh constraints are in
  [agents-google-maps.md](./agents-google-maps.md).
