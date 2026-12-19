# Repeaters PWA — Runtime and Deployment Guide

A Progressive Web Application that shows the live status map of the Dutch amateur radio repeaters PI2NOS and PI3UTR, operated by Stichting Scoop Hobbyfonds / Hobbyscoop.

The client is static HTML/JavaScript. In `Proxy` API mode all API and APRS data
is fetched from the same origin through reverse-proxy paths; in `Direct` mode
the client calls CORS-enabled upstream origins and the profile adds those
origins to the CSP.

Start at the [root README](../README.md) for the overview and build quickstart.
Related documents:

- [AGENTS.md](../AGENTS.md) — architecture and coding rules for contributors
  and AI assistants.
- [AprsServer.md](./AprsServer.md) — APRS server requirements, configuration,
  deployment, and installation.
- [GenXdev.PWA.md](./GenXdev.PWA.md) — build configuration reference.
- [deployment-system.md](./deployment-system.md) — deployment profiles,
  Spectre profile UI, repeater API topology, and transports.

## What you need

- A static web server for the build output.
- HTTPS for the service worker and PWA install support.
- A reverse proxy that forwards the API, history, profile, and APRS paths to the
  upstream servers and the PHP APRS server when the profile uses `Proxy` API
  mode. The upstream APIs do not send CORS headers, so the browser must see
  them on the same origin as the app. `Direct` mode instead requires CORS on
  the upstream and APRS servers.
- A Google Maps JavaScript API key enabled for Maps JavaScript API. Get your key
  from [Google Cloud Console](https://console.cloud.google.com/apis/library/maps-backend.googleapis.com),
  set it in your deployment profile (`Repeaters.GoogleMapsApiKey`, literal or
  `@{ EnvVar = '...' }`), and restrict it by HTTP referrer.
- The companion APRS server in [`../projects/aprsserver`](../projects/aprsserver)
  (PHP 8 + Apache + systemd or an equivalent service manager). See
  [AprsServer.md](./AprsServer.md).

## Project files

- [`projects/repeaters/.defaults-config/repeaters.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/repeaters.json) — tracked repeater registry template (`id`, `callsign`,
  `name`, endpoint shapes, `profileOverrides`). Before compilation, `build`
  generates the working `projects/repeaters/repeaters.json` from this default
  plus the active deployment profile; the PWA build content-hashes it and
  rewrites client references. See
  [deployment-system.md](./deployment-system.md#49-runtime-api-definitions-repeatersjson)
  for the runtime registry fields.
- [`projects/repeaters/.defaults-config/.PWA-configuration.json`](https://github.com/genXdev/repeaters/blob/main/projects/repeaters/.defaults-config/.PWA-configuration.json) — tracked GenXdev.PWA build, MIME type, CSP, and reverse
  proxy defaults. Before compilation, `build` generates the working
  `projects/repeaters/.PWA-configuration.json`, applying the active deployment
  profile's `SiteUrl`, `Robots`, CSP origins, virtual dir, service worker scope,
  HTTPS redirect, proxy rules (derived from the profile's `Repeaters`
  topology), and manifest shortcuts.
- Profiles live in ignored `.private/deployment/profiles/<name>.psd1` files; the
  default profile name is kept in `.private/deployment/deploy.settings.psd1`.
  See [deployment-system.md](./deployment-system.md).

## Collaborator workflow

`main` is protected: direct pushes, force pushes, and branch deletion are
blocked. All changes enter `main` through a pull request that must pass the
**Build** workflow (`make.cmd` on `windows-2025`). No reviewer approval is
required; merge with **Squash and merge** once the check passes, or enable
auto-merge before it finishes.

Collaborators with write access push branches directly to this repository.
Contributors without write access fork the repository and open a pull request
from the fork.

### First time

1. **Clone the repository and open the folder.**
   ```powershell
   git clone https://github.com/genXdev/repeaters.git
   cd repeaters
   ```
   VS Code: Command Palette (`Ctrl+Shift+P`) → **Git: Clone**, then
   **File → Open Folder**.

2. **Set your Git identity** to a name and a verified GitHub email so commits
   are attributed to your account.
   ```powershell
   git config user.name "<your name>"
   git config user.email "<email linked to your GitHub account>"
   ```

3. **Initialize the build toolchain once.**
   ```powershell
   .\make.cmd
   ```
   This creates generated build files and can show UAC prompts.

4. **Update `main`.**
   ```powershell
   git switch main
   git pull --ff-only
   ```
   VS Code: click the branch in the status bar → `main`; run the commands in
   the terminal.

5. **Create a branch** named `type/short-topic` (for example
   `fix/map-overlay`); add your initials if the name could collide.
   ```powershell
   git switch -c fix/my-topic
   ```
   VS Code: click the branch in the status bar → **Create new branch...**,
   base it on `main`.

6. **Make your changes.**

7. **Build and commit.**
   ```powershell
   .\make.cmd
   git add <files>
   git commit -m "Describe the change"
   ```
   VS Code: **Source Control** (`Ctrl+Shift+G`), stage with `+`, write the
   message, click **Commit**.

8. **Publish the branch and open a pull request to `main`.**
   ```powershell
   git push -u origin fix/my-topic
   ```
   VS Code: **Publish Branch**; use the GitHub Pull Requests extension or open
   GitHub in the browser. On the PR, click **Enable auto-merge (squash)**. If
   **Build** fails, fix the error on the same branch, commit, and push again.

9. **After the merge, clean up.**
   ```powershell
   git switch main
   git pull --ff-only
   git branch -D fix/my-topic
   git fetch --prune
   ```

### After the first time

1. **Switch to `main` and pull.**
   ```powershell
   git switch main
   git pull --ff-only
   ```
   VS Code: select `main` in the status bar; run the pull in the terminal.

2. **Create a new branch** from updated `main`.
   ```powershell
   git switch -c feature/next-topic
   ```
   VS Code: status-bar branch menu → **Create new branch...**.

3. **Make your changes.**

4. **Build.**
   ```powershell
   .\make.cmd
   ```

5. **Commit.**
   ```powershell
   git add <files>
   git commit -m "Describe the change"
   ```
   VS Code: **Source Control**, stage and **Commit**.

6. **Push the branch.**
   ```powershell
   git push -u origin feature/next-topic
   ```
   VS Code: **Publish Branch** the first time; **Sync Changes** for later
   pushes on the same branch.

7. **Open a pull request and merge.**
   [On GitHub](https://github.com/genXdev/repeaters/), create the PR to `main`
   (the `git push` output also prints a create-pull-request link) and select
   **Enable auto-merge (squash)**. Fix failures on the same branch and push
   again.

8. **If `main` moved or the PR has conflicts, rebase your branch.**
   ```powershell
   git fetch origin
   git rebase origin/main
   git add <resolved-files>
   git rebase --continue
   git push --force-with-lease
   ```
   VS Code: open each conflicted file from **Source Control**, edit or use
   **Accept Current/Incoming/Both**, stage it, then run `git rebase --continue`
   in the integrated terminal (Control + backtick). Only force-push your own
   feature branch, never `main`.

9. **After the merge, clean up.**
   ```powershell
   git switch main
   git pull --ff-only
   git branch -D feature/next-topic
   git fetch --prune
   ```

### Rules and local files

- Never push directly to `main`, force-push `main`, or delete `main`.
- Delete merged branches; do not reuse them. Squash merge creates a new commit
  on `main`.
- Pushing a branch is allowed while **Build** is failing; only merging to
  `main` is blocked.
- Never force-add ignored local files (deployment profiles, secrets,
  generated working files); see `.gitignore`.

## Build and static deployment

Build the project with the GenXdev.PWA PowerShell module and deploy the
contents of `build/projects/repeaters/` to the web root. See the
[root README](../README.md#building) for the build commands (`.\make.cmd`,
`.\opencli.cmd`, and the `build` wrapper with `-DeployProfile`,
`-ChangeDeployProfile`, and `-NonInteractive`),
[deployment-system.md](./deployment-system.md) for the profile system, and
[GenXdev.PWA.md](./GenXdev.PWA.md) for the build configuration reference.
Create or edit profiles with `build -ChangeDeployProfile`; `build -Deploy`
without a profile name opens the profile selection menu (existing profiles plus
`+ New profile`). Add `-Verbose` to show deployment targets, file counts,
mirror deletions, and service restarts.

Important points for any deployment:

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
  is configured. See [deployment-system.md](./deployment-system.md).
- Production sites (`pi2nos.hamradio.nl`, `pi3utr.hamradio.nl`) use
  `Robots.Index: true` and `Follow: true`; contributor staging and prototype
  sites use `false`/`false`. The wizard defaults to `noindex`/`nofollow` and
  selects `index`/`follow` for production hosts. All deployments serve the same
  status map, so an indexed staging host competes with the official site and
  exposes test URLs and experimental data. Robots meta tags are generated at
  build time; see [GenXdev.PWA.md](./GenXdev.PWA.md#robots) and the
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

Rules that matter:

- Put the APRS routes **before** the generic `api/` routes. Otherwise
  `/api/aprs/...` is sent to the repeater API instead of the APRS server.
- Preserve query strings and request bodies. WHEP uses `POST /api/live/whep`
  with an SDP body and response; SSE routes use `GET`.
- Disable response buffering and compression, and allow long-lived responses,
  for `/api/events`, `/api/aprs/events`, `/api/live/flv`, and
  `/api/live/whep`.

The GenXdev build generates `web.config` (IIS) and `.htaccess` (Apache) from
the effective `ReverseProxyEndpoints`: the active profile's `Repeaters`
topology when configured, otherwise the tracked defaults in
`.defaults-config/.PWA-configuration.json` (see
[deployment-system.md](./deployment-system.md) and
[GenXdev.PWA.md](./GenXdev.PWA.md#webserver)). Set each repeater's
`UpstreamOrigin` and `AprsBaseUrl` in the profile (for example the standalone
APRS installer serves on port 8099: `http://<aprs-host>:8099/api/aprs/`; see
[AprsServer.md](./AprsServer.md)), or when building without a profile change
the `TargetUrl` values in `.defaults-config/.PWA-configuration.json`. The
generated working/server files are recreated by each build. If another
frontend is used, copy the same path mapping and streaming settings into its
reverse proxy configuration.

See [CORS and reverse proxies](../README.md#cors-and-reverse-proxies) in the
root README for direct CORS access and the rationale behind the reverse proxy.

## APRS server

The APRS server lives in [`../projects/aprsserver`](../projects/aprsserver).
See [AprsServer.md](./AprsServer.md) for its requirements, configuration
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

### Configure the APRS server

On first deploy with `Sftp` or `OpenSsh`, `config/config.php` is created from
[`config/config.sample.php`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/config/config.sample.php); `Custom` transport scripts are responsible for their own deployment. Check at least:

- `sources`: APRS-IS host/port, callsign/passcode, and filters. The sample uses
  `rotate.aprs2.net:14580` with `r/52/05/300` and `r/12/-69/165`.
- `storagePath`: default `var/aprs-state.json`; must be writable by both the
  web PHP user and the ingest service user.
- `bannedAPRSStationsFile` and `bannedAPRSTrackStationsFile`: banned callsign
  lists.
- `repeaters` QRV/QRT keyword rules.
- APRS station expiry is 15 minutes by default
  (`stationExpiryMilliseconds`).

### Install Apache/PHP/systemd

On the Linux server, after files are deployed:

```bash
sudo bash /home/<user>/aprsserver/install-apache-php.sh \
  --app-dir /home/<user>/aprsserver \
  --port 8099
```

The installer:

- Installs Apache, PHP CLI, PHP JSON, and `libapache2-mod-php`.
- Creates the vhost/document root and permissions for the app's `var`.
- Ensures the web and ingest users can traverse every ancestor directory of
  the app path (adds `o+x` to directories that block traversal, including a
  home directory such as `/home/<user>`).
- Installs, enables, and starts `genxdev-aprs-ingest.service` with automatic
  restart.
- Enables and restarts Apache.

If an existing Apache server is used instead of the standalone installer, merge
[`apache/genxdev-aprs.conf`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/apache/genxdev-aprs.conf) into the Apache configuration. Adjust the alias path,
ensure the SSE PHP settings there are present, and place it before any generic
`/api/` proxy rule. On PHP-FPM, configure `output_buffering=0`,
`zlib.output_compression=0`, and the request timeout in the pool instead.

### APRS endpoints

The server exposes:

- `GET /api/aprs/events` — SSE stream with the current station snapshot and
  live `Proxy:*` events.
- `GET /api/aprs/stations` — current station snapshot as JSON.
- `GET /api/aprs/health` — source connection and ingest status.

Verify from the server:

```bash
curl http://localhost:8099/api/aprs/health
curl http://localhost:8099/api/aprs/stations
curl -N http://localhost:8099/api/aprs/events
```

Then verify through the frontend proxy:

```bash
curl https://<app-host>/api/aprs/health
curl https://<app-host>/api/aprs/stations
curl -N https://<app-host>/api/aprs/events
```

The health response should show the configured APRS-IS sources as connected and
a recent `updatedAt`/`ingestAliveAt`.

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
and the `build` wrapper, and [GenXdev.PWA.md](./GenXdev.PWA.md) for the build
configuration reference and PowerShell toolchain setup. The APRS project uses
its own configuration in [`../projects/aprsserver/.PWA-configuration.json`](../projects/aprsserver/.PWA-configuration.json).
