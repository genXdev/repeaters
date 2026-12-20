[![Stichting Hobbyfonds SCOOP repeaters status map](./projects/repeaters/assets/images/icons/1200x630.jpeg)](https://hobbyscoop.nl/)

[![Made by Human](https://madebyhuman.iamjarl.com/badges/made-white.svg)](https://madebyhuman.iamjarl.com/badges)

# Repeaters PWA

A Progressive Web Application that shows the live status map of the Dutch
amateur radio repeaters **PI2NOS** and **PI3UTR**, operated by
[Stichting Scoop Hobbyfonds / Hobbyscoop](https://hobbyscoop.nl/).

The app is a rewrite of the old PC7X AngularJS status map, using a dependency-less WebComponents architecture. It
keeps the familiar map view and behavior of the original client and adds a
modern PWA shell, offline support, and an own APRS backend.

## What it shows

- Interactive map with all repeater sites, coverage maps, and the Netherlands
  country highlight.
- Live transmitter and receiver state, signal strength bars and circles,
  transmitter circles, and per-site audio levels.
- Site info sidebar with receiver images, coverage maps, and transmitter
  selection.
- Timeline and history playback, including telemetry reconstruction, seeking,
  and recorded audio.
- Live audio monitoring (WHEP / WebRTC with HTTP-FLV fallback) and the parrot
  replay feature.
- APRS overlay with tracked stations, QRV/QRT markers, and station tracks.
- Measure and multilateration tools.
- Themes: default dark and the opt-in `pc7x-blue` theme.
- Installable PWA with service worker caching, mobile layout, and native
  scrolling behavior on Android and iOS.

## Deployments

| Instance | URL | Notes |
|---|---|---|
| PI2NOS | <https://pi2nos.hamnet.nl/> | Production |
| PI3UTR | <https://pi3utr.hamnet.nl/> | Production |
| Prototype | <https://repeaters.genxdev.net/> | René/[genXdev](https://genxdev.net/)/PA1KOS (fka PC7X) |


## Contributing

This project is maintained by volunteers and contributors of Hobbyscoop.

### Workflow for contributors

`main` is protected: direct pushes, force pushes, and branch deletion are
blocked. All changes enter `main` through a pull request that must pass the
**Build** workflow (`make.cmd` on `windows-2025`). No reviewer approval is
required; merge with **Squash and merge** once the check passes, or enable
auto-merge before it finishes.

Collaborators with write access push branches directly to this repository.
Contributors without write access fork the repository and open a pull request
from the fork.

| Audience | First time | Every later change |
|---|---|---|
| Collaborators with write access | [First-time setup](docs/git-reference-contributers-first-time.md) | [Recurring workflow](docs/git-reference-contributers-workflow.md) |
| Contributors without write access (fork) | [First-time setup](docs/git-reference-no-writeaccess-users-first-time.md) | [Recurring workflow](docs/git-reference-no-writeaccess-users-workflow.md) |

Short version:

1. Update `main` from the remote, create a branch named `yourname/feature`
   (replace `yourname` with your GitHub username or name and `feature` with a
   short topic), and make your changes.
2. Run `.\make.cmd` locally, fix any error, stage with `git add -A`, check with
   `git status`, commit with `git commit -m "Describe the change"`, and push
   the branch.
3. Open a pull request to `main` and wait for the **Build** check. If it fails,
   open the failed check and its **Summary** or **build-log** artifact, fix the
   error on the same branch, commit, and push again. If a first pull request
   from a fork is waiting for workflow approval, ask a maintainer to approve
   the workflow run.
4. When **Build** passes, click **Squash and merge** and confirm, or click
   **Enable auto-merge** (choose **Squash and merge** if asked), then
   **Confirm auto-merge**. If the pull request has conflicts or is out of date
   with `main`, rebase your branch as described in **Resolve PR conflicts** in
   your recurring workflow document.
5. After the merge, update `main`, delete the local branch with
   `git branch -D` (required because **Squash and merge** creates a new commit
   on `main`), and run `git fetch --prune`.

If an approval is requested, ask another contributor or maintainer to review;
authors cannot approve their own pull requests. The linked documents cover
first-time setup, fork remotes, push failures, rebase conflicts, and recovery
commands in detail.

## Project layout

| Path | Description |
|---|---|
| [`projects/repeaters/`](https://github.com/genXdev/repeaters/tree/main/projects/repeaters) | Main PWA: TypeScript, assets, profile data, build config |
| [`projects/repeaters/src/typescript/`](https://github.com/genXdev/repeaters/tree/main/projects/repeaters/src/typescript) | Browser app, Web Components, map plugins |
| [`projects/repeaters/src/apiworker/`](https://github.com/genXdev/repeaters/tree/main/projects/repeaters/src/apiworker) | SharedWorker: sessions, live SSE, APRS feed, history, IndexedDB cache |
| [`projects/repeaters/src/serviceworker/`](https://github.com/genXdev/repeaters/tree/main/projects/repeaters/src/serviceworker) | Service worker |
| [`projects/repeaters/assets/`](https://github.com/genXdev/repeaters/tree/main/projects/repeaters/assets) | Images, styles, data |
| [`projects/repeaters/.defaults-config/.PWA-configuration.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/.PWA-configuration.json) | Tracked GenXdev.PWA build, CSP, MIME, and proxy defaults; `build` generates the working `.PWA-configuration.json` |
| [`projects/aprsserver/`](https://github.com/genXdev/repeaters/tree/main/projects/aprsserver) | PHP 8 APRS ingest daemon and SSE/HTTP API |
| [`shared/typescript/`](https://github.com/genXdev/repeaters/tree/main/shared/typescript) | Shared Web Component and theme code |
| [`buildscripts/`](https://github.com/genXdev/repeaters/tree/main/buildscripts) | Build bootstrap, `build` wrapper, and `deployment.psm1` profile system |
| [`.github/workflows/`](https://github.com/genXdev/repeaters/tree/main/.github/workflows) | CI build on windows-2025 |

## Documentation

- [docs/README.md](docs/README.md) — runtime configuration, reverse-proxy
  rules, feature guide index, deployment checklist, and verification steps.
- [docs/feature-aprsserver.md](docs/feature-aprsserver.md) — APRS server requirements,
  runtime behavior, deployment, configuration, and Linux installation.
- [docs/feature-GenXdev.PWA-build-module.md](docs/feature-GenXdev.PWA-build-module.md) — build configuration reference for
  `.PWA-configuration.json` and the GenXdev.PWA plugins (the repeater defaults
  live in `.defaults-config/.PWA-configuration.json`).
- [docs/feature-repeater-profile-data.md](docs/feature-repeater-profile-data.md)
  — runtime profile data, profile resolution, and `profileOverrides`.
- [docs/feature-repeater-timeline.md](docs/feature-repeater-timeline.md) —
  history sources, telemetry reconstruction, timeline events and audio, and
  parrot mode.
- [docs/feature-site-info-and-audio.md](docs/feature-site-info-and-audio.md) —
  site-info sidebar images, transmitter selection, and audio level meters.
- [docs/feature-signal-presenters.md](docs/feature-signal-presenters.md) —
  signal bars/circles, offsets, duplicate-site handling, and receiver
  interaction events.
- [docs/feature-images-and-assets.md](docs/feature-images-and-assets.md) —
  image resolver, image manifest, missing coverage images, and SVG-map icons.
- [docs/feature-deployment-system.md](docs/feature-deployment-system.md) — deployment profile
  design, profile UI, repeater API topology, and transports.
- [AGENTS.md](AGENTS.md) — agent reading protocol, subject guides, and
  documentation map for contributors and AI assistants.

## Getting started

### Prerequisites

- 64-bit Windows 10 or newer with PowerShell 7.7+. The build bootstrap installs
  PowerShell, the GenXdev.PWA module, and all build tools when missing.
- A Google Maps JavaScript API key enabled for your origin, when publishing or
  testing maps ([get your key from Google](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)).
- For hosting: a static web server over HTTPS with a reverse proxy (or
  CORS-enabled upstreams), and a Linux server with PHP 8, Apache, and systemd
  for the optional APRS server.

### Quick start

1. **Build locally.** Open the interactive build CLI and build:

   ```powershell
   .\opencli.cmd
   build -Project repeaters
   ```

   On a fresh checkout, run `.\make.cmd` once first to initialize the toolchain
   and generated build files, handling any setup/UAC prompts. Non-deploy builds
   are always optimized; `.\make.cmd` runs the same optimized build used by CI.
   Output is written to `build/projects/repeaters/`.

2. **Create a deployment profile when you publish** (or need a specific site
   flavor):

   ```powershell
   build -ChangeDeployProfile
   ```

   Choose `+ New profile`, enter a file-name-safe profile name, and follow the
   wizard. It covers build mode, site URL, robots, repeaters and API topology,
   Maps key, deployment transport, optional APRS deployment, and site options.
   For SSH key or certificate access choose the `OpenSsh` transport: it uses
   your existing OpenSSH configuration and stores no password. `Sftp` asks for
   a password, stored DPAPI-encrypted in ignored
   `.private/deployment/secrets/`. The Google Maps API key is stored the same
   way in `maps-<profile>.dpapi` and prompted once if missing or not
   decryptable for this user/machine. Profiles live in ignored
   `.private/deployment/profiles/<name>.psd1`; drafts are saved while editing.
   Profile files contain no passwords or API keys. The wizard prompts for the
   Maps key when no stored secret is available.
   See [docs/feature-deployment-system.md](docs/feature-deployment-system.md) for all options.

3. **Build and deploy with a profile:**

   ```powershell
   build -Project repeaters -DeployProfile '<profile>' -Deploy
   ```

   With `-Deploy`, the profile's `Optimized` boolean selects optimized or
   unoptimized build; non-deploy builds are always optimized, so use separate
   profiles for optimized and unoptimized targets. `build -Deploy` without a
   profile name opens the profile menu. Add `-Verbose` to show deployment
   details.

4. **Optional APRS server.** For local use, copy
   [`projects/aprsserver/config/config.sample.php`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/config/config.sample.php)
   to `projects/aprsserver/config/config.php` and set the APRS-IS callsign,
   passcode, and filters. `config.php` is ignored and never committed. Profile
   deployment preserves an existing remote `config/config.php` and creates it
   from the sample when missing, so configure the remote copy on the server.
   See [docs/feature-aprsserver.md](docs/feature-aprsserver.md) and
   [docs/README.md](docs/README.md#configure-the-aprs-server).

### What you configure

- [`projects/repeaters/.defaults-config/repeaters.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/repeaters.json)
  — tracked repeater registry template. Profiles enable repeaters and set
  `LocalApiProxyPrefix`, `UpstreamOrigin`, and `AprsBaseUrl`; the Maps key is
  resolved from the profile's DPAPI-encrypted secret. `build` writes the
  working `projects/repeaters/repeaters.json` and the PWA build content-hashes
  it; do not edit it by hand.
- [`projects/repeaters/.defaults-config/.PWA-configuration.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/.PWA-configuration.json)
  — tracked PWA build defaults. Profiles override site URL, robots, virtual
  dir, service worker scope, HTTPS redirect, CSP origins, proxy rules, and
  manifest shortcuts in the generated working
  `projects/repeaters/.PWA-configuration.json`. The default is
  `noindex`/`nofollow`; production repeater hosts use `index`/`follow`. Never
  hand-edit generated files.
- Deployment uses the selected profile's transport (`None`, `Local`, `Sftp`,
  `OpenSsh`, or `Custom`); the optional APRS server uses `AprsServer.Deploy`.
  Built-in `Sftp` and `OpenSsh` APRS deployments always restart
  `genxdev-aprs-ingest`. See
  [docs/feature-deployment-system.md](docs/feature-deployment-system.md) and
  [feature-GenXdev.PWA-build-module.md](docs/feature-GenXdev.PWA-build-module.md#robots).

## Building

The build is driven by the
[GenXdev.PWA](https://www.powershellgallery.com/packages/GenXdev.PWA/) PowerShell
module, which turns the raw TypeScript sources and assets into a clean static
PWA website. The toolchain runs on **Windows** with **PowerShell 7.7+**; the
bootstrap script makes PowerShell, the GenXdev.PWA module and all build tools available automatically. See [docs/feature-GenXdev.PWA-build-module.md](docs/feature-GenXdev.PWA-build-module.md) for the build configuration reference and plugin behavior.

Normal build (also used by CI):

```powershell
.\make.cmd
```

For the interactive build CLI and its command help:

```powershell
.\opencli.cmd
```

This opens a PowerShell session in the solution root with the `build` command
available. From there, for example:

```powershell
build -Project repeaters
build -Project repeaters -DeployProfile production -Deploy
build -Project repeaters -DeployProfile source -Deploy
build -ChangeDeployProfile
build -Deploy
```

Use `build -?` for all parameters and options.

| Option | Description |
| --- | --- |
| `-Project <name>` | Limits the build to the named project under `projects/`. When omitted, all projects are processed, including `aprsserver`. |
| `-DeployProfile <name>` | Selects a profile. Without `-Deploy`, applies its metadata to an optimized build without publishing. An unknown profile name reports `can't find deployment "NAME"` and starts the profile wizard. |
| `-Deploy` | Publishes after a successful build using the selected profile. The profile's `Optimized` boolean chooses optimized or unoptimized compilation; non-deploy builds are always optimized and use the tracked configuration. Without `-DeployProfile`, a menu lists existing profiles plus `+ New profile`. |
| `-ChangeDeployProfile` | Opens the profile editor menu (`Edit profile`, `Manage repeaters`, `Set as default`, `Delete profile`, `+ New profile`). Used alone it saves and exits; combined with `-Deploy` it continues with the selected profile. |
| `-NonInteractive` | Disables all prompts. Use `-DeployProfile` or `REPEATERS_DEPLOY_PROFILE` in CI. |
| `-Verbose` | Shows deployment details: selected profile, transport target, uploaded file count, mirror removals, and service restarts. |

**Errors** — raised without exiting an interactive PowerShell session;
`make.cmd` and other child-process runs still return a non-zero exit code.

Build output is written to `build/projects/repeaters/`.

Quick type checks without a full build:

```powershell
tsc --noEmit -p projects/repeaters/src/typescript/tsconfig.json
tsc --noEmit -p projects/repeaters/src/apiworker/tsconfig.json
```

### What the build pipeline does

The custom PowerShell hooks in `buildscripts/` and the GenXdev.PWA plugins do
the heavy lifting, so the repository stays plain source code:

- **Toolchain bootstrap** — verifies PowerShell, installs the GenXdev.PWA
  module and the required Node.js tools (Node.js, TypeScript, esbuild, Rollup,
  Prettier) when missing.
- **TypeScript compilation** — compiles the browser app with a custom JSX
  runtime, the SharedWorker, and the Service Worker as separate targets, with
  source maps and lint checks.
- **Style bundling** — collects and bundles CSS from the project and shared
  sources.
- **Asset processing** — copies images, scripts, and data, rewrites asset
  references, and content-hashes files to unique cache-busting names.
- **Reference rewriting** — updates HTML, JavaScript, CSS, and manifest
  references to the hashed filenames.
- **PWA metadata** — generates the web manifest, icons and screenshots,
  `index.html` metadata, Open Graph / structured data, oEmbed JSON, and
  `.well-known` origin associations.
- **Service worker support** — produces the service worker precache file list
  and registers the worker scope.
- **Web server configuration** — generates `web.config` (IIS) and `.htaccess`
  (Apache) with MIME types (including `.kml`), cache headers, HTTPS redirects,
  security headers, CSP, and reverse-proxy rules from `.PWA-configuration.json`,
  overridden per profile (including proxy rules derived from the profile's
  `Repeaters` topology).
- **Image manifest** — generates `assets/images/image-manifest.json` mapping
  historical image names from the live profile to content-hashed files. This
  runs in the pre-deployment phase (`-Deploy`) through
  [`projects/repeaters/.powershell/7_PreDeployment.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.powershell/7_PreDeployment.ps1); see
  [docs/README.md](docs/README.md#project-files).
- **Optimization** — minification and optional obfuscation for production
  builds, long-lived caching for hashed assets, and short cache headers for
  entry files.
- **Profile configuration and runtime registry** — before calling
  `Build-PWAProject`, the `build` wrapper generates the working
  `projects/repeaters/.PWA-configuration.json` from `.defaults-config`,
  merging the selected profile (site URL, robots, CSP origins, virtual dir,
  service worker scope, HTTPS redirect, proxy rules, manifest shortcuts). It
  also generates the working `projects/repeaters/repeaters.json` from
  `.defaults-config/repeaters.json` and the profile topology. Both are
  generated, ignored working files, so local builds and deployments do not
  modify tracked defaults.
- **Deployment hooks** — `8_Deployment.ps1` deploys the build output with the
  profile's transport (`None`, `Local`, `Sftp`, `OpenSsh`, or `Custom`).
  APRS server deployment uses the profile's `AprsServer.Deploy` section
  (`None`, `Sftp`, `OpenSsh`, or `Custom`); the built-in `Sftp` and `OpenSsh`
  transports always restart `genxdev-aprs-ingest` after upload, while
  `Custom` scripts handle their own restart behavior. See
  [CustomPowerShellPlugin](docs/feature-GenXdev.PWA-build-module.md#custompowershellplugin) and
  [docs/feature-deployment-system.md](docs/feature-deployment-system.md).
- **Incremental builds** — caches build results and rebuilds only what
  changed unless `-Force` is given.

Never hand-edit generated files such as `image-manifest.json`,
`WorkerLocations.ts`, `ApplicationConfiguration.ts`, `.htaccess`, `web.config`,
or module manifests. [AGENTS.md](AGENTS.md) and its subject guides document the
architecture and coding rules for contributors and AI assistants, and
[docs/feature-GenXdev.PWA-build-module.md](docs/feature-GenXdev.PWA-build-module.md) describes the build plugins and
generated files in detail.

## Developer setup vs live deployment

The same sources support local development and the public Hobbyscoop
deployments, but the build flavor, hosting, origins, and secrets differ.

### Developer setup

For working on the PWA, testing APIs, or trying changes locally:

- Plain `build -Project repeaters` from `.\opencli.cmd` produces the optimized
  output. For readable code and source maps, create a development profile with
  `build -ChangeDeployProfile`: set `Optimized = $false`, `SiteUrl`, `Robots`
  `noindex`/`nofollow`, your `Repeaters` topology, a Maps key (stored
  DPAPI-encrypted in `.private/deployment/secrets/maps-<profile>.dpapi`), and
  `Transport = None`
  ([get your key from Google](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)).
  Build with `build -Project repeaters -DeployProfile <name> -Deploy`; the
  `None` transport skips publishing while the profile's unoptimized build mode
  and metadata apply.
- Because the upstream PI2NOS/PI3UTR APIs have no CORS headers, either use a
  profile in `Proxy` mode with a reverse proxy (as on
  `repeaters.genxdev.net` and `source-repeaters.genxdev.net`) or use `Direct`
  mode against a CORS-enabled development copy of the services. `Direct` mode
  sets the upstream origin as `apiBase` and adds the upstream origins to the
  CSP automatically.
- The APRS server is optional locally. If you run it, set `allowedOrigins` in
  `projects/aprsserver/config/config.php` to your local origins or `*`, and set
  `AprsBaseUrl` in the profile repeater entry (empty disables APRS).
- Staging and prototype/collaborator profiles must keep `Robots` `Index: false` and
  `Follow: false`. Otherwise search engines may index your test copy as
  duplicate content and compete with the production sites. See
  [feature-GenXdev.PWA-build-module.md](docs/feature-GenXdev.PWA-build-module.md#robots).

### Live deployment

For a public deployment such as `pi2nos.hamnet.nl` and
`pi3utr.hamnet.nl`:

- Create a production profile with `Optimized = $true`,
  `SiteUrl = https://pi2nos.hamnet.nl/`, `Robots` `Index: true` and
  `Follow: true`, the production repeater topology, and the production
  transport. Build and deploy with
  `build -Project repeaters -DeployProfile production -Deploy` (or use
  `.\make.cmd` for an optimized non-deploy build). The build minifies the
  code, applies the profile metadata and CSP origins, and content-hashes
  assets for long-lived caching.
- Restrict the Google Maps key to the production origins
  ([get your key from Google](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)).
  The profile's DPAPI-encrypted Maps key secret supplies the key; the generated
  runtime registry deployed with the site includes it.
- Deploy `build/projects/repeaters/` to the web root over HTTPS. The build
  generates `web.config` (IIS) and `.htaccess` (Apache) from the profile:
  MIME types, cache headers, HTTPS redirect, CSP, and derived reverse-proxy
  rules. The runtime repeater registry is generated before compilation and is
  content-hashed like other client assets. Streaming routes (`api/events`,
  `api/aprs/events`, `api/live/flv`, `api/live/whep`) must stay unbuffered and
  uncompressed.
- Either keep the same-origin reverse proxy (`Proxy` mode) or switch the
  profile to `Direct` mode as described in
  [CORS and reverse proxies](#cors-and-reverse-proxies). Direct CORS avoids
  proxying every client's traffic through the app server.
- Run the APRS server on a Linux host with PHP 8, Apache, and systemd. In
  `config/config.php`, set the real APRS-IS callsign and passcode, a writable
  `storagePath`, and `allowedOrigins` limited to the production app origins
  (not `*`). Set the profile's `AprsServer.Deploy` transport (`Sftp`,
  `OpenSsh`, or `Custom`), then verify `/api/aprs/health`, `/api/aprs/stations`,
  and `/api/aprs/events`.
- `config.php`, profile settings, passwords, and API keys are never committed;
  the Google Maps key is public client-side configuration and must be
  referrer-restricted
  ([get your key from Google](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)).

For the detailed deployment and verification checklist, see
[docs/README.md](docs/README.md). For APRS server deployment and installation,
see [docs/feature-aprsserver.md](docs/feature-aprsserver.md).

## Configuration and secrets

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

## CORS and reverse proxies

The proxy path mapping is also summarized in
[docs/README.md](docs/README.md#api-endpoints-and-reverse-proxy). In `Proxy`
mode the build derives it from the active profile's `Repeaters` topology (or
from the tracked `.defaults-config/.PWA-configuration.json` when no profile is configured) and
generates the rules through the GenXdev.PWA build (see
[docs/feature-deployment-system.md](docs/feature-deployment-system.md) and
[docs/feature-GenXdev.PWA-build-module.md](docs/feature-GenXdev.PWA-build-module.md#webserver)).

### The problem

The upstream PI2NOS and PI3UTR services (repeater profile, live events, history,
recordings, and live audio) do not send CORS headers. Browsers only let a page
read responses from another origin when the server allows it, so a PWA hosted
on a different origin cannot call those APIs directly. The same origin rule
applies to SSE streams (`api/events`) and to `POST` requests such as the WHEP
live-audio endpoint with its CORS preflight.

### Same-origin reverse proxy

The current configuration hides the cross-origin calls from the browser:

- Both upstream services expose the same paths at their own host root:
  `https://pi2nos.hamnet.nl/` and `https://pi3utr.hamnet.nl/` each serve
  `repeater-info.json`, `api/...`, and `history/...`. There is no `/pi2nos/` or
  `/pi3utr/` prefix on the upstream services.
- The tracked registry template
  `projects/repeaters/.defaults-config/repeaters.json` uses relative endpoint
  paths (`api/events`, `repeater-info.json`, `history/...`). In `Proxy` mode
  the generated registry exposes a local API namespace in `apiBase`: empty for
  PI2NOS (the default repeater, served at the app root) and `pi3utr/` for
  PI3UTR. In `Direct` mode `apiBase` is the absolute upstream origin. The
  profile field `LocalApiProxyPrefix` sets the local prefix used in `Proxy`
  mode. This lets one deployment serve both repeaters through same-origin
  paths. Do not add a `/pi2nos/` prefix to the default endpoints; it does not
  exist upstream.
- A deployment profile's `Repeaters` section owns the effective topology:
  `ApiMode`, enabled repeaters, `LocalApiProxyPrefix`, `UpstreamOrigin`,
  `AprsBaseUrl`, and endpoint overrides. The Google Maps API key is resolved
  from the profile's stored DPAPI secret. Before compilation, `build` writes
  the resulting `projects/repeaters/repeaters.json`, which the PWA build
  copies and content-hashes like a normal client asset.
- In `Proxy` mode, the build wrapper merges profile-derived
  `ReverseProxyEndpoints` and manifest shortcuts into the generated working
  `.PWA-configuration.json`, and the build generates the matching rules in
  `web.config` (IIS) and `.htaccess` (Apache). When no profile defines
  `Repeaters`, the default proxy map from `.defaults-config` is used.
- Because the browser sees one origin, no CORS headers are needed. The
  development deployments `repeaters.genxdev.net` and
  `source-repeaters.genxdev.net` use this setup while the project is not yet
  adopted by Hobbyscoop. Each deployment profile sets its own upstream origins
  and APRS base URL.

Reverse-proxy rules that matter:

- Put the APRS routes (`api/aprs/`, `pi3utr/api/aprs/`) before the generic
  `api/` route.
- Preserve query strings and request bodies. WHEP uses
  `POST /api/live/whep` with an SDP body.
- Disable response buffering and compression and allow long-lived responses for
  `/api/events`, `/api/aprs/events`, `/api/live/flv`, and `/api/live/whep`.
- Forward `repeater-info.json`, `api/`, and `history/` for both the PI2NOS root
  and the `pi3utr/` prefix.

### Preferred long-term: enable CORS at the upstreams

Reverse-proxying every connected client through the app server is inefficient:
all API calls, SSE streams, history downloads, and live audio pass through one
host, consuming bandwidth and CPU and requiring long-lived proxied connections
with correct buffering and timeout settings.

Enabling CORS on the upstreams lets browsers call them directly. PI2NOS and
PI3UTR are maintained by different people, so each service can decide its own
policy:

- Both maintainers can enable CORS on their own API and history endpoints, with
  an allowlist of the production app origins.
- Ideally the allowlist covers any site that hosts a repeater live deployment,
  plus, importantly, all contributors' staging and prototype sites on their own
  personal domains and hosts. These are the origins contributors use to test
  changes (for example `source-repeaters.genxdev.net` and
  `repeaters.genxdev.net`). This requires an organisational effort by
  hobbyscoop organisation to collect the staging and prototype origins from every
  contributor and keep the upstream allowlists in sync as contributors join or
  change hosts.
- The APRS server can be hosted on both `pi2nos.hamnet.nl` and
  `pi3utr.hamnet.nl`, or on only one server with CORS enabled for the other
  app's origin. It already supports CORS through `allowedOrigins` in
  `projects/aprsserver/config/config.php`: an array of allowed origins (or
  `*`), returning `Access-Control-Allow-Origin` and `Vary: Origin`.
- Per-repeater `UpstreamOrigin`, `LocalApiProxyPrefix`, `AprsBaseUrl`, and
  endpoint overrides in the deployment profile's `Repeaters` section (included
  in the generated runtime registry) allow each repeater to point at a
  different origin.

When switching to direct CORS access, set the profile's `Repeaters.ApiMode` to
`Direct` (with each repeater's `UpstreamOrigin` and `AprsBaseUrl`). The
generated registry then uses the upstream origin as `apiBase` (for example
`https://pi2nos.hamnet.nl/`) and absolute APRS endpoints, proxy rules are
omitted, and the generated working `.PWA-configuration.json` adds the upstream
origins to the CSP `connect-src` and `media-src` directives. Additional
origins can be added with the profile file's `CspOrigins` (advanced manual
profile edit; `Direct` mode already adds its upstream/APRS origins
automatically). Streaming and WHEP endpoints must send CORS headers as well,
including handling the `OPTIONS` preflight for `POST /api/live/whep`.

### Local development until CORS is available

- For the APRS server, add local development origins such as
  `http://localhost:<port>` to `allowedOrigins` in
  `projects/aprsserver/config/config.php`.
- For the PI2NOS and PI3UTR APIs, ask the upstream maintainers to allow
  contributors' localhost origins in the CORS policy. Until they do, local
  development needs a reverse proxy that serves the API paths from the same
  origin as the app, or a CORS-enabled development copy of those services.
- Do not disable browser CORS checks or rely on insecure browser flags.

### Guidelines

- Keep changes minimal and focused; follow [AGENTS.md](AGENTS.md) and its
  subject guides for architecture, styling, and build rules.
- Run `.\make.cmd` or the type checks in the Building section before opening a
  pull request. CI failures block merging.
- Do not edit generated files or deploy artifacts by hand.
- Do not commit secrets, API keys, deployment credentials, or local
  configuration such as `projects/aprsserver/config/config.php`.

For questions about the underlying repeater network and services, see
<https://hobbyscoop.nl/>.

## License

[GNU General Public License v3.0](LICENSE).
