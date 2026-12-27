# Repeaters PWA — Runtime and Deployment Guide

A Progressive Web Application that shows the live status map of the Dutch amateur radio repeaters PI2NOS and PI3UTR, operated by Stichting Scoop Hobbyfonds / Hobbyscoop.

The client is static HTML/JavaScript. In `Proxy` API mode all API and APRS data
is fetched from the same origin through reverse-proxy paths; in `Direct` mode
the client calls CORS-enabled upstream origins and the profile adds those
origins to the CSP.

Start at the [root README](../README.md) for the overview and build quickstart.
Related documents:

| Document | Contents |
| --- | --- |
| [AGENTS.md](../AGENTS.md) | Agent reading protocol, subject guides, and documentation map. Agent subject guides in this folder are `agents-*.md`. |
| [changelog.md](./changelog.md) | Changelog of the current branch changes. |
| [feature-aprsserver.md](./feature-aprsserver.md) | APRS server requirements, configuration, deployment, installation, and runtime behavior. |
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
- [APRS server](#aprs-server)
  - [Deploy files](#deploy-files)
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
5. The companion APRS server in [`../projects/aprsserver`](../projects/aprsserver)
   (PHP 8 + Apache + systemd or an equivalent service manager). See
   [feature-aprsserver.md](./feature-aprsserver.md).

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
  - `DeploymentPlugin` always asks standard `Transport` and `Cloudflare`
    questions before project questions; the project questions set `SiteUrl`,
    robots (`Robots.Index`/`Follow`), CSP origins, API topology, and redirects.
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
  non-empty agent so parallel warm-up traffic is not mistaken for a DDoS source,
  this requires a custom bypass agent rule on cloudflare.
  (empty uses a random `GenXDevWarmBot<10 random uppercase letters>/1.0`
  value).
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

When a repeaters deployment profile defines `Repeaters` in `Proxy` mode, the
project `0.5` hook derives the proxy rules below from its
`LocalApiProxyPrefix`, `UpstreamOrigin`, and `AprsBaseUrl` values (APRS routes
first, then `api/`, `history/`, `metadata/`, and `repeater-info.json` per
repeater) and applies them to the live `PWAMetaPlugin` configuration. The tracked
`.defaults-config/.PWA-configuration.json` holds the production defaults used
when no profile is configured. The paths are:

| Public path (relative to app root) | Upstream target | Notes |
|---|---|---|
| `repeater-info.json` | `https://pi2nos.hamnet.nl/repeater-info.json` | Profile/UI configuration |
| `api/` | `https://pi2nos.hamnet.nl/api/` | Includes `api/info`, `api/events` (SSE), `api/history`, `api/telemetry/history`, `api/recordings/{id}`, `api/live/whep`, `api/live/flv` |
| `history/` | `https://pi2nos.hamnet.nl/history/` | Static history index and buckets |
| `metadata/` | `https://pi2nos.hamnet.nl/metadata/` | HAMNET overlay GeoJSON (`metadata/hamnet.json`) |
| `pi3utr/repeater-info.json` | `https://pi3utr.hamnet.nl/repeater-info.json` | PI3UTR profile |
| `pi3utr/api/` | `https://pi3utr.hamnet.nl/api/` | PI3UTR live/history/live-audio API |
| `pi3utr/history/` | `https://pi3utr.hamnet.nl/history/` | PI3UTR history files |
| `pi3utr/metadata/` | `https://pi3utr.hamnet.nl/metadata/` | PI3UTR HAMNET overlay GeoJSON |
| `api/aprs/` | `https://pi2nos.hamnet.nl/api/aprs/` | APRS server |
| `pi3utr/api/aprs/` | `https://pi2nos.hamnet.nl/api/aprs/` | Same APRS server, PI3UTR base prefix |

## APRS server

The APRS server lives in [`../projects/aprsserver`](../projects/aprsserver).
See [feature-aprsserver.md](./feature-aprsserver.md) for its requirements, configuration
options, and installer details. The sections below summarize the deployment
steps from the PWA side.

### Deploy files

The APRS server is a separate project with its own per-project deployment
profiles under `projects/aprsserver/.private/deployment/`. Configure it with:

```powershell
build -Project aprsserver -ChangeDeployProfile
build -Project aprsserver -DeployProfile <profile> -Deploy
```

`DeploymentPlugin` always asks its standard questions first: `Transport`
(`None`, `Local`, `OpenSsh`, `Custom`) and `Cloudflare` (`Do you use
Cloudflare?` → clear cache and warm urls? → `ApiToken` secret, `ZoneId`, and
optional `UserAgent` secret). The APRS project has no custom questions:

- `Transport = None`: skip APRS deployment.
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
  `Project`, `SourcePath` (`build/projects/aprsserver`), `Optimized`, `Mirror`,
  `Settings`, `Arguments`, `SolutionRoot`, and `ProjectRoot`.

`Optimized` is not asked by the normal deploy wizard; `-ChangeDeployProfile`
includes it, and existing profile `Optimized` values are applied when present
(explicit build switches win).

- [`4_CopyToOutput.ps1`](../projects/aprsserver/.powershell/4_CopyToOutput.ps1)
  packages the APRS server files into the build output.
- The declarative `Transports.PostDeploy.OpenSsh` recipe in
  [`projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json)
  uploads the PHP source, `bin`, `public`, Apache/systemd samples, and config
  files (excluding `config/config.php` and logs), including the tracked
  `config/banned*.json` ban lists.
- Post-deploy commands create `var/` and `config/config.php` from the sample
  when missing and fix permissions.
- Deployment always attempts to restart `genxdev-aprs-ingest`
  (`sudo -n systemctl restart genxdev-aprs-ingest`; passwordless sudo required).
  A restart failure is reported as a warning because files are already
  deployed.
- APRS deployment does not mirror the remote directory and does not install
  Apache/systemd by itself.

See [feature-aprsserver.md](./feature-aprsserver.md#deployment).

## Verification checklist

1. The built output contains a content-hashed runtime registry (`repeaters_cachable_*.json`)
   referenced by the built client. It contains the selected `mapProvider`, the
   resolved Google Maps key for Google deployments
   ([get your key from Google](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)),
   only the enabled repeaters, and the expected endpoint paths or absolute
   upstream URLs.
2. The enabled repeaters' profile documents (`repeater-info.json` and any
   configured API proxy prefix) return the live profile documents.
3. `api/info`, `api/events`, and `metadata/hamnet.json` are proxied to the
   correct upstream origins (in `Proxy` mode), or the upstream origins allow
   the app origin (in `Direct` mode) and appear in the CSP `connect-src`.
4. `api/aprs/health`, `api/aprs/stations`, and `api/aprs/events` reach the APRS
   server, and the APRS routes match before the generic `api/` route.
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
for the build configuration reference. The APRS project uses its own
configuration in [`../projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json).
