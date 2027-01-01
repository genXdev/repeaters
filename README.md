<a href="https://hobbyscoop.nl/"><img height="200" src="./projects/repeaters/assets/images/icons/1200x630.jpeg" alt="Stichting Hobbyfonds SCOOP repeaters status map"></a>

# Repeaters PWA

<a href="https://madebyhuman.iamjarl.com/badges"><img align="right" width="200" src="https://madebyhuman.iamjarl.com/badges/made-white.svg" alt="Made by Human"></a>

A Progressive Web Application that shows the live status map of the Dutch
amateur radio repeaters **PI2NOS** and **PI3UTR**, operated by
[Stichting Scoop Hobbyfonds / Hobbyscoop](https://hobbyscoop.nl/).

The app is a rewrite of the old PC7X AngularJS status map, using a dependency-less WebComponents architecture. It
keeps the familiar map view and behavior of the original client and adds a
modern installable PWA shell and an own APRS backend.

<hr/>

A Progressive Web App (PWA) is a type of application built with standard web technologies (HTML, CSS, and JavaScript)
that is delivered through the web but can be installed on a user's device to function much like a native app.

Essentially, it combines the reach and accessibility of a website with the look, feel, and capabilities of a traditional mobile or desktop application. Once installed, a PWA gets its own icon on the home screen or taskbar and opens in a standalone window, separate from the browser's interface.

Unlike a regular website, a PWA can be installed on the home screen or taskbar, receive push notifications, and access certain hardware features, providing a more integrated user experience. Because it is built on a single codebase, it can run on any device and be updated directly on the web, bypassing the need for app store submissions.

<hr/>

# History

Hobbyscoop is the work of generations of Dutch radio amateurs. The name began
as an NOS radio programme on Hilversum 2, and the first PI2NOS repeater went on
air in 1986 on 430.125 MHz. When the programme ended in 1993, Stichting Scoop
Hobbyfonds was founded to keep its technical and community work alive. PI3UTR
on 145.575 MHz, the 23 cm repeater PI6NOS, packet radio, the MEETNET
measurement network, APRS and more followed, maintained by volunteers such as
Rob (PE1CHL), Patrick (PE1DNE), Mischa (PA1OKZ) and many others. The full story
is on the [Hobbyscoop history page](https://hobbyscoop.nl/historie/).

In 2014 Hobbyscoop opened a public API for its repeater status. René (then PC7X,
now PA1KOS) built the PC7X status map on top of it. A first concept appeared in
January 2015, showing receiver activity as growing circles and bars; over the
years it grew into a rich live view with site photos, coverage maps, signal
history, APRS and other tools. It served the network for many years, went
offline when circumstances changed, and was restored in autumn 2020 at
Hobbyscoop's request. The original map and its images were later offered back
to Hobbyscoop so that parts of that work could be reused.

The repeaters themselves continued to change. Persistent abuse of analogue FM
reception, which offers limited ways to block individual users, led Hobbyscoop
to rebuild the receiver chain ([the 2024 announcement](https://hobbyscoop.nl/2024/het-bovenregionale-roer-gaat-om/)).
C4FM reception was added first, later DMR, while the FM transmitters stayed on
air for everyone. New receivers, MEETNET, APRS, LoRa-APRS and FT8 reception
followed; HAMNET sites and links are being added. On 22 November 2026 the live
map returned as
[Repeaters Live](https://hobbyscoop.nl/2026/de-kaartweergave-is-terug/),
built by Wim (PA0WJF), who also works on the receiver software.

This repository is an independent, framework-free rewrite of the PC7X map. It
follows the look and many improvements of Hobbyscoop's current Repeaters Live
map, with credit to Wim and Hobbyscoop for the ideas and improvements it
shares, and adds the original site information, history playback, APRS backend
and installable PWA shell. It is a companion to Repeaters Live, not a
replacement for it. The two share the same community, the same data and the
same goal: clear, reliable insight into a network built by volunteers.

# Motivation and vision

A repeater status map belongs to the community that built the network, and it
should last longer than any one contributor's spare time. The motivation behind
this project is to keep the rich experience of the old PC7X map alive and to
give Hobbyscoop's volunteers and radio amateurs room to build the next
generation of features together. The network is already moving through C4FM,
DMR, MEETNET, APRS, LoRa-APRS, FT8 and HAMNET. Those changes should be chances
to create useful and enjoyable views and tools, not reasons for another rewrite
or conflict.

The vision is simple: many people contributing, with room for every idea and
no need for anyone to win. New features are opt-in by default. Nothing becomes
the default just because one contributor prefers it; a default changes only
when there is shared agreement among the maintainers and users. That keeps
experimentation safe: a new idea can be tried, compared, improved or removed
without forcing it on anyone. Receiver bars, circles, site information,
history, APRS, HAMNET and future digital-mode views can each grow on their own
while the core stays stable.

Good features and robustness matter most. Every change should aim for no bugs,
an adaptive layout that fits every screen, and a clear, pleasant UX. The code
is plain and readable, so it stays easy to adopt and maintain for the long
term, but the project is judged by what it lets radio amateurs see and do, not
by its architecture. Radio amateurs who are not full-time developers, and
those working with AI coding assistants, should be able to propose and build a
feature with the written guides and automated build check helping them along.

The code is released under GPLv3. It is offered to Hobbyscoop and Wim as a
shared place to continue the work, with credit for every contributor. The aim
is to let the map grow with many hands, whoever is available and whatever the
next radio innovation brings.

## Contents

- [History](#history)
- [Motivation and vision](#motivation-and-vision)
- [What it shows](#what-it-shows)
- [Deployments](#deployments)
- [Contributing](#contributing)
  - [Workflow for contributors](#workflow-for-contributors)
- [Project layout](#project-layout)
- [Documentation](#documentation)
- [Getting started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Quick start](#quick-start)
  - [What you configure with the wizzard](#what-you-configure-with-the-wizzard)
- [Building](#building)
- [build cmdlet parameter reference](#build-cmdlet-parameter-reference)
  - [What the build pipeline does](#what-the-build-pipeline-does)
- [Developer setup vs live deployment](#developer-setup-vs-live-deployment)
- [API routing and contributor endpoints](#api-routing-and-contributor-endpoints)
  - [Shared endpoints for contributors](#shared-endpoints-for-contributors)
- [Guidelines](#guidelines)
- [License](#license)

## What it shows

<img src="./projects/repeaters/assets/images/screenshots/.landscape.png" height="400" />

<hr/>

<img src="./projects/repeaters/assets/images/screenshots/.portrait.png" width="200" align="right" />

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
- HAMNET receiver network overlay with RSSI legend and route filtering.
- Measure and multilateration tools.
- Theme list: `positron` (light default), `dark` (dark default when the OS
  prefers dark), `bright`, `liberty`, `openfreemap-dark`, `fiord`, and the
  legacy `pc7x-blue` theme, each with matching map styling.
- Pluggable map providers through `repeaters.json`: OpenFreeMap / MapLibre GL
  is the default and needs no API key; Google Maps is available with an API
  key.
- Installable PWA with service worker caching, mobile layout, and native
  scrolling behavior on Android and iOS.
- Map status label for service worker updates and offline services.

## Deployments

| Instance | URL | Notes |
|---|---|---|
| Prototype | <https://repeaters.genxdev.net/> | René/[genXdev](https://genxdev.net/)/PA1KOS (fka PC7X) |


## Contributing

This project is maintained by volunteers and contributors of Hobbyscoop.

### Workflow for contributors

`main` is protected: direct pushes, force pushes, and branch deletion are
blocked. All changes enter `main` through a pull request that must pass the
**Build** workflow (`make.cmd` on `windows-2025`). Collaborators with write
access need no reviewer approval and can merge with **Squash and merge** once
the check passes, or enable auto-merge before it finishes. Fork pull requests
from contributors without write access require maintainer approval.
Markdown-only changes skip the Windows build; any non-Markdown change runs it.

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
4. When **Build** passes, collaborators with write access can click
   **Squash and merge** and confirm, or enable auto-merge; fork pull requests
   need maintainer approval before merging. If the pull request has conflicts
   or is out of date with `main`, rebase your branch as described in
   [Resolve PR conflicts](docs/git-reference-contributers-workflow.md#resolve-pr-conflicts)
   or the
   [fork contributor conflict guide](docs/git-reference-no-writeaccess-users-workflow.md#resolve-pr-conflicts).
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
| [`projects/repeaters/.defaults-config/.PWA-configuration.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/.PWA-configuration.json) | Tracked GenXdev.PWA build, CSP, MIME, proxy defaults, and project-specific `DeploymentPlugin` questions (standard `Transport`/`Cloudflare` are module built-ins); `build` copies the working `.PWA-configuration.json` from it |
| [`projects/apiproxyserver/`](https://github.com/genXdev/repeaters/tree/main/projects/apiproxyserver) | PHP 8 API proxy server: APRS ingest daemon, repeater endpoint proxies with disk caching and audio window, shared live SSE/FLV relay daemon, CORS/Referer allowlists, and Linux installer; uses standard `DeploymentPlugin` questions plus its OpenSSH `PostDeploy` recipe |
| [`projects/cloudflareWorker/`](https://github.com/genXdev/repeaters/tree/main/projects/cloudflareWorker) | Cloudflare Worker: same API surface as the API proxy server (APRS server, endpoint proxies, shared live SSE/FLV fan-out, edge caching with audio window, CORS/Referer allowlists), with its own deployment questionnaire and Worker route management |
| [`shared/typescript/`](https://github.com/genXdev/repeaters/tree/main/shared/typescript) | Shared Web Component and theme code |
| [`buildscripts/`](https://github.com/genXdev/repeaters/tree/main/buildscripts) | Build bootstrap and `build` wrapper |
| [`.github/workflows/`](https://github.com/genXdev/repeaters/tree/main/.github/workflows) | CI build on windows-2025 |

## Documentation

| Document | Contents |
|---|---|
| [docs/README.md](docs/README.md) | Runtime configuration, reverse-proxy rules, feature guide index, deployment checklist, and verification steps |
| [docs/changelog.md](docs/changelog.md) | Changelog of the current branch changes |
| [Missing image assets in the solution](docs/feature-repeater-profile-data.md#appendix--missing-image-assets-in-the-solution) | PI2NOS and PI3UTR image assets referenced by `repeater-info.json` but absent from the solution |
| [docs/feature-apiproxyserver.md](docs/feature-apiproxyserver.md) | API proxy server requirements, routing, live SSE/FLV relay, caching and audio window, CORS/Referer allowlists, APRS behavior, configuration, deployment, Linux installation, and DNS failover |
| [docs/feature-cloudflare-worker.md](docs/feature-cloudflare-worker.md) | Cloudflare Worker project: APRS server, endpoint proxies, live SSE/FLV fan-out, edge caching and audio window, CORS/Referer allowlists, deployment questionnaire, and Worker routes |
| [docs/buildtools.md](docs/buildtools.md) | General GenXdev.PWA reference: toolchain bootstrap, build pipeline, configuration, and plugin index |
| [docs/buildtools-plugins-custompowershell.md](docs/buildtools-plugins-custompowershell.md) | CustomPowerShellPlugin hook configuration and repository hooks |
| [docs/buildtools-plugins-typescriptcompile.md](docs/buildtools-plugins-typescriptcompile.md) | TypescriptCompile targets, options, shared-source modes, and behavior |
| [docs/buildtools-plugins-pwa-stylebundler.md](docs/buildtools-plugins-pwa-stylebundler.md) | PWAStyleBundlerPlugin CSS bundles and formatting |
| [docs/buildtools-plugins-pwa-meta.md](docs/buildtools-plugins-pwa-meta.md) | PWAMetaPlugin images, manifest, metadata, robots, sitemap, and server files |
| [docs/buildtools-plugins-pwa-assetsdeployment.md](docs/buildtools-plugins-pwa-assetsdeployment.md) | PWAAssetsDeployment copying, hashing, and reference rewriting |
| [docs/buildtools-plugins-deployment.md](docs/buildtools-plugins-deployment.md) | DeploymentPlugin standard and project questions, profiles, Cloudflare handling, secrets, transports, and repeater API topology |
| [docs/feature-repeater-profile-data.md](docs/feature-repeater-profile-data.md) | Runtime profile data, `profileOverrides`, `pluginDefaults`, image resolution, and the `repeater-info.json` schema |
| [docs/feature-plugins.md](docs/feature-plugins.md) | Plugin framework, lifecycle, shared menu/layout behavior, and plugin guide index |
| [docs/feature-plugin-timeline.md](docs/feature-plugin-timeline.md) | Timeline playback, live audio coordination, and parrot mode plugin functionality |
| [docs/feature-plugin-receiver-bars.md](docs/feature-plugin-receiver-bars.md) | Receiver bars plugin functionality |
| [docs/feature-plugin-receiver-circles.md](docs/feature-plugin-receiver-circles.md) | Receiver circles plugin functionality |
| [docs/feature-plugin-tx-circles.md](docs/feature-plugin-tx-circles.md) | TX circles plugin functionality |
| [docs/feature-plugin-stations.md](docs/feature-plugin-stations.md) | Stations plugin functionality: APRS/EchoLink sidebar and tracks |
| [docs/feature-plugin-hamnet.md](docs/feature-plugin-hamnet.md) | HAMNET overlay plugin functionality: feed, filtering, status panel, and health |
| [docs/feature-plugin-site-info.md](docs/feature-plugin-site-info.md) | Site info plugin functionality |
| [docs/feature-plugin-audio-levels.md](docs/feature-plugin-audio-levels.md) | Audio levels plugin functionality |
| [docs/feature-plugin-multilateration.md](docs/feature-plugin-multilateration.md) | Multilateration plugin functionality |
| [docs/feature-plugin-measure.md](docs/feature-plugin-measure.md) | Measure plugin functionality |
| [docs/feature-plugin-search.md](docs/feature-plugin-search.md) | Search plugin functionality |
| [docs/feature-images-and-assets.md](docs/feature-images-and-assets.md) | Image resolver, image manifest, missing coverage images, and SVG-map icons |
| [docs/feature-map-providers.md](docs/feature-map-providers.md) | Map provider abstraction, Google Maps and OpenFreeMap providers, runtime selection, themes, controls, CSP, and vendored assets |
| [docs/feature-map-status.md](docs/feature-map-status.md) | Map status label for service worker updates and offline endpoints |
| [docs/vscode.md](docs/vscode.md) | Visual Studio Code launcher, workspace tasks, and terminal bootstrap |
| [AGENTS.md](AGENTS.md) | Agent reading protocol, subject guides, and documentation map for contributors and AI assistants |

## Getting started

### Prerequisites

1. 64-bit Windows 10+. The build bootstrap installs all build tools seamlessly;
   see [docs/buildtools.md#toolchain-bootstrap](docs/buildtools.md#toolchain-bootstrap).
2. A static web server, preferably with TLS (letsencrypt or otherwise)
3. Apache with mod_rewrite + mod_headers or IIS with Application Request Routing (ARR) module
4. A map provider:
   - `MapProvider = OpenFreeMap` (default): MapLibre GL with OpenFreeMap
     vector basemaps; no API key is required.
   - `MapProvider = Google`: a Google Maps JavaScript API key enabled for Maps
     JavaScript API. Get your key from
     [Google Cloud Console](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com),
     store it through the repeaters profile editor (DPAPI-encrypted in
     `projects/repeaters/.private/deployment/secrets/<profile>-mapsapikey.dpapi`),
     and restrict it by HTTP referrer for the deployed origin.
   See [docs/feature-map-providers.md](docs/feature-map-providers.md).
5. The companion API proxy server in [`projects/apiproxyserver`](projects/apiproxyserver)
   (PHP 8 + Apache + php-curl + systemd or an equivalent service manager) and/or
   the optional `projects/cloudflareWorker` project on Cloudflare Workers. Both
   offer the same public contract: APRS server, repeater endpoint proxies,
   shared live SSE/FLV fan-out, caching for metadata/history/audio with an
   audio age window, and CORS/Referer allowlists. See
   [docs/feature-apiproxyserver.md](docs/feature-apiproxyserver.md) and
   [docs/feature-cloudflare-worker.md](docs/feature-cloudflare-worker.md).

### Quick start

1. **Build locally.** Open the interactive build CLI and build:

   ```bat
   .\opencli.cmd
   ```

   From the opened PowerShell session:

   ```powershell
   build -Project repeaters
   ```

   On a fresh checkout, run `.\make.cmd` once first to initialize the toolchain
   and generated build files, handling any setup/UAC prompts. Non-deploy builds
   are optimized unless `-UnOptimized` is passed; `.\make.cmd` runs the same
   optimized build used by CI. Output is written to
   `build/projects/repeaters/`.

2. **Create a deployment profile when you publish** (or need a specific site
   flavor):

   ```powershell
   build -Project repeaters -ChangeDeployProfile
   ```

   Profile management runs per selected project when no `-Project` filter is
   given, or for the targeted project(s):

   - `-ChangeDeployProfile` first offers `All settings` (guided wizard) or
     `Select a setting` (manual menu). Questions and groups show their
     configured descriptions above them with a colored project header. From
     there you can edit settings, clone or start from scratch, save, set the
     default, or delete a profile.
   - A missing profile or first `-Deploy` opens the question-tree wizard. The
     `-Deploy` profile selection menu lists existing profiles plus
     `+ New profile`, which prompts for a new name and runs the wizard.
   - The repeaters tree covers build mode, site URL, robots, virtual directory,
     service worker scope, redirects, Maps key, repeater API topology, and
     deployment transport.
   - Use `OpenSsh` with your existing OpenSSH configuration, ssh-agent, keys,
     and certificates, optionally with a stored `Password` secret supplied
     through the plugin's ephemeral askpass helper. Leaving `Password` empty
     requires non-interactive SSH config, ssh-agent, key, or certificate
     authentication; an unset optional password is not prompted again during
     deployment.
   - Profiles and DPAPI-encrypted secrets live in the project's ignored
     `.private/deployment/` folder
     (`projects/repeaters/.private/deployment/`); drafts are saved while
     editing. Profile files contain no passwords or API keys. The wizard
     prompts for the Maps key when no stored secret is available.
   - On the first `ensuretoolchain.ps1` run, legacy solution-root
     `.private/deployment` profiles, drafts, and secrets are migrated into the
     project stores, and ignored workspace data from the previous project
     folder is moved to `projects/apiproxyserver` (profiles, secrets, local
     config, VS Code deployment settings, and legacy deployment paths).

   See [docs/buildtools-plugins-deployment.md](docs/buildtools-plugins-deployment.md) for all options.

3. **Build and deploy with a profile:**

   ```powershell
   build -Project repeaters -DeployProfile '<profile>' -Deploy
   ```

   - `-Optimized` and `-UnOptimized` override the build mode and cannot be
     combined.
   - Interactive `-Deploy` runs use the selected profile's `Optimized` value
     unless a switch overrides it; non-interactive `-Deploy` without
     `-DeployProfile` defaults to unoptimized unless `-Optimized` is passed.
   - The deploy wizard does not ask `Optimized`; `-ChangeDeployProfile`
     includes it. See
     [docs/buildtools-plugins-deployment.md](docs/buildtools-plugins-deployment.md)
     for profile rules.
   - `-Deploy` without a profile name opens the profile menu for each selected
     project.
   - `-DeployProfile <name>` applies the same profile name to every selected
     target; use separate targeted commands or per-project defaults for
     different names.
   - Add `-Verbose` to show build and deployment details.

   The API proxy server and Cloudflare Worker have their own project profiles
   and deploy commands:

   ```powershell
   build -Project apiproxyserver -ChangeDeployProfile
   build -Project apiproxyserver -DeployProfile '<profile>' -Deploy
   build -Project cloudflareWorker -ChangeDeployProfile
   build -Project cloudflareWorker -DeployProfile '<profile>' -Deploy
   ```

4. **Optional API proxy server.** For local use, copy
   [`projects/apiproxyserver/config/config.sample.php`](https://github.com/genXdev/repeaters/blob/main/projects/apiproxyserver/config/config.sample.php)
   to `projects/apiproxyserver/config/config.php` and set server-only values
   such as `relay`, cache TTLs, and paths as needed. `config.php` is ignored
   and never committed. The deployment profile questions configure the shared
   allowed origins/referers, audio cache window, repeater prefixes/upstreams,
   and APRS host/port/callsign/filters; deployment writes them to the ignored
   `config/deployment.json`, which overrides those keys in the remote
   `config/config.php`. The remote `config/config.php` is preserved and created
   from the sample when missing. On a new Debian/Raspbian server, after
   deploying files, run the installer once with
   `sudo bash <app-dir>/install-apache-php.sh --port 8099`; normal deployments
   only upload files and restart the services. See
   [docs/feature-apiproxyserver.md](docs/feature-apiproxyserver.md#install-on-linux-debianraspbian)
   for installation, options, and troubleshooting, and
   [docs/README.md](docs/README.md#api-proxy-server) for deployment details.
   Local config, deployment profiles/secrets, and VS Code deployment settings
   from the previous project folder migrate automatically on the next
   `ensuretoolchain.ps1` or build.

### What you configure with the wizzard

- [`projects/repeaters/.defaults-config/repeaters.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/repeaters.json)
  — tracked repeater registry template. Profiles enable repeaters, set their
  local API proxy prefixes, and choose the deployment topology: Cloudflare
  Worker with optional API proxy server fallback, API proxy server without
  Worker, or official HAMNET origins (proxy or Direct). When an API proxy server
  is used, one shared URL such as `http://192.168.1.14:8099/` (or
  `http://127.0.0.1:8099/` for a Hobbyscoop live deployment on the same host)
  provides all API and APRS targets; the Maps key is resolved from the
  repeaters project's DPAPI-encrypted secret. For `-Deploy` the project `0.5`
  hook writes the working `projects/repeaters/repeaters.json`; for plain builds
  the wrapper copies the template. The PWA build content-hashes it; do not edit
  it by hand.
- [`projects/repeaters/.defaults-config/.PWA-configuration.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/.PWA-configuration.json)
  — tracked PWA build defaults including the repeaters project-specific `DeploymentPlugin` questions (standard `Transport`/`Cloudflare` are module built-ins).
  The `build` wrapper copies it to the working
  `projects/repeaters/.PWA-configuration.json`; during `-Deploy`, the project
  `0.5` hook applies profile settings (site URL, robots, virtual dir, service
  worker scope, redirects, CSP origins, proxy rules, manifest shortcuts) to the
  live `PWAMetaPlugin` configuration. The default is `noindex`/`nofollow`;
  production repeater hosts use `index`/`follow` when selected in the profile.
  Never hand-edit generated files.
- Deployment uses the project profile's transport (`None`, `Local`, `OpenSsh`,
  or `Custom`). The API proxy server is a separate project with its own
  profiles and declarative `PostDeploy` OpenSSH recipe; OpenSSH deployments
  attempt to restart `genxdev-apiproxyserver-ingest` and
  `genxdev-apiproxyserver-relay` after upload. See
  [docs/buildtools-plugins-deployment.md](docs/buildtools-plugins-deployment.md) and
  [buildtools-plugins-pwa-meta.md](docs/buildtools-plugins-pwa-meta.md#robots).

## Building

The build is driven by the
[GenXdev.PWA](https://www.powershellgallery.com/packages/GenXdev.PWA/) PowerShell
module, which turns the raw TypeScript sources and assets into a clean static
PWA website. The toolchain runs on **Windows** with **PowerShell 7.7+**; the
bootstrap script makes PowerShell, the GenXdev.PWA module and all build tools available automatically. See [docs/buildtools.md#toolchain-bootstrap](docs/buildtools.md#toolchain-bootstrap) for the toolchain bootstrap and [docs/buildtools.md](docs/buildtools.md) for the build configuration reference and plugin behavior.

Normal build (also used by CI):

```bat
.\make.cmd
```

<hr/>

For the interactive build CLI and its command help:

```bat
.\opencli.cmd
```

This opens a PowerShell session in the solution root with the `build` command
available. From there, for example:

```powershell
build -Project repeaters
build -Project repeaters -DeployProfile production -Deploy
build -Project repeaters -DeployProfile source -Deploy
build -Project repeaters -ChangeDeployProfile
build -Project apiproxyserver -ChangeDeployProfile
build -Project apiproxyserver -DeployProfile apiproxyserver -Deploy
build -Project cloudflareWorker -DeployProfile cloudflareWorker -Deploy
```

Use `build -?` for all parameters and options.

<hr/>

To open the solution in Visual Studio Code, run

```bat
.\openide.cmd
```

The solution Visual Studio Code profile has tasks for building,
running Typescript compiler in watchmode, deployment, and the branch helpers.

see [docs/vscode.md](docs/vscode.md) for workspace tasks and terminal setup.

<hr/>

The session also provides optional `New-Branch`, `Publish-Branch`, and
`Cleanup-Branch` contributor helpers; see the
[collaborator workflow](docs/git-reference-contributers-workflow.md#powershell-cmdlets)
or the
[fork workflow](docs/git-reference-no-writeaccess-users-workflow.md#powershell-cmdlets).

<hr/>

## build cmdlet parameter reference

| Option | Description |
| --- | --- |
| `-Project <name>` | Limits the build to the named project under `projects/`. When omitted, all projects are processed, including `apiproxyserver` and `cloudflareWorker`. |
| `-DeployProfile <name>` | Selects a project-local profile for `-Deploy`; with multiple selected projects the same name is applied in each project's own store. Without `-Deploy` it is ignored for a plain build. An unknown profile name in an interactive deploy reports `can't find deployment "NAME"` and starts the profile wizard. |
| `-Optimized` | Forces an optimized build and overrides a profile `Optimized` setting; cannot be combined with `-UnOptimized`. |
| `-UnOptimized` | Forces an unoptimized build and overrides a profile `Optimized` setting; cannot be combined with `-Optimized`. |
| `-Deploy` | Publishes after a successful build using the selected profile. Interactive runs use the selected profile's `Optimized` value unless a switch overrides it; non-interactive runs without `-DeployProfile` default to unoptimized unless `-Optimized` is passed. Without `-DeployProfile`, each selected project with profiles opens its own profile menu (existing profiles plus `+ New profile`). |
| `-ChangeDeployProfile` | Opens the profile manager for each selected project (`-Project repeaters`, `-Project apiproxyserver`, `-Project cloudflareWorker`, or a combination). Used alone it saves/exits without building; combined with `-Deploy` it continues with the selected profile. |
| `-NonInteractive` | Disables all prompts. Use `-DeployProfile <name>` in CI. |
| `-KeepProjectsBased` | Keeps the project path below the output root (`/projects/<ProjectName>/`) as the application base and service worker scope instead of `/`. |
| `-Verbose` | Shows build and deployment details: selected profile, transport target, uploaded file count, mirror removals, and service restarts. |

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

| Stage | What it does |
| --- | --- |
| **Toolchain bootstrap** | Verifies PowerShell and installs the GenXdev.PWA module and the required Node.js tools (Node.js, TypeScript, esbuild, Rollup, Prettier) when missing. |
| **TypeScript compilation** | Compiles the browser app with a custom JSX runtime, the SharedWorker, and the Service Worker as separate targets, with source maps and lint checks. |
| **Style bundling** | Collects and bundles CSS from the project and shared sources. |
| **Asset processing** | Copies images, scripts, and data, rewrites asset references, and content-hashes files to unique cache-busting names. |
| **Reference rewriting** | Updates HTML, JavaScript, CSS, and manifest references to the hashed filenames. |
| **PWA metadata** | Generates the web manifest, icons and screenshots, `index.html` metadata, Open Graph / structured data, oEmbed JSON, `.well-known` origin associations, `robots.txt` (deny-all when `Robots.Index` is false, otherwise flavor-specific lines with project-root fallback), and `sitemap.xml` (flavor-specific custom entries with project-root fallback). |
| **Service worker support** | Produces the service worker precache file list and registers the worker scope. |
| **Web server configuration** | Generates `web.config` (IIS) and `.htaccess` (Apache) with MIME types (including `.kml`), cache headers, HTTPS redirects, security headers, CSP, and reverse-proxy rules from the live `PWAMetaPlugin` configuration, including profile settings applied by the project `0.5` hook (such as proxy rules derived from the profile's `Repeaters` topology). |
| **Image manifest** | Generates `assets/images/image-manifest.json` mapping historical image names from the live profile to content-hashed files. This runs in the pre-deployment phase (`-Deploy`) through [`projects/repeaters/.powershell/7_PreDeployment.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.powershell/7_PreDeployment.ps1); see [docs/feature-images-and-assets.md](docs/feature-images-and-assets.md). |
| **Optimization** | Minification and optional obfuscation for production builds, long-lived caching for hashed assets, and short cache headers for entry files. |
| **Profile settings and runtime registry** | Before calling `Build-PWAProject`, the `build` wrapper copies tracked `.defaults-config/.PWA-configuration.json` and `repeaters.json` to ignored working files. With `-Deploy`, the `GenXdev.PWA` `DeploymentPlugin` asks standard `Transport`/`Cloudflare` questions before project questions, resolves the project-local profile, applies a profile `Optimized` setting when present, and runs `projects/repeaters/.powershell/0.5_Process_DeploymentSettings.ps1`; that hook applies the remaining profile metadata to the live `PWAMetaPlugin` configuration/state and writes the effective `repeaters.json` with `mapProvider` (OpenFreeMap by default) and the resolved Maps API key when the Google provider is selected. The API proxy server's `0.5` hook generates its `config/deployment.json`; the Cloudflare Worker has no `0.5` hook and publishes through its post-deployment hook. |
| **Deployment hooks** | The `GenXdev.PWA` `DeploymentPlugin` executes the configured transport (`None`, `Local`, `OpenSsh`, or `Custom`) after a successful build, then standard Cloudflare cache purge and URL warming when enabled (warming sends the profile `UserAgent` secret or a random `GenXDevWarmBot<10 uppercase letters>/1.0` value so parallel requests are not treated as a DDoS source). There is no project `8_Deployment.ps1`. The API proxy server uses the standard `Transport` question, disables the standard Cloudflare questions, and uses a declarative `PostDeploy` OpenSSH recipe, which attempts to restart `genxdev-apiproxyserver-ingest` and `genxdev-apiproxyserver-relay` after upload; `Custom` scripts handle their own restart behavior. See [CustomPowerShellPlugin](docs/buildtools-plugins-custompowershell.md) and [docs/buildtools-plugins-deployment.md](docs/buildtools-plugins-deployment.md). |
| **Incremental builds** | Caches build results and rebuilds only what changed unless `-Force` is given. |

Never hand-edit generated files such as `image-manifest.json`,
`WorkerLocations.ts`, `ApplicationConfiguration.ts`, `.htaccess`, `web.config`,
or module manifests. [AGENTS.md](AGENTS.md) and its subject guides document the
architecture and coding rules for contributors and AI assistants, and
[docs/buildtools.md](docs/buildtools.md) describes the build plugins and
generated files in detail.

## Developer setup vs live deployment

The same sources support local development and the public Hobbyscoop
deployments, but the build flavor, hosting, origins, and secrets differ.

## API routing and contributor endpoints

The PWA normally loads API and APRS data from the same origin through
Cloudflare Worker routes or reverse-proxy paths to the API proxy server or the
official HAMNET upstreams. `Direct` access is an exceptional mode used only
when neither a Cloudflare Worker nor an API proxy server is selected; its
requirements are covered in the deployment guides below.

Reverse-proxy paths, CORS/Referer allowlists, the shared SSE/FLV and APRS
behavior, and the DNS failover procedure are documented in:

- [docs/README.md](docs/README.md#api-endpoints-and-reverse-proxy)
- [docs/feature-cloudflare-worker.md](docs/feature-cloudflare-worker.md)
- [docs/feature-apiproxyserver.md](docs/feature-apiproxyserver.md#failover-and-infrastructure-independence)
- [docs/buildtools-plugins-deployment.md](docs/buildtools-plugins-deployment.md)

### Shared endpoints for contributors

If your change does not require new upstream endpoints, use the already
deployed Cloudflare Worker endpoints instead of running your own Worker/API
proxy server or placing extra load on the real Hobbyscoop endpoints:

- Production prototype: `https://repeaters.genxdev.net/`

Both hosts serve the repeater API under `/pi2nos/` and `/pi3utr/` with the same
contract as the API proxy server. The official origins
`https://pi2nos.hamnet.nl/` and `https://pi3utr.hamnet.nl/` are already
allowlisted, so the live sites can also use these shared endpoints directly. In
the repeaters deployment profile choose
`UseCloudflareWorker = No`, `ConfigureApiProxyServer = Yes`, and set
`ApiProxyServerUrl` to one of these hosts; the generated reverse-proxy rules
target the shared Worker.

Your prototype website origin, including local origins such as
`http://localhost:<port>`, must be added to both `allowedOrigins` and
`allowedReferers` for the Cloudflare Worker and the API proxy server. The
tracked allowlist configuration lives in:

- [`projects/cloudflareWorker/config/worker.defaults.json`](projects/cloudflareWorker/config/worker.defaults.json) — `allowedOrigins`, `allowedReferers`
- [`projects/cloudflareWorker/.PWA-configuration.json`](projects/cloudflareWorker/.PWA-configuration.json) — Worker `AllowedOrigins`, `AllowedReferers` questions
- [`projects/apiproxyserver/config/config.sample.php`](projects/apiproxyserver/config/config.sample.php) — `allowedOrigins`, `allowedReferers`
- [`projects/apiproxyserver/config/deployment.defaults.json`](projects/apiproxyserver/config/deployment.defaults.json) — `allowedOrigins`, `allowedReferers`
- [`projects/apiproxyserver/.PWA-configuration.json`](projects/apiproxyserver/.PWA-configuration.json) — `AllowedOrigins`, `AllowedReferers` questions

The active deployment profiles under `projects/cloudflareWorker/.private/deployment/profiles/`
and `projects/apiproxyserver/.private/deployment/profiles/` override those
tracked defaults. Send your prototype website origin to PA1KOS at
[pa1kos@proton.me](mailto:pa1kos@proton.me) or
[info@genxdev.net](mailto:info@genxdev.net) so the allowlists can be updated and
deployed.

## Guidelines

- Keep changes minimal and focused; follow [AGENTS.md](AGENTS.md) and its
  subject guides for architecture, styling, and build rules.
- Run `.\make.cmd` or the type checks in the [Building](#building) section
  before opening a pull request. CI failures block merging.
- Do not edit generated files or deploy artifacts by hand.
- Do not commit secrets, API keys, deployment credentials, or local
  configuration such as `projects/apiproxyserver/config/config.php`.

For questions about the underlying repeater network and services, see
<https://hobbyscoop.nl/>.

## License

[GNU General Public License v3.0](LICENSE).
