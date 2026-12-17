[![Stichting Hobbyfonds SCOOP repeaters status map](./projects/repeaters/assets/images/icons/1200x630.jpeg)](https://hobbyscoop.nl/)

[![Made by Human](https://madebyhuman.iamjarl.com/badges/made-white.svg)](https://madebyhuman.iamjarl.com/badges)

# Repeaters PWA

A Progressive Web Application that shows the live status map of the Dutch
amateur radio repeaters **PI2NOS** and **PI3UTR**, operated by
[Stichting Scoop Hobbyfonds / Hobbyscoop](https://hobbyscoop.nl/).

The app is a Web Component rewrite of the old PC7X AngularJS status map. It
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

Live deployments:

- PI2NOS — <https://pi2nos.hamradio.nl/>
- PI3UTR — <https://pi3utr.hamradio.nl/>

## Project layout

```text
projects/repeaters/     Main PWA: TypeScript, assets, profile data, build config
  src/typescript/       Browser app, Web Components, map plugins
  src/apiworker/        SharedWorker: sessions, live SSE, APRS feed, history, IndexedDB cache
  src/serviceworker/    Service worker
  assets/               Images, styles, data (country KML)
  .PWA-configuration.json  GenXdev.PWA build, CSP, MIME, proxy configuration
projects/aprsserver/    PHP 8 APRS ingest daemon and SSE/HTTP API
shared/typescript/      Shared Web Component and theme code
buildscripts/           Build bootstrap and pipeline wrapper
.github/workflows/      CI build on windows-2025
```

See [`projects/repeaters/README.md`](projects/repeaters/README.md) for the
runtime configuration, reverse-proxy rules, and deployment checklist, and
[`projects/aprsserver/README.md`](projects/aprsserver/README.md) for the APRS
server.

## Getting started

### Prerequisites

- 64-bit Windows 10 or newer with PowerShell 7.7+. The build bootstrap installs
  PowerShell, the GenXdev.PWA module, and the Node.js build tools when missing.
- For hosting: a static web server over HTTPS with a reverse proxy, and a
  Linux server with PHP 8, Apache, and systemd for the optional APRS server.
- A Google Maps JavaScript API key enabled for your origin.

### Configure before building or deploying

- `projects/repeaters/repeaters.json` — set `googleMapsApiKey` for each
  repeater to your own referrer-restricted Maps JavaScript API key. Endpoint
  paths and `profileOverrides` are already filled in.
- `projects/repeaters/.PWA-configuration.json` — check `SiteUrlOptimized`,
  `SiteUrlUnoptimized`, the CSP origins, and the `ReverseProxyEndpoints` targets
  (PI2NOS/PI3UTR upstreams and the APRS server host and port) for your
  environment.
- APRS server — copy `projects/aprsserver/config/config.sample.php` to
  `config/config.php` and fill in the APRS-IS callsign, passcode, and filters.
  `config.php` is local-only and is never committed.
- Deployment scripts are not part of the repository. `-Deploy` only runs local
  deployment hooks that you add under the project's `.powershell/` folder (for
  example `8_Deployment.ps1` and the APRS server deploy script). Without them,
  build output can be deployed manually. Keep credentials in environment
  variables or local settings files, never in the repository.

## Building

The build is driven by the
[GenXdev.PWA](https://www.powershellgallery.com/packages/GenXdev.PWA/) PowerShell
module, which turns the raw TypeScript sources and assets into a clean static
PWA website. The toolchain runs on **Windows** with **PowerShell 7.7+**; the
bootstrap script makes the module and the Node.js tools available
automatically.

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
build -Project repeaters -UnOptimized -Deploy
```

Use `build -?` for all parameters and options. `-Project` limits the build to
the named project under `projects/`; when it is omitted, all projects are
processed, including `aprsserver`. `aprsserver` has no compilation step and is
only useful as a deployment target when a local deployment script is present
in its `.powershell/` folder. The same applies to `repeaters`: deployment steps
run only when local deployment scripts are supplied in
`projects/repeaters/.powershell/`. No deployment scripts or credentials are
committed.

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
- **Reference rewriting** — updates HTML, JavaScript, CSS, manifest, and fixed
  path constants (such as the country KML) to the hashed filenames.
- **PWA metadata** — generates the web manifest, icons and screenshots,
  `index.html` metadata, Open Graph / structured data, oEmbed JSON, and
  `.well-known` origin associations.
- **Service worker support** — produces the service worker precache file list
  and registers the worker scope.
- **Web server configuration** — generates `web.config` (IIS) and `.htaccess`
  (Apache) with MIME types (including `.kml`), cache headers, HTTPS redirects,
  security headers, CSP, and reverse-proxy rules from
  `.PWA-configuration.json`.
- **Image manifest** — generates `assets/images/image-manifest.json` mapping
  historical image names from the live profile to content-hashed files.
- **Optimization** — minification and optional obfuscation for production
  builds, long-lived caching for hashed assets, and short cache headers for
  entry files.
- **Deployment hooks** — optional pre-deployment, deployment, and
  post-deployment steps; the default build deploys to the configured host.
- **Incremental builds** — caches build results and rebuilds only what
  changed unless `-Force` is given.

Never hand-edit generated files such as `image-manifest.json`,
`WorkerLocations.ts`, `ApplicationConfiguration.ts`, `.htaccess`, `web.config`,
or module manifests. `AGENTS.md` in the project folders documents the
architecture rules for contributors and AI assistants.

## Developer setup vs live deployment

The same sources support local development and the public Hobbyscoop
deployments, but the build flavor, hosting, origins, and secrets differ.

### Developer setup

For working on the PWA, testing APIs, or trying changes locally:

- Build unoptimized with `build -Project repeaters -UnOptimized` from
  `.\opencli.cmd`; the output keeps readable code and source maps.
- Serve the output on `localhost` (HTTPS, or HTTP on localhost for service
  worker testing). The unoptimized CSP already allows the development origins
  configured in `.PWA-configuration.json`.
- Because the upstream PI2NOS/PI3UTR APIs have no CORS headers, either run a
  reverse proxy (as on `repeaters.genxdev.net` and
  `source-repeaters.genxdev.net`) or use a CORS-enabled development copy of the
  services. Until upstream CORS allows `localhost` origins, the reverse proxy
  is the simplest option.
- Use a Google Maps key restricted to your development hostnames. Point the
  endpoint targets in `.PWA-configuration.json` at the development proxies or
  test services.
- The APRS server is optional locally. If you run it, set `allowedOrigins` in
  `config/config.php` to your local origins or `*`.
- No deployment script is needed. Serve `build/projects/repeaters/` directly;
  keep any personal deploy scripts untracked in `.powershell/`.

### Live deployment

For a public deployment such as `pi2nos.hamradio.nl` and
`pi3utr.hamradio.nl`:

- Build optimized with `.\make.cmd` (or
  `build -Project repeaters -Optimized -Deploy`). The build minifies the code,
  uses the production CSP and manifest settings, and content-hashes assets for
  long-lived caching.
- Set the production values in `.PWA-configuration.json`: `SiteUrlOptimized`,
  the optimized CSP origins, manifest ID, oEmbed URLs, and the
  `ReverseProxyEndpoints` targets. Restrict the Google Maps key to the
  production origins.
- Deploy `build/projects/repeaters/` to the web root over HTTPS. Use the
  generated `web.config` (IIS) or `.htaccess` (Apache), or recreate the same
  MIME types, cache headers, HTTPS redirect, CSP, and reverse-proxy rules for
  your frontend (for example nginx). Streaming routes (`api/events`,
  `api/aprs/events`, `api/live/flv`, `api/live/whep`) must stay unbuffered and
  uncompressed.
- Either keep the same-origin reverse proxy or switch the repeaters to direct
  CORS access as described in [CORS and reverse proxies](#cors-and-reverse-proxies).
  Direct CORS avoids proxying every client's traffic through the app server.
- Run the APRS server on a Linux host with PHP 8, Apache, and systemd. In
  `config/config.php`, set the real APRS-IS callsign and passcode, a writable
  `storagePath`, and `allowedOrigins` limited to the production app origins
  (not `*`). Deploy it with a local script or over SSH/SFTP, then verify
  `/api/aprs/health`, `/api/aprs/stations`, and `/api/aprs/events`.
- Add deployment hooks locally under the project's `.powershell/` folder if you
  want `-Deploy` to publish automatically, or deploy manually. Deployment
  scripts, `config.php`, and credentials are never committed; the Google Maps
  key is public client-side configuration and must be referrer-restricted.

## Configuration and secrets

- `projects/repeaters/repeaters.json` holds the repeater registry, endpoint
  paths, profile overrides, and the Google Maps API key. Keep real keys out of
  commits; use a referrer-restricted browser key for each deployment.
- `repeater-info.json` is fetched at runtime and is the source for profile
  data, coordinates, overlays, and translations. Do not hardcode profile data
  in TypeScript.
- Reverse-proxy targets live in
  `projects/repeaters/.PWA-configuration.json`; see
  [CORS and reverse proxies](#cors-and-reverse-proxies).
- The APRS server config (`config/config.php`) and deploy passwords are never
  committed. Never log or commit API keys or credentials.

## CORS and reverse proxies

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
- `projects/repeaters/repeaters.json` uses relative endpoint paths
  (`api/events`, `repeater-info.json`, `history/...`). `basePath` is a local
  namespace on the app origin: empty for PI2NOS (the default repeater, served
  at the app root) and `pi3utr/` for PI3UTR. This lets one deployment serve
  both repeaters through same-origin paths. Do not add a `/pi2nos/` prefix to
  the default endpoints; it does not exist upstream. `basePath` is configurable
  per repeater, so a deployment can use `pi2nos/` and `pi3utr/` prefixes or
  direct upstream origins without code changes.
- `ReverseProxyEndpoints` in `projects/repeaters/.PWA-configuration.json` map
  those public paths to the upstream PI2NOS/PI3UTR services and to the APRS
  server. The build generates the matching rules in `web.config` (IIS) and
  `.htaccess` (Apache).
- Because the browser sees one origin, no CORS headers are needed. The
  development deployments `repeaters.genxdev.net` and
  `source-repeaters.genxdev.net` use this setup while the project is not yet
  adopted by Hobbyscoop. The targets committed in `.PWA-configuration.json`
  are examples from that setup; each deployment must set its own upstream
  targets.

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
- The APRS server can be hosted on both `pi2nos.hamnet.nl` and
  `pi3utr.hamnet.nl`, or on only one server with CORS enabled for the other
  app's origin. It already supports CORS through `allowedOrigins` in
  `projects/aprsserver/config/config.php`: an array of allowed origins (or
  `*`), returning `Access-Control-Allow-Origin` and `Vary: Origin`.
- Per-repeater `basePath` and endpoint settings in `repeaters.json` allow
  each repeater to point at a different origin.

When switching to direct CORS access, update the CSP `connect-src` (and
`media-src` where needed) in `.PWA-configuration.json` to include the upstream
origins, and set `basePath` to the upstream origin (for example
`https://pi2nos.hamnet.nl/`) so its relative endpoint and history paths resolve
against that origin. The service worker already bypasses cross-origin requests. Streaming and WHEP endpoints must send CORS headers as
well, including handling the `OPTIONS` preflight for `POST /api/live/whep`.

### Local development until CORS is available

- For the APRS server, add local development origins such as
  `http://localhost:<port>` to `allowedOrigins` in `config/config.php`.
- For the PI2NOS and PI3UTR APIs, ask the upstream maintainers to allow
  contributors' localhost origins in the CORS policy. Until they do, local
  development needs a reverse proxy that serves the API paths from the same
  origin as the app, or a CORS-enabled development copy of those services.
- Do not disable browser CORS checks or rely on insecure browser flags.

## Contributing

This project is maintained by volunteers and contributors of Hobbyscoop.

> **`main` is protected.** Direct pushes to `main` are rejected. All changes go
> through a pull request that must pass the **Build** workflow before merging.

### Workflow for contributors

1. Create a branch for your change and commit to that branch.
2. Run the build locally before pushing when possible:

   ```powershell
   .\make.cmd
   ```

   The bootstrap installs missing PowerShell, Node.js, and build tools
   automatically. Requirements: 64-bit Windows 10 or newer and network access.
3. Push the branch and open a pull request targeting `main`.
4. Wait for the **Build** check to start. It runs `make.cmd` on a GitHub-hosted
   Windows runner.
5. Enable automatic merging when the checks are green: on the pull request page,
   open the dropdown next to the merge button and choose **Enable auto-merge**
   (for example **Enable auto-merge (squash)**).
6. If the build fails, open the failed check or the **build-log** artifact for
   details, fix the error on your branch, and push again. The pull request stays
   open and auto-merge completes once the required checks pass.
7. If the pull request requires an approval, ask another contributor or
   maintainer to review it. Authors cannot approve their own pull requests.
8. Pushing new commits to an approved pull request dismisses old approvals, so
   ask for another review after making changes. Auto-merge pauses until the pull
   request is approved again and the checks pass.
9. Resolve any merge conflicts; auto-merge pauses until the branch is mergeable.

### Guidelines

- Keep changes minimal and focused; follow `AGENTS.md` for architecture,
  styling, and build rules.
- Run `.\make.cmd` or the type checks in the Building section before opening a
  pull request. CI failures block merging.
- Do not edit generated files or deploy artifacts by hand.
- Do not commit secrets, API keys, deployment credentials, or local
  configuration such as `projects/aprsserver/config/config.php`.
- External contributors without write access can fork the repository and open a
  pull request.

For questions about the underlying repeater network and services, see
<https://hobbyscoop.nl/>.

## License

[GNU General Public License v3.0](LICENSE).
