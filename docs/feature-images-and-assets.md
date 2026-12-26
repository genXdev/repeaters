# Feature — Images and assets

## Contents

- [Build-time asset references](#build-time-asset-references)
- [Image manifest and runtime profile data](#image-manifest-and-runtime-profile-data)
- [Missing images](#missing-images)

## Build-time asset references

- During `PostProcessing`, `PWAAssetsDeployment` renames deployable assets to
  cache-busted filenames. It also scans built output files and rewrites
  references that point to those relocated files.
- The content rewrite handles double-quoted path strings in `.js`, `.ts`,
  `.tsx`, `.map`, `.json`, `.html`, and unoptimized `.css` files; optimized CSS
  uses `url(...)` rewriting instead.
- Therefore a direct double-quoted reference in built content, such as
  `"assets/images/someimage.jpeg"`, is automatically updated to the renamed
  cache-busted path and works without an `image-manifest.json` entry.
- Use double quotes for direct asset-path strings in build content.
  Single-quoted strings are not rewritten by the build content pass.
- Do not hand-build cache-busted URLs. Use normal double-quoted asset paths in
  build-time content or resolve runtime/profile image names through
  `RepeaterImageResolver`.

## Image manifest and runtime profile data

- External runtime profile data (`repeater-info.json`) is fetched at runtime and
  can reference image assets by logical file names for station/location images,
  coverage maps, overlays, and other profile images. Those external names are
  not visible to the build-time reference rewriter.
- `assets/images/image-manifest.json` maps those logical image names to the
  deployed, cache-busted paths. It is generated during pre-deployment
  (`-Deploy`) by
  [`.powershell/7_PreDeployment.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.powershell/7_PreDeployment.ps1)
  from the files in:
  - `assets/images/` → `images`
  - `assets/images/stations/` → `stations`
  - `assets/images/coveragemaps/` → `coveragemaps`
- `loadRepeaterImageManifest` fetches `assets/images/image-manifest.json` from
  the application root without caching; if the manifest is missing or cannot be
  loaded, it treats the manifest as empty.
- `RepeaterImageResolver` strips any directory from a requested name and looks
  up the basename case-insensitively within its category (root images, stations,
  or coverage maps). `tryResolve` returns `null` when no mapping exists;
  `resolve`/`resolveRootImage` apply fallback behavior.
- `RepeaterProfileService.resolve` resolves profile image URLs through
  `RepeaterImageResolver`; profile location and coverage images are only mapped
  when the corresponding manifest entry exists. Corrected runtime image names
  are supplied through `profileOverrides` in `repeaters.json`. See
  [feature-repeater-profile-data.md](./feature-repeater-profile-data.md).
- Never edit `assets/images/image-manifest.json` by hand; see
  [agents-build-and-validation.md](./agents-build-and-validation.md#generated-files).

## Missing images

- Missing coverage map or location images should not be requested or fabricated;
  leave them unresolved and let the UI omit them.
- SVG-map icons must use a `data:` URI, not a raw `<svg>` string.
- Resolve images through `RepeaterImageResolver` / the image manifest for
  runtime/profile names; do not hand-build asset URLs.
