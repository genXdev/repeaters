# Changelog

</hr>

## APRS ban list deployment

| Date | Author |
|---|---|
| 2026-12-22 | genXdev |

- Removed the `Preserve` rule for `config/banned*.json` from the APRS
  OpenSSH post-deploy recipe so the tracked ban lists are uploaded and
  overwrite the remote copies.

</hr>

## APRS SSE streaming compatibility + Application status indicator

| Date | Author |
|---|---|
| 2026-12-22 | genXdev |

- Changed the APRS SSE response to exact `Content-Type: text/event-stream` and
  `Cache-Control: no-cache, no-transform`, cleared PHP `default_charset` for the
  SSE path, and set Apache `AddDefaultCharset Off` in the APRS `.htaccess`,
  vhost sample, and installer. Reverse proxies then stream chunks instead of
  buffering the response and adding `Content-Length`.
- Added a themed status label in the top-left corner of the map for service
  worker updates/caching (`Updating application..`) and failing endpoints
  (`Some services are currently offline`), with English, Dutch, and German
  translations.
- Added per-repeater endpoint health tracking in the SharedWorker for API,
  live, history, and APRS endpoints, sent to clients through
  `endpoint-status` worker messages and subscribe snapshots. Media endpoints
  (`whep`, `flv`, `recordings`) report from the renderer through
  `RepeaterEndpointStatus`.
- Added `ServiceWorkerHelper` update-state events for the service worker
  install/caching lifecycle.
- Added the `.map` (`application/json`) MIME mapping to the repeaters
  `WebServer.MimeTypes` configuration.
- Showed the failing endpoint groups below the offline message, for example
  `[aprs, signal]`, and restyled the `pc7x-blue` label with a blue background.
- Added a status label: it stays hidden during map initialization, stream
  failures require sustained disconnection, request/media failures require
  consecutive failures, statuses reset on map teardown, and first-time service
  worker installation does not show the updating message.
- Documented the feature in `docs/feature-map-status.md`.

</hr>

## Generalized Deployment functionality into GenXdev.PWA

| Date | Author |
|---|---|
| 2026-12-22 | genXdev |

### Deployment system migration

- Replaced the solution-root deployment module with the `GenXdev.PWA`
  `DeploymentPlugin` engine. Removed `buildscripts/deployment.psm1`, the
  solution-root OpenSSH askpass scripts, and the project `8_Deployment.ps1`
  hooks.
- Deployment profiles, drafts, settings, and DPAPI secrets are now stored per
  project under `projects/<project>/.private/deployment/`. Added
  `projects/*/.private/` to `.gitignore`; the solution-root `.private/` folder
  remains ignored for contributor scripts and other private files.
- Added the repeaters `DeploymentPlugin` configuration with project-specific
  questions for site identity, robots, redirects, Maps API key, and repeater
  API topology. Standard `Transport` and `Cloudflare` questions are provided by
  the module.
- Added `0.5_Process_DeploymentSettings.ps1` and
  `RepeaterDeploymentSettings.ps1`. During deployment they apply profile
  metadata to the live `PWAMetaPlugin` configuration, build the repeater API
  plan, resolve the Maps API key, and write the working `repeaters.json`.
  Repeater topology now also maps `ExtraRepeaters` entries and supports manual
  per-repeater endpoint overrides.
- APRS now uses standard `DeploymentPlugin` questions and a declarative
  `Transports.PostDeploy.OpenSsh` recipe for file selection, preserves, post
  commands, and the `genxdev-aprs-ingest` restart. There is no APRS
  `8_Deployment.ps1` hook.
- Added standard Cloudflare cache purge and URL warming after deployment when
  enabled. API token and optional user-agent are DPAPI secrets; warming uses
  the configured agent or a random `GenXDevWarmBot` agent. Cloudflare failures
  and missing zone IDs are warnings and do not fail deployment.
- Build mode is selected from `-Optimized`/`-Unoptimized` or the project
  configuration; an existing profile `Optimized` value is applied when present
  with explicit switches taking precedence. `Optimized` is only asked in the
  `-ChangeDeployProfile` editor.
- Simplified `build.psm1` to prepare working project files and delegate to the
  module `DeploymentPlugin`, including `-KeepProjectsBased`. `build.ps1` and
  `cli.ps1` no longer import the removed deployment module.
- Hardcoded `.private\*` and `*\.private\*` exclusions in `GenXdev.PWA` build
  and `PWAAssetsDeployment` baseline rules, and kept the same wildcards in
  repeaters and APRS configurations so deployment profiles, drafts, and DPAPI
  secret files cannot enter build output or public URL warming lists.
- Updated project and module documentation for the new deployment profiles,
  question tree, Cloudflare handling, secrets, transports, repeaters runtime
  registry, and APRS deployment.
- Added `README-GenXdev.PWA.DeploymentPlugin`-compatible module behavior used
  here: standard deployment questions, Cloudflare handling, progress
  reporting, OpenSSH password askpass, and optional branch-level `Exclude` and
  `Preserve` arrays merged with project post-deploy settings.

### Legacy deployment migration

- Added `buildscripts/migrate-legacy-deployment.ps1`, invoked once by
  `ensuretoolchain.ps1` when solution-root `.private/deployment` state exists.
- Migrates legacy profiles and drafts into both project stores:
  - splits each legacy profile into repeaters and APRS project profiles;
  - includes legacy inline `Profiles` tables;
  - maps `BuildMode` to `Optimized`;
  - converts `Repeaters.Entries` to per-repeater profile entries and preserves
    `Endpoints`, `ExtraRepeaters`, site settings, CSP fields, and advanced
    fields;
  - maps `Repeaters.Deploy` and `AprsServer.Deploy` to standard transport
    branches, including legacy `Exclude`/`Preserve` patterns and repeaters
    default mirror behavior;
  - converts legacy `Sftp` transports to `OpenSsh`, including connection
    fields, mirror behavior, file patterns, and default password secret names.
- Copies DPAPI secret files without decryption or overwriting existing project
  files:
  - `maps-<normalized-profile>.dpapi` → `<profile>-mapsapikey.dpapi`;
  - referenced or Sftp-default password secrets → `<profile>-password.dpapi`
    in the relevant project store;
  - legacy plaintext Maps API keys are encrypted into the new secret file and
    removed from profiles.
- Preserves existing project profiles, drafts, settings, and secrets. Migrates
  the legacy default profile only when the target project has no default.
- Removes `.private/deployment` after a clean migration. Unparseable files,
  unreferenced secrets, and other unmigrated items are archived under
  `.private/deployment.migrated*` with a warning. The solution-root `.private`
  folder itself is never removed.

### Build and toolchain

- Pinned `GenXdev.PWA` to exact version `3.43.0` in `ensuretoolchain.ps1`
  (exact installed-module match, `-RequiredVersion` for install and import).
- The toolchain bootstrap now regenerates `docs/reference-genXdev.cmdlets.json`
  after installing the pinned module.
- Project hooks `7_PreDeployment.ps1` now accept the third `$Deployment`
  parameter.
- Repeaters `PWAMetaPlugin` configuration enables `RobotsTxt` generation,
  adds optimized/unoptimized robots.txt lines and sitemap settings, and uses
  dynamic fixed-filename registration (`FixedFilenames = []`).

### Timeline

- Fixed timeline Stop behavior when playback is already stopped and parrot is
  not active: the cursor moves to the timeline end, or back to the start when
  already at the end, and is centered. Updated the timeline feature guide.

### Documentation and agent guides

- Added new `GenXdev.PWA` reference documents for the build pipeline,
  CustomPowerShellPlugin, TypescriptCompile, PWAStyleBundlerPlugin,
  PWAMetaPlugin, PWAAssetsDeployment, and DeploymentPlugin; removed the
  superseded deployment and build-module feature documents.
- Updated root and documentation indexes, `AGENTS.md`, architecture and
  validation guides, contributor Git guides, APRS documentation, and links
  throughout the documentation set.
- Added `docs/changelog.md` and linked it from the documentation indexes.

</hr>

