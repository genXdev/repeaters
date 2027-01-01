# Repeaters PWA — Runtime and Deployment Guide

A Progressive Web Application that shows the live status map of the Dutch amateur radio repeaters PI2NOS and PI3UTR, operated by Stichting Scoop Hobbyfonds / Hobbyscoop.

The client is static HTML/JavaScript. Normally all API and APRS data is fetched
from the same origin through Cloudflare Worker routes or reverse-proxy paths to
the API proxy server or official HAMNET upstreams. The optional `Direct` mode
is only available without a Cloudflare Worker or API proxy server; it calls the
official HAMNET origins directly and is covered in the deployment guide rather
than being the normal hosting path.

Start at the [root README](../README.md) for the overview and build quickstart.
Related documents:

| Document | Contents |
| --- | --- |
| [AGENTS.md](../AGENTS.md) | Agent reading protocol, subject guides, and documentation map. Agent subject guides in this folder are `agents-*.md`. |
| [changelog.md](./changelog.md) | Changelog of the current branch changes. |
| [feature-apiproxyserver.md](./feature-apiproxyserver.md) | API proxy server: endpoints, APRS server, shared live SSE/FLV relay, disk caching and audio window, CORS/Referer allowlists, configuration, deployment, installation, and DNS failover. |
| [feature-cloudflare-worker.md](./feature-cloudflare-worker.md) | Cloudflare Worker project: APRS server implementation, endpoint proxies, shared live SSE/FLV fan-out, edge caching and audio window, CORS/Referer allowlists, deployment questionnaire, and Worker routes. |
| [buildtools.md](./buildtools.md) | General GenXdev.PWA reference: toolchain bootstrap, build pipeline, configuration, and plugin index. |
| [buildtools-plugins-custompowershell.md](./buildtools-plugins-custompowershell.md) | CustomPowerShellPlugin build hooks. |
| [buildtools-plugins-typescriptcompile.md](./buildtools-plugins-typescriptcompile.md) | TypescriptCompile compilation reference. |
| [buildtools-plugins-pwa-stylebundler.md](./buildtools-plugins-pwa-stylebundler.md) | PWAStyleBundlerPlugin reference. |
| [buildtools-plugins-pwa-meta.md](./buildtools-plugins-pwa-meta.md) | PWAMetaPlugin reference. |
| [buildtools-plugins-pwa-assetsdeployment.md](./buildtools-plugins-pwa-assetsdeployment.md) | PWAAssetsDeployment reference. |
| [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md) | Standard and project deployment questions, profiles, Cloudflare handling, secrets, transports, and repeater API topology. |
| [feature-repeater-profile-data.md](./feature-repeater-profile-data.md) | Runtime profile data, `profileOverrides`, `pluginDefaults`, image resolution, and the full `repeater-info.json` schema and behavior. |
| [feature-plugins.md](./feature-plugins.md) | Plugin framework, lifecycle, menu and layout behavior, and the plugin guide index. |
| [feature-plugin-timeline.md](./feature-plugin-timeline.md) | Timeline playback, live audio coordination, and parrot mode plugin functionality. |
| [feature-plugin-receiver-bars.md](./feature-plugin-receiver-bars.md) | Receiver bars plugin functionality. |
| [feature-plugin-receiver-circles.md](./feature-plugin-receiver-circles.md) | Receiver circles plugin functionality. |
| [feature-plugin-tx-circles.md](./feature-plugin-tx-circles.md) | TX circles plugin functionality. |
| [feature-plugin-stations.md](./feature-plugin-stations.md) | Stations plugin functionality: APRS/EchoLink sidebar and tracks. |
| [feature-plugin-hamnet.md](./feature-plugin-hamnet.md) | HAMNET overlay plugin functionality: feed, filtering, status panel, and health. |
| [feature-plugin-site-info.md](./feature-plugin-site-info.md) | Site info plugin functionality. |
| [feature-plugin-audio-levels.md](./feature-plugin-audio-levels.md) | Audio levels plugin functionality. |
| [feature-plugin-multilateration.md](./feature-plugin-multilateration.md) | Multilateration plugin functionality. |
| [feature-plugin-measure.md](./feature-plugin-measure.md) | Measure plugin functionality. |
| [feature-plugin-search.md](./feature-plugin-search.md) | Search plugin functionality. |
| [feature-images-and-assets.md](./feature-images-and-assets.md) | Image resolver, image manifest, missing coverage images, and SVG-map icons. |
| [feature-map-providers.md](./feature-map-providers.md) | Map provider abstraction, Google Maps and OpenFreeMap providers, runtime selection, themes, controls, CSP, and vendored assets. |
| [feature-map-status.md](./feature-map-status.md) | Map status label for service worker updates and offline endpoints. |
| [feature-pj2nos-branding.md](./feature-pj2nos-branding.md) | Async Caribbean IP detection and PJ2NOS branding for PI2NOS. |
| [vscode.md](./vscode.md) | Visual Studio Code launcher, workspace tasks, and terminal bootstrap. |
| [git-reference-contributers-first-time.md](./git-reference-contributers-first-time.md) | First-time Git setup and first pull request for collaborators with write access. |
| [git-reference-contributers-workflow.md](./git-reference-contributers-workflow.md) | Recurring branch, pull request, conflict, and recovery workflow for collaborators with write access. |
| [git-reference-no-writeaccess-users-first-time.md](./git-reference-no-writeaccess-users-first-time.md) | First-time fork setup and first pull request for contributors without write access. |
| [git-reference-no-writeaccess-users-workflow.md](./git-reference-no-writeaccess-users-workflow.md) | Recurring fork branch, pull request, conflict, and recovery workflow for contributors without write access. |

## Contents

- [What you need to get started](#what-you-need-to-get-started)
- [Important points for any deployment:](#important-points-for-any-deployment)
- [API endpoints and reverse proxy](#api-endpoints-and-reverse-proxy)
  - [Shared endpoints for contributors](#shared-endpoints-for-contributors)
- [API proxy server](#api-proxy-server)
  - [Deploy files](#deploy-files)
- [Cloudflare Worker](#cloudflare-worker)
  - [Deploy the Worker](#deploy-the-worker)
- [Verification checklist](#verification-checklist)
- [GenXdev.PWA build environment](#genxdevpwa-build-environment)

## What you need to get started

1. 64-bit Windows 10+. The build bootstrap installs all build tools seamlessly;
   see [buildtools.md#toolchain-bootstrap](./buildtools.md#toolchain-bootstrap).
2. A static web server, preferably with TLS (letsencrypt or otherwise)
3. Apache with mod_rewrite + mod_headers or IIS with Application Request Routing (ARR) module
4. A map provider (`MapProvider` in the deployment profile or `mapProvider` in
   `repeaters.json`):
   - `OpenFreeMap` / `openfreemap` (default): MapLibre GL with OpenFreeMap
     vector basemaps; no API key is required, and the CSP adds
     `https://tiles.openfreemap.org` to `connect-src`. See
     [feature-map-providers.md](./feature-map-providers.md).
   - `Google` / `google`: a Google Maps JavaScript API key enabled for Maps
     JavaScript API. Get your key from
     [Google Cloud Console](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com),
     store it through the repeaters profile editor (DPAPI-encrypted in
     `projects/repeaters/.private/deployment/secrets/<profile>-mapsapikey.dpapi`),
     and restrict it by HTTP referrer for the deployed origin.
5. The companion API proxy server in [`../projects/apiproxyserver`](../projects/apiproxyserver)
   (PHP 8 + Apache + php-curl + systemd or an equivalent service manager) and/or
   the Cloudflare Worker in [`../projects/cloudflareWorker`](../projects/cloudflareWorker).
   On a new Debian/Raspbian server, deploy the apiproxyserver project files and
   run `sudo bash <app-dir>/install-apache-php.sh --port 8099` once; see
   [feature-apiproxyserver.md#install-on-linux-debianraspbian](./feature-apiproxyserver.md#install-on-linux-debianraspbian)
   and
   [feature-cloudflare-worker.md](./feature-cloudflare-worker.md).

## Important points for any deployment:

- GenXdev.PWA content-hashes normal assets to `_cachable_<hash>.ext` and
  rewrites references, including the generated runtime repeater registry.
  Hashed files can be cached for a long time; non-hashed entry files
  (`index.html`, `serviceworker.js`, `image-manifest.json`) should use short or
  no-cache headers. If you use Cloudflare, create a custom rule that caches
  files matching `*_cachable_*` indefinitely and lets all other files fall back
  to the server cache instructions from `.htaccess`.
- Do not hand-edit generated files such as `image-manifest.json`,
  `WorkerLocations.ts`, `ApplicationConfiguration.ts`, `web.config`,
  `.htaccess`, or module manifests.
- The generated `.htaccess` and `web.config` include the required MIME types
  (JS, JSON, web manifest, CSS, KML) and `Service-Worker-Allowed: /`. If you
  replace them with your own server configuration, keep those settings.
- Select the deployment flavor with a project deployment profile
  (`build -Project repeaters -DeployProfile <name> -Deploy` or
  `build -Project repeaters -ChangeDeployProfile`):
  - `-ChangeDeployProfile` first offers `All settings` (seeded guided wizard)
    or `Select a setting` (ordered manual menu); question descriptions are shown
    above prompts, and profile selection menus include existing profiles plus
    `+ New profile`.
  - Profiles live per project under
    `projects/<project>/.private/deployment/` and are managed by the
    `GenXdev.PWA` `DeploymentPlugin`.
  - The first `ensuretoolchain.ps1` run migrates legacy solution-root
    `.private/deployment` profiles, drafts, and secrets into the project stores.
    It also migrates ignored workspace data from the previous project folder
    (profiles, secrets, local `config/config.php`, VS Code deployment settings,
    and legacy deployment paths) into `projects/apiproxyserver`; when that old
    project `.private` folder is present, outdated repeaters deployment
    profiles/drafts are archived once under
    `projects/repeaters/.private/deployment/legacy-profile-backup-<timestamp>/`
    while DPAPI secrets are kept. See
    [buildtools.md#powershell-bootstrap-ensuretoolchainps1](./buildtools.md#powershell-bootstrap-ensuretoolchainps1).
  - `DeploymentPlugin` asks enabled standard `Transport` and `Cloudflare`
    questions before project questions (both default on; a project can disable
    them with `PluginConfiguration.StandardQuestions`). The repeaters project
    sets `StandardQuestions.OpenSshMirrorDefault = true`, so new OpenSSH
    deployment profiles default `Mirror` to yes. The project questions set
    `SiteUrl`, robots (`Robots.Index`/`Follow`), CSP origins, API topology, and
    redirects.
  - `-Optimized` and `-UnOptimized` override build mode and cannot be combined.
    Interactive `-Deploy` runs use the selected profile's `Optimized` value
    unless a switch overrides it; non-interactive runs without `-DeployProfile`
    default to unoptimized unless `-Optimized` is passed. Non-deploy builds are
    optimized unless `-UnOptimized` is passed. The deploy wizard does not ask
    `Optimized`; `-ChangeDeployProfile` includes it.
  - See [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md)
    for profile rules.
- Standard Cloudflare handling clears the cache and warms URLs after
  deployment when enabled. The URL warming user-agent is asked as an optional
  masked DPAPI secret (`<profile>-useragent.dpapi`); always use an identifiable
  non-empty agent so parallel warm-up traffic is not mistaken for a DDoS source.
  Empty uses a random `GenXDevWarmBot<10 random uppercase letters>/1.0` value.
  When Cloudflare bot protection is enabled, configure a custom bypass rule for
  this user-agent.
- `build` copies the tracked `.defaults-config/.PWA-configuration.json` and
  `repeaters.json` templates to working files before invoking
  `Build-PWAProject`. For `-Deploy`, the repeaters
  `.powershell/0.5_Process_DeploymentSettings.ps1` hook applies profile
  settings to the live plugins/state and writes the effective
  `repeaters.json`. See [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md).
- Production sites (`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`) use profile
  `Robots.Index = true` and `Robots.Follow = true`; contributor staging and
  prototype sites use `false`/`false`. The question-tree defaults are
  `false`/`false`. All deployments serve the same status map, so an indexed
  staging host competes with the official site and exposes test URLs and
  experimental data. Robots meta tags are generated at build time; see
  [buildtools-plugins-pwa-meta.md](./buildtools-plugins-pwa-meta.md#robots).
- `PWAMetaPlugin` generates `robots.txt` and `sitemap.xml` into the output.
  `robots.txt` is deny-all when `Robots.Index` is false and otherwise uses the
  optimized/unoptimized configured lines (falling back to the tracked
  project-root `robots.txt` when the selected list is empty); `sitemap.xml`
  uses `Sitemap.Optimized`/`Sitemap.Unoptimized` entries (falling back to a
  tracked project-root `sitemap.xml` when present).
- The generated `web.config`, `.htaccess`, and CSP already reflect the active
  deployment profile. For another frontend, copy the CSP and security headers
  from the generated `web.config` or `.htaccess`, adapted to your origin. For
  the Google provider the app needs Google Maps scripts and map resources
  (`maps.googleapis.com`, `maps.gstatic.com`); for the OpenFreeMap provider it
  needs `https://tiles.openfreemap.org` in `connect-src`. Both also need the
  API paths or upstream origins selected by the profile.
- Unoptimized staging/prototype builds contain hundreds more source files than
  optimized builds, and the service worker precaches all deployed files. Each
  staging deployment can therefore trigger a large cache update that briefly
  makes the page feel unresponsive, for example delaying live audio playback
  until caching completes. This only affects contributor test deployments; use
  an optimized build for production.

## API endpoints and reverse proxy

When a repeaters deployment profile defines `Repeaters`, the project `0.5` hook
derives the proxy rules below (APRS routes first, then `api/`, `history/`,
`metadata/`, and `repeater-info.json` per repeater) and applies them to the
live `PWAMetaPlugin` configuration. The profile asks whether a Cloudflare Worker
is used, whether the API proxy server handles the API (or origin fallback),
and only when neither is used whether `Direct` HAMNET access is selected.
When an API proxy server is configured, its URL is combined with each local
prefix, for example `http://192.168.1.14:8099/pi2nos/api/` or
`http://127.0.0.1:8099/pi2nos/api/` for a Hobbyscoop live deployment on the
same host; APRS derives to `<prefix>/api/aprs/` on that server. Without an API
proxy server, the default upstreams are the official HAMNET origins in the
table below and APRS derives to `https://pi2nos.hamnet.nl/api/aprs/` for both
repeaters. The tracked `.defaults-config/.PWA-configuration.json` holds the
production defaults used when no profile is configured. The default local
prefixes are `pi2nos/` and `pi3utr/`. The paths are:

| Public path (relative to app root) | Default upstream target (no API proxy server) | Notes |
|---|---|---|
| `pi2nos/repeater-info.json` | `https://pi2nos.hamnet.nl/repeater-info.json` | PI2NOS profile/UI configuration |
| `pi2nos/api/` | `https://pi2nos.hamnet.nl/api/` | PI2NOS live/history/audio API (`api/info`, `api/events` SSE, `api/history`, `api/telemetry/history`, `api/recordings/{id}`, `api/live/whep`, `api/live/flv`) |
| `pi2nos/history/` | `https://pi2nos.hamnet.nl/history/` | PI2NOS static history index and buckets |
| `pi2nos/metadata/` | `https://pi2nos.hamnet.nl/metadata/` | PI2NOS HAMNET overlay GeoJSON (`metadata/hamnet.json`) |
| `pi3utr/repeater-info.json` | `https://pi3utr.hamnet.nl/repeater-info.json` | PI3UTR profile |
| `pi3utr/api/` | `https://pi3utr.hamnet.nl/api/` | PI3UTR live/history/live-audio API |
| `pi3utr/history/` | `https://pi3utr.hamnet.nl/history/` | PI3UTR history files |
| `pi3utr/metadata/` | `https://pi3utr.hamnet.nl/metadata/` | PI3UTR HAMNET overlay GeoJSON |
| `pi2nos/api/aprs/` | `https://pi2nos.hamnet.nl/api/aprs/` | APRS server, PI2NOS base prefix |
| `pi3utr/api/aprs/` | `https://pi2nos.hamnet.nl/api/aprs/` | Same APRS server, PI3UTR base prefix |

The `cloudflareWorker` project and the `apiproxyserver` project serve the
same public paths with the same behavior, including the shared `api/events`
SSE and `api/live/flv` fan-out, APRS server, caching with the configurable
audio window, and CORS/Referer allowlists. The Cloudflare Worker is an edge
front tier for the prototype hosts; the API proxy server can be used as an
independent fallback origin by changing DNS. See
[feature-cloudflare-worker.md](./feature-cloudflare-worker.md) and
[feature-apiproxyserver.md](./feature-apiproxyserver.md#failover-and-infrastructure-independence).

### Shared endpoints for contributors

If your change does not require new upstream endpoints, use the existing
deployed Cloudflare Worker endpoints instead of running your own Worker/API
proxy server or adding load to the real Hobbyscoop endpoints:

- Production prototype: `https://repeaters.genxdev.net/`

Both hosts serve `/pi2nos/` and `/pi3utr/` with the same API contract as the
API proxy server. The official origins `https://pi2nos.hamnet.nl/` and
`https://pi3utr.hamnet.nl/` are already allowlisted, so the live sites can also
use these shared endpoints directly. In the repeaters deployment profile choose
`UseCloudflareWorker = No`, `ConfigureApiProxyServer = Yes`, and set
`ApiProxyServerUrl` to one of these hosts; the generated reverse-proxy rules
target the shared Worker.

Your prototype website origin, including local origins such as
`http://localhost:<port>`, must be added to both `allowedOrigins` and
`allowedReferers` for the Cloudflare Worker and the API proxy server. The
tracked allowlist configuration lives in:

- [`projects/cloudflareWorker/config/worker.defaults.json`](../projects/cloudflareWorker/config/worker.defaults.json) — `allowedOrigins`, `allowedReferers`
- [`projects/cloudflareWorker/.PWA-configuration.json`](../projects/cloudflareWorker/.PWA-configuration.json) — Worker `AllowedOrigins`, `AllowedReferers` questions
- [`projects/apiproxyserver/config/config.sample.php`](../projects/apiproxyserver/config/config.sample.php) — `allowedOrigins`, `allowedReferers`
- [`projects/apiproxyserver/config/deployment.defaults.json`](../projects/apiproxyserver/config/deployment.defaults.json) — `allowedOrigins`, `allowedReferers`
- [`projects/apiproxyserver/.PWA-configuration.json`](../projects/apiproxyserver/.PWA-configuration.json) — `AllowedOrigins`, `AllowedReferers` questions

The active deployment profiles under
`projects/cloudflareWorker/.private/deployment/profiles/` and
`projects/apiproxyserver/.private/deployment/profiles/` override those tracked
defaults. Send your prototype website origin to PA1KOS at
[pa1kos@proton.me](mailto:pa1kos@proton.me) or
[info@genxdev.net](mailto:info@genxdev.net) so the allowlists can be updated
and deployed.

## API proxy server

The API proxy server lives in [`../projects/apiproxyserver`](../projects/apiproxyserver).
It provides the APRS server, repeater API proxies, disk caching for
metadata/history/audio (with the configurable audio age window and expired
cache cleanup), and a live relay daemon for shared upstream SSE/FLV fan-out
with per-repeater state. See
[feature-apiproxyserver.md](./feature-apiproxyserver.md) for all behavior,
including the CORS and Referer allowlists (official default hosts
`https://pi2nos.hamnet.nl/`, `https://pi3utr.hamnet.nl/`,
`https://source-repeaters.genxdev.net/`, and
`https://repeaters.genxdev.net/`), configuration options, installer details,
and the DNS failover procedure. The `cloudflareWorker` project provides the
same contract on Cloudflare Workers; see
[feature-cloudflare-worker.md](./feature-cloudflare-worker.md). The sections
below summarize the deployment steps from the PWA side.

On a new Debian/Raspbian server, deploy the files with the project profile,
then run the installer once from the deployed application directory:

```bash
cd <app-dir>
sudo bash ./install-apache-php.sh --port 8099
```

The deploy recipe does not run the installer or create the Apache
vhost/systemd units; later deployments only upload updated files and restart
the existing services. See
[feature-apiproxyserver.md#install-on-linux-debianraspbian](./feature-apiproxyserver.md#install-on-linux-debianraspbian)
for prerequisites, options, `--shared-apache`, upgrade/removal, and
troubleshooting.

### Deploy files

The API proxy server is a separate project with its own per-project deployment
profiles under `projects/apiproxyserver/.private/deployment/`. Configure it
with:

```powershell
build -Project apiproxyserver -ChangeDeployProfile
build -Project apiproxyserver -DeployProfile <profile> -Deploy
```

`DeploymentPlugin` asks its enabled standard questions: `Transport`
(`None`, `Local`, `OpenSsh`, `Custom`). The standard `Cloudflare` question is
disabled for this project through `PluginConfiguration.StandardQuestions`.
The project questions add the shared `Repeaters` (`PI2NOS`/`PI3UTR`
prefixes and upstreams), `AllowedOrigins`, `AllowedReferers`,
`AudioCacheWindowHours`, and `Aprs` (`Host`, `Port`, `Callsign`,
`NetherlandsFilter`, `CaribbeanFilter`) settings:

- `Transport = None`: skip API proxy server deployment.
- `Transport = OpenSsh`: fields `Server`, `Port`, `UserName`, `RemotePath`,
  optional `IdentityFile`, optional `Password` secret, and `Mirror` (default
  false). Uses the system OpenSSH client with SSH config, ssh-agent, keys, and
  SSH certificates. When `Password` is set, its DPAPI-encrypted value is
  supplied through the plugin's ephemeral askpass `.cmd` helper as a password
  fallback after key/certificate authentication; an unset optional password is
  not prompted again during deployment. Leaving `Password` empty requires
  working non-interactive SSH config, ssh-agent, key, or certificate
  authentication (`BatchMode=yes`, no prompts).
- `Transport = Custom`: `Script`, optional `Arguments`, and `Mirror` (default
  false). The script receives the plugin context object with `ProfileName`,
  `Project`, `SourcePath` (`build/projects/apiproxyserver`), `Optimized`, `Mirror`,
  `Settings`, `Arguments`, `SolutionRoot`, and `ProjectRoot`.

`Optimized` is not asked by the normal deploy wizard; `-ChangeDeployProfile`
includes it, and existing profile `Optimized` values are applied when present
(explicit build switches win).

- [`4_CopyToOutput.ps1`](../projects/apiproxyserver/.powershell/4_CopyToOutput.ps1)
  packages the API proxy server files into the build output.
- The declarative `Transports.PostDeploy.OpenSsh` recipe in
  [`projects/apiproxyserver/.PWA-configuration.json`](../projects/apiproxyserver/.PWA-configuration.json)
  uploads the PHP source, `bin`, `public`, Apache/systemd samples, and config
  files (excluding `config/config.php` and logs), including the tracked
  `config/banned*.json` ban lists.
- The `0.5_Process_DeploymentSettings.ps1` hook writes profile answers and
  defaults to `config/deployment.json`; `ApiConfig::load()` merges it over
  `config/config.php` for allowed lists, audio window, repeaters, and APRS
  sources. Other server settings remain in `config.php`.
- Post-deploy commands create `var/cache`, create `config/config.php` from the
  sample when missing, tune the sample filters/ring buffer, and fix permissions
  on both `bin/aprs-ingest.php` and `bin/api-relay.php`.
- Deployment always attempts to restart `genxdev-apiproxyserver-ingest` and
  `genxdev-apiproxyserver-relay` (`sudo -n sh -c 'systemctl restart
  genxdev-apiproxyserver-ingest genxdev-apiproxyserver-relay'`; passwordless
  sudo required). A restart failure is reported as a warning because files are
  already deployed.
- The API proxy server OpenSSH profile defaults `Mirror` to no; keep it
  disabled so server configuration and runtime state are preserved. Deployment
  does not install Apache/systemd by itself.

See [feature-apiproxyserver.md](./feature-apiproxyserver.md#deployment).

## Cloudflare Worker

The Cloudflare Worker lives in [`../projects/cloudflareWorker`](../projects/cloudflareWorker).
It is a dependency-free ES module Worker that combines the APRS server
(APRS-IS ingest, station tracking, and `api/aprs/*` endpoints), repeater API
proxies, shared upstream `api/events` SSE and `api/live/flv` fan-out through
Durable Objects, edge caching with the configurable audio age window (profile
and metadata responses, API fallback/other non-live `api/*` GET/HEAD
responses, history, and in-window audio/recordings), and the CORS/Referer
allowlists (official default hosts `https://pi2nos.hamnet.nl/`,
`https://pi3utr.hamnet.nl/`, `https://source-repeaters.genxdev.net/`, and
`https://repeaters.genxdev.net/`). See
[feature-cloudflare-worker.md](./feature-cloudflare-worker.md) for all
behavior, configuration bindings, the deployment questionnaire, Worker routes,
and verification. The sections below summarize the deployment steps from the
PWA side.

### Deploy the Worker

The Cloudflare Worker is a separate project with its own per-project deployment
profiles under `projects/cloudflareWorker/.private/deployment/`. Configure and
deploy it with:

```powershell
build -Project cloudflareWorker -ChangeDeployProfile
build -Project cloudflareWorker -DeployProfile <profile> -Deploy
```

`DeploymentPlugin` disables its standard `Transport`, `Cloudflare`, and
`Optimized` questions through `PluginConfiguration.StandardQuestions`. The
project questions are:

- `Worker`: `WorkerName`, `AccountId`, the DPAPI-encrypted
  `DeploymentApiToken` secret (Cloudflare API token with Account Workers
  Scripts: Edit, Zone Workers Routes: Edit, and Zone Zone: Read permissions),
  `CreateWorkerRoutes` with `ZoneName` and comma-separated `HostNames`,
  `EnableWorkersDev`, `AllowedOrigins`, `AllowedReferers`, and
  `AudioCacheWindowHours`.
- `Repeaters`: `PI2NOS` and `PI3UTR`, each with `LocalApiProxyPrefix` and
  `UpstreamOrigin`.
- `Aprs`: `Host`, `Port`, `Callsign`, `NetherlandsFilter`, and
  `CaribbeanFilter`.

Deployment behavior:

- [`4_CopyToOutput.ps1`](../projects/cloudflareWorker/.powershell/4_CopyToOutput.ps1)
  packages the Worker `src/` and `config/` folders into
  `build/projects/cloudflareWorker/`.
- The `9_PostDeployment.ps1` hook runs
  [`Publish-CloudflareWorker.ps1`](../projects/cloudflareWorker/.powershell/Publish-CloudflareWorker.ps1):
  it merges the profile answers, `config/worker.defaults.json`, and tracked
  banned-callsign lists into `WORKER_CONFIG`; uploads all `src/*.js` modules
  as an ES module Worker with the `WORKER_CONFIG`, `LIVE_EVENTS`, `APRS`, and
  `FLV_RELAY` bindings; applies the first-install Durable Object migration
  (and the FLV relay migration for older Workers); creates or updates the
  per-host route patterns `api/*`, `history/*`, `metadata/*`, and
  `repeater-info.json` under each enabled repeater prefix when
  `CreateWorkerRoutes` is enabled; and optionally enables the `workers.dev`
  subdomain. The Cloudflare API token is sent only in the `Authorization`
  header and is never logged or written to build output.
- Reusing `WorkerName` updates that existing Worker; use a new name to create a
  separate one. Every route host must be inside `ZoneName` and have a proxied
  DNS record, because the site keeps serving static PWA files while only API
  paths route to the Worker.

See [feature-cloudflare-worker.md](./feature-cloudflare-worker.md#deploying-and-updating-the-worker).

## Verification checklist

1. The built output contains a content-hashed runtime registry (`repeaters_cachable_*.json`)
   referenced by the built client. It contains the selected `mapProvider`, the
   resolved Google Maps key for Google deployments
   ([get your key from Google](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)),
   only the enabled repeaters, and the expected endpoint paths or absolute
   upstream URLs.
2. The enabled repeaters' profile documents (`repeater-info.json` and any
   configured API proxy prefix) return the live profile documents.
3. `pi2nos/api/info`, `pi2nos/api/events`, and `pi2nos/metadata/hamnet.json`
   (and the `pi3utr/` equivalents) are proxied to the correct upstream origins
   (in `Proxy` mode), or the upstream origins allow the app origin (in
   `Direct` mode) and appear in the CSP `connect-src`.
4. `pi2nos/api/aprs/health`, `pi2nos/api/aprs/stations`, and
   `pi2nos/api/aprs/events` reach the APRS server, and the APRS routes match
   before the generic `api/` route.
5. `/assets/images/image-manifest.json` exists after a deployment build
   (`-Deploy`, which runs `7_PreDeployment.ps1`) and references the hashed
   image files in the build output.
6. The page is opened over HTTPS, the service worker registers, and the map,
   sites, timeline, and APRS stations load. Streaming endpoints are not buffered
   or gzip-compressed by the proxy.
7. In the browsers devtools, network tab, after a reload, there are no 404 errors, every asset is accounted for.

## GenXdev.PWA build environment

See the [root README](../README.md#building) for
[make.cmd](../make.cmd), [opencli.cmd](../opencli.cmd), and the `build`
wrapper,
[buildtools.md#toolchain-bootstrap](./buildtools.md#toolchain-bootstrap) for the
PowerShell/module/Node.js toolchain bootstrap, and
[buildtools.md](./buildtools.md)
for the build configuration reference. The API proxy server project uses its
own configuration in
[`../projects/apiproxyserver/.PWA-configuration.json`](../projects/apiproxyserver/.PWA-configuration.json).
