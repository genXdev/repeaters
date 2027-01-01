# GenXdev.PWA — CustomPowerShellPlugin

Part of the [GenXdev.PWA reference](./buildtools.md).

Runs PowerShell hook scripts at every build phase.

## Contents

- [Configuration](#configuration)
- [Hook files](#hook-files)
- [Repeaters repository hooks](#repeaters-repository-hooks)
- [See Also](#see-also)

## Configuration

| Option | Type | Default | Purpose |
|---|---|---|---|
| `SolutionScriptFolder` | string | `"buildscripts"` | Hook folder relative to `SolutionRootFolder`. |
| `ProjectScriptFolder` | string | `".powershell"` | Hook folder relative to `ProjectRootFolder`. |

- Set both folders to non-empty values when project hooks are used.
- The build checks the project hook folder first for each step. If a matching
  project hook exists, it runs and the solution hook for that step is skipped.
- `DeploymentPlugin` is hoisted before other plugins when configured.
  - It runs `0.5_Process_DeploymentSettings.ps1` during its `EnsureToolChain`
    phase.
  - It runs its transport during `Deployment`.
  - It runs standard Cloudflare cache handling during `PostDeployment`.
- Projects using `DeploymentPlugin` do not need an `8_Deployment.ps1` hook; see
  [DeploymentPlugin](./buildtools-plugins-deployment.md).

Solution hooks that are missing are created as empty scaffold files on first
run. An untouched scaffold is skipped. Project hook files are not scaffolded.
Both hook folders are excluded from the copied output.

## Hook files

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

When `DeploymentPlugin` is active with `-Deploy`, `1_PreProcessing.ps1`,
`7_PreDeployment.ps1`, and `9_PostDeployment.ps1` receive `$Deployment` as a
third parameter alongside `$State` and `$PluginConfiguration`. See
[DeploymentPlugin](./buildtools-plugins-deployment.md) for the hook contract and
the `0.5_Process_DeploymentSettings.ps1` settings hook.

## Repeaters repository hooks

- [`projects/repeaters/.powershell/0.5_Process_DeploymentSettings.ps1`](../projects/repeaters/.powershell/0.5_Process_DeploymentSettings.ps1)
  and
  [`RepeaterDeploymentSettings.ps1`](../projects/repeaters/.powershell/RepeaterDeploymentSettings.ps1)
  apply deployment profile settings to the live `PWAMetaPlugin`
  configuration/state and generate `repeaters.json`.
- [`projects/repeaters/.powershell/7_PreDeployment.ps1`](../projects/repeaters/.powershell/7_PreDeployment.ps1)
  generates the image manifest.
- [`projects/apiproxyserver/.powershell/0.5_Process_DeploymentSettings.ps1`](../projects/apiproxyserver/.powershell/0.5_Process_DeploymentSettings.ps1)
  generates `config/deployment.json` from the deployment profile answers and
  `config/deployment.defaults.json`.
- [`projects/apiproxyserver/.powershell/4_CopyToOutput.ps1`](../projects/apiproxyserver/.powershell/4_CopyToOutput.ps1)
  packages the API proxy server files into the build output; a profile
  `Optimized` value is applied generically by `DeploymentPlugin` when present.
- [`projects/cloudflareWorker/.powershell/4_CopyToOutput.ps1`](../projects/cloudflareWorker/.powershell/4_CopyToOutput.ps1)
  packages the Worker `src` and `config` folders into the build output;
  [`9_PostDeployment.ps1`](../projects/cloudflareWorker/.powershell/9_PostDeployment.ps1)
  publishes the Worker and manages its routes with the resolved profile
  settings. See [feature-cloudflare-worker.md](./feature-cloudflare-worker.md).

See [feature-images-and-assets.md](./feature-images-and-assets.md) for the
image manifest and [docs/README.md](./README.md#important-points-for-any-deployment)
for deployment behavior.

## See Also

- [GenXdev.PWA](./buildtools.md) — module overview, toolchain, and build pipeline
- [DeploymentPlugin](./buildtools-plugins-deployment.md) — profile and transport plugin
- [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md) — repeaters deployment profiles and topology
- [docs/README.md](./README.md) — runtime and deployment guide
