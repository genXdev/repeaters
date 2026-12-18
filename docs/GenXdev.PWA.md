# GenXdev.PWA Build Configuration Reference

This document describes the build options for `.PWA-configuration.json` used by
the `GenXdev.PWA` PowerShell module. It covers the build plugins used by the
Repeaters project:

- `CustomPowerShellPlugin`
- `TypescriptCompile`
- `PWAStyleBundlerPlugin`
- `PWAMetaPlugin`
- `PWAAssetsDeployment`

The DataStore plugin is not covered and is not used by this project.

## Configuration file

The build reads `.PWA-configuration.json` from the project folder. The file is
JSON. Property names are case-insensitive in the loader, but this document uses
the canonical casing shown in the Repeaters configuration.

A project is built with `Build-PWAProject`:

```powershell
Build-PWAProject -Name .\projects\repeaters
Build-PWAProject -Name .\projects\repeaters -Optimized
Build-PWAProject -Name .\projects\repeaters -Unoptimized -Deploy
```

### Build modes

- **Unoptimized build**: TypeScript is compiled with `tsc` and emitted as normal
  JavaScript modules. The output contains the deployed source tree. Styles are
  bundled per page and formatted with Prettier.
- **Optimized build**: TypeScript entry points are bundled and minified with
  `esbuild`. All CSS files in each configured style bundle are concatenated,
  minified, and referenced through one stylesheet per bundle. Source files are
  removed from the output unless source maps are explicitly kept.
- `-Optimized` forces an optimized build.
- `-Unoptimized` forces an unoptimized build.
- Without either switch, the root `Optimize` property selects the mode.

### Build phases

Plugins run in the order they are listed in `Plugins`. The build calls each
plugin for every phase:

1. `EnsureToolChain` - tool discovery and preparation.
2. `PreProcessing` - generated inputs and build configuration.
3. For each project:
   1. `Compilation`
   2. `PostCompilation`
   3. `CopyToOutput`
   4. `PostCopy`
   5. `PostProcessing`
4. When `-Deploy` is specified:
   1. `PreDeployment`
   2. `Deployment`
   3. `PostDeployment`

Plugin order therefore matters. For example, `PWAStyleBundlerPlugin` must be
listed before `PWAAssetsDeployment` if optimized stylesheet links should be
rewritten.

## Root options

These properties are at the top level of `.PWA-configuration.json`.

| Option | Type | Default | Purpose |
|---|---|---|---|
| `ProjectName` | string | `"unnamed"` | Project name used in logs, generated `ApplicationConfiguration.ts`, and build tool labels. |
| `SolutionRootFolder` | string | `"..\\.."` | Solution root, relative to the project folder. Shared sources and solution build hooks are resolved from here. |
| `ProjectRootFolder` | string | `".\\"` | Project root, relative to the configuration folder. Usually left as `".\\"`. |
| `Optimize` | bool | `false` | Default build mode. Overridden by the `-Optimized` or `-Unoptimized` command-line switches. |
| `Obfuscate` | bool | `false` | Passed to custom PowerShell hooks as `$Obfuscate`. The built-in plugins documented here do not obfuscate code themselves. |
| `LoggingEnabledOptimized` | bool | `true` | Value of the `ApplicationLogEnabled` replacement token in optimized builds. |
| `LoggingEnabledUnOptimized` | bool | `true` | Value of the `ApplicationLogEnabled` replacement token in unoptimized builds. |
| `LoggingCategoryFlagsOptimized` | string/bitmask | `"Exceptions"` | Value of the `ApplicationLogCategoryFlags` replacement token in optimized builds. |
| `LoggingCategoryFlagsUnOptimized` | string/bitmask | `"All"` | Value of the `ApplicationLogCategoryFlags` replacement token in unoptimized builds. |
| `ErrorOutput` | string | `"TSC"` | Format for compiler and tool errors: `Pretty`, `Json`, `TSC`, or `Quiet`. |
| `SuccessOutput` | string | `"Pretty"` | Format for compiler and tool success messages: `Pretty`, `Json`, or `Quiet`. |
| `FileIncludes` | string[] | `[]` | Glob patterns of project files to deploy. Empty means all files are initially included. |
| `FileExcludes` | string[] | `[]` | Glob patterns of project files to exclude from deployment. Exclude wins over include. |
| `ExtraFileExcludesOptimized` | string[] | `[]` | Extra exclusion globs that apply only to optimized builds. |
| `Plugins` | object[] | required | Ordered list of build plugin instances. See [Plugins](#plugins). |
| `NpmPackageOverrides` | object | `{}` | Per-project map of package name to bundle target: `DontBundle`, `Standalone`, or `Integrated`. Merged over the solution `packages.json` catalog. |
| `SourceFolderName` | string | `"src"` | Name of the source folder under the project root. TypeScript `SourceFolder` values are relative to this folder. |
| `ProjectRelativeOutputPath` | string | `"..\\..\\build"` | Output root, relative to the project root. The final output folder is `<ProjectRootFolder>/<ProjectRelativeOutputPath>/<project path relative to SolutionRootFolder>`. |
| `AssetsFolderName` | string | `"assets"` | Asset folder below the output folder. |
| `ImageAssetsFolderName` | string | `"images"` | Image subfolder below `AssetsFolderName`. |
| `StyleAssetsFolderName` | string | `"styles"` | Stylesheet bundle subfolder below `AssetsFolderName`. |
| `AudioAssetsFolderName` | string | `"audio"` | Audio asset subfolder below `AssetsFolderName`. |
| `DataAssetsFolderName` | string | `"data"` | Data asset subfolder below `AssetsFolderName`. |
| `ScriptAssetsFolderName` | string | `"scripts"` | Script and WebAssembly asset subfolder below `AssetsFolderName`. |
| `ScriptBundleAssetsFolderName` | string | `"scripts"` | Script bundle subfolder below `AssetsFolderName`. |
| `FixedFilenames` | string[] | see below | Output file names that never receive a content-hashed file name. |
| `HttpServerFileList` | string[] | `["web.config", ".htaccess"]` | Server-only file names that are excluded from content hashing and from the service worker pre-cache list. |

Default `FixedFilenames`:

```json
[
  "robots.txt",
  "serviceworker.js",
  ".htaccess",
  "web.config",
  "favicon.ico",
  "index.html",
  "index.json",
  "index.js"
]
```

A fixed name without path separators or wildcards matches that file name in any
output folder. An entry with a path separator or wildcard is matched as a
project-relative glob.

### File inclusion and exclusion

All deployment copies start from the project root. Include and exclude patterns
are matched against the path relative to the project root, using backslashes.

- `*` matches any sequence of characters, including path separators.
- `?` matches one character.
- Patterns are anchored to the whole relative path.
- If `FileIncludes` is empty, all files are included unless excluded.
- Exclusions always take priority over inclusions.

The build always adds these baseline exclusions:

```text
.PWA-configuration.json
*.PWA-configuration.json
.gitignore
.git*
package.json
packages.json
package-lock.json
.vscode\*
.vs\*
.copilot\*
.claude\*
node_modules\*
Thumbs.db
*.no
tsconfig*
tslint.json
```

`PWAAssetsDeployment` adds `.gitignore` and `.PWA-configuration.json`.
`CustomPowerShellPlugin` excludes its configured hook folders. TypeScript
plugins add exclusions for compiled output and source-map files as needed. The
metadata plugin excludes its generated image template files.

### Logging category flags

`LoggingCategoryFlagsOptimized` and `LoggingCategoryFlagsUnOptimized` are bit
flags. The numeric value is written into the `ApplicationLogCategoryFlags`
replacement token.

| Flag | Value |
|---|---:|
| `None` | 0 |
| `Exceptions` | 1 |
| `Performance` | 2 |
| `HandlerFlow` | 4 |
| `ProgramFlow` | 8 |
| `DatabaseFlow` | 16 |
| `AuthenticationFlow` | 32 |
| `SyncDataFlow` | 64 |
| `ViewQueryFlow` | 128 |
| `All` | 255 |

## Plugins

Each entry in `Plugins` has this shape:

```json
{
  "PluginName": "PWAMetaPlugin",
  "PluginPublisher": "GenXdev",
  "PluginVersion": "1.0.0.0",
  "PluginConfiguration": {}
}
```

| Field | Purpose |
|---|---|
| `PluginName` | Plugin name. Case-insensitive. |
| `PluginPublisher` | Plugin publisher. Use `GenXdev` for the plugins in this module. |
| `PluginVersion` | Optional exact version. If omitted, the highest available version is used. |
| `PluginConfiguration` | Plugin-specific configuration object. If omitted or `null`, the plugin uses its default configuration. |

Unknown configuration properties are ignored and reported as build warnings. A
missing required property stops the build with an error.

## CustomPowerShellPlugin

Runs PowerShell hook scripts at every build phase.

### Configuration

| Option | Type | Default | Purpose |
|---|---|---|---|
| `SolutionScriptFolder` | string | `"buildscripts"` | Hook folder relative to `SolutionRootFolder`. |
| `ProjectScriptFolder` | string | `".powershell"` | Hook folder relative to `ProjectRootFolder`. |

Set both folders to non-empty values when project hooks are used. The build
checks the project hook folder first for each step. If a matching project hook
exists, it runs and the solution hook for that step is skipped.

Solution hooks that are missing are created as empty scaffold files on first
run. An untouched scaffold is skipped. Project hook files are not scaffolded.
Both hook folders are excluded from the copied output.

### Hook files

Hook scripts are found by fixed file name:

| File | Build phase | Execution |
|---|---|---|
| `0_EnsureToolChain.ps1` | `EnsureToolChain` | In process |
| `1_PreProcessing.ps1` | `PreProcessing` | In process |
| `2_Compilation.ps1` | `Compilation` | Out of process |
| `3_PostCompilation.ps1` | `PostCompilation` | Out of process |
| `4_CopyToOutput.ps1` | `CopyToOutput` | Out of process |
| `5_PostCopy.ps1` | `PostCopy` | Out of process |
| `6_PostProcessing.ps1` | `PostProcessing` | Out of process |
| `7_PreDeployment.ps1` | `PreDeployment` | In process |
| `8_Deployment.ps1` | `Deployment` | In process |
| `9_PostDeployment.ps1` | `PostDeployment` | In process |

In-process hooks receive:

```powershell
param($State, $PluginConfiguration)
```

`$State` is the typed build state and `$PluginConfiguration` is the typed
`CustomPowerShellPluginConfiguration` object.

Out-of-process hooks run in a new `pwsh -NoProfile` process with these named
parameters:

- `SolutionRootFolder`, `ProjectRootFolder`, `ProjectRelativeOutputPath`
- `SourceFolderName`
- `AssetsFolderName`, `ImageAssetsFolderName`, `StyleAssetsFolderName`,
  `AudioAssetsFolderName`, `DataAssetsFolderName`, `ScriptAssetsFolderName`,
  `ScriptBundleAssetsFolderName`
- `ProjectName`, `Optimize`, `Obfuscate`

A non-zero exit code from an out-of-process hook fails the build. Load the full
configuration inside the hook if it needs settings beyond these parameters.

## TypescriptCompile

Compiles TypeScript, Web Workers, Service Workers, and AssemblyScript
WebAssembly modules. Add one plugin instance for each compilation target.

### Configuration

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

### Shared source deployment modes

| Mode | Behavior |
|---|---|
| `None` | Do not deploy shared files. Compiled JavaScript from shared sources is still handled by compilation when emitted. |
| `UsedSourceFilesOnly` | Deploy only individual shared source files that are used by the compilation. Non-code companion files are not copied. |
| `FoldersWithUsedSourceFiles` | Deploy full folders that contain at least one used shared source file. |
| `All` | Deploy every included file in the shared folder. |

When several TypeScript plugin instances use the same shared path and target,
`CommonSharedDeployment*` is merged to the most inclusive mode.

### Behavior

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

## PWAStyleBundlerPlugin

Bundles CSS and formats output CSS/HTML.

### Configuration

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

### Behavior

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

## PWAMetaPlugin

Generates application images, web app manifest, service worker configuration,
metadata, HTML `<head>` tags, oEmbed files, origin association files, and web
server configuration.

### Top-level configuration

| Option | Type | Default | Purpose |
|---|---|---|---|
| `AppMetaData` | object | required | Application identity and URL metadata. Must be present. |
| `ServiceWorker` | object | defaults | Runtime service worker and wake-lock configuration. |
| `ScopeExtensions` | string[] | `[]` | Origins added to `scope_extensions` in the web manifest. Each entry must be an absolute URI. Written as `{ "type": "origin", "origin": "..." }` with trailing slash removed. |
| `AssociatedWebAppsOptimized` | string[] | `[]` | Web app identities written to `.well-known/web-app-origin-association/index.json` for optimized builds. Entries receive `https://` if missing and have trailing slashes removed. |
| `AssociatedWebAppsUnoptimized` | string[] | `[]` | Same, used for unoptimized builds. |
| `AdditionalImageFolders` | object[] | `[]` | Extra image folders to generate. |
| `Features` | object | defaults | Feature switches for images, HTML tags, and web server files. |
| `WebServer` | object | defaults | IIS `web.config` and Apache `.htaccess` generation. |
| `Viewport` | object | defaults | Viewport meta tag. |
| `ThemeColors` | object | disabled | Light/dark `theme-color` meta tags. |
| `StructuredData` | object | disabled | Schema.org JSON-LD structured data. |
| `ManifestExtensions` | object | enabled | Manifest `id`, `display`, and `display_override`. |
| `OEmbed` | object[] | `[]` | oEmbed discovery, endpoint JSON, and thumbnail settings. |
| `AdditionalPages` | object[] | `[]` | Per-page metadata overrides for additional HTML documents. |
| `Referrer` | string | `"strict-origin-when-cross-origin"` | Referrer policy meta tag. |
| `ColorScheme` | string | `"light dark"` | Color scheme meta tag. |
| `FormatDetection` | object | defaults | Format detection meta tag. |
| `AppleWebApp` | object | defaults | iOS/home screen meta tags. |
| `ResourceHints` | object | disabled | Preload/preconnect/DNS-prefetch/modulepreload link tags. |
| `OpenGraph` | object | defaults | Extra Open Graph fields. |
| `TwitterCard` | object | defaults | Extra Twitter/X card fields. |

The plugin requires `AppMetaData`. It warns when `SiteUrlOptimized` is empty,
when both `SiteName` and `ShortName` are empty, when `AppManifestFileName` is
empty, or when an enabled oEmbed entry has neither `Endpoint` nor
`EndpointPath`.

### Generated outputs

During preprocessing, the plugin writes `ApplicationConfiguration.ts` into the
first TypeScript target's source folder:

```ts
export const ApplicationConfiguration = {
    AutoReloadOnServiceWorkerUpdate: ...,
    KeepWakelock: ...,
    AutoInstall: ...,
    Scope: "...",
    ProjectName: "...",
    ServiceWorkerUrl: WorkerLocations.<service worker key>
};
```

During post-compilation, it generates:

- image assets under `<ProjectRoot>/<AssetsFolderName>/<ImageAssetsFolderName>/<folder>/`
- `<ProjectRoot>/<AppManifestFileName>` (default `pwa.webmanifest`)
- `.well-known/web-app-origin-association/index.json`
- oEmbed JSON files under their `EndpointPath`
- source-tree `web.config` when enabled
- source-tree `.htaccess` when enabled

During post-copy, it rewrites `<head>` in the output `index.html` and in output
HTML pages matched by `AdditionalPages`.

During post-processing, it registers replacement tokens and cache-busted URLs
for images/oEmbed, and performs the local-to-site application root replacement
when appropriate. During pre-deployment, it regenerates `web.config` and
`.htaccess` directly in the output folder.

### Application root and `-KeepProjectsBased`

The application root is `/` in a normal build. With `-KeepProjectsBased`, the
application root is the project's path below the output root, for example
`/projects/repeaters/`.

The application root is used for:

- the generated `<base href>` in HTML
- `start_url` and `scope` in the web app manifest
- the default `ServiceWorker.Scope`
- `WorkerLocations` URLs

`VirtualDir` is appended to the application root for manifest URLs, canonical
URLs, and absolute asset URLs. It is normalized with leading and trailing
slashes when needed; an empty value means no virtual directory.

### ApplicationConfiguration and ServiceWorker options

| Option | Type | Default | Purpose |
|---|---|---|---|
| `AutoReloadOnServiceWorkerUpdate` | bool | `true` | Reload the page when a new service worker activates. |
| `KeepWakelock` | bool | `true` | Keep the screen awake using the Wake Lock API. |
| `AutoInstall` | bool | `false` | Enable automatic install prompt support in the generated configuration. |
| `Scope` | string | `""` | Service worker scope. Empty derives the application root. |

### AppMetaData options

| Option | Type | Default | Purpose |
|---|---|---|---|
| `Robots` | object | index/follow | Search engine directives. See [Robots](#robots). |
| `SiteUrlOptimized` | string | `null` | Public base URL for optimized builds and canonical/Open Graph/absolute URL generation. |
| `SiteUrlUnoptimized` | string | `null` | Public base URL for the unoptimized deployment flavour. Used as the host source for the `www` redirect in unoptimized builds. |
| `AppFileName` | string | `null` | Application file name used as the fallback optimized bundle name. |
| `AppManifestFileName` | string | `"pwa.webmanifest"` | Web app manifest file name, written in the project root and linked from HTML. An empty value disables manifest generation and linking. |
| `ContentSecurityPolicyOptimized` | string | `null` | CSP header value written to generated server configuration for optimized builds. |
| `ContentSecurityPolicyUnoptimized` | string | `null` | CSP header value for unoptimized builds. |
| `ContentSecurityPolicyDataStoreProxy` | string | `null` | DataStore proxy CSP setting. Not used by the non-DataStore plugins. |
| `OgType` | string | `"website"` | Open Graph type. Values include `website`, `article`, `book`, `profile`, `music.song`, `music.album`, `music.playlist`, `music.radio_station`, `video.movie`, `video.episode`, `video.tv_show`, `video.other`. |
| `Author` | string | `null` | Author meta tag and oEmbed fallback. |
| `Description` | string | `null` | Description meta tag, Open Graph/Twitter description, and manifest description fallback. |
| `LongDescription` | string | `null` | Longer description; used as manifest description when `Description` is empty. |
| `VirtualDir` | string | `null` | Virtual directory prefix for hosted subpaths. |
| `ThemeColor` | string | `null` | Theme color meta tag and manifest `theme_color`. |
| `BackgroundColor` | string | `null` | Manifest `background_color`. |
| `ShortName` | string | `null` | Manifest `short_name`, application name fallback, and Apple web app title fallback. |
| `Orientation` | string | `"any"` | Manifest orientation: `any`, `natural`, `landscape`, `landscape-primary`, `landscape-secondary`, `portrait`, `portrait-primary`, `portrait-secondary`. |
| `SiteName` | string | `null` | Manifest `name` and site name meta tag fallback. |
| `HandleLinks` | string | `null` | Manifest `handle_links`: `auto`, `preferred`, or `not-preferred`. |
| `IconImageFolderName` | string | `"icons"` | Source image folder name for manifest icons, under the images asset folder. |
| `ScreenshotImageFolderName` | string | `"screenshots"` | Source image folder name for manifest screenshots. |
| `SocialCardImageFolderName` | string | `null` (falls back to icons folder) | Source image folder for the social card image. |
| `FavIconFolderName` | string | `null` (falls back to icons folder) | Source image folder for favicon images. |
| `AppleTouchFolderName` | string | `null` (falls back to icons folder) | Source image folder for Apple touch images. |
| `ArticleTags` | string[] | `[]` | Manifest `categories` and HTML `article:tag` meta tags. |
| `FileHandlers` | object[] | `[]` | Manifest file association entries. |
| `Shortcuts` | object[] | `[]` | Manifest app shortcuts. |
| `LaunchHandler` | object | defaults | Manifest launch handler. |
| `IncludeInCatalog` | bool | `false` | Catalog metadata flag. Not consumed by the plugins documented here. |
| `CatalogIndex` | int | `-1` | Catalog ordering value. Not consumed by the plugins documented here. |

### AdditionalImageFolders

```json
"AdditionalImageFolders": [
  {
    "Name": "custom-icons",
    "Dimensions": [
      { "Width": 192, "Height": 192, "Maskable": false },
      { "Width": 512, "Height": 512, "Maskable": true }
    ]
  }
]
```

| Field | Purpose |
|---|---|
| `Name` | Output folder below `<AssetsFolderName>/<ImageAssetsFolderName>`. |
| `Dimensions` | List of target sizes. |
| `Dimensions.Width` | Output width in pixels. |
| `Dimensions.Height` | Output height in pixels. |
| `Dimensions.Maskable` | Adds a 21% margin around the square logo and writes the file with the `_maskable` suffix. |

`AdditionalImageFolders` only adds generation targets. Manifest `icons`,
`screenshots`, and `file_handlers` entries still use the built-in dimension
sets described under [Image generation](#image-generation).

### Image generation

For each needed image folder, the build reads source templates from:

```text
<ProjectRoot>/<AssetsFolderName>/<ImageAssetsFolderName>/<folder>/
```

It creates missing template files automatically:

| Template | Default size | Purpose |
|---|---|---|
| `.landscape.png` | 1920 x 1280 | Landscape background. |
| `.portrait.png` | 1280 x 1920 | Portrait background. |
| `.square.png` | 1920 x 1920 | Transparent square logo source. |

For each target dimension the build composites the square template over the
landscape background for wide images or the portrait background for tall
images. For maskable output, the square logo is fitted inside a 21% margin on
each side. Both PNG and JPEG versions are written as:

```text
<Width>x<Height>.png
<Width>x<Height>.jpeg
<Width>x<Height>_maskable.png
<Width>x<Height>_maskable.jpeg
```

Existing generated images are skipped unless `-Force` is used. With `-Force`,
previously generated dimension files are deleted and regenerated. The template
files and their cached JPEG versions are excluded from deployment.

Default dimension sets:

| Folder type | Dimensions |
|---|---|
| Manifest icons | 192x192, 512x512, 1200x630, 1920x1280, 1280x1920 |
| Screenshots | 1280x720, 1080x1920 |
| Social card | 1200x630 |
| Apple touch | 180x180 |
| Favicon | 16x16, 32x32, 48x48, 64x64, 128x128 |
| File handler icons | 16x16, 32x32, 48x48, 64x64, 128x128, 256x256, 512x512 |

Generation is driven by feature flags and configured folder names. Additional
pages with their own favicon, social card, or Apple touch folder add those
folders to image generation. Enabled oEmbed entries add their thumbnail size
unless their thumbnail is an external URL on another host.

### Features

| Feature | Default | Effect |
|---|---|---|
| `Favicon` | `true` | Generates favicon image sizes and injects favicon links. |
| `AppleTouchIcon` | `true` | Generates Apple touch icon and injects `apple-touch-icon` links. |
| `ManifestIcons` | `true` | Generates manifest icon images and writes the manifest `icons` array. |
| `Screenshots` | `true` | Generates screenshots and writes the manifest `screenshots` array. |
| `SocialCard` | `true` | Generates social card image and writes Open Graph/Twitter image tags. |
| `FormatDetection` | `true` | Injects the `format-detection` meta tag. |
| `ColorScheme` | `true` | Injects the `color-scheme` meta tag. |
| `Referrer` | `true` | Injects the `referrer` meta tag. |
| `AppleWebApp` | `true` | Injects Apple/mobile web app meta tags. |
| `ResourceHints` | `false` | Injects configured resource hint links and lets the HTML updater remove existing hint links. |
| `WebConfig` | `true` | Generates `web.config`. |
| `Htaccess` | `false` | Generates `.htaccess`. |

### Robots

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Index` | bool? | `true` | `index` or `noindex`; `null` omits the token. |
| `Follow` | bool? | `true` | `follow` or `nofollow`; `null` omits the token. |
| `NoArchive` | bool | `false` | Adds `noarchive`. |
| `NoSnippet` | bool | `false` | Adds `nosnippet`. |
| `NoImageIndex` | bool | `false` | Adds `noimageindex`. |
| `NoTranslate` | bool | `false` | Adds `notranslate`. |
| `MaxSnippet` | int? | `null` | Adds `max-snippet:<n>`. |
| `MaxImagePreview` | string? | `null` | Adds `max-image-preview:<none|standard|large>`. |
| `MaxVideoPreview` | int? | `null` | Adds `max-video-preview:<n>`. |
| `GoogleBot` | object? | `null` | Nested `Robots` object emitted as a separate `googlebot` meta tag. |

### Viewport and theme colors

`Viewport`:

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `true` | Enables the viewport meta tag. |
| `Content` | string | `"width=device-width, initial-scale=1.0"` | Viewport content value. |

`ThemeColors`:

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `false` | When true, emits separate light and dark `theme-color` tags. |
| `Light` | string | `null` | Content for `media="(prefers-color-scheme: light)"`. |
| `Dark` | string | `null` | Content for `media="(prefers-color-scheme: dark)"`. |

When `ThemeColors.Enabled` is false, `AppMetaData.ThemeColor` produces one
`theme-color` meta tag.

### StructuredData

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `false` | Enables JSON-LD output. |
| `ApplicationCategory` | string? | `null` | Schema.org `applicationCategory`, using the Google Play category enum values. |
| `OperatingSystem` | string? | `null` | Target operating systems. |
| `Price` | string | `"0"` | Price in the Schema.org offer. |
| `PriceCurrency` | string | `"USD"` | ISO 4217 currency code, for example `USD` or `EUR`. |
| `AggregateRating` | number? | `null` | Average rating value. |
| `RatingCount` | int? | `null` | Number of ratings. |

The JSON-LD object is `@type: "SoftwareApplication"`. Its name comes from
`AppMetaData.SiteName`, falling back to `ShortName`. An `Offer` is always
included; `AggregateRating` is included when either rating field is set.

Google Play category values used by `ApplicationCategory`:

`Art & Design`, `Auto & Vehicles`, `Beauty`, `Books & Reference`, `Business`,
`Comics`, `Communication`, `Dating`, `Education`, `Entertainment`, `Events`,
`Finance`, `Food & Drink`, `Games`, `Health & Fitness`, `House & Home`,
`Libraries & Demo`, `Lifestyle`, `Maps & Navigation`, `Medical`,
`Music & Audio`, `News & Magazines`, `Parenting`, `Personalization`,
`Photography`, `Productivity`, `Shopping`, `Social`, `Sports`, `Tools`,
`Travel & Local`, `Video Players & Editors`, `Weather`.

### ManifestExtensions

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `true` | Enables `id`, `display`, and `display_override` in the manifest. |
| `IdOptimized` | string | `null` | Manifest `id` for optimized builds. |
| `IdUnoptimized` | string | `null` | Manifest `id` for unoptimized builds. |
| `Display` | string? | `null` | Primary manifest `display` mode. |
| `DisplayOverride` | string[] | `["window-controls-overlay", "standalone"]` | Manifest `display_override` list. |

Display mode values: `fullscreen`, `standalone`, `minimal-ui`, `browser`,
`window-controls-overlay`, `tabbed`, `borderless`.

### FileHandlers, Shortcuts, and LaunchHandler

`AppMetaData.FileHandlers` entries:

| Field | Type | Purpose |
|---|---|---|
| `Action` | string | Manifest route that receives opened files. |
| `Accept` | object | Map of MIME type to extension array, for example `{ "image/png": [".png"] }`. |
| `IconFolderName` | string | Image folder for file-handler icons. Defaults to the favicon folder. |
| `LaunchType` | string? | `single-client` or `multiple-clients`. |

Each file handler emits an `icons` array from the file-handler default icon
dimensions in its configured icon folder.

`AppMetaData.Shortcuts` entries:

| Field | Type | Purpose |
|---|---|---|
| `Url` | string | Shortcut target URL. |
| `Name` | string | Shortcut display name. |
| `Description` | string | Shortcut description. |

`AppMetaData.LaunchHandler.ClientMode` is an array of `auto`, `focus-existing`,
`navigate-new`, or `navigate-existing`.

### FormatDetection

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `true` | Enables the `format-detection` meta tag. |
| `Telephone` | bool? | `false` | `telephone=yes/no`; `null` omits it. |
| `Date` | bool? | `null` | `date=yes/no`; `null` omits it. |
| `Address` | bool? | `null` | `address=yes/no`; `null` omits it. |
| `Email` | bool? | `null` | `email=yes/no`; `null` omits it. |

Only configured fields are emitted, in the order telephone, date, address,
email, separated by commas.

### AppleWebApp

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `true` | Enables Apple/mobile web app tags. |
| `Capable` | bool | `true` | Emits `mobile-web-app-capable` with `yes` or `no`. |
| `Title` | string | `null` | Home screen title. Falls back to `ShortName`, then `SiteName`. |
| `StatusBarStyle` | string? | `null` | `default`, `black`, or `black-translucent`. |
| `StartupImages` | object[] | `[]` | Each entry has `Href` and optional `Media` and emits an `apple-touch-startup-image` link. |

### ResourceHints

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `false` | Enables resource hint output. |
| `Items` | object[] | `[]` | Hint entries. |

Each item:

| Field | Type | Purpose |
|---|---|---|
| `Rel` | string? | `preload`, `preconnect`, `dns-prefetch`, or `modulepreload`. |
| `Href` | string | Target URL or asset. |
| `As` | string? | Destination for preload: `script`, `style`, `font`, `image`, `fetch`, `track`, `audio`, `video`, `worker`, `document`. |
| `Type` | string | MIME type. |
| `CrossOrigin` | bool? | Adds `crossorigin` when true. |

### OpenGraph and TwitterCard

`OpenGraph`:

| Field | Type | Purpose |
|---|---|---|
| `Locale` | string | `og:locale`. |
| `AlternateLocales` | string[] | Repeated `og:locale:alternate` tags. |
| `ImageWidth` | int? | `og:image:width`. |
| `ImageHeight` | int? | `og:image:height`. |
| `ImageType` | string | `og:image:type`. |
| `ImageAlt` | string | `og:image:alt`. |

`TwitterCard`:

| Field | Type | Purpose |
|---|---|---|
| `Site` | string | `twitter:site`. |
| `Creator` | string | `twitter:creator`. |
| `ImageAlt` | string | `twitter:image:alt`. |

With `Features.SocialCard` enabled, HTML receives Open Graph site name, type,
title, description, URL, and image tags, plus `twitter:card` set to
`summary_large_image` with title, description, URL, and image. The social card
image tag uses a cache-busted absolute URL when `SiteUrlOptimized` is set.
`ArticleTags` are emitted as `article:tag` entries in this block.

### OEmbed

Each entry supports:

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Enabled` | bool | `false` | Enables the entry. |
| `EndpointPath` | string | `oembed/index.json` if empty | Output path for the generated oEmbed JSON, relative to the project root. |
| `ThumbnailImageDir` | string | icons folder if empty | Image folder for a locally generated thumbnail. |
| `Endpoint` | string | `null` | Absolute URL used in the HTML discovery `<link>`. If empty, generated from `SiteUrlOptimized`, `VirtualDir`, and the cache-busted endpoint path. |
| `EmbedUrl` | string | `SiteUrlOptimized` if empty | `src` of the oEmbed iframe HTML. |
| `Format` | string | `"json"` | `json` or `xml`. |
| `Type` | string | `"rich"` | `rich`, `video`, `photo`, or `link`. |
| `Version` | string | `"1.0"` | oEmbed version. |
| `Title` | string | `AppMetaData.Description` fallback | Resource title. |
| `AuthorName` | string | `AppMetaData.Author` fallback | Author name. |
| `AuthorUrl` | string | `SiteUrlOptimized` fallback | Author URL. |
| `ProviderName` | string | `AppMetaData.Author` fallback | Provider name. |
| `ProviderUrl` | string | `SiteUrlOptimized` fallback | Provider URL. |
| `CacheAge` | int? | `3600` | Suggested cache lifetime in seconds. |
| `Width` | int | `800` | Embed and thumbnail width fallback. |
| `Height` | int | `450` | Embed and thumbnail height fallback. |
| `ThumbnailUrl` | string | `null` | External thumbnail URL. If it is not an external URL, the build resolves it to a generated local cache-busted thumbnail. |
| `ThumbnailWidth` | int? | `Width` | Generated thumbnail width. |
| `ThumbnailHeight` | int? | `Height` | Generated thumbnail height. |
| `AllowDirectives` | string[] | `["autoplay", "fullscreen", "encrypted-media", "picture-in-picture"]` | Items in the iframe `allow` attribute. |
| `SandboxDirectives` | string[] | `[]` | Tokens in the iframe `sandbox` attribute. |

Allowed `AllowDirectives` values: `autoplay`, `camera`, `encrypted-media`,
`fullscreen`, `geolocation`, `microphone`, `payment`, `picture-in-picture`,
`clipboard-read`, `clipboard-write`, `display-capture`, `web-share`.

Allowed `SandboxDirectives` values: `allow-downloads`, `allow-forms`,
`allow-modals`, `allow-orientation-lock`, `allow-pointer-lock`,
`allow-popups`, `allow-popups-to-escape-sandbox`, `allow-presentation`,
`allow-same-origin`, `allow-scripts`, `allow-storage-access-by-user-activation`,
`allow-top-navigation`, `allow-top-navigation-by-user-activation`,
`allow-top-navigation-to-custom-protocols`.

The generated JSON contains `type`, `version`, `title`, `provider_name`,
`provider_url`, `author_name`, `author_url`, `cache_age`, `width`, `height`,
`thumbnail_url`, `thumbnail_width`, `thumbnail_height`, and `html`. The `html`
value is an iframe with the configured `EmbedUrl`, `Width`, `Height`,
`frameborder="0"`, optional `allow` and `sandbox` attributes, and
`allowfullscreen`.

If an enabled entry has both `Endpoint` and `EndpointPath` empty, it is
skipped with a warning. Only the first enabled entry's endpoint and thumbnail
placeholders are resolved to cache-busted absolute URLs during post-processing.

### AdditionalPages

Additional HTML pages are matched by output-relative path using glob patterns.
The root `index.html` is always processed. Every other output `.html` file is
processed when it matches at least one `IncludePatterns` entry and no
`ExcludePatterns` entry.

| Field | Type | Purpose |
|---|---|---|
| `IncludePatterns` | string[] | Glob patterns such as `offline.html` or `blog/*.html`. |
| `ExcludePatterns` | string[] | Glob patterns excluded from matching. |
| `Features` | object | Page-specific feature flags. Uses its own defaults when omitted. |
| `Title` | string? | Page `<title>` and `og:title`. |
| `Description` | string? | Description and social description. |
| `Author` | string? | Author meta tag. |
| `Robots` | object? | Page-specific crawler directives. |
| `OgType` | string? | Page-specific Open Graph type. |
| `IconImageFolderName` | string? | Page-specific icon folder. |
| `ScreenshotImageFolderName` | string? | Page-specific screenshot folder. |
| `SocialCardImageFolderName` | string? | Page-specific social card folder. |
| `FavIconFolderName` | string? | Page-specific favicon folder. |
| `AppleTouchFolderName` | string? | Page-specific Apple touch folder. |
| `ContentSecurityPolicy` | string? | Page-specific CSP value. |
| `ArticleTags` | string[]? | Page-specific `article:tag` entries. |
| `Viewport` | object? | Page-specific viewport settings. |
| `ThemeColors` | object? | Page-specific theme colors. |
| `StructuredData` | object? | Page-specific JSON-LD. |
| `OEmbed` | object? | Single page-specific oEmbed entry. |

Non-null properties replace the root values for matching pages. Null properties
inherit the root value. `Features` has its own default object, so a page without
explicit `Features` uses the page defaults listed in [Features](#features).

### HTML head generation

For each processed output HTML page, the plugin:

1. Removes all previously managed head tags.
2. Inserts a freshly generated set near the start of `<head>`.

The document must contain `<head>` and `</head>` tags, or HTML processing fails.

Managed tags include `base`, `charset`, `title`, `application-name`,
`viewport`, `theme-color`, `description`, `author`, `robots`, `googlebot`,
`referrer`, `color-scheme`, `format-detection`, Apple/mobile web app tags,
resource hints when enabled, `canonical`, `manifest`, Open Graph and Twitter
tags, `article:tag`, favicon and Apple touch icons, JSON-LD structured data,
and oEmbed discovery links.

Notes:

- `<base href>` uses the application root (`/` normally, or the project path
  with `-KeepProjectsBased`).
- The canonical URL is built from `SiteUrlOptimized` plus `VirtualDir`.
- Open Graph/Twitter URL and image tags require `SiteUrlOptimized`.
- A `<link rel="manifest">` is emitted when `AppManifestFileName` is non-empty.
- Content Security Policy is not injected as a `<meta>` tag. It is written as
  an HTTP header in generated `web.config` / `.htaccess`.
- The manifest link and image links are relative to each page's location.

### WebServer

| Option | Type | Default | Purpose |
|---|---|---|---|
| `CustomErrors` | string | `"On"` | IIS `customErrors` mode: `Off`, `On`, or `RemoteOnly`. |
| `MimeTypes` | object[] | `[]` | MIME mappings `{ "FileExtension": ".wasm", "MimeType": "application/wasm" }`. |
| `ExtraHeaders` | object[] | `[]` | Response headers `{ "Name": "...", "Value": "..." }` to set. |
| `RemovedHeaders` | string[] | `[]` | Response header names to remove. |
| `EnableHttpsRedirect` | bool | `true` | Emits an HTTP-to-HTTPS redirect rule. Localhost hosts are excluded. |
| `HttpsRedirectExceptions` | string[] | `[]` | Regex URL patterns excluded from HTTPS redirect and from www redirect rules. |
| `ReverseProxyEndpoints` | object[] | `[]` | Reverse proxy rewrite entries. |
| `CacheableMaxAgeSeconds` | int | `31536000` | `Cache-Control` max-age for `_cachable_` file names with `immutable`. |
| `UncacheableMaxAgeSeconds` | int | `60` | `Cache-Control` max-age for other files with `must-revalidate`. |
| `MaxUrl` | int? | `null` | IIS `requestLimits` maximum URL length in bytes. If either limit is set, missing limit defaults are 32768 for URL and 16384 for query string. |
| `MaxQueryString` | int? | `null` | IIS `requestLimits` maximum query string length in bytes. |
| `WwwRedirect` | bool | `false` | Redirects `www.<host>` to the host of the active build flavour's site URL. No rule is emitted if that URL is missing or invalid. |

`ReverseProxyEndpoints` entries:

| Field | Purpose |
|---|---|
| `Path` | URL path prefix without leading or trailing slash, for example `api/aprs/` or `repeater-info.json`. |
| `TargetUrl` | Rewrite target. In `web.config`, use `{R:1}` for the matched remainder, for example `https://example.com/api/{R:1}`. In `.htaccess`, `{R:1}` is converted to `$1`. |

Generated server files:

- `web.config` (IIS): custom errors, optional request limits, default documents
  `index.html`, `index.json`, `index.js`, MIME maps, custom and removed
  headers, `Cache-Control`, CSP header, outbound hashed-file immutable cache
  rule, reverse-proxy rewrite rules, www redirect, `index.html` to directory
  permanent redirect, and HTTPS redirect.
- `.htaccess` (Apache): directory index, `AddType` MIME mappings, headers with
  `Cache-Control` and optional CSP/extra/removed headers, hashed-file cache
  rule, reverse-proxy rules, www redirect, `index.html` redirect, and HTTPS
  redirect.

The generated `web.config` and `.htaccess` are written both in the source
project root and, during pre-deployment, in the output folder.

## PWAAssetsDeployment

Deploys project files to output and rewrites asset names and references.

### Configuration

| Option | Type | Default | Purpose |
|---|---|---|---|
| `FileIncludes` | string[] | `[]` | Plugin-level include globs. Combined with root `FileIncludes` and the metadata plugin's image patterns. |
| `FileExcludes` | string[] | `[]` | Plugin-level exclude globs. |
| `ExtraFileExcludesOptimized` | string[] | `[]` | Additional plugin-level exclusions applied only in optimized builds. |

### Behavior

1. **CopyToOutput**: copies every included file from the project root to the
   output folder, keeping relative paths. Also copies common shared source
   files configured by TypeScript plugins.
2. **PostCopy (optimized only)**: rewrites local stylesheet links in deployed
   HTML pages to the bundled stylesheets generated by `PWAStyleBundlerPlugin`.
3. **PostProcessing**:
   - **Cache-busted filenames**: every output file except fixed names, server
     files, service worker output, and DataStore proxies is renamed to
     `<name>_cachable_<8 hex>.<extension>`. Files that contain references to
     other build files use a build-wide key instead of a content hash so
     rename chains settle. References in JS, TS, TSX, maps, JSON, HTML, and CSS
     are rewritten to the new names. CSS URL rewriting is used for minified
     optimized CSS; double-quoted string references are rewritten for
     unoptimized CSS.
   - **Replacement tokens**: `[![Key]!]` macros are replaced in supported
     output files. See [Replacement tokens](#replacement-tokens).
   - **Service worker pre-cache list**: if a `ServiceWorker` TypeScript target
     has an entry point, the compiled service worker is scanned for
     `[%PWAFileList%]` and that placeholder is replaced with a JSON string
     array of deployed URLs. Server files from `HttpServerFileList`, DataStore
     proxy files, and the service worker file itself are excluded. URLs are
     prefixed with `VirtualDir`. Fixed index files are reduced to their
     directory URL (`index.html`, `index.json`, and `index.js` become the
     containing directory URL; `.js.map` files keep their file URL).
   - In optimized builds, an empty output `SourceFolderName` directory is
     removed.

The service worker source must contain the literal placeholder
`[%PWAFileList%]` when a service worker entry point is configured. Missing
placeholder fails the build.

### Replacement tokens

`[![Key]!]` is replaced in deployed HTML, JSON, JS, TS, TSX, maps, and CSS
files.

| Token | Value |
|---|---|
| `ApplicationLogEnabled` | `"true"` or `"false"` based on the active build's `LoggingEnabled*`. |
| `ApplicationLogCategoryFlags` | Numeric value of the active build's `LoggingCategoryFlags*`. |
| `SiteUrl` | `AppMetaData.SiteUrlOptimized` |
| `AppFileName` | `AppMetaData.AppFileName` |
| `AppManifestFileName` | `AppMetaData.AppManifestFileName` |
| `ContentSecurityPolicy` | Active build's `ContentSecurityPolicyOptimized` or `ContentSecurityPolicyUnoptimized` |
| `Author` | `AppMetaData.Author` |
| `Description` | `AppMetaData.Description` |
| `LongDescription` | `AppMetaData.LongDescription` |
| `VirtualDir` | `AppMetaData.VirtualDir` |
| `ThemeColor` | `AppMetaData.ThemeColor` |
| `BackgroundColor` | `AppMetaData.BackgroundColor` |
| `ShortName` | `AppMetaData.ShortName` |
| `SiteName` | `AppMetaData.SiteName` |
| `IconImageFolderName` | `AppMetaData.IconImageFolderName` |
| `ScreenshotImageFolderName` | `AppMetaData.ScreenshotImageFolderName` |
| `SocialCardImageFolderName` | `AppMetaData.SocialCardImageFolderName` |
| `FavIconFolderName` | `AppMetaData.FavIconFolderName` |
| `AppleTouchFolderName` | `AppMetaData.AppleTouchFolderName` |
| `socialcard.image` | Absolute cache-busted URL to the generated social card image |
| `oembed.thumbnail` | Absolute cache-busted URL to the generated oEmbed thumbnail |
| `oembed.endpoint` | Absolute cache-busted URL to the generated oEmbed endpoint JSON |
| `PWAVersion` | Build timestamp value |

Placeholders whose source value is empty are left out of the replacement map
and are removed from output content rather than kept literally.

## Build command switches

These switches on `Build-PWAProject` override or augment the configuration:

| Switch | Effect |
|---|---|
| `-Name` / positional path | Project folder, `.PWA-configuration.json` path, or wildcard path. Multiple entries can be separated by `;`. Defaults to the current directory. |
| `-Input` | Pipeline input for project paths (strings, `FileInfo`, `DirectoryInfo`, or match objects). |
| `-Optimized` | Forces optimized build mode. |
| `-Unoptimized` | Forces unoptimized build mode. |
| `-Force` | Forces regeneration instead of reusing existing generated files (for example images). |
| `-Deploy` | Runs the deployment phases after a successful build. |
| `-KeepProjectsBased` | Uses the project path below the output root as the application base and service worker scope instead of `/`. |
| `-ShowToolCalls` | Shows live thumbnails of invoked command-line tools using the Windows DWM API. Recommended only on systems with a dedicated GPU. |

## Minimal configuration example

```json
{
  "ProjectName": "myapp",
  "SolutionRootFolder": "..\\..\\",
  "Optimize": false,
  "Plugins": [
    {
      "PluginName": "CustomPowerShellPlugin",
      "PluginPublisher": "GenXdev",
      "PluginVersion": "1.0.0.0",
      "PluginConfiguration": {
        "ProjectScriptFolder": ".powershell"
      }
    },
    {
      "PluginName": "TypescriptCompile",
      "PluginPublisher": "GenXdev",
      "PluginVersion": "1.0.0.0",
      "PluginConfiguration": {
        "SourceFolder": "typescript",
        "RelativeEntryPointLocation": "main.tsx",
        "JsxRuntime": "Custom",
        "JsxFactory": "h",
        "JsxFragmentFactory": "Fragment"
      }
    },
    {
      "PluginName": "PWAStyleBundlerPlugin",
      "PluginPublisher": "GenXdev",
      "PluginVersion": "1.0.0.0",
      "PluginConfiguration": {
        "Bundles": [
          { "SourceRoot": "src\\typescript", "Name": "myapp" }
        ]
      }
    },
    {
      "PluginName": "PWAMetaPlugin",
      "PluginPublisher": "GenXdev",
      "PluginVersion": "1.0.0.0",
      "PluginConfiguration": {
        "AppMetaData": {
          "SiteUrlOptimized": "https://example.com/",
          "SiteName": "My App",
          "ShortName": "myapp",
          "Description": "Example application",
          "ThemeColor": "#191919",
          "BackgroundColor": "#051A45",
          "AppFileName": "myapp"
        }
      }
    },
    {
      "PluginName": "PWAAssetsDeployment",
      "PluginPublisher": "GenXdev",
      "PluginVersion": "1.0.0.0",
      "PluginConfiguration": {
        "FileIncludes": [],
        "FileExcludes": [],
        "ExtraFileExcludesOptimized": []
      }
    }
  ],
  "SourceFolderName": "src",
  "ProjectRelativeOutputPath": "..\\..\\build",
  "AssetsFolderName": "assets",
  "ImageAssetsFolderName": "images",
  "StyleAssetsFolderName": "styles",
  "AudioAssetsFolderName": "audio",
  "DataAssetsFolderName": "data",
  "ScriptAssetsFolderName": "scripts",
  "ScriptBundleAssetsFolderName": "scripts",
  "ErrorOutput": "Pretty",
  "SuccessOutput": "Pretty",
  "FileIncludes": [],
  "FileExcludes": [],
  "ExtraFileExcludesOptimized": []
}
```
