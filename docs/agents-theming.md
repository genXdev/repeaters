# Agent guide — Theming and styles

Read this guide when the task or question touches colors, theme selection,
component styles, CSS custom properties, or canvas/Google Maps restyling.

- All UI colors live in CSS custom properties in
  `src/typescript/RepeaterStyles.ts`. Default theme is `dark` (dark grey palette
  matching the current site). The opt-in `pc7x-blue` theme restores the old
  PC7X blue/light palette and old Google Map styles. The theme switch is a menu
  item in the layers/plugins menu, persisted in `localStorage` under
  `repeaters.theme`.
- Use `src/typescript/RepeaterTheme.ts`: `getRepeaterTheme`, `setRepeaterTheme`,
  `applyRepeaterTheme`, `getRepeaterThemeColor`, and `RepeaterThemeEventName`.
  Components that draw to canvas or pass colors to Google Maps must listen for
  `repeater-theme-changed` and redraw/restyle.
- Do not add hardcoded colors to component CSS; add or use a token instead.
- Keep old component styles in line with the old PC7X look where required.
- Signal presenter colors are intentionally the old presenter palettes; do not
  replace them with generic theme colors unless asked. See
  [feature-signal-presenters.md](./feature-signal-presenters.md).
- Map style/theme refresh constraints are in
  [agents-google-maps.md](./agents-google-maps.md).
