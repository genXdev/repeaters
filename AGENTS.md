# Repeaters PWA — Agent Guide

## Contents

- [How to use this guide](#how-to-use-this-guide)
  - [Always-apply guardrails](#always-apply-guardrails)
  - [Rule maintenance](#rule-maintenance)
- [Project context](#project-context)
- [Documentation map](#documentation-map)
  - [Feature guides](#feature-guides)
  - [Domain and repository guides](#domain-and-repository-guides)

## How to use this guide

Before starting any task or answering any question, check which subject guides
in `docs/agents-*.md` apply to the specified task or question and refresh those
guides in your context before continuing. Re-check this routing when the task
changes domain or after context compression.

**Always apply:** [docs/agents-architecture-mindset.md](docs/agents-architecture-mindset.md)
must never slip out of context and must be followed for every task or question,
regardless of domain or other subject guides.

| Subject guide | Read it when the task or question touches |
|---|---|
| [docs/agents-architecture-mindset.md](docs/agents-architecture-mindset.md) | Always — this guide must never slip out of context and must be followed for every task or question |
| [docs/agents-codebase-architecture.md](docs/agents-codebase-architecture.md) | Project layout, components and worker events, and configuration/data architecture |
| [docs/agents-coding-rules.md](docs/agents-coding-rules.md) | Writing or changing source code, refactoring, naming, and code comments |
| [docs/agents-build-and-validation.md](docs/agents-build-and-validation.md) | Building, deployment, toolchains, generated files, validation, verification, or root-cause fixes |
| [docs/agents-google-maps.md](docs/agents-google-maps.md) | Map providers (Google Maps and OpenFreeMap), map context, markers, shapes, overlays, and map options |
| [docs/agents-theming.md](docs/agents-theming.md) | Colors, styles, themes, CSS custom properties, and canvas/map restyling |
| [docs/agents-user-interaction.md](docs/agents-user-interaction.md) | App UX and interactions, platform behavior, and CLI prompts |
| [docs/agents-documentation-editing.md](docs/agents-documentation-editing.md) | Documentation, README files, links/indexes, source comments, or behavior that docs describe |

For feature and coding work, always check the `docs/` folder for guides about
the relevant feature domains of the application (`docs/feature-*.md` and the
domain guides listed below). Nothing in the documentation may be assumed
without checking it in the code before writing or changing anything in the
codebase. Updating the affected documentation is mandatory after every change.

### Always-apply guardrails

These rules apply even before a subject guide is loaded:

- Never commit, stage, amend, reset, or push changes unless the user explicitly
  asks.
- When the user asks a question, requests analysis, or says "discuss first",
  answer and propose first. Do not edit files, run builds/deployments, or
  execute side-effecting commands until they approve.
- Build, compile, deploy, installation, elevation, and external-module changes
  are per-request permissions. Never run them after the user says not to, or
  after they delete generated files. Never run installation or elevation
  commands from agent work.
- Never store API keys or other secrets in the repository or in logs. Never
  print values from `repeaters.json`, stored secrets, or profile settings that
  contain API keys. Passwords and the Google Maps API key are stored
  DPAPI-encrypted in ignored per-project `projects/*/.private/deployment/secrets/`,
  never in tracked files, profile files, environment variables, or logs.
- Never post on the user's behalf (no PR comments, reviews, issues, or API
  writes).
- Verify every claim in the actual source before relying on it; read the code
  instead of inferring from names, documentation, or memory. Distinguish
  tracked static files from generated outputs.

### Rule maintenance

When the user or a developer corrects an agent on a critical mistake or an
obvious mistake that could easily happen again, suggest turning the correction
into a durable agent rule. Prefer updating an existing `docs/agents-*.md`
subject guide; when no existing subject fits, suggest a new
`docs/agents-<subject>.md` guide. Propose the rule and target file before
editing the guides.

Keep agent guides lean: add a rule only when it prevents a recurring mistake or
records a non-obvious constraint. Do not add obvious reminders, one-off details
from a single task, or internal implementation trivia; agents stop reading
guides that grow without value. Remove rules that no longer earn their space.

## Project context

This project is the PI2NOS / PI3UTR repeater status PWA. It is a Web Component
rewrite of the old PC7X AngularJS status map. Visual behavior and UX should
match the old client, except for intentionally removed features: statistics,
fingerprints, accounts/callsign validation, EchoLink OAuth, old repeaters, and
the full EchoLink varified and authenticated client features.

The API proxy server lives in `projects/apiproxyserver` (PHP APRS server,
endpoint proxies, shared live SSE/FLV relay, disk caching with audio window,
CORS/Referer allowlists). The Cloudflare Worker with the same public contract
lives in `projects/cloudflareWorker`; either can serve the public hostnames by
DNS failover.

Project source paths used in the agent guides are relative to
`projects/repeaters/` unless noted.

## Documentation map

Agent subject guides are listed in the routing table above.

### Feature guides

| Document | Contents |
| --- | --- |
| [docs/feature-repeater-profile-data.md](docs/feature-repeater-profile-data.md) | Runtime `repeater-info.json` source, `profileOverrides`, `pluginDefaults`, image resolution, and the full `repeater-info.json` schema and behavior. |
| [docs/feature-plugins.md](docs/feature-plugins.md) | Plugin framework, lifecycle, shared menu/layout behavior, and the plugin functionality guide index. |
| [docs/feature-plugin-timeline.md](docs/feature-plugin-timeline.md) | Timeline playback, live audio coordination, and parrot mode plugin functionality. |
| [docs/feature-plugin-receiver-bars.md](docs/feature-plugin-receiver-bars.md) | Receiver bars, offsets, distance estimates, and level labels. |
| [docs/feature-plugin-receiver-circles.md](docs/feature-plugin-receiver-circles.md) | Receiver inner/outer range circles and labels. |
| [docs/feature-plugin-tx-circles.md](docs/feature-plugin-tx-circles.md) | Animated transmitter range rings. |
| [docs/feature-plugin-stations.md](docs/feature-plugin-stations.md) | APRS/EchoLink sidebar, tracked stations, and APRS tracks. |
| [docs/feature-plugin-hamnet.md](docs/feature-plugin-hamnet.md) | HAMNET receiver network overlay, feed filtering, status panel, and endpoint health. |
| [docs/feature-plugin-site-info.md](docs/feature-plugin-site-info.md) | Site-info sidebar, receiver/transmitter selection, coverage, and shortcuts. |
| [docs/feature-plugin-audio-levels.md](docs/feature-plugin-audio-levels.md) | Measured, live, and historical audio-level display and availability status. |
| [docs/feature-plugin-multilateration.md](docs/feature-plugin-multilateration.md) | Estimated transmitter location circle, crosshair, and tooltip. |
| [docs/feature-plugin-measure.md](docs/feature-plugin-measure.md) | Two-point distance measuring on the map. |
| [docs/feature-plugin-search.md](docs/feature-plugin-search.md) | Search panel for profile locations, receivers, and transmitters. |
| [docs/feature-images-and-assets.md](docs/feature-images-and-assets.md) | Image resolver, manifest rules, missing coverage images, and SVG-map icons. |
| [docs/feature-cloudflare-worker.md](docs/feature-cloudflare-worker.md) | Cloudflare Worker project: APRS server, endpoint proxies, live SSE/FLV fan-out, edge caching and audio window, CORS/Referer allowlists, deployment questionnaire, and Worker routes. |
| [docs/feature-map-providers.md](docs/feature-map-providers.md) | Map provider abstraction, `repeaters.json` `mapProvider`, Google Maps and OpenFreeMap providers, themes, controls, and assets. |
| [docs/feature-map-status.md](docs/feature-map-status.md) | Map status label, service worker update state, and endpoint health tracking. |
| [docs/feature-pj2nos-branding.md](docs/feature-pj2nos-branding.md) | Async IP-range detection and PJ2NOS branding for the PI2NOS repeater. |

### Domain and repository guides

| Document | Contents |
| --- | --- |
| [README.md](README.md) | Repository overview, build quickstart, and contribution flow. |
| [docs/README.md](docs/README.md) | Runtime configuration, reverse-proxy rules, feature guide index, and deployment/verification checklist. |
| [docs/changelog.md](docs/changelog.md) | Changelog of the current branch changes. |
| [docs/feature-apiproxyserver.md](docs/feature-apiproxyserver.md) | API proxy server (PHP): APRS server, endpoint proxies, live SSE/FLV relay, caching and audio window, CORS/Referer allowlists, deployment, and DNS failover. |
| [docs/buildtools.md](docs/buildtools.md) | General `GenXdev.PWA` reference: toolchain bootstrap, build pipeline, configuration, and plugin index. |
| [docs/buildtools-plugins-custompowershell.md](docs/buildtools-plugins-custompowershell.md) | CustomPowerShellPlugin. |
| [docs/buildtools-plugins-typescriptcompile.md](docs/buildtools-plugins-typescriptcompile.md) | TypescriptCompile. |
| [docs/buildtools-plugins-pwa-stylebundler.md](docs/buildtools-plugins-pwa-stylebundler.md) | PWAStyleBundlerPlugin. |
| [docs/buildtools-plugins-pwa-meta.md](docs/buildtools-plugins-pwa-meta.md) | PWAMetaPlugin. |
| [docs/buildtools-plugins-pwa-assetsdeployment.md](docs/buildtools-plugins-pwa-assetsdeployment.md) | PWAAssetsDeployment. |
| [docs/buildtools-plugins-deployment.md](docs/buildtools-plugins-deployment.md) | DeploymentPlugin profiles, secrets, transports, and repeater API topology. |
| [docs/vscode.md](docs/vscode.md) | Visual Studio Code launcher, workspace tasks, and terminal bootstrap. |
| [docs/git-reference-contributers-first-time.md](docs/git-reference-contributers-first-time.md) | First-time Git setup and first pull request for collaborators with write access. |
| [docs/git-reference-contributers-workflow.md](docs/git-reference-contributers-workflow.md) | Recurring branch, pull request, conflict, and recovery workflow for collaborators with write access. |
| [docs/git-reference-no-writeaccess-users-first-time.md](docs/git-reference-no-writeaccess-users-first-time.md) | First-time fork setup and first pull request for contributors without write access. |
| [docs/git-reference-no-writeaccess-users-workflow.md](docs/git-reference-no-writeaccess-users-workflow.md) | Recurring fork branch, pull request, conflict, and recovery workflow for contributors without write access. |
