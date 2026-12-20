# GenXdev.PWA Build Configuration Reference

This document describes the `GenXdev.PWA` build configuration used by this
repository. See the [root README](../README.md) for the overview and build
quickstart, [docs/README.md](./README.md) for runtime and deployment details,
and [feature-deployment-system.md](./feature-deployment-system.md) for deployment profiles.

The tracked configuration defaults are
[`../projects/repeaters/.defaults-config/.PWA-configuration.json`](../projects/repeaters/.defaults-config/.PWA-configuration.json)
and [`../projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json).
The build wrapper generates the working repeater `.PWA-configuration.json` from
the defaults with profile overrides merged. Do not hand-edit generated working
files.

In this repository, use the `build` wrapper (see
[Building](../README.md#building)):

```powershell
build -Project repeaters
build -Project repeaters -DeployProfile production -Deploy
build -ChangeDeployProfile
```

Non-deploy builds are always optimized. With `-Deploy`, the selected
deployment profile's `Optimized` boolean selects optimized or unoptimized build
mode. `-DeployProfile <name>` selects the profile; `-Deploy` without a profile
name opens the profile selection menu. `-ChangeDeployProfile` opens the profile
editor menu, and `-NonInteractive` disables prompts for CI. See
[feature-deployment-system.md](./feature-deployment-system.md#48-build-cmdlet-profile-switch)
for profile behavior.

## Build modes and phases

- **Unoptimized build**: TypeScript is compiled with `tsc` and emitted as
  normal JavaScript modules. Styles are bundled per page and formatted with
  Prettier.
- **Optimized build**: TypeScript entry points are bundled and minified with
  `esbuild`. CSS files in each style bundle are concatenated, minified, and
  referenced through one stylesheet per bundle. Source files are removed from
  the output unless source maps are kept explicitly.

Plugins run in the order listed in `Plugins`:

1. `EnsureToolChain`
2. `PreProcessing`
3. Per project: `Compilation`, `PostCompilation`, `CopyToOutput`, `PostCopy`,
   `PostProcessing`
4. With `-Deploy`: `PreDeployment`, `Deployment`, `PostDeployment`

Plugin order matters. For example, `PWAStyleBundlerPlugin` must be listed
before `PWAAssetsDeployment` so optimized stylesheet links are rewritten.

## Configuration file

`.PWA-configuration.json` is JSON. Property names are case-insensitive, but
this document uses the canonical casing shown in the repeater configuration.
Plugins are configured with objects shaped as:

```json
{
  "PluginName": "PWAMetaPlugin",
  "PluginPublisher": "GenXdev",
  "PluginVersion": "1.0.0.0",
  "PluginConfiguration": {}
}
```

`PluginVersion` is optional; the highest available version is used when
omitted. Unknown configuration properties are reported as warnings. A missing
required property stops the build.

### Root options

| Option | Type | Default | Purpose |
|---|---|---|---|
| `ProjectName` | string | `"unnamed"` | Project name used in logs, generated configuration, and build tool labels. |
| `SolutionRootFolder` | string | `"..\\.."` | Solution root relative to the project folder. |
| `ProjectRootFolder` | string | `".\\"` | Project root relative to the configuration folder. |
| `Optimize` | bool | `false` | Default build mode when no optimized/unoptimized override is passed. |
| `Obfuscate` | bool | `false` | Passed to custom PowerShell hooks; the built-in plugins do not obfuscate code. |
| `LoggingEnabledOptimized` / `LoggingEnabledUnOptimized` | bool | `true` | Values for the `ApplicationLogEnabled` replacement token. |
| `LoggingCategoryFlagsOptimized` / `LoggingCategoryFlagsUnOptimized` | string or bitmask | `"Exceptions"` / `"All"` | Values for `ApplicationLogCategoryFlags`. Flags: `None`, `Exceptions`, `Performance`, `HandlerFlow`, `ProgramFlow`, `DatabaseFlow`, `AuthenticationFlow`, `SyncDataFlow`, `ViewQueryFlow`, `All` (255). |
| `ErrorOutput` / `SuccessOutput` | string | `"TSC"` / `"Pretty"` | Tool output format. Errors: `Pretty`, `Json`, `TSC`, or `Quiet`; success: `Pretty`, `Json`, or `Quiet`. |
| `FileIncludes` | string[] | `[]` | Project-relative globs to deploy. Empty includes all files. |
| `FileExcludes` | string[] | `[]` | Project-relative globs excluded from deployment. |
| `ExtraFileExcludesOptimized` | string[] | `[]` | Additional exclusions for optimized builds. |
| `Plugins` | object[] | required | Ordered plugin list. |
| `SourceFolderName` | string | `"src"` | Source folder under the project root. |
| `AssetsFolderName` | string | `"assets"` | Asset folder below the output folder. Image, style, audio, data, and script folder names follow the same pattern. |
| `ProjectRelativeOutputPath` | string | `"..\\..\\build"` | Output root relative to the project root. |
| `FixedFilenames` | string[] | see below | Output file names that never receive a content hash. |
| `HttpServerFileList` | string[] | `["web.config", ".htaccess"]` | Server files excluded from content hashing and the service worker pre-cache list. |

Default `FixedFilenames`: `robots.txt`, `serviceworker.js`, `.htaccess`,
`web.config`, `favicon.ico`, `index.html`, `index.json`, and `index.js`.
Entries with a path separator or wildcard are matched as project-relative
globs.

File include/exclude patterns are anchored to project-relative paths, use
backslashes, and treat `*` as matching path separators and `?` as one
character. Exclusions take priority. The build also excludes configuration
files, git metadata, `package*.json`, `node_modules*`, IDE/tool folders,
`tsconfig*`, hook folders, and plugin-generated inputs by default.

## CustomPowerShellPlugin

Runs PowerShell hooks during build phases.

Configuration:

| Option | Type | Default | Purpose |
|---|---|---|---|
| `SolutionScriptFolder` | string | `"buildscripts"` | Hook folder relative to `SolutionRootFolder`. |
| `ProjectScriptFolder` | string | `".powershell"` | Hook folder relative to `ProjectRootFolder`. |

Hook scripts are found by fixed file name:

| File | Phase | Execution |
|---|---|---|
| `0_EnsureToolChain.ps1` | `EnsureToolChain` | in process |
| `1_PreProcessing.ps1` | `PreProcessing` | in process |
| `2_Compilation.ps1` | `Compilation` | out of process |
| `3_PostCompilation.ps1` | `PostCompilation` | out of process |
| `4_CopyToOutput.ps1` | `CopyToOutput` | out of process |
| `5_PostCopy.ps1` | `PostCopy` | out of process |
| `6_PostProcessing.ps1` | `PostProcessing` | out of process |
| `7_PreDeployment.ps1` | `PreDeployment` | in process |
| `8_Deployment.ps1` | `Deployment` | in process |
| `9_PostDeployment.ps1` | `PostDeployment` | in process |

The project hook folder is checked first; a matching project hook skips the
solution hook. Missing solution hooks are scaffolded as empty files; project
hooks are not. Both hook folders are excluded from the output.

In-process hooks receive `param($State, $PluginConfiguration)`, where `$State`
is the typed build state. Out-of-process hooks run with
`pwsh -NoProfile` and receive the build folder names and `ProjectName`,
`Optimize`, and `Obfuscate` as named parameters. A thrown exception fails the
build.

Repository hooks:

- [`projects/repeaters/.powershell/7_PreDeployment.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.powershell/7_PreDeployment.ps1)
  generates the image manifest.
- [`projects/repeaters/.powershell/8_Deployment.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.powershell/8_Deployment.ps1)
  deploys the site with the profile transport.
- [`projects/aprsserver/.powershell/8_Deployment.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/.powershell/8_Deployment.ps1)
  deploys the APRS server with the profile's `AprsServer.Deploy` section.

The build wrapper generates the working repeater `.PWA-configuration.json`
and `repeaters.json` before compilation from the tracked `.defaults-config`
templates, merging the selected profile. Deployment behavior is described in
[feature-deployment-system.md](./feature-deployment-system.md).

## TypescriptCompile

Compiles TypeScript, Web Workers, Service Workers, and AssemblyScript modules.
The repeaters project has one instance for the browser app
(`RelativeEntryPointLocation: "main.tsx"` with custom JSX factory `h`), one
for the service worker, and one for the API worker.

Key configuration options:

| Option | Type | Default | Purpose |
|---|---|---|---|
| `Target` | string | `"TypeScript"` | `TypeScript`, `WebWorker`, `ServiceWorker`, or `WebAssembly`. |
| `SourceFolder` | string | required | Source folder relative to `SourceFolderName`. |
| `RelativeEntryPointLocation` | string | `null` | Entry point for an optimized esbuild bundle. |
| `BundleFileName` | string | `null` | Bundle output name without `.js`. |
| `CommonSharedRelativePath` | string | `null` | Path from the source folder to shared sources. |
| `CommonSharedRelativeTargetPath` | string | `null` | Target shared folder relative to the output source folder. |
| `CommonSharedDeploymentOptimized` / `CommonSharedDeploymentUnOptimized` | string | `"FoldersWithUsedSourceFiles"` | Shared source deployment: `None`, `UsedSourceFilesOnly`, `FoldersWithUsedSourceFiles`, or `All`. |
| `JsxRuntime` | string | `"React"` | `React` or `Custom`. |
| `JsxFactory` / `JsxFragmentFactory` | string | `"h"` / `"Fragment"` | JSX factory names for the `Custom` runtime. |
| `AdditionalEsBuildParams` | string[] | `[]` | Extra esbuild arguments for optimized builds. |
| `EmitTscSourceMapsInOptimize` | bool | `false` | Keeps TypeScript source files and source maps in optimized output. |

Unoptimized builds compile with `tsc` and relocate emitted modules into the
output source folder. Optimized builds check with `tsc` and bundle each
configured entry point into `assets/scripts/<bundle>.js`. The first
`TypeScript` instance writes `WorkerLocations.ts`; `PWAMetaPlugin` writes
`ApplicationConfiguration.ts`.

## PWAStyleBundlerPlugin

Bundles CSS and formats emitted CSS/HTML.

```json
{
  "Bundles": [
    { "SourceRoot": "src\\typescript", "Name": "repeaters" },
    { "SourceRoot": "..\\..\\shared\\typescript\\", "Name": "shared" }
  ]
}
```

`Bundles` requires `SourceRoot` and `Name`. `AdditionalEsBuildParams`,
`AdditionalPrettierCssParams`, and `AdditionalPrettierHtmlParams` append tool
arguments. In optimized builds, CSS files under each source root are
concatenated and minified into `assets/styles/<Name>.css`, and HTML links are
rewritten to the bundle. In unoptimized builds, stylesheet links are combined
per page and Prettier formats output CSS/HTML.

## PWAMetaPlugin

Generates application images, web manifest, service worker application
configuration, metadata, HTML `<head>` content, oEmbed files, origin
association files, and web server configuration.

Top-level options include `AppMetaData` (required), `ServiceWorker`,
`ScopeExtensions`, `AssociatedWebAppsOptimized` / `AssociatedWebAppsUnoptimized`,
`AdditionalImageFolders`, `Features`, `WebServer`, `Viewport`, `ThemeColors`,
`StructuredData`, `ManifestExtensions`, `OEmbed`, `AdditionalPages`,
`Referrer`, `ColorScheme`, `FormatDetection`, `AppleWebApp`, `ResourceHints`,
`OpenGraph`, and `TwitterCard`.

Key `AppMetaData` fields:

| Field | Purpose |
|---|---|
| `SiteUrlOptimized` / `SiteUrlUnoptimized` | Public base URLs for canonical/Open Graph/absolute URLs and build-flavor behavior. |
| `Robots` | Search engine directives; see [Robots](#robots). |
| `ContentSecurityPolicyOptimized` / `ContentSecurityPolicyUnoptimized` | CSP header values for generated server configuration. |
| `VirtualDir` | Virtual directory prefix for hosted subpaths. |
| `AppManifestFileName` | Manifest file name (default `pwa.webmanifest`); empty disables manifest generation. |
| `AppFileName` | Fallback optimized bundle name. |
| `ThemeColor`, `BackgroundColor`, `ShortName`, `SiteName`, `Description`, `LongDescription`, `Author`, `OgType`, `Orientation` | Manifest and HTML metadata. |
| `Shortcuts` | Manifest app shortcuts. In this repository the profile derives shortcuts from enabled repeaters. |
| `ManifestExtensions` | Manifest `id` (`IdOptimized`/`IdUnoptimized`), `Display`, and `DisplayOverride`. |
| `OEmbed` | Array of oEmbed entries (`EndpointPath`, `Endpoint`, `EmbedUrl`, `AuthorUrl`, `ProviderUrl`, `ThumbnailUrl`, `Enabled`). |
| `ArticleTags`, `HandleLinks`, `LaunchHandler` | Additional manifest fields. |

`ServiceWorker` fields: `AutoReloadOnServiceWorkerUpdate` (default `true`),
`KeepWakelock` (default `true`), `AutoInstall` (default `false`), and `Scope`
(default empty, deriving the application root). These values are written to
`ApplicationConfiguration.ts`.

`Features` switches default to enabled except where shown: `Favicon`,
`AppleTouchIcon`, `ManifestIcons`, `Screenshots`, `SocialCard`,
`FormatDetection`, `ColorScheme`, `Referrer`, `AppleWebApp`, `WebConfig`
(default `true`); `ResourceHints` and `Htaccess` (default `false`).

`AdditionalImageFolders` adds generated image targets using template files
under `assets/images/<folder>/` (`.landscape.png`, `.portrait.png`,
`.square.png`). Generated images are written as `<Width>x<Height>.png`/`.jpeg`
and optional `_maskable` variants. Existing outputs are skipped unless
`-Force` is used; templates and cached JPEGs are excluded from deployment.

Generated outputs include `ApplicationConfiguration.ts`,
`WorkerLocations.ts` (from the TypeScript plugin), manifest-linked images,
`pwa.webmanifest`, `.well-known/web-app-origin-association/index.json`,
oEmbed JSON files, and source-tree/output `web.config` and `.htaccess`.

### Application root

The application root is `/` in a normal build, or the project's output path
with `-KeepProjectsBased` (for example `/projects/repeaters/`). It is used for
the HTML `<base href>`, manifest `start_url` and `scope`, the default service
worker scope, and worker URLs. `VirtualDir` is appended to the application root
for manifest URLs, canonical URLs, and absolute asset URLs.

### Robots

| Field | Type | Default | Purpose |
|---|---|---|---|
| `Index` | bool? | `true` | Emits `index` or `noindex`; `null` omits the token. |
| `Follow` | bool? | `true` | Emits `follow` or `nofollow`; `null` omits the token. |
| `NoArchive`, `NoSnippet`, `NoImageIndex`, `NoTranslate` | bool | `false` | Adds the corresponding directive. |
| `MaxSnippet`, `MaxImagePreview`, `MaxVideoPreview` | value | `null` | Adds the corresponding maximum directive. |
| `GoogleBot` | object? | `null` | Separate `googlebot` meta tag using the same fields. |

The tracked defaults set `Index` and `Follow` to `false`. Before compilation,
the build wrapper merges the selected profile's `Robots` table into the working
configuration. Production sites (`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`)
use `true`/`true`; contributor staging and prototype sites use
`false`/`false` so duplicate copies are not indexed. The wizard defaults to
`noindex`/`nofollow` and sets `index`/`follow` when the site URL host is
`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`, `pi2nos.hamnet.nl`, or
`pi3utr.hamnet.nl`.

### WebServer

| Option | Type | Default | Purpose |
|---|---|---|---|
| `CustomErrors` | string | `"On"` | IIS `customErrors` mode. |
| `MimeTypes` | object[] | `[]` | MIME mappings (`FileExtension`, `MimeType`). |
| `ExtraHeaders` / `RemovedHeaders` | object[] / string[] | `[]` | Response headers to add or remove. |
| `EnableHttpsRedirect` | bool | `true` | Emits an HTTP-to-HTTPS redirect; localhost is excluded. |
| `HttpsRedirectExceptions` | string[] | `[]` | Regex URL patterns excluded from HTTPS and `www` redirects. |
| `ReverseProxyEndpoints` | object[] | `[]` | Rewrite/proxy entries (`Path`, `TargetUrl`). In this repository the profile's repeater topology derives these rules. |
| `CacheableMaxAgeSeconds` / `UncacheableMaxAgeSeconds` | int | `31536000` / `60` | Cache max-age for `_cachable_` names and other files. |
| `MaxUrl` / `MaxQueryString` | int? | `null` | IIS request limits when set. |
| `WwwRedirect` | bool | `false` | Redirects `www.<host>` to the active site URL host. |

APRS routes must precede the generic `api/` route. In `web.config` use `{R:1}`
for the matched remainder; `.htaccess` converts it to `$1`.

Generated server files:

- `web.config` (IIS): custom errors, request limits, default documents, MIME
  maps, headers, cache rules, CSP, reverse-proxy rules, and redirects.
- `.htaccess` (Apache): directory index, `AddType` mappings, headers, cache
  rules, CSP, reverse-proxy rules, and redirects.

Both files are generated in the source project root and, during pre-deployment,
in the output folder.

## PWAAssetsDeployment

Copies included project files to the output and rewrites asset references.

Configuration: `FileIncludes`, `FileExcludes`, and `ExtraFileExcludesOptimized`
are plugin-level globs combined with the root options.

Behavior:

1. `CopyToOutput` copies included project files and shared source files.
2. `PostCopy` (optimized builds) rewrites stylesheet links to bundled CSS.
3. `PostProcessing` content-hashes output files to
   `<name>_cachable_<8 hex>.<extension>`, except fixed names, server files,
   service worker output, and DataStore proxies; rewrites references in JS, TS,
   TSX, maps, JSON, HTML, and CSS; replaces `[![Key]!]` tokens; and replaces
   `[%PWAFileList%]` in the compiled service worker with the pre-cache URL
   list (excluding server files, proxies, and the service worker itself).

The service worker source must contain `[%PWAFileList%]` when a service worker
entry point is configured.

Replacement tokens include `ApplicationLogEnabled`,
`ApplicationLogCategoryFlags`, `SiteUrl`, `AppFileName`, `AppManifestFileName`,
`ContentSecurityPolicy`, `Author`, `Description`, `LongDescription`,
`VirtualDir`, `ThemeColor`, `BackgroundColor`, `ShortName`, `SiteName`, image
folder names, `socialcard.image`, `oembed.thumbnail`, `oembed.endpoint`, and
`PWAVersion`. Tokens with empty source values are removed from output.
