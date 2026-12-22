# Feature — Repeater profile data

Runtime repeater profile data describes sites, receivers, overlays, and
translations for the PWA. It is separate from the deployment profile system,
which configures how the app is built and deployed
([GenXdev.PWA-deployment-plugin.md](./GenXdev.PWA-deployment-plugin.md)).

## Source and resolution

- Repeater profile data comes from `repeater-info.json` (live endpoint:
  `/repeater-info.json` or `/pi3utr/repeater-info.json`).
- Do not hardcode profile data, coordinates, overlays, or translations in
  TypeScript. Use `profile.raw` fields and resolved profile helpers.
- `profileOverrides` in `repeaters.json` is only for data that the upstream
  profile no longer carries. Example: `map.aprs.relocations` for the Curacao /
  Aruba / Bonaire overlay relocation.
- `RepeaterProfileService.resolve` merges `profileOverrides` with
  `deepMergeProfile` and resolves image URLs through `RepeaterImageResolver`.
- Coverage maps absent from the image manifest are omitted; do not fabricate
  missing asset URLs. See
  [feature-images-and-assets.md](./feature-images-and-assets.md).
- The tracked registry template and generated runtime registry are described in
  [README.md](./README.md#project-files) and
  [GenXdev.PWA-deployment-plugin.md](./GenXdev.PWA-deployment-plugin.md#48-runtime-api-definitions-repeatersjson).
