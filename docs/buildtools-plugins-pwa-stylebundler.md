# GenXdev.PWA — PWAStyleBundlerPlugin

Part of the [GenXdev.PWA reference](./buildtools.md).

Bundles CSS and formats output CSS/HTML.

In this repository,
[`projects/repeaters/.defaults-config/.PWA-configuration.json`](../projects/repeaters/.defaults-config/.PWA-configuration.json)
configures bundles for `src\typescript` and
`..\..\shared\typescript\`:

```json
{
  "Bundles": [
    { "SourceRoot": "src\\typescript", "Name": "repeaters" },
    { "SourceRoot": "..\\..\\shared\\typescript\\", "Name": "shared" }
  ]
}
```

## Contents

- [Configuration](#configuration)
- [Behavior](#behavior)
- [See Also](#see-also)

## Configuration

| Option | Type | Default | Purpose |
|---|---|---|---|
| `Bundles` | object[] | required | At least one entry is required. |
| `AdditionalEsBuildParams` | string[] | `[]` | Extra arguments appended to the optimized esbuild CSS command. |
| `AdditionalPrettierCssParams` | string[] | `[]` | Extra arguments appended to Prettier for output CSS files. |
| `AdditionalPrettierHtmlParams` | string[] | `[]` | Extra arguments appended to Prettier for output HTML files. |

Each bundle entry:

| Option | Type | Purpose |
|---|---|---|
| `SourceRoot` | string | Folder relative to the project root. Must be set. |
| `Name` | string | Bundle name without `.css`. Must be set. |

## Behavior

- Optimized build:
  - All `*.css` files under each `SourceRoot`, recursively, are sorted by full
    path and concatenated. Each file is preceded by a `/* relative/path */`
    comment.
  - The result is minified with esbuild to
    `<Output>/<AssetsFolderName>/<StyleAssetsFolderName>/<Name>.css`.
  - In `PostCopy`, `PWAAssetsDeployment` rewrites local stylesheet links in
    deployed HTML pages that resolve inside a configured bundle root to the
    corresponding bundle stylesheet. If multiple source stylesheets map to the
    same bundle, the bundle link is emitted once per page.
- Unoptimized build:
  - If `PWAAssetsDeployment` is present, each deployed HTML page's local
    stylesheet links are concatenated into
    `<Output>/<AssetsFolderName>/<StyleAssetsFolderName>/<page path with _>.css`
    and the page is rewritten to link that single file.
  - After that, Prettier formats every `.css` and `.html` file in the output
    folder in place, using the configured additional Prettier arguments.
- An empty `SourceRoot` or empty `Name` stops the build. A missing `SourceRoot`
  folder fails the bundle. No matching `.css` files emits a warning.

## See Also

- [GenXdev.PWA](./buildtools.md) — module overview and build configuration
- [TypescriptCompile](./buildtools-plugins-typescriptcompile.md) — TypeScript compilation
- [PWAAssetsDeployment](./buildtools-plugins-pwa-assetsdeployment.md) — stylesheet link rewriting and asset deployment
