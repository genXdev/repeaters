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
- `DeploymentPlugin` asks its enabled module-owned standard questions first:
  - `Transport` (`None`, `Local`, `OpenSsh`, `Custom` with branch fields).
  - `Cloudflare` (`Do you use Cloudflare?` → clear cache and warm urls? →
    `ApiToken` secret and `ZoneId`).
  - Each can be disabled with `PluginConfiguration.StandardQuestions`
    (`Transport`, `Cloudflare`, `Optimized` booleans, default `true`).
- `StandardQuestions.OpenSshMirrorDefault` (default `false`) sets the default
  of the OpenSSH `Mirror` question.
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
`<ProjectRoot>/.private/deployment/` store. `projects/repeaters`, `projects/apiproxyserver`, and
`projects/cloudflareWorker` each carry their own project-specific questions
and profiles; the Worker adds its own `Worker`, `Repeaters`, and `Aprs`
question trees.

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
  (for example `repeaters.genxdev.net`), each on a different host.
- The companion API proxy server, deployed independently to a Linux host as
  the HAMNET/on-premises fallback for the Cloudflare Worker, which serves the
  same public contract on Cloudflare edge infrastructure.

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
| [`projects/apiproxyserver/.PWA-configuration.json`](../projects/apiproxyserver/.PWA-configuration.json) | yes | Tracked API proxy server project config using the standard `Transport` question, disabling the standard `Cloudflare` question through `StandardQuestions`, adding the shared `Repeaters`, `AllowedOrigins`, `AllowedReferers`, `AudioCacheWindowHours`, and `Aprs` questions, and the declarative OpenSSH `PostDeploy` recipe. |
| [`projects/apiproxyserver/.powershell/0.5_Process_DeploymentSettings.ps1`](../projects/apiproxyserver/.powershell/0.5_Process_DeploymentSettings.ps1) | yes | Generates non-secret `config/deployment.json` from the deployment profile answers and `config/deployment.defaults.json`; the PHP server merges it over `config/config.php`. |
| [`projects/apiproxyserver/.powershell/4_CopyToOutput.ps1`](../projects/apiproxyserver/.powershell/4_CopyToOutput.ps1) | yes | Packages the API proxy server files into the build output (`src`, `bin`, `public`, `apache`, `systemd`, `config`, root README/installer), excluding `config/config.php`, `config/deployment.defaults.json`, and logs while including generated `config/deployment.json`. |
| [`projects/apiproxyserver/.powershell/7_PreDeployment.ps1`](../projects/apiproxyserver/.powershell/7_PreDeployment.ps1) | yes | Logs that the API proxy server project is ready for packaging. |
| [`projects/cloudflareWorker/.PWA-configuration.json`](../projects/cloudflareWorker/.PWA-configuration.json) | yes | Tracked Cloudflare Worker config with `StandardQuestions` disabled and the project-specific `Worker`, `Repeaters`, and `Aprs` question trees. |
| [`projects/cloudflareWorker/.powershell/4_CopyToOutput.ps1`](../projects/cloudflareWorker/.powershell/4_CopyToOutput.ps1) | yes | Packages the Worker `src` and `config` folders into the build output. |
| [`projects/cloudflareWorker/.powershell/Publish-CloudflareWorker.ps1`](../projects/cloudflareWorker/.powershell/Publish-CloudflareWorker.ps1) | yes | Validates profile settings, builds the Worker configuration and upload metadata, uploads the Worker modules with Durable Object bindings/migration, and creates or updates Worker routes. |
| [`projects/cloudflareWorker/.powershell/9_PostDeployment.ps1`](../projects/cloudflareWorker/.powershell/9_PostDeployment.ps1) | yes | Runs `Publish-CloudflareWorker.ps1` during post-deployment with the packaged output and resolved profile settings. |
| `projects/*/.private/deployment/deploy.settings.psd1` | no (ignored) | Project-local private settings; stores `DefaultProfile`. |
| `projects/*/.private/deployment/profiles/<name>.psd1` | no (ignored) | One project-local deployment profile per file. |
| `projects/*/.private/deployment/secrets/*.dpapi` | no (ignored) | DPAPI-encrypted secrets (`<profile>-<key>.dpapi`, lower-case; chars outside `a-z0-9._-` are percent-encoded). |
| `projects/*/.private/deployment/drafts/<name>.psd1` | no (ignored) | Unfinished profile editor session; auto-saved and offered for resume. |
| [`buildscripts/build.psm1`](../buildscripts/build.psm1) | yes | `build` wrapper: copies tracked defaults into working config/registry files and forwards `Build-PWAProject` parameters. |

[.gitignore](../.gitignore) covers the solution-root `.private/` folder (scripts
and other contributor files), project-local `projects/*/.private/`, and the
generated working files. The root `.private` folder itself is kept for
contributor scripts and private files.

Project-local deployment state sits inside the project root, so `GenXdev.PWA`
hardcodes `.private\*` and `*\.private\*` baseline exclusions so profiles and
DPAPI secret files cannot enter build output. The repeaters defaults keep the
same wildcards in both root and `PWAAssetsDeployment` `FileExcludes` as a
defense in depth when reusing this configuration.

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
The module-owned standard questions run first unless disabled by
`PluginConfiguration.StandardQuestions` (`Transport`, `Cloudflare`, and
editor-only `Optimized` booleans, all defaulting to `true`). The same object has
`OpenSshMirrorDefault` (default `false`) to set the OpenSSH `Mirror` question
default; the repeaters project sets it to `true`:

1. `Transport` selection (`None`, `Local`, `OpenSsh`, `Custom`, default
   `None`) with branch fields:
   - `Local`: `LocalPath`, `Mirror` (default true).
   - `OpenSsh`: `Server`, `Port` (default 22), `UserName`, `RemotePath`,
     optional `IdentityFile`, optional `Password` secret, `Mirror` (default
     `OpenSshMirrorDefault`).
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

A disabled standard question is omitted from the wizard and profile editor;
the runtime treats a missing `Transport` as `None` and skips missing Cloudflare
handling. `Transport`, `Cloudflare`, and `Optimized` remain reserved project
setting keys even when hidden.

After the enabled standard questions, the repeaters project questions run:

1. `SiteUrl` string.
2. `VirtualDir` optional string.
3. `Robots` wizard: `Index` and `Follow` booleans (default false/false).
4. `ServiceWorkerScope` optional string.
5. `EnableHttpsRedirect`, `WwwRedirect` booleans.
6. `MapProvider` selection (`OpenFreeMap` default or `Google`). Its `Google`
   branch contains the optional `MapsApiKey` secret question; `OpenFreeMap` skips
   the branch, and secret resolution ignores secrets in unselected branches.
   The `0.5` hook still requires a real key when Google is selected.
7. `Repeaters` wizard:
   - `UseCloudflareWorker` selection (`Yes` default or `No`).
     - `Yes` asks `ConfigureApiProxyServerFallback` (`Yes` default or `No`).
       `Yes` asks the shared `ApiProxyServerUrl`; `No` uses the official HAMNET
       origins as origin reverse-proxy fallback.
     - `No` asks `ConfigureApiProxyServer` (`Yes` default or `No`). `Yes` asks
       the shared `ApiProxyServerUrl`; `No` asks `UseDirect` (default false).
       `UseDirect = false` reverse-proxies same-origin paths to the official
       HAMNET origins; `UseDirect = true` makes the browser call those origins
       directly, which requires CORS on the official upstreams.
   - `ApiProxyServerUrl` is the API proxy server root/origin (default
     `http://192.168.1.14:8099/`). Its question description includes the
     Hobbyscoop live same-host example `http://127.0.0.1:8099/`, the LAN
     Pi-hole example `http://192.168.1.14:8099/`, and a public host example.
     Do not include `/pi2nos/` or `/pi3utr/`; the local prefixes and APRS paths
     are appended automatically.
   - `DefaultRepeaterId` string (default `pi2nos`).
   - `PI2NOS` and `PI3UTR` booleans with per-repeater `onTrue` submenus for
     `LocalApiProxyPrefix` only. APRS has no separate base URL question and is
     derived from the selected backend.

The API proxy server project uses the standard `Transport` question, disables
the standard `Cloudflare` question through
`PluginConfiguration.StandardQuestions`, and adds the shared `Repeaters`,
`AllowedOrigins`, `AllowedReferers`, `AudioCacheWindowHours`, and `Aprs`
project questions plus its declarative OpenSSH `PostDeploy` recipe. Its
`0.5_Process_DeploymentSettings.ps1` hook turns those answers into
`config/deployment.json`, which the PHP server merges over
`config/config.php`.

The `cloudflareWorker` project disables the module-owned standard questions via
`PluginConfiguration.StandardQuestions` and adds `Worker`, `Repeaters`, and
`Aprs` question trees. They collect the Cloudflare Worker name, account id,
DPAPI `DeploymentApiToken` secret, route `ZoneName` and comma-separated
`HostNames` for route management, optional `workers.dev` enablement, allowed
CORS origins, per-repeater local prefixes/upstream origins, and APRS-IS
host, port, callsign, and source filters. The Worker also
provides edge caching for metadata/history/audio endpoints and a shared FLV
relay per repeater. The project `9_PostDeployment.ps1` hook uploads the Worker
and manages routes through the Cloudflare API. See
[feature-cloudflare-worker.md](./feature-cloudflare-worker.md).

`Optimized` is not asked by the normal deploy wizard. It is included in the
`-ChangeDeployProfile` profile editor; existing profile `Optimized` values are
applied when present, with explicit build switches winning. Profile `Settings`
uses a nested hashtable. Selection answers store the chosen choice key and
keyless selection branches merge their fields into the enclosing settings
object. Disabled repeater booleans store `$null`; enabled repeaters store their
nested field hashtable. `VirtualDir`, `ServiceWorkerScope`, `IdentityFile`,
`Password`, and `Arguments` are `$null` when left empty.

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
- Enabled standard questions provide transport and Cloudflare guidance; project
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
  This editor wizard includes the enabled standard `Transport`, `Cloudflare`,
  and editor-only `Optimized` questions before the project questions.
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
   profile overrides), including the Cloudflare Worker/API proxy server/HAMNET
   topology, enabled repeaters, local prefixes, derived API and APRS proxy
   routes or direct endpoints, direct CSP origins, and shortcuts.
3. Resolves the Google Maps API key from the active `Google` branch's
   `Settings.MapsApiKey` secret, rejects a missing or placeholder key only when
   `MapProvider` is `Google`, and writes the effective
   `projects/repeaters/repeaters.json` with the key and topology. The build
   copies and content-hashes that file like any other client asset.

For `apiproxyserver`, the `0.5` hook (`0.5_Process_DeploymentSettings.ps1`)
turns the shared `Repeaters`, `AllowedOrigins`, `AllowedReferers`,
`AudioCacheWindowHours`, and `Aprs` answers into `config/deployment.json`. The
API proxy server files are packaged by `4_CopyToOutput.ps1`, and its OpenSSH
post-deploy recipe restarts both `genxdev-apiproxyserver-ingest` and
`genxdev-apiproxyserver-relay`.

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

- Repeaters deployment profiles use `Mirror = $true` for `Local` and, by
  default, `OpenSsh`, and report `Mirror` in the `Custom` context, so stale
  cache-busted files from earlier builds are removed at the destination while
  `Preserve` patterns are skipped.
- The module standard `OpenSsh` and `Custom` question defaults are
  `Mirror = $false`; the repeaters project sets
  `PluginConfiguration.StandardQuestions.OpenSshMirrorDefault = true` so new
  OpenSSH profiles default `Mirror` to yes. Set `Mirror` explicitly in a profile
  transport branch when a different value is needed.
- API proxy server OpenSSH profiles default `Mirror` to no and keep server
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
files remain deployed). Stored `ApiToken` secrets resolve normally, and
`ZoneId`/`UserAgent` are edited through the profile editor.

API proxy server OpenSSH deployment uses declarative
`Transports.PostDeploy.OpenSsh` in
[`projects/apiproxyserver/.PWA-configuration.json`](../projects/apiproxyserver/.PWA-configuration.json):

- upload only `src`, `bin`, `public`, `apache`, `systemd`, `config` and root
  `README.md` (when present) /
  [`install-apache-php.sh`](../projects/apiproxyserver/install-apache-php.sh);
- exclude `config/config.php` and `*.log`;
- upload and overwrite `config/banned*.json` from the tracked ban lists;
- run the post-deploy commands that create `var/cache`, create
  `config/config.php` from the sample when missing, tune ring buffer/source
  filters, and fix permissions on both daemon scripts;
- attempt `sudo -n sh -c 'systemctl restart genxdev-apiproxyserver-ingest
  genxdev-apiproxyserver-relay'` (a restart failure is a warning because files
  are already deployed).

The API proxy server OpenSSH question defaults `Mirror` to no; keep it disabled
so server configuration and runtime state are kept. The OpenSSH post-deploy
recipe uploads the installer but does not run it; run
`install-apache-php.sh` once manually on a new server (see
[feature-apiproxyserver.md#install-on-linux-debianraspbian](./feature-apiproxyserver.md#install-on-linux-debianraspbian)).
`Custom` transport runs its script with the packaged build output as
`SourcePath`; the script handles its own installation/restart behavior.

### 4.9 Runtime API definitions (`repeaters.json`)

`repeaters.json` is the client-side half of the deployment API topology and is
profile-driven:

| Aspect | Behavior |
| --- | --- |
| **Runtime content** | `defaultRepeaterId`, `mapProvider` (`openfreemap` default or `google`), enabled repeaters, per-repeater `apiBase`, endpoints (`config`, `info`, `events`, `history`, `telemetryHistory`, `recordings`, `historyIndex`, `historyRoot`, `profile`, `whep`, `flv`, `hamnet`, optional `aprsEvents`/`aprsStations`), and `googleMapsApiKey` (Google provider only). |
| **URL resolution** | `new URL(apiBase + endpoint, applicationRoot)` accepts both relative same-origin proxy paths and absolute upstream URLs; absolute endpoint URLs are returned as-is by [`RepeaterUrlBuilder.ts`](../projects/repeaters/src/typescript/shared/RepeaterUrlBuilder.ts). |
| **Coupling** | Public proxy paths and CSP origins must match these definitions. `WebServer.ReverseProxyEndpoints` and `repeaters.json` are derived from the same profile topology. |
| **Profile model** | `Settings.Repeaters` has `UseCloudflareWorker`, `ConfigureApiProxyServerFallback`, `ConfigureApiProxyServer`, shared `ApiProxyServerUrl`, `UseDirect`, `DefaultRepeaterId`, `PI2NOS`/`PI3UTR` (enabled plus `LocalApiProxyPrefix`), and optional manual `ExtraRepeaters`/`Endpoints`. The hook still reads legacy profile fields (`ApiMode`, per-repeater `UpstreamOrigin`, per-entry/shared `AprsBaseUrl`). `Settings.MapProvider` (`OpenFreeMap` default or `Google`) is written to `repeaters.json` as `mapProvider`. The Google Maps API key is not stored in the profile; it resolves from the DPAPI secret `secrets/<profile>-mapsapikey.dpapi` and is used only for the Google provider. Content data (`id`, `callsign`, `name`, `profileOverrides`) stays in the tracked registry template. |
| **Generation** | The working `repeaters.json` is generated before compilation by the `0.5` hook for deployments (or copied from the template for plain builds). The PWA build copies and content-hashes it and rewrites references. Tracked defaults are never modified by a build or deployment. |
| **Derivation and validation** | The profile plan derives `ReverseProxyEndpoints` (Proxy mode) and CSP `connect-src`/`media-src` origins (Direct mode) into the live `PWAMetaPlugin` configuration and derives manifest `Shortcuts` from enabled repeaters. `DefaultRepeaterId` must be enabled. When `ApiProxyServerUrl` is selected, `api/`, history, metadata, and `repeater-info.json` targets use `<ApiProxyServerUrl>/<LocalApiProxyPrefix>/...` and APRS uses `<ApiProxyServerUrl>/<LocalApiProxyPrefix>/api/aprs/`; without an API proxy server, official HAMNET origins are used and shared APRS is `https://pi2nos.hamnet.nl/api/aprs/`. `Direct` is only available when no Cloudflare Worker or API proxy server is selected; it sets each official HAMNET origin as `apiBase`, omits proxy rules, and writes absolute APRS endpoints. The `0.5` hook rejects invalid URLs and a missing or placeholder Maps API key only when the provider is `Google`; `OpenFreeMap` removes `googleMapsApiKey` from entries and adds `https://tiles.openfreemap.org` to the CSP origins. |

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
- The API proxy server config (`projects/apiproxyserver/config/config.php`)
  and stored secrets are never committed. Never log or commit API keys or
  credentials. See
  [feature-apiproxyserver.md](./feature-apiproxyserver.md) for its
  configuration options (including `allowedOrigins`, `allowedReferers`,
  `apiRepeaters`, `cache`, and `relay`).
