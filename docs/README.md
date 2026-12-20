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
| [feature-aprsserver.md](./feature-aprsserver.md) | APRS server requirements, configuration, deployment, installation, and runtime behavior. |
| [feature-GenXdev.PWA-build-module.md](./feature-GenXdev.PWA-build-module.md) | Build configuration reference. |
| [feature-repeater-profile-data.md](./feature-repeater-profile-data.md) | Runtime profile data, profile resolution, and `profileOverrides`. |
| [feature-repeater-timeline.md](./feature-repeater-timeline.md) | History sources, telemetry reconstruction, timeline state events, timeline audio, and parrot mode. |
| [feature-site-info-and-audio.md](./feature-site-info-and-audio.md) | Site-info sidebar images, transmitter selection, and audio level meters. |
| [feature-signal-presenters.md](./feature-signal-presenters.md) | Signal bars/circles, offsets, duplicate-site handling, and receiver interaction events. |
| [feature-images-and-assets.md](./feature-images-and-assets.md) | Image resolver, image manifest, missing coverage images, and SVG-map icons. |
| [git-reference-contributers-first-time.md](./git-reference-contributers-first-time.md) | First-time Git setup and first pull request for collaborators with write access. |
| [git-reference-contributers-workflow.md](./git-reference-contributers-workflow.md) | Recurring branch, pull request, conflict, and recovery workflow for collaborators with write access. |
| [git-reference-no-writeaccess-users-first-time.md](./git-reference-no-writeaccess-users-first-time.md) | First-time fork setup and first pull request for contributors without write access. |
| [git-reference-no-writeaccess-users-workflow.md](./git-reference-no-writeaccess-users-workflow.md) | Recurring fork branch, pull request, conflict, and recovery workflow for contributors without write access. |
| [feature-deployment-system.md](./feature-deployment-system.md) | Deployment profiles, profile UI, repeater API topology, and transports. |

## What you need to get started

1. 64-bit Windows 10+. The build bootstrap installs all build tools seamlessly.
2. A static web server, preferably with TLS (letsencrypt or otherwise)
3. Apache with mod_rewrite + mod_headers or IIS with Application Request Routing (ARR) module
4. A Google Maps JavaScript API key enabled for Maps JavaScript API. Get your key
   from [Google Cloud Console](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com),
   store it through the profile editor (DPAPI-encrypted in
   `.private/deployment/secrets/maps-<profile>.dpapi`), and restrict it by HTTP
   referrer for the deployed origin.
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
- Select the deployment flavor with a deployment profile
  (`build -DeployProfile <name> -Deploy` or `build -ChangeDeployProfile`).
  The profile's `Optimized` boolean chooses an optimized production build or an
  unoptimized staging/prototype build with TypeScript source maps; non-deploy
  builds are always optimized. The profile also sets `SiteUrl`, robots
  (`Robots.Index`/`Follow`), CSP origins, API topology, and transport.
- Before compilation, `build` merges the profile into the generated working
  `.PWA-configuration.json`; the tracked
  `.defaults-config/.PWA-configuration.json` remains the base when no profile
  is configured. See [feature-deployment-system.md](./feature-deployment-system.md).
- Production sites (`pi2nos.hamnet.nl`, `pi3utr.hamnet.nl`) use
  `Robots.Index: true` and `Follow: true`; contributor staging and prototype
  sites use `false`/`false`. The wizard defaults to `noindex`/`nofollow` and
  selects `index`/`follow` for production hosts. All deployments serve the same
  status map, so an indexed staging host competes with the official site and
  exposes test URLs and experimental data. Robots meta tags are generated at
  build time; see [feature-GenXdev.PWA-build-module.md](./feature-GenXdev.PWA-build-module.md#robots) and the
  [root README](../README.md#live-deployment).
- The generated `web.config`, `.htaccess`, and CSP already reflect the active
  deployment profile. For another frontend, copy the CSP and security headers
  from the generated `web.config` or `.htaccess` (or the profile), adapted to
  your origin. The app needs Google Maps scripts and map resources
  (`maps.googleapis.com`, `maps.gstatic.com`) and the API paths or upstream
  origins selected by the profile.
- Unoptimized staging/prototype builds contain hundreds more source files than
  optimized builds, and the service worker precaches all deployed files. Each
  staging deployment can therefore trigger a large cache update that briefly
  makes the page feel unresponsive, for example delaying live audio playback
  until caching completes. This only affects contributor test deployments; use
  an optimized build for production.

## API endpoints and reverse proxy

When a deployment profile defines `Repeaters` in `Proxy` mode, the proxy rules
below are derived from its `LocalApiProxyPrefix`, `UpstreamOrigin`, and
`AprsBaseUrl` values (APRS routes first, then `api/`, `history/`, and `repeater-info.json`
per repeater). The tracked `.defaults-config/.PWA-configuration.json` holds
the production defaults used when no profile is configured. The paths are:

| Public path (relative to app root) | Upstream target | Notes |
|---|---|---|
| `repeater-info.json` | `https://pi2nos.hamnet.nl/repeater-info.json` | Profile/UI configuration |
| `api/` | `https://pi2nos.hamnet.nl/api/` | Includes `api/info`, `api/events` (SSE), `api/history`, `api/telemetry/history`, `api/recordings/{id}`, `api/live/whep`, `api/live/flv` |
| `history/` | `https://pi2nos.hamnet.nl/history/` | Static history index and buckets |
| `pi3utr/repeater-info.json` | `https://pi3utr.hamnet.nl/repeater-info.json` | PI3UTR profile |
| `pi3utr/api/` | `https://pi3utr.hamnet.nl/api/` | PI3UTR live/history/live-audio API |
| `pi3utr/history/` | `https://pi3utr.hamnet.nl/history/` | PI3UTR history files |
| `api/aprs/` | `https://pi2nos.hamnet.nl/api/aprs/` | APRS server |
| `pi3utr/api/aprs/` | `https://pi2nos.hamnet.nl/api/aprs/` | Same APRS server, PI3UTR base prefix |

## APRS server

The APRS server lives in [`../projects/aprsserver`](../projects/aprsserver).
See [feature-aprsserver.md](./feature-aprsserver.md) for its requirements, configuration
options, and installer details. The sections below summarize the deployment
steps from the PWA side.

### Deploy files

APRS deployment is part of the selected deployment profile. Use
`build -ChangeDeployProfile`, select the profile, and configure
`APRS server deployment transport`:

- `Transport = None`: skip APRS deployment.
- `Transport = Sftp`: fields `Server`, `Port`, `UserName`, and `RemotePath`.
  The password is entered masked and stored DPAPI-encrypted in
  `.private/deployment/secrets/aprs-<profile>.dpapi`; profile files never
  contain passwords, and a missing, unreadable, or non-decryptable secret is
  prompted once. No secret-name question is asked.
- `Transport = OpenSsh`: fields `Server`, `Port`, `UserName`, `RemotePath`, and
  optional `IdentityFile`. Uses the system OpenSSH client with SSH config,
  ssh-agent, keys, and SSH certificates; no password is stored. When
  `RemotePath` is empty during interactive setup, the APRS default is
  `/home/<UserName>/aprsserver`.
- `Transport = Custom`: `Script` and optional `Arguments`. The script receives
  a context object with `ProfileName`, `Project`, `SourcePath`, `Optimized`,
  `Settings`, `Arguments`, and `SolutionRoot`.

Then deploy with `build -Project aprsserver -DeployProfile <profile> -Deploy`
(or all projects). The Sftp transport calls
[`Deploy-AprsServer.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/.powershell/Deploy-AprsServer.ps1), which uses `Posh-SSH`;
OpenSsh uses the shared OpenSSH upload engine. Both upload the PHP source,
bin, public web root, Apache/systemd samples, and config files. They preserve
an existing `config/config.php` and existing banned-list files, create `var/`,
and fix script execute permissions. They always restart
`genxdev-aprs-ingest` (`sudo -n systemctl restart genxdev-aprs-ingest`;
passwordless sudo required; failure is reported as a warning because files are
already deployed). They do not install Apache/systemd by themselves.

Direct invocation is also supported with explicit parameters (the password is
prompted when omitted):

```powershell
.\projects\aprsserver\.powershell\Deploy-AprsServer.ps1 `
  -ComputerName <server> `
  -UserName <user> `
  -RemotePath /home/<user>/aprsserver
```

The script always attempts `sudo -n systemctl restart genxdev-aprs-ingest`
after uploading and requires passwordless sudo on the server. If the restart
fails, it reports a warning; restart the service manually.

## Verification checklist

1. The built output contains a content-hashed runtime registry (`repeaters_cachable_*.json`)
   referenced by the built client. It contains your resolved Google Maps key
   ([get your key from Google](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com)),
   only the enabled repeaters, and the expected endpoint paths or absolute
   upstream URLs.
2. The enabled repeaters' profile documents (`repeater-info.json` and any
   configured API proxy prefix) return the live profile documents.
3. `api/info` and `api/events` are proxied to the correct upstream origins (in
   `Proxy` mode), or the upstream origins allow the app origin (in `Direct`
   mode) and appear in the CSP `connect-src`.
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

See the [root README](../README.md#building) for `make.cmd`, `opencli.cmd`,
and the `build` wrapper, and [feature-GenXdev.PWA-build-module.md](./feature-GenXdev.PWA-build-module.md) for the build
configuration reference and PowerShell toolchain setup. The APRS project uses
its own configuration in [`../projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json).
