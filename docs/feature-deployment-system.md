# Deployment profile system

This document describes the deployment profile system's design and
implementation. The core module is `buildscripts/deployment.psm1`; profiles are
selected by `build.psm1` and applied by the project hooks described below.

## 0. Overview

### 0.1 What is the deployment profile system?

A deployment profile is a named set of settings that describes one place where
the project is published. One profile answers:

- **What is being built**: optimized or unoptimized.
- **What site identity the build should use**: site URL/domain, robots
  indexing, service worker scope, CSP origins, oEmbed base URL, proxy targets,
  and similar metadata.
- **Where it goes and how**: no deployment, local/UNC copy, OpenSSH upload, or
  a custom script (FTP/FTPS, WebDAV, rsync, cloud hosting, ...).
- **How authentication works**: the optional OpenSSH password secret and the
  Google Maps API key are prompted masked and stored DPAPI-encrypted in ignored
  secret files (or prompted interactively), never in tracked files, profile
  files, or environment variables.

A profile is stored as a private, git-ignored profile file. The build wrapper
selects a profile by name (`-DeployProfile`), uses its `Optimized` boolean as
the build mode when deploying, generates the working `.PWA-configuration.json`
with its metadata merged before `Build-PWAProject`, and its deployment hook
uses the profile's transport to publish the output.

```mermaid
flowchart LR
    A[build -DeployProfile production -Deploy] --> B{Profile exists?}
    B -- yes --> C[Read profile Optimized bool]
    B -- "no: can't find deployment NAME" --> D[wizard creates profile]
    D --> C
    C --> E[Build wrapper generates working .PWA-configuration.json and repeaters.json with profile overrides]
    E --> F[Compile, copy, content-hash client assets]
    F --> H[7_PreDeployment: image manifest]
    H --> I[8_Deployment: profile transport]
    I --> J[(Target site)]
    A2[build -Deploy without profile name] --> S[menu: profiles + New profile]
    S --> C
```

### 0.2 Why is it needed?

The same sources are published in several distinct flavors:

- Official live repeater sites, optimized and unoptimized
  (`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`,
  `source-pi2nos.hamnet.nl`, `source-pi3utr.hamnet.nl`).
- Contributor personal staging and prototype sites, optimized and unoptimized
  (for example `repeaters.genxdev.net`,
  `source-repeaters.genxdev.net`), each on a different host.

Without profiles, every contributor has to hand-edit tracked files before each
build:

- `SiteUrlOptimized` / `SiteUrlUnoptimized` to match their own domain.
- `Robots` flags so staging copies are not indexed as duplicate content.
- CSP origins, oEmbed URLs, service worker scope, proxy targets and HTTPS
  redirect behaviour for hosts that differ from production (including hosts
  without TLS).
- A personal `.powershell` deploy script and `deploy.settings.psd1` with
  private IP addresses and paths.

That causes dirty working trees, merge conflicts, accidental commits of
private values, inconsistent behavior between contributors, and a different
recipe for every person. The profile system moves all of that into ignored
local data plus tracked, generic build hooks.

### 0.3 Why it is easier for contributors

- **One command per target.** After one setup, deploy with
  `build -Project repeaters -DeployProfile production -Deploy` or
  `build -Project repeaters -DeployProfile prototype-source -Deploy`.
  No editing of tracked config, no custom scripts, and no build-mode switch.
- **Guided setup with no manual file editing.** A typo in the profile name
  prints `can't find deployment "NAME"` and opens an interactive menu
  wizard that walks through build
  mode, site URL, robots, repeaters/API topology and Maps key, scope,
  transports, host/path, and secrets, then saves the profile in the private
  folder. After `ensuretoolchain.ps1`, all prompt
  dependencies are already installed through `GenXdev.PWA`.
- **Safe secrets by default.** Passwords and the Google Maps API key are
  entered masked and stored DPAPI-encrypted (`ConvertFrom-SecureString`) in
  ignored secret files under `.private/deployment/secrets/`, not in plaintext
  files, profile files, environment variables, or git history. Staging and
  production never mix.
- **Build mode is part of the target.** Each profile has an `Optimized`
  boolean; `-Deploy` builds optimized or unoptimized (staging/prototype)
  accordingly. Non-deploy builds (`make.cmd`, plain `build`) are always
  optimized.
- **Any host, any transport.** Built-in `None`, `Local`, `OpenSsh`, and
  `Custom` transports cover plain HTTP LAN hosts, local/UNC copies, SSH
  key/certificate/password-secret servers, rsync/FTP/cloud pipelines, and
  build-only CI runs. Contributors are not forced onto one provider.
- **Correct site identity automatically.** Domain, canonical/Open Graph URLs,
  robots, service worker scope, CSP, oEmbed, and HTTPS redirect behavior are
  applied from the profile during preprocessing, so the built output is
  correct for the chosen flavor without editing tracked configuration.
- **Shared hooks, no divergence.** The tracked hooks only read profiles and
  dispatch generic transports. Contributor-visible bugs are fixed once for
  everyone; personal values live outside git.
- **Predictable SEO for the whole ecosystem.** Production profiles build with
  indexing enabled; contributor staging and prototype profiles build with
  `noindex`/`nofollow`, preventing duplicate copies of the status map from
  competing with the official sites in search results.

### 0.4 Reader guide

- [2. Background: why profiles](#2-background-why-profiles) — deployment
  flavors and constraints.
- [4. Design and implementation](#4-design-and-implementation) — files, profile
  model, selection and wizard flow, password storage, preprocessing overrides,
  deployment hooks, build switch, runtime API definitions.

## 2. Background: why profiles

There are multiple deployment flavors:

- Official live repeater sites, optimized and unoptimized
  (`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`,
  `source-pi2nos.hamnet.nl`, `source-pi3utr.hamnet.nl`).
- Contributor personal staging and prototype sites, optimized and unoptimized
  (for example `repeaters.genxdev.net`,
  `source-repeaters.genxdev.net`).

Each flavor can have a different server, different access method (SSH, local
copy, FTP/FTPS, WebDAV, rsync, cloud hosting, manual, ...), different
hosting (HTTPS or plain HTTP), different SEO settings (`Robots`), different
domains and CSP origins, and different secrets. A solution must work for
everyone without committing private values. `deploy.settings.psd1` has never
been committed in this repository.

## 4. Design and implementation

### 4.1 Files

| Path | Tracked | Purpose |
|---|---|---|
| `projects/repeaters/.defaults-config/repeaters.json` | yes | Tracked repeater registry template and production topology defaults. |
| `projects/repeaters/.defaults-config/.PWA-configuration.json` | yes | Tracked PWA build defaults. |
| `projects/repeaters/.PWA-configuration.json` | no (generated) | Working config: default plus merged profile overrides. |
| `projects/repeaters/repeaters.json` | no (generated) | Working registry: default template plus merged profile topology; hashed into output. |
| `.private/deployment/deploy.settings.psd1` | no (ignored) | Private settings; stores `DefaultProfile` (legacy `Profiles` tables are migrated on read). |
| `.private/deployment/profiles/<name>.psd1` | no (ignored) | One deployment profile per file, named by profile name. |
| `.private/deployment/secrets/<secret>.dpapi` | no (ignored) | DPAPI-encrypted deployment secret (`ConvertFrom-SecureString`): password or Google Maps API key. |
| `.private/deployment/drafts/<name>.psd1` | no (ignored) | Unfinished profile editor/wizard state, auto-saved before each prompt. |
| `buildscripts/deployment.psm1` | yes | Profile loading, validation, UI, transports, secret resolution, repeater API planning. |
| `buildscripts/ssh-askpass.ps1` | yes | `SSH_ASKPASS` helper for the `OpenSsh` transport: answers OpenSSH password/passphrase prompts from a DPAPI-encrypted deployment secret; rejects host-key confirmation prompts. |
| `buildscripts/ssh-askpass.cmd` | yes | Launcher that exposes `ssh-askpass.ps1` to the system OpenSSH `ssh`/`sftp` clients. |
| `buildscripts/build.psm1` | yes | Adds `-DeployProfile`, `-ChangeDeployProfile`, `-NonInteractive`, and deployment `-Verbose` logging; profile selection and wizard handoff. |
| `projects/repeaters/.powershell/7_PreDeployment.ps1` | yes | Generates the image manifest (`-Deploy`). |
| `projects/repeaters/.powershell/8_Deployment.ps1` | yes | Deploys built site with the selected profile transport. |
| `projects/aprsserver/.powershell/8_Deployment.ps1` | yes | Deploys APRS server with the selected profile section. |

`.gitignore` additions:

```gitignore
.private/
deploy.settings.psd1
projects/*/.powershell/deploy.settings.psd1
projects/*/.powershell/local/
projects/aprsserver/config/config.php
projects/repeaters/.PWA-configuration.json
projects/repeaters/repeaters.json
projects/repeaters/.htaccess
projects/repeaters/web.config
projects/repeaters/pwa.webmanifest
projects/repeaters/oembed/index.json
projects/repeaters/.well-known/web-app-origin-association/index.json
projects/repeaters/src/typescript/ApplicationConfiguration.ts
projects/repeaters/src/typescript/WorkerLocations.ts
```

### 4.2 Private folder

Private state lives under the git-ignored `.private/deployment/` folder:

- `deploy.settings.psd1` stores `DefaultProfile`. Override its path with
  `REPEATERS_DEPLOY_SETTINGS`.
- `profiles/<name>.psd1` stores one profile per file; the file name (without
  `.psd1`) is the profile name. Override the directory with
  `REPEATERS_DEPLOY_PROFILE_DIR`.
- `secrets/<secret>.dpapi` stores DPAPI-encrypted secrets. The secret name is
  derived automatically from the profile name (`repeaters-<profile>` for the
  site password, `aprs-<profile>` for the APRS server password, and
  `maps-<profile>` for the Google Maps API key); no secret name is asked.
  Profile files never contain passwords or API keys, so they can be shared
  safely; missing secrets are prompted once on the target user/machine.
- `drafts/<name>.psd1` stores an unfinished profile editor session. Drafts are
  saved automatically before each prompt, so interrupting the wizard/editor
  (Ctrl+C, closing the terminal, validation failure) keeps your entered
  values. Next time the editor opens for that profile name it offers to resume
  the draft. Drafts are deleted after a successful save or confirmed discard.
- Profile names must be file-name-safe.

Dropping a shared `<name>.psd1` profile file into the profiles directory makes
it available immediately. Invalid files are skipped with a warning. If
`deploy.settings.psd1` still contains a legacy `Profiles` table, reading it
writes each profile to `profiles/<name>.psd1` and removes the inline table.
The build cmdlet and hooks resolve the locations through the shared module
helpers.

### 4.3 Profile model

A profile file (`profiles/<name>.psd1`) contains one profile table:

```powershell
@{
    Optimized           = $true         # $true production, $false staging/prototype (source maps)
    SiteUrl             = 'https://pi2nos.hamnet.nl/'
    Robots              = @{ Index = $true; Follow = $true }
    VirtualDir          = ''
    ServiceWorkerScope  = ''
    EnableHttpsRedirect = $true
    # optional: WwwRedirect, CspOptimized, CspUnoptimized,
    # AssociatedWebAppsOptimized, AssociatedWebAppsUnoptimized,
    # ReverseProxyEndpoints
    Repeaters = @{
        ApiMode          = 'Proxy'    # Proxy | Direct
        DefaultRepeaterId = 'pi2nos'
        Entries = @{
            'pi2nos' = @{
                Enabled             = $true
                LocalApiProxyPrefix = ''
                UpstreamOrigin      = 'https://pi2nos.hamnet.nl/'
                AprsBaseUrl         = 'https://pi2nos.hamnet.nl/api/aprs/'
            }
            'pi3utr' = @{
                Enabled             = $true
                LocalApiProxyPrefix = 'pi3utr/'
                UpstreamOrigin      = 'https://pi3utr.hamnet.nl/'
                AprsBaseUrl         = 'https://pi2nos.hamnet.nl/api/aprs/'
            }
        }
        ExtraRepeaters = @()
        Deploy = @{
            Transport      = 'OpenSsh' # None | Local | OpenSsh | Custom
            Server         = 'pi2nos.hamnet.nl'
            Port           = 22
            UserName       = 'deploy'
            RemotePath     = '/var/www/pi2nos'
            IdentityFile   = ''        # optional; empty uses SSH config/agent/keys/certificates
            PasswordSecret = ''        # optional; empty requires working non-interactive key/certificate auth
            Exclude        = @('web.config')
            Preserve       = @()
        }
    }
    AprsServer = @{
        Deploy = @{ Transport = 'None' }   # None | OpenSsh | Custom
    }
}
```

Transports: `None`; `Local` (copy to `LocalPath`, optional `Exclude` and
`Preserve` globs; repeaters only); `OpenSsh`
(shared upload engine using the system OpenSSH `ssh`/`sftp` client, honoring
SSH config, ssh-agent, keys, and SSH certificates; `Server`, `Port`,
`UserName`, `RemotePath`, optional `IdentityFile`, optional `PasswordSecret`,
`Exclude`, `Preserve`; POSIX paths and Windows drive/UNC paths are supported,
with Windows targets managed through remote PowerShell); `Custom` (a local
script receives a context object
with `ProfileName`, `Project`, `SourcePath`, `Optimized`, `Settings`,
`Arguments`, `SolutionRoot`). `Custom` covers FTP/FTPS, WebDAV, rsync, cloud
hosting, etc. The OpenSSH password secret and the Google Maps API key are
resolved from DPAPI-encrypted secret files or interactive prompts; they are
not written into profile files or environment variables. When `OpenSsh` has a
`PasswordSecret`, the shared engine exposes the secret to the OpenSSH client
through `SSH_ASKPASS`/`SSH_ASKPASS_REQUIRE=force` (using
`buildscripts/ssh-askpass.cmd` and `ssh-askpass.ps1`) and allows one password
attempt (`NumberOfPasswordPrompts=1`); keys, ssh-agent, and certificates are
still tried first. When `PasswordSecret` is blank or unset, `OpenSsh` keeps
`BatchMode=yes` and never prompts, so deployment requires working
non-interactive SSH config, ssh-agent, key, or certificate authentication.
The askpass helper answers only password/passphrase prompts and
rejects host-key confirmation prompts. APRS server `OpenSsh`
deployments always restart
`genxdev-aprs-ingest` after upload.

Mirror deployment: repeaters site deployments mirror by default with every
transport (`Local`, `OpenSsh`, and the `Mirror` flag in the `Custom`
context) — all new output is uploaded and files under the remote root that are
not in the build output are deleted (including cache-busted `*_cachable_*`
files from earlier builds), then empty directories are removed. `Preserve`
patterns are never deleted. Set `Mirror = $false` in the profile `Deploy`
section to disable stale-file cleanup. No server-side script is used; cleanup
runs over the same local/SSH connection. APRS server deployment does not
mirror (server state/configuration must be kept).

### 4.4 Selection, typo detection, and interactive wizard

Resolution order:

1. `-DeployProfile` parameter on the build cmdlet/wrapper.
2. `REPEATERS_DEPLOY_PROFILE` environment variable.
3. When `-Deploy` is given without a profile name in an interactive session,
   a `SelectionPrompt` lists existing profiles plus `+ New profile`.
   Choosing `+ New profile` asks for the name and opens the profile wizard; the
   selection proceeds as if it was supplied to `-DeployProfile`.
4. `DefaultProfile` in private settings.
5. If exactly one profile exists, use it.
6. Non-interactive sessions (`-NonInteractive` or no interactive console) use
   steps 1, 2, 4, or 5 and fail when nothing matches.

When `-Deploy` (or deployment is requested) and no profile can be resolved,
or the named profile is not found:

- Print exactly `can't find deployment "NAME"`.
- If interactive and a wizard is allowed: ask for the profile name when it is
  missing, then start the profile editor to create the profile.
- If non-interactive: fail with a clear error.

Interactive profile editor (Spectre.Console through
`GenXdev\Invoke-SpectrePrompt`, `GenXdev\Write-SpectreLine`, and
`GenXdev\Write-SpectreMarkupLine`). Profiles are the files in
`.private/deployment/profiles/`; there is no manual file-path prompt.

When creating a new profile with no other profiles present, the editor opens
directly with defaults from `.PWA-configuration.json` and the registry
topology. When other profiles exist, choose where to start:

- `Clone an existing profile...` — copies a profile from the profiles
  directory under the new name (literal `Password`/`PlainPassword` and legacy
  `GoogleMapsApiKey` fields are stripped; `PasswordSecret` references are
  kept). Stored secrets stay keyed to their profile name, so the clone enters
  its own secrets when needed.
- `Start from scratch` — seeds defaults.

When editing an existing profile or creating one from a cloned profile, the
editor opens pre-filled and first asks:

- `All settings` — guided wizard asking settings one by one, most important
  first, with section headers and short info lines explaining what each
  question configures:
  1. Build mode.
  2. Site identity and search engine indexing: site URL, robots. Robots default
     to `noindex`/`nofollow` for staging and prototype sites; production hosts
     (`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`, `pi2nos.hamnet.nl`,
     `pi3utr.hamnet.nl`) automatically get `index`/`follow` and skip the
     question.
  3. Repeaters API topology: API mode, Google Maps API key (a usable stored
     DPAPI secret is reused; otherwise answering No opens the documented Google
     Cloud Console page with `GenXdev\Open-Webbrowser` and asks again until Yes,
     then prompts masked and stores the key encrypted), per-repeater topology,
     default repeater.
  4. Web app site settings (explicitly for the repeaters PWA, not the APRS
     server): virtual dir, service worker scope, HTTPS redirect.
  5. Repeaters deployment transport.
  6. APRS server deployment transport (clearly labelled as the separate APRS
     PHP server configuration and the last wizard section).

  Site `<meta>` metadata (description, author, theme, manifest names, etc.) is
  not part of profiles; it stays in `.PWA-configuration.json` for all
  deployments. Profiles only override deployment-specific site identity and
  runtime settings.

  It then validates, shows the summary, and asks to save.
- `Select a setting` — the menu-driven editor for changing individual settings
  or choosing `Save profile`.

A brand-new profile started from scratch (including when no profiles exist yet)
skips that menu and goes straight into the guided wizard. If wizard validation
fails or saving is declined, it falls back to the individual settings menu.

Saving writes `profiles/<name>.psd1`. Unfinished editor/wizard state is kept
as `drafts/<name>.psd1` and offered for resume next time; it is removed on save
or confirmed discard. The profile's `Optimized` boolean controls the build
mode when deploying. The menu editor offers:

- Build mode (optimized production vs unoptimized staging/prototype with
  TypeScript source maps for debugging in browser DevTools), site URL.
- Robots index/follow, virtual dir, service worker scope, HTTPS redirect.
- Repeaters and API topology: enable/disable repeaters, default repeater, API
  mode, Google Maps API key secret (stored or not set; selecting it prompts
  masked for a new key and stores it DPAPI-encrypted), per-repeater local API
  proxy prefix/upstream origin/APRS base, endpoint overrides, deployment-only
  extra repeaters, and explicit confirmation to add/remove entries in the
  tracked registry file.
- Repeaters deployment transport and APRS server deployment transport, with
  their fields, exclude/preserve patterns, and a `Set password now` masked
  prompt that stores a DPAPI-encrypted secret file (section 4.5).
- `Exclude` and `Preserve` file-pattern lists are advanced optional settings;
  the guided wizard skips them (leaving existing values untouched). Edit them
  under `Select a setting` → transport settings or directly in the profile
  `.psd1` when needed. APRS deployment does not use them (it preserves
  `config.php` and banned lists itself).
- Security-critical CSP tuning is intentionally **manual-only** in the profile
  `.psd1` (not asked in the wizard or menu editor):
  - `CspOptimized` / `CspUnoptimized` (string): full replacement
    Content-Security-Policy header value for that build flavor.
  - `CspOrigins` (string[]): extra origins appended to the `connect-src` and
    `media-src` directives of both CSP variants. `Direct` API mode already adds
    its upstream and APRS origins automatically, so this is only for additional
    cross-origin APIs. Wrong origins can break maps/audio or weaken security, so
    review the built `web.config`/`.htaccess` CSP header after editing.
- `Save profile` validates the site URL, repeater topology, Google Maps key,
  and transport fields (Local requires `LocalPath`; OpenSsh requires
  `Server`, `UserName`, `RemotePath`; Custom requires `Script`). A missing
  Maps key secret warns for `Transport = None` and blocks saving for a real
  transport. It then shows a summary, asks for confirmation, and writes
  `profiles/<name>.psd1`.

Build mode and profiles:

- Build mode selection in the `build` wrapper:
  - Without `-Deploy`, the build is always optimized (`make.cmd` takes this
    path; no profile is auto-selected).
  - With `-Deploy`, the selected profile's `Optimized` boolean chooses
    optimized or unoptimized compilation for `Build-PWAProject`.
- A profile's `Optimized` value is an identity choice:
  - `Optimized = $true`: production-style deployment.
  - `Optimized = $false`: staging/prototype deployment with different settings
    (site URL, robots, CSP, Maps key, transport) and unoptimized output that
    keeps TypeScript source maps for debugging from browser DevTools.
- Optimized and unoptimized publications normally use separate profiles, for
  example `pi2nos` (`Optimized = $true`, `https://pi2nos.hamnet.nl/`) and
  `pi2nos-source` (`Optimized = $false`,
  `https://source-pi2nos.hamnet.nl/`), each with its own site URL, robots,
  CSP, Maps key, and deployment transport.
- The build-mode prompt in the profile editor describes these choices:
  optimized production versus unoptimized staging/prototype deployment with
  TypeScript source maps for DevTools debugging.
- Profile menus show `name (Optimized|UnOptimized) site-url`; the `-Deploy`
  selection menu lists all profiles plus `+ New profile`.
- Profile names are case-insensitive (Windows-only solution), so `Production`
  and `production` refer to the same `production.psd1` file and typos in
  casing are accepted.

Validation:

- Saving the profile validates repeater topology through the same planner used
  for generated `repeaters.json` and proxy derivation.
- Profile settings are written only to the ignored private file. Editing
  repeaters offers an explicit, confirmed action to change the tracked
  registry file.

### 4.5 Secret storage (DPAPI secret files)

- Profile files are shareable: they never contain a password or API key, and
  the secret name is derived automatically from the profile name.
- Ask for secrets with a masked prompt (fallback: `Read-Host -AsSecureString`).
- Storage: encrypt the SecureString with `ConvertFrom-SecureString` (Windows
  DPAPI, current user) and write the encrypted string to
  `.private/deployment/secrets/<secret>.dpapi`. No environment variables are
  used for passwords or the Google Maps API key.
- The Google Maps API key secret name is derived automatically as
  `maps-<profile>`. OpenSSH password secret names are explicit
  `PasswordSecret` profile fields; the wizard suggests `repeaters-<profile>` or
  `aprs-<profile>`, but leaving the field empty disables password fallback.
- At deploy time: for `OpenSsh` with `PasswordSecret`, validate/decrypt the
  secret and expose its path to the OpenSSH client through `SSH_ASKPASS`. The
  system OpenSSH client invokes `buildscripts/ssh-askpass.cmd`, which decrypts
  the secret file and returns the password for password/passphrase prompts.
  Before building with a profile: read and decrypt the Maps key secret into
  the generated runtime repeater registry.
- Passwords are optional in the wizard and profile editor: leaving the
  password secret empty uses key/SSH-agent/certificate authentication only and
  requires that non-interactive setup to work (`BatchMode=yes`). Setting a
  `PasswordSecret` enables the DPAPI password fallback via the askpass helper.
  The password can be set or changed later under `Set password now` or by
  editing the transport.
- The Maps key is prompted masked in the repeater wizard when no usable stored
  secret exists, and can be replaced later under `Manage repeaters` →
  `Google Maps API key`.
- Missing secret detection: when deploying an OpenSsh profile with
  `PasswordSecret`, the password secret is checked; when building
  with a profile the Maps key secret is checked. If
  the file is missing or cannot be decrypted for the current user/machine (for
  example a shared profile on another machine), it prompts once, stores the new
  encrypted secret file, and continues. Later builds/transports reuse the
  stored secret without prompting.
- Missing-secret prompts show a separator, a yellow warning line describing the
  missing or unreadable secret, a blank line, a white instruction line, and a
  masked `>` prompt.
- Non-interactive sessions fail with a clear error when a required secret is
  missing or cannot be decrypted.
- Never print secrets, and never write them to tracked files, profile files,
  or environment variables. The askpass helper receives only the secret file
  path through its environment and writes the password to OpenSSH's askpass
  pipe.
- DPAPI ties the encrypted value to the same Windows user and machine; a new
  machine or user is detected and prompted once. `.private/` is git-ignored.
- Deleting a profile offers to delete its configured OpenSSH password
  secret(s) and Maps key secret files.

### 4.6 Preprocessing overrides

`Write-DeploymentProjectConfigurations` in `buildscripts/deployment.psm1` runs
from the build wrapper before `Build-PWAProject`:

1. Read the tracked default `projects/repeaters/.defaults-config/.PWA-configuration.json`
   (or the project's existing `.PWA-configuration.json` if no defaults folder
   exists).
2. If a deployment profile is selected, merge its metadata into the working
   configuration: `SiteUrl` (both flavors and manifest IDs), `Robots`, CSP
   origins/replacements, `VirtualDir`, oEmbed base/entries, associated web
   apps, `WebServer` flags/reverse-proxy targets, manifest `Shortcuts`, and
   `ServiceWorker.Scope`.
3. Write the working `projects/repeaters/.PWA-configuration.json`, which is
   generated and ignored; tracked defaults are never modified. Non-deploy
   builds without a profile receive the unmodified default copy.
4. Read `.defaults-config/repeaters.json` and write the working
   `projects/repeaters/repeaters.json` from the profile's `Repeaters` topology.
   When a profile is active, its `maps-<profile>` DPAPI secret supplies the
   Google Maps API key; a missing or unreadable secret prompts once
   interactively and is stored before the registry is written. The PWA build
   copies and content-hashes this runtime file with the other client assets
   and rewrites references to its final filename.
5. The `build` wrapper passes the resolved profile name to deployment hooks
   through `REPEATERS_DEPLOY_PROFILE`; `8_Deployment.ps1` resolves the same
   profile for validation and transport settings.

### 4.7 Deployment hooks

- Repeaters `8_Deployment.ps1`: resolve profile, validate that the generated
  working `projects/repeaters/repeaters.json` has a resolved Maps key, then
  call `Invoke-DeploymentTransport` with the `Repeaters.Deploy` section. A
  `None` transport skips deployment.
- APRS `8_Deployment.ps1`: resolve profile, use `AprsServer.Deploy`
  (`None`, `OpenSsh`, or `Custom`). `OpenSsh` uses the shared OpenSSH upload
  engine, including the optional `PasswordSecret` askpass fallback; `Custom`
  calls the custom transport with the APRS project root as source. `OpenSsh`
  always attempts to restart `genxdev-aprs-ingest` after upload.
- `7_PreDeployment.ps1` (image manifest) stays.
- The runtime `repeaters.json` is generated before compilation by the build
  wrapper and is copied/content-hashed with the other client assets; no
  post-processing hook or fixed-filename override is used.

### 4.8 Build cmdlet profile switch

Implemented as `-ChangeDeployProfile` on the `build` wrapper. It opens a
Spectre.Console menu (same pattern as the missing-profile wizard):

1. `SelectionPrompt` lists existing profiles, pre-highlights the
   current/default one with `SelectionPrompt.DefaultValue`, and has a
   `+ New profile` option; `.. Done` exits.
2. Selecting an existing profile shows `Edit profile`, `Manage repeaters`,
   `Set as default`, and `Delete profile`.
   - `Edit profile` edits build mode, site URL, robots, virtual dir, service
     worker scope, HTTPS redirect, repeaters/API topology, repeaters
     transport, and APRS transport. CSP settings remain manual-only in the
     profile `.psd1`. Saving writes `profiles/<name>.psd1`.
   - `Manage repeaters` edits enable/disable, default repeater, API mode,
     Google Maps API key secret, per-repeater local API proxy
     prefix/upstream/APRS base, endpoint overrides, deployment-only extra
     repeaters, and (with explicit confirmation) adds or removes entries in the
     tracked registry file.
   - `Set as default` updates `DefaultProfile`.
   - `Delete profile` removes `profiles/<name>.psd1` and offers to delete its
     stored password and Google Maps API key secret files.
3. `+ New profile` asks for a file-name-safe name, then asks what to start
   from (clone an existing profile or start from scratch; skipped when no
   other profiles exist). Cloning opens the profile editor pre-filled with the
   source profile; starting from scratch goes straight into the guided wizard
   with default values. Saving creates `profiles/<name>.psd1`.
4. Password and Maps key prompts are masked; secrets are stored encrypted with
   `ConvertFrom-SecureString` in `.private/deployment/secrets/`. Editing a
   profile keeps stored secrets unless `Set password now` is chosen or a new
   Maps key is entered.
5. Non-interactive sessions fail with a clear error.

When `-ChangeDeployProfile` is used alone, the command saves and exits without
building. Combined with `-Deploy`, it continues the build/deploy with the
selected profile; the profile's `Optimized` boolean then selects the build
mode. `-Deploy` without `-DeployProfile` opens the profile selection menu
(profiles + `+ New profile`) and proceeds as if the selection was passed to
`-DeployProfile`.
`-NonInteractive` disables all prompts; CI uses `-DeployProfile` or
`REPEATERS_DEPLOY_PROFILE`.

### 4.9 Runtime API definitions (`repeaters.json`)

`repeaters.json` is the client-side half of the deployment API topology and is
profile-driven:

- **Runtime content**: `defaultRepeaterId`, enabled repeaters, per-repeater
  `apiBase`, endpoints (`config`, `info`, `events`, `history`,
  `telemetryHistory`, `recordings`, `historyIndex`, `historyRoot`, `profile`,
  `whep`, `flv`, optional `aprsEvents`/`aprsStations`), and
  `googleMapsApiKey`.
- **URL resolution**: `new URL(apiBase + endpoint, applicationRoot)` accepts
  both relative same-origin proxy paths and absolute upstream URLs; absolute
  endpoint URLs are returned as-is by
  `projects/repeaters/src/typescript/shared/RepeaterUrlBuilder.ts`.
- **Coupling**: public proxy paths and CSP origins must match these
  definitions. `WebServer.ReverseProxyEndpoints` and `repeaters.json` are two
  halves of the same mapping and are derived from the same profile topology.
- **Profile model**: the `Repeaters` section has `ApiMode` (`Proxy` or
  `Direct`), `DefaultRepeaterId`, `Entries` keyed by repeater id (`Enabled`,
  `LocalApiProxyPrefix`, `UpstreamOrigin`, `AprsBaseUrl`, optional `Endpoints`
  overrides), `ExtraRepeaters`, and `Deploy`. The Google Maps API key is not
  stored in the profile; it comes from the DPAPI secret `maps-<profile>`.
  Content data (`id`, `callsign`, `name`, `profileOverrides`, `pluginDefaults`)
  stays in the tracked registry template. Unlisted repeaters default to enabled
  with the template topology.
- **Generation**: the tracked registry template remains in
  `.defaults-config/repeaters.json`. Before compilation, the build wrapper
  writes the effective working `projects/repeaters/repeaters.json`; the PWA
  build copies and content-hashes it with normal client assets and rewrites
  references. Tracked defaults are never modified. The `Manage repeaters` UI
  can optionally edit the tracked registry template after explicit
  confirmation.
- **Derivation and validation**: the profile merge derives
  `ReverseProxyEndpoints` (Proxy mode) and CSP `connect-src`/`media-src`
  origins (Direct mode) into the working `.PWA-configuration.json` and derives
  manifest `Shortcuts` from the enabled repeaters. `DefaultRepeaterId` must be
  enabled; Proxy mode requires an absolute `UpstreamOrigin`; Direct mode sets
  the upstream origin as `apiBase` and absolute APRS endpoints; empty
  `AprsBaseUrl` removes APRS endpoints. `8_Deployment.ps1` rejects missing
  Maps keys (registry placeholder) for real deployments.
- **Asset handling**: the generated runtime registry is content-hashed like a
  normal client asset and its filename references are rewritten; no
  `FixedFilenames` or `HttpServerFileList` override is needed.
- **Endpoint usage**: `historyRoot` is used by `RepeaterHistoryService` to
  resolve static history bucket URLs. Unused upstream profile stream fields
  (`uri.signalEventStream`, `uri.signalWebsocketStream`, `uri.audiostream`)
  and `ApiConfig.instances` were removed from the TypeScript models;
  `repeaters.json` is the single API URL source.


### 5.0 Configuration and secrets

- [`projects/repeaters/.defaults-config/repeaters.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/repeaters.json)
  is the tracked repeater registry template (endpoint paths and
  `profileOverrides`). Keep real keys out of commits; deployment profiles
  supply the API topology, and the Google Maps API key is stored as a
  DPAPI-encrypted secret in ignored `.private/deployment/secrets/`
  (`maps-<profile>.dpapi`, prompted once when missing or not decryptable).
  `build` generates the working `projects/repeaters/repeaters.json` before
  compilation; the PWA build content-hashes it into the output. Tracked
  defaults in `.defaults-config/` are never modified by a build or deployment.
  Profiles live in ignored `.private/deployment/profiles/<name>.psd1` files
  (default profile name in `.private/deployment/deploy.settings.psd1`);
  passwords and the Maps key are stored as DPAPI-encrypted files in ignored
  `.private/deployment/secrets/`. Use a referrer-restricted browser key for
  each deployment.
- `repeater-info.json` is fetched at runtime and is the source for profile
  data, coordinates, overlays, and translations. Do not hardcode profile data
  in TypeScript.
- Reverse-proxy targets are generated from the selected profile's
  `Repeaters` section (or fall back to
  [`projects/repeaters/.defaults-config/.PWA-configuration.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/.PWA-configuration.json)
  when no profile is configured); see
  [CORS and reverse proxies](#cors-and-reverse-proxies) and
  [docs/feature-deployment-system.md](docs/feature-deployment-system.md).
- The APRS server config (`projects/aprsserver/config/config.php`) and stored
  secrets (passwords, Google Maps API key) are never committed. Never log or
  commit API keys or credentials.
  See [docs/feature-aprsserver.md](docs/feature-aprsserver.md) for its configuration options,
  and
  [docs/feature-deployment-system.md](docs/feature-deployment-system.md#49-runtime-api-definitions-repeatersjson)
  for the runtime endpoint configuration.