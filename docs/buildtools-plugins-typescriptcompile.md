# GenXdev.PWA — TypescriptCompile

Part of the [GenXdev.PWA reference](./buildtools.md).

Compiles TypeScript, Web Workers, Service Workers, and AssemblyScript
WebAssembly modules. Add one plugin instance for each compilation target.

In this repository,
[`projects/repeaters/.defaults-config/.PWA-configuration.json`](../projects/repeaters/.defaults-config/.PWA-configuration.json)
configures a `TypeScript` instance for
[`src/typescript/main.tsx`](../projects/repeaters/src/typescript/main.tsx) with
the custom JSX factory `h`, a `ServiceWorker` instance for
[`src/serviceworker/serviceworker.ts`](../projects/repeaters/src/serviceworker/serviceworker.ts),
and a `WebWorker` instance for
[`src/apiworker/apiworker.ts`](../projects/repeaters/src/apiworker/apiworker.ts).
See
[buildtools.md](./buildtools.md#plugins) for the plugin
configuration rules.

## Contents

- [Configuration](#configuration)
- [Shared source deployment modes](#shared-source-deployment-modes)
- [Behavior](#behavior)
- [See Also](#see-also)

## Configuration

| Option | Type | Default | Purpose |
|---|---|---|---|
| `Target` | string | `"TypeScript"` | `TypeScript`, `WebWorker`, `ServiceWorker`, or `WebAssembly`. |
| `SourceFolder` | string | required | Source folder relative to `SourceFolderName`. Must be set. |
| `CommonSharedRelativePath` | string | `null` | Path from this `SourceFolder` to a shared source folder, as written in source imports (for example `../../../../shared/typescript/`). Used for shared `.d.ts` inclusion and output relocation. |
| `CommonSharedRelativeTargetPath` | string | `null` | Target shared folder relative to the output `SourceFolderName` (for example `../shared/`). Required to deploy shared files. |
| `CommonSharedDeploymentOptimized` | string | `"FoldersWithUsedSourceFiles"` | How shared files are copied in optimized builds: `None`, `UsedSourceFilesOnly`, `FoldersWithUsedSourceFiles`, or `All`. |
| `CommonSharedDeploymentUnOptimized` | string | `"FoldersWithUsedSourceFiles"` | How shared files are copied in unoptimized builds. |
| `RelativeEntryPointLocation` | string | `null` | Entry point relative to `SourceFolder`. Required to produce an optimized esbuild bundle. Leave empty to skip bundling for this instance. |
| `BundleFileName` | string | `null` | Bundle output name without `.js`. Resolution order: this value, then (for worker/service worker) the `SourceFolder` name, then `AppMetaData.AppFileName`, then the `SourceFolder` name. |
| `AdditionalEsBuildParams` | string[] | `[]` | Extra arguments appended to the esbuild bundle command in optimized builds. |
| `AddBundleSourceMaps` | bool | `false` | Adds `--sourcemap` to the esbuild bundle command. |
| `JsxRuntime` | string | `"React"` | `React` or `Custom`. `React` uses `React.createElement`. `Custom` uses the configured JSX factory and fragment factory. |
| `JsxFactory` | string | `null` (falls back to `h`) | JSX factory function for `Custom` runtime. |
| `JsxFragmentFactory` | string | `null` (falls back to `Fragment`) | JSX fragment factory for `Custom` runtime. |
| `AdditionalTscParams` | string[] | `[]` | Extra arguments appended to the `tsc` command. |
| `AdditionalAscParams` | string[] | `[]` | Extra arguments appended to the AssemblyScript `asc` command. |
| `EmitTscSourceMapsInOptimize` | bool | `false` | Keeps TypeScript emitted source files and source maps eligible for deployment in optimized builds. |
| `EmitWasmSourceMapsInOptimize` | bool | `false` | Adds `--sourceMap` to `asc` in optimized builds. Unoptimized WebAssembly builds always emit source maps. |

## Shared source deployment modes

| Mode | Behavior |
|---|---|
| `None` | Do not deploy shared files. Compiled JavaScript from shared sources is still handled by compilation when emitted. |
| `UsedSourceFilesOnly` | Deploy only individual shared source files that are used by the compilation. Non-code companion files are not copied. |
| `FoldersWithUsedSourceFiles` | Deploy full folders that contain at least one used shared source file. |
| `All` | Deploy every included file in the shared folder. |

When several TypeScript plugin instances use the same shared path and target,
`CommonSharedDeployment*` is merged to the most inclusive mode.

## Behavior

- The compiler runs inside `<ProjectRoot>/<SourceFolderName>/<SourceFolder>`.
- A `tsconfig.json` is created in that folder if none exists. Existing
  `tsconfig.json` files are left alone and are not copied to the output.
- Generated TypeScript config uses `DOM` and `ESNext` libraries for `TypeScript`
  targets, and `ScriptHost`, `WebWorker`, and `ESNext` for worker and service
  worker targets.
- With `JsxRuntime: "Custom"`, `jsxFactory` and `jsxFragmentFactory` are written
  to `tsconfig.json` and `types` is cleared so React's global JSX types do not
  interfere. The same factory names are passed to esbuild in optimized builds.
- Before compiling, stale `.js`/`.js.map` files next to `.ts`/`.tsx` sources are
  deleted.
- Unoptimized build: `tsc` emits to a temporary output folder, then the emitted
  files are relocated to `<Output>/<SourceFolderName>/<SourceFolder>/...`.
- Optimized build: `tsc` checks and emits in place. If
  `RelativeEntryPointLocation` is set, `esbuild` bundles that entry point into
  `<Output>/<AssetsFolderName>/<ScriptAssetsFolderName>/<bundle>.js` with
  `--bundle --minify --format=esm`. Packages from `packages.json` whose bundle
  target is not `Integrated` are passed as esbuild externals.
- For `WebAssembly` targets, `asc` compiles `module.ts` to
  `<Output>/<AssetsFolderName>/<ScriptAssetsFolderName>/<SourceFolder>.wasm`
  and `<SourceFolder>.wat`.
- The first `TypeScript` target plugin writes `WorkerLocations.ts` into its
  source folder. It exports getters for all `WebWorker`, `ServiceWorker`, and
  `WebAssembly` targets and is used by generated application configuration.
- `PWAMetaPlugin` writes `ApplicationConfiguration.ts` into the first
  `TypeScript` source folder.

## See Also

- [GenXdev.PWA](./buildtools.md) — module overview and build configuration
- [PWAMetaPlugin](./buildtools-plugins-pwa-meta.md) — application configuration and metadata generation
- [PWAStyleBundlerPlugin](./buildtools-plugins-pwa-stylebundler.md) — CSS bundling
- [feature-plugin-timeline.md](./feature-plugin-timeline.md) — timeline client and worker behavior
- [feature-plugins.md](./feature-plugins.md) — map plugin behavior
