# GenXdev.PWA — DeploymentPlugin

Part of the [GenXdev.PWA reference](./buildtools.md).

Deployment profiles, secrets, the question wizard, the profile editor, and
transports are implemented by the `DeploymentPlugin` in `GenXdev.PWA`
(`GenXdev.PWA.DeploymentPlugin`). This repository enables the plugin in the
project `.PWA-configuration.json` files and keeps only project-specific
settings processing in `.powershell` hooks.

See the `GenXdev.PWA` module
`README-GenXdev.PWA.DeploymentPlugin.md` for the generic question-tree
reference and copyable configuration snippets.

## Contents

- [Plugin configuration](#plugin-configuration)
- [0. Overview](#0-overview)
  - [0.1 What is the deployment profile system?](#01-what-is-the-deployment-profile-system)
  - [0.2 Why it is needed?](#02-why-it-is-needed)
  - [0.3 Why it is easier for contributors](#03-why-it-is-easier-for-contributors)
- [4. Design and implementation](#4-design-and-implementation)
  - [4.1 Files](#41-files)
  - [4.2 Private folder and secrets](#42-private-folder-and-secrets)
  - [4.3 Question tree and profile shape](#43-question-tree-and-profile-shape)
  - [4.4 Selection, management, and resolution](#44-selection-management-and-resolution)
  - [4.5 Secrets and OpenSSH askpass](#45-secrets-and-openssh-askpass)
  - [4.6 Project settings processing (`0.5` hook)](#46-project-settings-processing-05-hook)
  - [4.7 Transports and declarative post-deploy](#47-transports-and-declarative-post-deploy)
  - [4.8 Standard Cloudflare handling](#48-standard-cloudflare-handling)
  - [4.9 Runtime API definitions (`repeaters.json`)](#49-runtime-api-definitions-repeatersjson)
  - [5.0 Configuration and secrets](#50-configuration-and-secrets)

## Plugin configuration

Add a `DeploymentPlugin` entry with publisher `GenXdev` to the project's
`.PWA-configuration.json`:

```json
{
  "PluginName": "DeploymentPlugin",
  "PluginPublisher": "GenXdev",
  "PluginVersion": "1.0.0.0",
  "PluginConfiguration": {
    "Settings": [
      { "type": "string", "key": "SiteUrl", "label": "Site URL" }
    ],
    "Transports": {},
    "Storage": {},
    "Profile": {}
  }
}
```

- `PluginVersion` is optional; the highest available version is used when
  omitted.
- `DeploymentPlugin` always asks its module-owned standard questions first:
  - `Transport` (`None`, `Local`, `OpenSsh`, `Custom` with branch fields).
  - `Cloudflare` (`Do you use Cloudflare?` → clear cache and warm urls? →
    `ApiToken` secret and `ZoneId`).
- `PluginConfiguration.Settings` adds project-specific questions after them and
  may be omitted or empty when only standard questions are needed.
- Project settings cannot override `Transport`, `Cloudflare`, or `Optimized`;
  those root keys are reserved.

Each node is one of:

| `type` | Fields |
|---|---|
| `wizard` | `items` (required), optional `key`, `label`, `description` |
| `boolean` | `key`, `label`, optional `default`, `optional`, `description`, `onTrue`, `onFalse` |
| `string` | `key`, `label`, optional `default`, `optional`, `description` |
| `number` | `key`, `label`, optional `default`, `optional`, `description` |
| `selection` | `key`, `label`, ordered `choices` map, optional `default`, `description`, `branches` |
| `secret` | `key`, `label`, optional `optional`, `default`, `description` |

Every node may define a multiline plain-text `description`, shown above prompts
and on group entry. A keyed `wizard` nests answers under its key; a keyless
wizard merges items into the enclosing object. A `boolean` with `onTrue`
stores a nested hashtable (or `null` when disabled), a `selection` stores its
chosen key and only evaluates the selected branch, and a `secret` validates as
DPAPI-backed secret storage.

Optional plugin configuration:

| Option | Purpose |
| --- | --- |
| `Transports.PostDeploy.<Transport>` | Per-transport `FileSelection` (`Folders`, `Exclude`, `RootFiles`), `Preserve`, `StopServiceCommand`, `PostCommands`, and `RestartServiceCommand`. |
| `Transports.UploadOrder.Last` | Output files uploaded last (default `serviceworker.js`). |
| `Storage` | Custom storage paths/names under `.private/deployment/`. |
| `Profile` | Overridable profile UI labels/messages. |
| `SolutionScriptFolder` / `ProjectScriptFolder` | Optional hook-folder overrides; otherwise the configured `CustomPowerShellPlugin` folders are used. |

The plugin is hoisted to the front of the plugin list. Without `-Deploy` (and
without `-ChangeDeployProfile`) it is inactive: it does not resolve profiles or
secrets, run `0.5_Process_DeploymentSettings.ps1`, or modify build inputs.

## 0. Overview

### 0.1 What is the deployment profile system?

A deployment profile is a named set of answers to the standard and project
deployment questions. It describes one place where the project is published:

| Aspect | Description |
| --- | --- |
| **What site identity the build should use** | Site URL/domain, robots indexing, service worker scope, HTTPS/www redirect, virtual directory, and repeaters API topology. |
| **Where it goes and how** | No deployment, local/UNC copy, OpenSSH upload, or a custom script. |
| **Cloudflare cache handling** | Whether to clear the cache and warm URLs. |
| **How authentication works** | Secrets are prompted masked and stored DPAPI-encrypted in ignored project-local `.private` files; never in tracked files, profile files, environment variables, or logs. |

Build mode is not part of the normal deployment wizard:

- `-Optimized` and `-UnOptimized` are mutually exclusive and override build
  mode.
- Interactive `-Deploy` runs use the profile selected in the menu and its
  `Optimized` value (or the `.PWA-configuration.json` `Optimize` default).
- Non-interactive `-Deploy` runs without `-DeployProfile` omit `-Optimized`,
  forcing an unoptimized build, so a default profile's `Optimized` value
  requires an explicit `-Optimized`.
- Non-deploy builds are optimized unless `-UnOptimized` is passed.
- The deploy wizard does not ask `Optimized`; `-ChangeDeployProfile` includes it
  in the profile editor, and an existing profile `Optimized` value is applied
  when present (explicit switches win).

Profiles are project-local: each project has its own
`<ProjectRoot>/.private/deployment/` store. `projects/repeaters` and
`projects/aprsserver` share the standard questions and each carry their own
project-specific questions and profiles.

```mermaid
flowchart LR
    A["build -Project repeaters -DeployProfile production -Deploy"] --> B{Profile exists in project .private?}
    B -- yes --> C[DeploymentPlugin loads profile Settings]
    B -- "no: interactive wizard / non-interactive error" --> D[wizard creates profile]
    D --> C
    C --> E[Resolve needed secrets and apply profile Optimized when present]
    E --> F["0.5_Process_DeploymentSettings.ps1: apply settings to live plugins and repeaters.json"]
    F --> G[Compile, copy, content-hash client assets]
    G --> H[7_PreDeployment: image manifest]
    H --> I[DeploymentPlugin transport: None/Local/OpenSsh/Custom]
    I --> J[PostDeployment: standard Cloudflare purge and URL warming]
    J --> K[(Target site)]
```

### 0.2 Why it is needed?

The same sources are published in several distinct flavors:

- Official live repeater sites, optimized and unoptimized
  (`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`,
  `source-pi2nos.hamnet.nl`, `source-pi3utr.hamnet.nl`).
- Contributor personal staging and prototype sites, optimized and unoptimized
  (for example `repeaters.genxdev.net`,
  `source-repeaters.genxdev.net`), each on a different host.
- The companion APRS server, deployed independently to a Linux host.

Without profiles, every contributor has to hand-edit tracked files before each
build. Profiles keep deployment-specific values in ignored local data plus
tracked generic configuration and hooks.

### 0.3 Why it is easier for contributors

- **One command per target.** After one setup, deploy with
  `build -Project repeaters -DeployProfile production -Deploy`.
- **Guided setup with no manual file editing.** `build -Project repeaters
  -ChangeDeployProfile` opens the profile manager; a missing profile or first
  `-Deploy` opens the standard-plus-project question wizard.
- **Safe secrets by default.** Secrets are entered masked and stored
  DPAPI-encrypted in the project's ignored `.private/deployment/secrets/`.
- **Build mode is selected for the build.** During `-Deploy`, build mode comes
  from an explicit `-Optimized`/`-UnOptimized` switch, otherwise the selected
  profile's `Optimized` value or the `.PWA-configuration.json` `Optimize`
  default. The deploy wizard does not ask `Optimized`; `-ChangeDeployProfile`
  includes it. Interactive deploys without `-DeployProfile` select a profile
  from the menu; non-interactive deploys without `-DeployProfile` default to
  unoptimized. Non-deploy builds remain optimized unless `-UnOptimized` is
  supplied.
- **Any host, any transport.** Built-in `None`, `Local`, `OpenSsh`, and
  `Custom` transports cover local/UNC copies, SSH key/certificate/password
  servers, rsync/FTP/cloud pipelines, and build-only CI runs.
- **Correct site identity automatically.** The `repeaters` `0.5` hook applies
  profile settings to the live `PWAMetaPlugin` configuration before build
  processing and generates the runtime `repeaters.json` with the resolved Google
  Maps API key.
- **Shared implementation, no divergence.** Generic deployment engine code
  lives in the installed `GenXdev.PWA` module. Project-specific behavior stays
  in small `.powershell` hooks.

## 4. Design and implementation

### 4.1 Files

| Path | Tracked | Purpose |
|---|---|---|
| [`projects/repeaters/.defaults-config/.PWA-configuration.json`](../projects/repeaters/.defaults-config/.PWA-configuration.json) | yes | Tracked PWA build defaults including the repeaters project-specific `DeploymentPlugin` questions (standard `Transport`/`Cloudflare` are built into the module). |
| [`projects/repeaters/.defaults-config/repeaters.json`](../projects/repeaters/.defaults-config/repeaters.json) | yes | Tracked repeater registry template and topology defaults. |
| `projects/repeaters/.PWA-configuration.json` | no (generated) | Working config copied from `.defaults-config` before `Build-PWAProject`. |
| `projects/repeaters/repeaters.json` | no (generated) | Working registry; copied from the template for non-deploy builds and generated by the `0.5` hook for `-Deploy`; content-hashed into output. |
| [`projects/repeaters/.powershell/0.5_Process_DeploymentSettings.ps1`](../projects/repeaters/.powershell/0.5_Process_DeploymentSettings.ps1) | yes | Applies remaining profile settings to the live `PWAMetaPlugin` instance and writes `repeaters.json` (a profile `Optimized` value is applied generically by `DeploymentPlugin` first when present). |
| [`projects/repeaters/.powershell/RepeaterDeploymentSettings.ps1`](../projects/repeaters/.powershell/RepeaterDeploymentSettings.ps1) | yes | Project-specific helper for the `0.5` hook: repeater topology planning, proxy/CSP/shortcut metadata, runtime registry generation. |
| [`projects/repeaters/.powershell/7_PreDeployment.ps1`](../projects/repeaters/.powershell/7_PreDeployment.ps1) | yes | Generates the image manifest during deployment. |
| [`projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json) | yes | Tracked APRS project config using standard `DeploymentPlugin` questions and the declarative OpenSSH `PostDeploy` recipe. |
| [`projects/aprsserver/.powershell/4_CopyToOutput.ps1`](../projects/aprsserver/.powershell/4_CopyToOutput.ps1) | yes | Packages the APRS server files into the build output (`src`, `bin`, `public`, `apache`, `systemd`, `config`, root README/installer), excluding `config/config.php` and logs. |
| [`projects/aprsserver/.powershell/7_PreDeployment.ps1`](../projects/aprsserver/.powershell/7_PreDeployment.ps1) | yes | Logs that the APRS project is ready for packaging. |
| `projects/*/.private/deployment/deploy.settings.psd1` | no (ignored) | Project-local private settings; stores `DefaultProfile`. |
| `projects/*/.private/deployment/profiles/<name>.psd1` | no (ignored) | One project-local deployment profile per file. |
| `projects/*/.private/deployment/secrets/*.dpapi` | no (ignored) | DPAPI-encrypted secrets (`<profile>-<key>.dpapi`, lower-case; chars outside `a-z0-9._-` are percent-encoded). |
| `projects/*/.private/deployment/drafts/<name>.psd1` | no (ignored) | Unfinished profile editor session; auto-saved and offered for resume. |
| [`buildscripts/build.psm1`](../buildscripts/build.psm1) | yes | `build` wrapper: copies tracked defaults into working config/registry files and forwards `Build-PWAProject` parameters. |
| [`buildscripts/migrate-legacy-deployment.ps1`](../buildscripts/migrate-legacy-deployment.ps1) | yes | Converts legacy solution-root `.private/deployment` profiles, drafts, and secrets into the project-local stores on the first `ensuretoolchain.ps1` run. |

[.gitignore](../.gitignore) covers the solution-root `.private/` folder (scripts
and other contributor files), project-local `projects/*/.private/`, and the
generated working files. The root `.private` folder itself is kept; only
`.private/deployment` is removed after migration.

Project-local deployment state sits inside the project root, so `GenXdev.PWA`
hardcodes `.private\*` and `*\.private\*` baseline exclusions so profiles and
DPAPI secret files cannot enter build output. The repeaters defaults keep the
same wildcards in both root and `PWAAssetsDeployment` `FileExcludes` as a
defense in depth when reusing this configuration.

On the first `ensuretoolchain.ps1` invocation,
[`buildscripts/migrate-legacy-deployment.ps1`](../buildscripts/migrate-legacy-deployment.ps1)
converts legacy solution-root `.private/deployment` profiles, drafts, and DPAPI
secrets into both project stores:

- Splits profiles and maps `BuildMode`, `Repeaters.Entries`, and `Deploy` to the
  current profile shape.
- Converts legacy `Sftp` transports to `OpenSsh` with the same connection
  fields, file patterns, mirror behavior, and password secret.
- Renames secret files without decrypting or overwriting existing files.
- Removes `.private/deployment` after migration, or archives it under
  `.private/deployment.migrated` when unmigrated items remain.
- Leaves the root `.private` folder and unrelated files in place. Existing
  project-local profiles, drafts, settings, and secrets are never overwritten.

### 4.2 Private folder and secrets

Each project stores private deployment state under
`<ProjectRoot>/.private/deployment/`:

- `deploy.settings.psd1` stores `DefaultProfile`.
- `profiles/<name>.psd1` stores one profile per file. Files contain `Settings`
  (the question-tree answer hashtable); profile files never contain secret
  values.
- `secrets/<profile>-<key>.dpapi` stores a DPAPI-encrypted secret named from
  the profile and the secret question key, lower-cased with characters outside
  `a-z0-9._-` percent-encoded. For
  example:
  - repeaters Google Maps API key: `<profile>-mapsapikey.dpapi`
  - OpenSSH password: `<profile>-password.dpapi`
  The DPAPI payload matches Windows PowerShell
  `ConvertFrom-SecureString`/`ConvertTo-SecureString` (UTF-16LE payload), tied
  to the current Windows user and machine.
- `drafts/<name>.psd1` stores an unfinished profile editor session.

Profiles and secret files are per project and per target machine. A shared
profile file can be dropped into the project profiles folder; missing required
secrets and stored undecryptable secrets are prompted once interactively, or
fail with a clear error under `-NonInteractive`. Optional secrets with no
stored file are skipped during deployment and are set through the profile
wizard or manual editor.

### 4.3 Question tree and profile shape

`DeploymentPlugin` is configured in the project's `.PWA-configuration.json`.
The module always asks these standard questions first:

1. `Transport` selection (`None`, `Local`, `OpenSsh`, `Custom`, default
   `None`) with branch fields:
   - `Local`: `LocalPath`, `Mirror` (default true).
   - `OpenSsh`: `Server`, `Port` (default 22), `UserName`, `RemotePath`,
     optional `IdentityFile`, optional `Password` secret, `Mirror` (default
     false).
   - `Custom`: `Script`, optional `Arguments`, `Mirror` (default false).
2. `Cloudflare` boolean (`Do you use Cloudflare?`, default true).
   - On yes, a `ClearCacheAndWarmUrls` boolean asks whether to clear the cache
     and warm the urls.
   - On yes, it asks for secret `ApiToken`, string `ZoneId`, and optional secret
     `UserAgent`.
   - Enabled profile shape:
     `Cloudflare = @{ ClearCacheAndWarmUrls = @{ ZoneId = '<zone-id>' } }`, with
     `ApiToken` and `UserAgent` stored as `<profile>-apitoken.dpapi` and
     `<profile>-useragent.dpapi`.
   - Leaving `UserAgent` empty generates a random
     `GenXDevWarmBot<10 random uppercase letters>/1.0` value.
   - Disabled profiles store `Cloudflare = $null` or
     `Cloudflare = @{ ClearCacheAndWarmUrls = $null }`.

After the standard questions, the repeaters project questions run:

1. `SiteUrl` string.
2. `VirtualDir` optional string.
3. `Robots` wizard: `Index` and `Follow` booleans (default false/false).
4. `ServiceWorkerScope` optional string.
5. `EnableHttpsRedirect`, `WwwRedirect` booleans.
6. `MapsApiKey` secret.
7. `Repeaters` wizard:
   - `ApiMode` selection (`Proxy` default or `Direct`).
   - `DefaultRepeaterId` string (default `pi2nos`).
   - `PI2NOS` and `PI3UTR` booleans with per-repeater `onTrue` submenus for
     `LocalApiProxyPrefix`, `UpstreamOrigin`, and `AprsBaseUrl`.

The APRS project has no project-specific deployment questions; it uses the
standard `Transport` and `Cloudflare` questions plus its declarative OpenSSH
`PostDeploy` recipe.

`Optimized` is not asked by the normal deploy wizard. It is included in the
`-ChangeDeployProfile` profile editor; existing profile `Optimized` values are
applied when present, with explicit build switches winning. Profile `Settings`
uses a nested hashtable. Disabled repeater booleans store `$null`; enabled
repeaters store their nested field hashtable. `VirtualDir`,
`ServiceWorkerScope`, `IdentityFile`, `Password`, and `Arguments` are `$null`
when left empty.

Each question or group in the standard and project deployment trees can carry a
multiline `description`:

- The wizard and manual editor show leaf descriptions above the question and
  group/branch descriptions when entering that section, with a colored header
  repeating the project name, separators, and highlighted bullet labels
  (`- Label: Text`).
- Boolean questions and confirmations use Spectre Yes/No selection menus with
  arrow-key navigation and a highlighted default.
- Profile names allow spaces and normal filename characters; only
  Windows-forbidden file characters and trailing spaces or dots are rejected,
  with the specific reason shown.
- Standard questions provide transport and Cloudflare guidance; project
  questions include contributor hints for site identity, robots, Maps key, and
  repeater topology.

Advanced manual profile fields are still honored when present in `Settings`:

- `CspOptimized`, `CspUnoptimized`, `CspOrigins`
- `AssociatedWebAppsOptimized`, `AssociatedWebAppsUnoptimized`
- `ReverseProxyEndpoints`, `Repeaters.ExtraRepeaters`, and per-repeater
  `Endpoints` overrides
- `Local` and `OpenSsh` transport branches may also contain optional manual
  `Exclude` and `Preserve` string arrays, merged with the project
  `Transports.PostDeploy` file selection and preserve lists.

These fields are not asked by the wizard; add them manually to the profile
`.psd1` when a deployment needs them. The profile editor preserves them when
saving.

### 4.4 Selection, management, and resolution

Profile resolution per project is:

1. Explicit `-DeployProfile` parameter.
2. Interactive profile menu when profiles exist; the list includes each
   existing profile plus `+ New profile`, which prompts for an unused profile
   name and runs the question-tree wizard to create it.
3. `DefaultProfile` in the project's `deploy.settings.psd1`.
4. Exactly one available profile.
5. Interactive wizard for a missing profile name or when no profiles exist.
6. Non-interactive runs fail clearly when no matching profile exists.

`DeploymentPlugin` is active only for `-Deploy` or `-ChangeDeployProfile`.
`-DeployProfile` without either is ignored for a plain build.

`build -Project repeaters -ChangeDeployProfile` opens the profile editor for
the selected project; with multiple targets each project's profile editor opens
sequentially. After the optional draft prompt, it first asks how to
configure the profile:

- `All settings` runs the guided question wizard seeded with the current
  profile values as prompt defaults, then asks to confirm saving the profile.
  This editor wizard includes the standard `Transport`, `Cloudflare`, and
  editor-only `Optimized` questions before the project questions.
- `Select a setting` opens the ordered manual root settings menu.

The manual root menu contains the tree's root settings plus:

- `Clone an existing profile...` (choose a source, enter a new profile name;
  secret values are not copied).
- `Start from scratch` (enter a new profile name; defaults seed the tree).
- `Save profile` (confirmation; writes `profiles/<name>.psd1` without secret
  values and removes the draft).
- `Set as default profile`.
- `Delete profile` (confirmation; optionally deletes the profile's stored
  DPAPI secret files).
- `.. Done` (exit without saving; the draft remains available for resume).

Selecting a setting edits that leaf using the same prompt type, validation,
masking, defaults, and optional semantics as the wizard. Boolean and selection
branches show their child settings only when active; deactivating a branch
stores `$null`/removes its inactive data. Secret entries show `(stored)` or
`(not set)` and replace or clear the DPAPI file without displaying plaintext.

When an unfinished draft exists for the selected profile, the editor offers
`Resume draft` or `Discard draft` before the mode prompt. Saving removes the
draft; quitting with `.. Done` keeps it.

`-ChangeDeployProfile` alone skips the build. Combined with `-Deploy`, the
build/deploy continues with the saved profile. `-NonInteractive` disables all
prompts and fails clearly for management or missing profiles/secrets.

`Build-PWAProject` parameter sets are `Build` (default), `Deploy`
(`-Deploy` with optional `-DeployProfile`, `-NonInteractive`; multiple projects
allowed), and `ManageDeployment` (`-ChangeDeployProfile` for one or more
projects, processed sequentially; optional `-DeployProfile` and `-Deploy`).

Multi-project behavior:

- `-DeployProfile <name>` is one global name applied to every selected target
  project; each target resolves it in its own `.private/deployment` store.
- Interactive `-Deploy` without `-DeployProfile` prompts each project that has
  profiles (existing profiles plus `+ New profile`), tagged with the project
  name, before building; `DefaultProfile` is not used until
  `-NonInteractive` or no interactive menu applies.
- `-NonInteractive` skips profile menus and uses each project's
  `DefaultProfile`, or its single profile. Different profile names unattended
  require per-project defaults or separate targeted calls.
- An explicit profile name missing from a target warns and starts that
  project's wizard interactively, or fails with `can't find deployment "NAME"`
  under `-NonInteractive`.

### 4.5 Secrets and OpenSSH askpass

- Secrets resolve during `DeploymentPlugin.EnsureToolChain` before the `0.5`
  hook and transports: required secret questions prompt masked or fail
  non-interactively; stored DPAPI files are reused when decryptable. Optional
  secrets such as the OpenSSH `Password` are not prompted when no secret file
  exists; set them through the wizard or profile editor. A stored secret that
  cannot be decrypted prompts once; leaving an optional one empty removes the
  unusable DPAPI file.
- Standard Cloudflare uses secret keys `ApiToken`
  (`<profile>-apitoken.dpapi`) and optional `UserAgent`
  (`<profile>-useragent.dpapi`) resolved into
  `Settings.Cloudflare.ClearCacheAndWarmUrls.ApiToken` and `.UserAgent` only
  when the clear cache/warm urls branch is enabled. Empty `UserAgent` uses a
  random `GenXDevWarmBot<10 random uppercase letters>/1.0` value.
- The OpenSSH `Password` secret is optional. When a stored password secret is
  configured, the `OpenSsh` transport launches `ssh`/`sftp` with:
  - An ephemeral user-temp password file.
  - A generated `.cmd` askpass helper that uses `type "<file>"` and only
    answers password/passphrase prompts.
  - Only standard `SSH_ASKPASS` and `SSH_ASKPASS_REQUIRE=force` set for those
    child processes; files are deleted in `finally`, even on failure.
  - No custom environment variables, `pwsh` askpass process, or module load per
    prompt.
  When no stored `Password` exists, OpenSSH runs with `BatchMode=yes` and
  requires working SSH config, ssh-agent, key, or certificate authentication.
- Secrets are never written to profile files, tracked files, or logs.

### 4.6 Project settings processing (`0.5` hook)

The build wrapper copies
[`projects/repeaters/.defaults-config/.PWA-configuration.json`](../projects/repeaters/.defaults-config/.PWA-configuration.json)
to the working `.PWA-configuration.json` and copies the default registry
template to working `repeaters.json` so plain builds work without deployment
state.

When `-Deploy` is active, `DeploymentPlugin` resolves the fixed-name
`0.5_Process_DeploymentSettings.ps1` hook from:

- The project script folder first (`.powershell`).
- The solution script folder second (`buildscripts`).

It uses its own optional `ProjectScriptFolder`/`SolutionScriptFolder` settings
or falls back to `CustomPowerShellPlugin`'s settings. It runs the found hook
in-process during `EnsureToolChain` with:

```powershell
param($State, $PluginConfiguration, $Deployment)
```

A missing hook is skipped when no explicit DeploymentPlugin script folders were
configured; explicitly configured folders with no hook fail clearly.

`$Deployment` is a plain nested hashtable with `ProfileName` and resolved
`Settings`.

Before invoking the hook, `DeploymentPlugin` applies a profile
`Settings.Optimized` value when present (boolean or parseable string) to
`$State.ProjectConfiguration.Optimize`. Explicit `-Optimized`/`-Unoptimized`
switches win before and after the hook, so project hooks do not copy
`Optimized` themselves.

For `repeaters`, the hook:

1. Applies `SiteUrl`, `Robots`, `VirtualDir`, `ServiceWorkerScope`,
   `EnableHttpsRedirect`, `WwwRedirect`, CSP values/origins, associated web
   apps, reverse-proxy endpoints, and manifest shortcuts to the live
   `PWAMetaPlugin` instance configuration. `Robots.Index` also drives generated
   `robots.txt`: false emits deny-all, true uses the optimized/unoptimized
   `RobotsTxtOptimized`/`RobotsTxtUnoptimized` lists from the tracked meta
   configuration. `Sitemap.Optimized`/`Sitemap.Unoptimized` entries similarly
   drive generated `sitemap.xml` for the selected build flavor.
2. Builds the repeater API plan from `Settings.Repeaters` (and optional manual
   profile overrides), including Proxy/Direct mode, enabled repeaters, proxy
   rules, direct CSP origins, and shortcuts.
3. Resolves the Google Maps API key from the already-resolved
   `Settings.MapsApiKey` secret, rejects a missing or placeholder key, and
   writes the effective `projects/repeaters/repeaters.json` with the key and
   topology. The build copies and content-hashes that file like any other
   client asset.

For `aprsserver`, `DeploymentPlugin` applies a profile `Settings.Optimized`
value when present, so no `0.5` hook is needed; the APRS source files are
packaged by `4_CopyToOutput.ps1`.

In-process hooks `1_PreProcessing.ps1`, `7_PreDeployment.ps1`, and
`9_PostDeployment.ps1` also receive `$Deployment` as a third parameter when
deployment is active. Projects using `DeploymentPlugin` do not need an
`8_Deployment.ps1` hook; the plugin runs the configured transport in its
`Deployment` phase and standard Cloudflare handling in its `PostDeployment`
phase.

### 4.7 Transports and declarative post-deploy

The plugin's generic transport engine supports:

| Transport | Behavior |
| --- | --- |
| `None` | Skip deployment. |
| `Local` | Copy selected build output to `LocalPath`; `Mirror` deletes stale destination files and empty directories. |
| `OpenSsh` | Upload with system OpenSSH `ssh`/`sftp`; POSIX and Windows drive/UNC paths (remote PowerShell); upload ordering with `serviceworker.js` last; optional `IdentityFile` and `Password` secret/askpass; `Mirror` can delete stale remote files and empty directories while protecting `Preserve` patterns. SSH/SFTP calls use a 15-second connection timeout; process pipes are drained concurrently while feeding SFTP input, and Ctrl+C cancels the active transport and terminates its child process tree. |
| `Custom` | Run a script relative to the solution root (or absolute) with a context containing `ProfileName`, `Project`, `SourcePath`, `Optimized`, `Mirror`, `Settings`, `Arguments`, `SolutionRoot`, and `ProjectRoot`. |

Optional `Transports.PostDeploy.<Transport>` configuration supports
`FileSelection` (`Folders`, `Exclude`, `RootFiles`), `Preserve`,
`StopServiceCommand`, `PostCommands`, and `RestartServiceCommand`:

- For `OpenSsh`, `StopServiceCommand` runs after creating the remote root and
  before upload; failure fails deployment.
- `PostCommands` run after upload in one remote shell call (POSIX commands
  joined with `&&`; Windows remote as one PowerShell script); failure fails
  deployment.
- `RestartServiceCommand` runs last with failures reported as warnings.
- The `{remoteRoot}` token is replaced in `StopServiceCommand`, `PostCommands`,
  and `RestartServiceCommand`.

`Mirror` and `Preserve` behavior:

- Existing repeaters profiles set `Mirror = $true` for `Local`, `OpenSsh`, and
  report `Mirror` in the `Custom` context, so stale cache-busted files from
  earlier builds are removed at the destination while `Preserve` patterns are
  skipped.
- The standard `OpenSsh` and `Custom` question defaults are `Mirror = $false`;
  set `Mirror` to true in the profile transport branch when stale cleanup is
  wanted.
- Existing APRS profiles omit `Mirror` (effective false) and keep server
  configuration/runtime state.
- Optional per-profile `Exclude` and `Preserve` arrays in a `Local` or `OpenSsh`
  branch are merged with the project-level `Transports.PostDeploy` lists, so
  different profiles can keep site-specific file exclusions and preserved
  files.

### 4.8 Standard Cloudflare handling

When the profile enables `ClearCacheAndWarmUrls` and the transport is not
`None` or `Local`, `DeploymentPlugin.PostDeployment`:

1. waits for deployment to settle,
2. purges the Cloudflare zone cache with
   `POST https://api.cloudflare.com/client/v4/zones/<ZoneId>/purge_cache` and
   `{"purge_everything":true}` using the resolved `ApiToken`, and
3. warms the site root and deployed output URLs using the active
   `PWAMetaPlugin` site host and the resolved `UserAgent` secret (empty or
   missing uses a random `GenXDevWarmBot<10 random uppercase letters>/1.0`
   value).

**URL warming rule:** always send an identifiable, non-empty User-Agent; a
blank or browser-like agent makes the parallel warm-up look like a DDoS source.
The question is masked and DPAPI-stored; keep the value out of profiles and
logs.

Disable the Cloudflare action in a profile to skip both steps. Cloudflare
handling is non-critical: missing `ZoneId`, failed cache purge, and failed URL
warming requests are reported as warnings and do not fail the deployment (the
files remain deployed). Legacy profiles with `Cloudflare = @{}` are normalized
on load; stored `ApiToken` secrets resolve normally, and `ZoneId`/`UserAgent`
are edited through the profile editor.

APRS OpenSSH deployment uses declarative `Transports.PostDeploy.OpenSsh` in
[`projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json):

- upload only `src`, `bin`, `public`, `apache`, `systemd`, `config` and root
  `README.md` (when present) /
  [`install-apache-php.sh`](../projects/aprsserver/install-apache-php.sh);
- exclude `config/config.php` and `*.log`;
- upload and overwrite `config/banned*.json` from the tracked ban lists;
- run the post-deploy commands that create `var/`, create
  `config/config.php` from the sample when missing, tune ring buffer/source
  filters, and fix permissions;
- attempt `sudo -n systemctl restart genxdev-aprs-ingest` (a restart failure
  is a warning because files are already deployed).

APRS deployment does not mirror, so server configuration and runtime state are
kept. `Custom` APRS transport runs its script with the packaged build output
as `SourcePath`; the script handles its own installation/restart behavior.

### 4.9 Runtime API definitions (`repeaters.json`)

`repeaters.json` is the client-side half of the deployment API topology and is
profile-driven:

| Aspect | Behavior |
| --- | --- |
| **Runtime content** | `defaultRepeaterId`, enabled repeaters, per-repeater `apiBase`, endpoints (`config`, `info`, `events`, `history`, `telemetryHistory`, `recordings`, `historyIndex`, `historyRoot`, `profile`, `whep`, `flv`, optional `aprsEvents`/`aprsStations`), and `googleMapsApiKey`. |
| **URL resolution** | `new URL(apiBase + endpoint, applicationRoot)` accepts both relative same-origin proxy paths and absolute upstream URLs; absolute endpoint URLs are returned as-is by [`RepeaterUrlBuilder.ts`](../projects/repeaters/src/typescript/shared/RepeaterUrlBuilder.ts). |
| **Coupling** | Public proxy paths and CSP origins must match these definitions. `WebServer.ReverseProxyEndpoints` and `repeaters.json` are derived from the same profile topology. |
| **Profile model** | `Settings.Repeaters` has `ApiMode` (`Proxy` or `Direct`), `DefaultRepeaterId`, `PI2NOS`/`PI3UTR` (enabled plus `LocalApiProxyPrefix`, `UpstreamOrigin`, `AprsBaseUrl`), and optional manual `ExtraRepeaters`/`Endpoints`. The Google Maps API key is not stored in the profile; it resolves from the DPAPI secret `secrets/<profile>-mapsapikey.dpapi`. Content data (`id`, `callsign`, `name`, `profileOverrides`) stays in the tracked registry template. |
| **Generation** | The working `repeaters.json` is generated before compilation by the `0.5` hook for deployments (or copied from the template for plain builds). The PWA build copies and content-hashes it and rewrites references. Tracked defaults are never modified by a build or deployment. |
| **Derivation and validation** | The profile plan derives `ReverseProxyEndpoints` (Proxy mode) and CSP `connect-src`/`media-src` origins (Direct mode) into the live `PWAMetaPlugin` configuration and derives manifest `Shortcuts` from enabled repeaters. `DefaultRepeaterId` must be enabled; Proxy mode requires an absolute `UpstreamOrigin`; Direct mode sets the upstream origin as `apiBase` and absolute APRS endpoints; empty `AprsBaseUrl` removes APRS endpoints. The `0.5` hook rejects a missing or placeholder Maps API key. |

### 5.0 Configuration and secrets

- [`projects/repeaters/.defaults-config/repeaters.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/repeaters.json)
  is the tracked repeater registry template (endpoint paths and
  `profileOverrides`). Keep real keys out of commits; profiles supply API
  topology and the Google Maps API key is stored DPAPI-encrypted in the
  repeaters project's `.private/deployment/secrets/`. Use a referrer-restricted
  browser key for each deployment.
- `repeater-info.json` is fetched at runtime and is the source for profile
  data, coordinates, overlays, and translations. Do not hardcode profile data
  in TypeScript.
- Reverse-proxy targets come from the active profile's `Settings.Repeaters`
  plan (applied to the live plugin configuration by the `0.5` hook), or from
  the tracked `.defaults-config/.PWA-configuration.json` defaults when no
  profile is configured; see [README.md](./README.md) for runtime rules.
- The APRS server config (`projects/aprsserver/config/config.php`) and stored
  secrets are never committed. Never log or commit API keys or credentials.
  See [feature-aprsserver.md](./feature-aprsserver.md) for APRS
  configuration options.
