# GenXdev.PWA

`GenXdev.PWA` is the PowerShell module that builds the repeaters and APRS
Progressive Web Applications. This document is the repository reference for
the module, its build pipeline, toolchain bootstrap, and configuration. Each
build plugin has its own document.

Start at the [root README](../README.md) for the overview and build quickstart.
Related documents:

| Document | Contents |
| --- | --- |
| [AGENTS.md](../AGENTS.md) | Agent reading protocol, subject guides, and documentation map. |
| [GenXdev.PWA-custom-powershell-plugin.md](./GenXdev.PWA-custom-powershell-plugin.md) | PowerShell build hooks for every build phase. |
| [GenXdev.PWA-typescript-compile-plugin.md](./GenXdev.PWA-typescript-compile-plugin.md) | TypeScript, Worker, Service Worker, and WebAssembly compilation. |
| [GenXdev.PWA-pwa-style-bundler-plugin.md](./GenXdev.PWA-pwa-style-bundler-plugin.md) | CSS collection, bundling, minification, and formatting. |
| [GenXdev.PWA-pwa-meta-plugin.md](./GenXdev.PWA-pwa-meta-plugin.md) | Application images, manifest, metadata, HTML head, oEmbed, robots, sitemap, and server configuration. |
| [GenXdev.PWA-pwa-assets-deployment-plugin.md](./GenXdev.PWA-pwa-assets-deployment-plugin.md) | Output copying, content hashing, reference rewriting, and service-worker file lists. |
| [GenXdev.PWA-deployment-plugin.md](./GenXdev.PWA-deployment-plugin.md) | Standard and project deployment questions, profiles, Cloudflare handling, DPAPI secrets, and transports. |
| [docs/README.md](./README.md) | Runtime configuration, reverse-proxy rules, deployment checklist, and verification steps. |

`DataStorePlugin` is not used by this repository and is not documented here.

## Repository build configuration

The tracked configuration defaults are
[`../projects/repeaters/.defaults-config/.PWA-configuration.json`](../projects/repeaters/.defaults-config/.PWA-configuration.json)
and [`../projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json).
The build wrapper copies the repeaters defaults to the working
`.PWA-configuration.json` and registry template to working `repeaters.json`
before invoking `Build-PWAProject`; profile processing happens through
`DeploymentPlugin` and the project `0.5` hooks. Do not hand-edit generated
working files.

In this repository, use the `build` wrapper (see
[Building](../README.md#building)):

```powershell
build -Project repeaters
build -Project repeaters -DeployProfile production -Deploy
build -Project repeaters -ChangeDeployProfile
build -Project aprsserver -DeployProfile aprs -Deploy
```

Non-deploy builds are always optimized. With `-Deploy`, build mode comes from
`-Optimized`/`-Unoptimized` when supplied or the `.PWA-configuration.json`
`Optimize` default; the deploy wizard does not ask `Optimized`. An existing
profile `Optimized` value is applied when present, with explicit switches
winning, and `-ChangeDeployProfile` includes `Optimized` in the profile editor.
`-DeployProfile <name>` selects the project-local profile and applies the same
name to every selected target; `-Deploy` without a profile name opens the
profile selection menu for each selected project. `-ChangeDeployProfile`
manages profiles for each selected target project, and `-NonInteractive`
disables prompts for CI. See
[DeploymentPlugin](./GenXdev.PWA-deployment-plugin.md#44-selection-management-and-resolution)
for profile behavior.

## Toolchain bootstrap

The repeaters repository builds through the
[GenXdev.PWA](https://www.powershellgallery.com/packages/GenXdev.PWA/)
PowerShell module. This document describes how the repository bootstraps
PowerShell, the module, and the Node.js build tools. For build plugin configuration, see the [plugin reference](#plugin-reference).
For the repository build commands, see the
[root README](../README.md#building) and
[docs/README.md](./README.md).

### Entry points

| Entry point | Purpose |
|---|---|
| [`make.cmd`](../make.cmd) | Unattended optimized build entry point; runs the build in a child PowerShell process and returns its exit code. |
| [`opencli.cmd`](../opencli.cmd) | Opens an interactive PowerShell session in the repository root with the `build` wrapper available (`-NoExit`). |
| [`buildscripts/ensuretoolchain.cmd`](../buildscripts/ensuretoolchain.cmd) | Windows bootstrap that locates or installs PowerShell 7.7+ and launches the requested `.ps1` script in `buildscripts/`. |
| [`buildscripts/ensuretoolchain.ps1`](../buildscripts/ensuretoolchain.ps1) | PowerShell bootstrap that ensures the GenXdev.PWA module and required Node.js tools are available. |
| [`buildscripts/build.ps1`](../buildscripts/build.ps1) / [`buildscripts/cli.ps1`](../buildscripts/cli.ps1) | Entry scripts for the build wrapper and its interactive help. |

### Platform bootstrap (`ensuretoolchain.cmd`)

`ensuretoolchain.cmd` performs the Windows-level checks before any PowerShell
build script runs:

- Requires 64-bit Windows 10 or newer (`PROCESSOR_ARCHITECTURE` must be
  `AMD64` or `PROCESSOR_ARCHITEW6432` set to `AMD64`, and the registry major
  version must be 10 or higher).
- Finds `pwsh.exe` in the standard Program Files, LocalAppData, or `PATH`
  locations and verifies that its version is at least 7.7.0. If no compatible
  PowerShell is found, it downloads the PowerShell 7.7.0 win-x64 ZIP from
  GitHub, extracts it to `%LOCALAPPDATA%\Programs\PowerShell\7`, and adds that
  folder to the user `PATH`.
- Runs the target script with `-NoProfile -NoLogo -MTA -ExecutionPolicy
  Bypass`. The optional `-NoExit` argument is passed through for the interactive
  CLI.

### PowerShell bootstrap (`ensuretoolchain.ps1`)

`ensuretoolchain.ps1` runs with PowerShell 7.7+ and performs these checks:

1. Sets the execution policy to `RemoteSigned` in the first available scope
   (`LocalMachine`, `CurrentUser`, or `Process`).
2. Detects legacy solution-root `.private/deployment` profiles, drafts, and
   DPAPI secrets and migrates them once into the project-local deployment
   stores with `buildscripts/migrate-legacy-deployment.ps1`.
3. Looks for exactly `GenXdev.PWA` version 3.43.0. If missing, it installs that
   version from PSGallery for the current user (ensuring the NuGet provider and
   PSGallery repository exist and marking PSGallery trusted), deletes an
   existing [`docs/reference-genXdev.cmdlets.json`](./reference-genXdev.cmdlets.json)
   so it is regenerated, then imports that exact module version globally.
4. Generates [`docs/reference-genXdev.cmdlets.json`](./reference-genXdev.cmdlets.json)
   when missing, from the installed `GenXdev` module's `cmdlets-meta.json`
   (`CmdletName`, `Synopsis`, and `Description` for each command).
5. Sets `npm_config_prefix` to `%APPDATA%\npm` so the module's `Ensure*`
   functions share the expected user npm prefix.
6. Invokes the required GenXdev.PWA toolchain functions with
   `-AutoConsent -AutoConsentAllPackages`:

| Cmdlet | Ensures |
|---|---|
| `GenXdev.PWA\EnsureNodeJs` | Node.js is installed and available on the session `PATH` (installed via winget when missing). |
| `GenXdev.PWA\EnsurePrettier` | Prettier is installed in the user npm prefix and available on the session `PATH`. |
| `GenXdev.PWA\EnsureTypeScript` | TypeScript (`tsc`) is installed in the user npm prefix and available on the session `PATH`. |
| `GenXdev.PWA\EnsureRollup` | Rollup is installed locally in the project folder. |
| `GenXdev.PWA\EnsureEsbuild` | esbuild is installed locally in the project folder. |

The module also provides the orchestrator `EnsureGenXdevPwaToolChain` and
additional toolchain helpers (`EnsureCSharpier`, `EnsureAssemblyScript`,
`EnsureEsModuleBundle`) for other GenXdev.PWA workflows; the repeaters
bootstrap invokes the five `Ensure*` commands above directly. Use
`Get-Help <cmdlet>` for their parameters and consent switches.

### Generated reference and validation

- On a fresh checkout, run `.\make.cmd` once manually so the toolchain bootstrap
  can perform any installation or UAC prompts. This creates the generated
  reference file and prepares the build environment.
- Do not call `GenXdev` (`EnsureGenXdev`); it installs software and elevates.
- Builds are run by the user; agents should validate with type checks when
  available (`tsc --noEmit -p src/typescript/tsconfig.json` and
  `tsc --noEmit -p src/apiworker/tsconfig.json`).
- Never hand-edit generated files or the toolchain-generated reference JSON; see
  [agents-build-and-validation.md](./agents-build-and-validation.md#generated-files).

## Build configuration

### Configuration file

The build reads `.PWA-configuration.json` from the project folder. The file is
JSON. Property names are case-insensitive in the loader, but this document uses
the canonical casing for all documented properties.

A project is built with `Build-PWAProject`:

```powershell
Build-PWAProject -Name .\projects\myapp
Build-PWAProject -Name .\projects\myapp -Optimized
Build-PWAProject -Name .\projects\myapp -Unoptimized -Deploy
```

#### Build modes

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

#### Build phases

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

### Root options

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
[]
```

A fixed name without path separators or wildcards matches that file name in any
output folder. An entry with a path separator or wildcard is matched as a
project-relative glob. Plugins register generated and known static output names
dynamically through `FixedFilenameHelper` during preprocessing:

- `PWAMetaPlugin`: `index.html`, `index.json`, `index.js`; `favicon.ico` when
  `Features.Favicon` is enabled; `web.config` / `.htaccess` when `WebConfig` /
  `Htaccess` are enabled; `robots.txt` when `RobotsTxt` is enabled;
  `sitemap.xml` when `Sitemap` is enabled.
- `TypescriptCompile`: resolved service-worker output filenames for
  `Target = ServiceWorker`.
- `PWAAssetsDeployment`: existing static root files among the standard entry
  and server names.

#### File inclusion and exclusion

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
.private\*
node_modules\*
Thumbs.db
*.no
tsconfig*
tslint.json
```

`PWAAssetsDeployment` adds `.gitignore` and `.PWA-configuration.json`.
The build baseline and `PWAAssetsDeployment` also hardcode `.private\*` and
`*\.private\*` exclusions for project-local private deployment state.
`CustomPowerShellPlugin` excludes its configured hook folders. TypeScript
plugins add exclusions for compiled output and source-map files as needed. The
metadata plugin excludes its generated image template files.

#### Logging category flags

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

### Plugins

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

## Plugin reference

| Plugin | Document |
| --- | --- |
| `CustomPowerShellPlugin` | [GenXdev.PWA-custom-powershell-plugin.md](./GenXdev.PWA-custom-powershell-plugin.md) |
| `TypescriptCompile` | [GenXdev.PWA-typescript-compile-plugin.md](./GenXdev.PWA-typescript-compile-plugin.md) |
| `PWAStyleBundlerPlugin` | [GenXdev.PWA-pwa-style-bundler-plugin.md](./GenXdev.PWA-pwa-style-bundler-plugin.md) |
| `PWAMetaPlugin` | [GenXdev.PWA-pwa-meta-plugin.md](./GenXdev.PWA-pwa-meta-plugin.md) |
| `PWAAssetsDeployment` | [GenXdev.PWA-pwa-assets-deployment-plugin.md](./GenXdev.PWA-pwa-assets-deployment-plugin.md) |
| `DeploymentPlugin` | [GenXdev.PWA-deployment-plugin.md](./GenXdev.PWA-deployment-plugin.md) |

The repeaters project uses `CustomPowerShellPlugin`, `TypescriptCompile`,
`PWAStyleBundlerPlugin`, `PWAMetaPlugin`, and `PWAAssetsDeployment`;
`DeploymentPlugin` is enabled in the repeaters defaults and APRS project
configuration. `DataStorePlugin` is not used by this repository.

## Build command switches

These switches on `Build-PWAProject` override or augment the configuration:

| Switch | Effect |
|---|---|
| `-Name` / positional path | Project folder, `.PWA-configuration.json` path, or wildcard path. Multiple entries can be separated by `;`. Defaults to the current directory. |
| `-Input` | Pipeline input for project paths (strings, `FileInfo`, `DirectoryInfo`, or match objects). |
| `-Optimized` | Forces optimized build mode. |
| `-Unoptimized` | Forces unoptimized build mode. |
| `-Force` | Forces regeneration instead of reusing existing generated files (for example images). |
| `-Deploy` | Runs the deployment phases after a successful build. Requires a configured `DeploymentPlugin` and resolves a profile per project. |
| `-DeployProfile` | Selects a deployment profile name for `-Deploy`; also preselects a profile for `-ChangeDeployProfile`. |
| `-ChangeDeployProfile` | Opens the interactive deployment profile manager for one or more target projects; combine with `-Deploy` to continue after management. |
| `-NonInteractive` | Disables deployment/profile prompts; fails clearly when a profile or required secret is missing. |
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

## See Also

- [CustomPowerShellPlugin](./GenXdev.PWA-custom-powershell-plugin.md) — PowerShell build hooks
- [TypescriptCompile](./GenXdev.PWA-typescript-compile-plugin.md) — TypeScript and WebAssembly compilation
- [PWAStyleBundlerPlugin](./GenXdev.PWA-pwa-style-bundler-plugin.md) — CSS bundling
- [PWAMetaPlugin](./GenXdev.PWA-pwa-meta-plugin.md) — metadata, images, and server files
- [PWAAssetsDeployment](./GenXdev.PWA-pwa-assets-deployment-plugin.md) — asset deployment and rewriting
- [DeploymentPlugin](./GenXdev.PWA-deployment-plugin.md) — deployment profiles, secrets, and transports
- [Root README](../README.md) — repository overview and build quickstart
- [docs/README.md](./README.md) — runtime and deployment guide
