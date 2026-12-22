# Repeaters PWA — Agent Guide

## How to use this guide

Before starting any task or answering any question, check which subject guides
in `docs/agents-*.md` apply to the specified task or question and refresh those
guides in your context before continuing. Re-check this routing when the task
changes domain or after context compression.

| Subject guide | Read it when the task or question touches |
|---|---|
| [docs/agents-architecture-mindset.md](docs/agents-architecture-mindset.md) | For every task or question |
| [docs/agents-coding-rules.md](docs/agents-coding-rules.md) | Writing or changing source code, refactoring, naming, and code comments |
| [docs/agents-build-and-validation.md](docs/agents-build-and-validation.md) | Building, deployment, toolchains, generated files, validation, verification, or root-cause fixes |
| [docs/agents-google-maps.md](docs/agents-google-maps.md) | Google Maps, map context, markers, shapes, overlays, and map options |
| [docs/agents-theming.md](docs/agents-theming.md) | Colors, styles, themes, CSS custom properties, and canvas/Google Maps restyling |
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
- Build, compile, deploy, and external-module changes are per-request
  permissions. Never run them after the user says not to, or after they delete
  generated files. Do not compile external GenXdev modules unless asked. Never
  call `EnsureGenXdev` (it installs software/elevates).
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

## Project context

This project is the PI2NOS / PI3UTR repeater status PWA. It is a Web Component
rewrite of the old PC7X AngularJS status map. Visual behavior and UX should
match the old client, except for intentionally removed features: statistics,
fingerprints, accounts/callsign validation, EchoLink OAuth, old repeaters, and
the full EchoLink varified and authenticated client features.

The APRS server lives in `projects/aprsserver`.

Project source paths used in the agent guides are relative to
`projects/repeaters/` unless noted.

## Documentation map

Agent subject guides are listed in the routing table above.

### Feature guides

- [docs/feature-repeater-profile-data.md](docs/feature-repeater-profile-data.md)
  — runtime `repeater-info.json` source, profile resolution, and
  `profileOverrides`.
- [docs/feature-repeater-timeline.md](docs/feature-repeater-timeline.md) —
  history buckets, telemetry reconstruction, timeline state events, timeline
  audio, and parrot mode.
- [docs/feature-site-info-and-audio.md](docs/feature-site-info-and-audio.md) —
  site-info sidebar images, transmitter selection, and audio level meters.
- [docs/feature-signal-presenters.md](docs/feature-signal-presenters.md) —
  signal bars/circles, offsets, duplicate-site handling, and receiver
  interaction events.
- [docs/feature-images-and-assets.md](docs/feature-images-and-assets.md) —
  image resolver, manifest rules, missing coverage images, and SVG-map icons.
- [docs/feature-map-status.md](docs/feature-map-status.md) — map status label,
  service worker update state, and endpoint health tracking.

### Domain and repository guides

- [README.md](README.md) — repository overview, build quickstart, and
  contribution flow.
- [docs/README.md](docs/README.md) — runtime configuration, reverse-proxy rules,
  feature guide index, and deployment/verification checklist.
- [docs/changelog.md](docs/changelog.md) — changelog of the current branch
  changes.
- [docs/feature-aprsserver.md](docs/feature-aprsserver.md) — APRS server.
- [docs/GenXdev.PWA.md](docs/GenXdev.PWA.md) — general `GenXdev.PWA`
  reference: toolchain bootstrap, build pipeline, configuration, and plugin
  index.
- [docs/GenXdev.PWA-custom-powershell-plugin.md](docs/GenXdev.PWA-custom-powershell-plugin.md)
  — CustomPowerShellPlugin.
- [docs/GenXdev.PWA-typescript-compile-plugin.md](docs/GenXdev.PWA-typescript-compile-plugin.md)
  — TypescriptCompile.
- [docs/GenXdev.PWA-pwa-style-bundler-plugin.md](docs/GenXdev.PWA-pwa-style-bundler-plugin.md)
  — PWAStyleBundlerPlugin.
- [docs/GenXdev.PWA-pwa-meta-plugin.md](docs/GenXdev.PWA-pwa-meta-plugin.md)
  — PWAMetaPlugin.
- [docs/GenXdev.PWA-pwa-assets-deployment-plugin.md](docs/GenXdev.PWA-pwa-assets-deployment-plugin.md)
  — PWAAssetsDeployment.
- [docs/GenXdev.PWA-deployment-plugin.md](docs/GenXdev.PWA-deployment-plugin.md)
  — DeploymentPlugin profiles, secrets, transports, and repeater API
  topology.
- [docs/git-reference-contributers-first-time.md](docs/git-reference-contributers-first-time.md)
  — first-time Git setup and first pull request for collaborators with write
  access.
- [docs/git-reference-contributers-workflow.md](docs/git-reference-contributers-workflow.md)
  — recurring branch, pull request, conflict, and recovery workflow for
  collaborators with write access.
- [docs/git-reference-no-writeaccess-users-first-time.md](docs/git-reference-no-writeaccess-users-first-time.md)
  — first-time fork setup and first pull request for contributors without write
  access.
- [docs/git-reference-no-writeaccess-users-workflow.md](docs/git-reference-no-writeaccess-users-workflow.md)
  — recurring fork branch, pull request, conflict, and recovery workflow for
  contributors without write access.
