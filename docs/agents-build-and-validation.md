# Agent guide — Build and validation

Read this guide when the task or question touches building, deployment,
toolchain setup, generated files, type checks, validation, or root-cause fixes.

## Contents

- [Build and deployment permissions](#build-and-deployment-permissions)
- [Build commands](#build-commands)
- [Secrets](#secrets)
- [Generated files](#generated-files)
- [Validation and verification](#validation-and-verification)
- [Browser investigation with GenXdev Playwright](#browser-investigation-with-genxdev-playwright)

## Build and deployment permissions

- Do not run build, compile, deploy, installation, or elevation commands unless
  the user explicitly requests them. The user runs builds and deployments.
- Never run those commands after the user says not to, or after they delete
  generated files.
- External-module changes and compilation require explicit per-request
  permission.

## Build commands

- Normal user build commands:
  - `build -Project repeaters` — optimized non-deploy build. Pass `-UnOptimized`
    for an unoptimized build; `-Optimized` and `-UnOptimized` are mutually
    exclusive.
  - `build -Project repeaters -DeployProfile <name> -Deploy` — build mode comes
    from explicit switches, otherwise the profile `Optimized` value or the
    `.PWA-configuration.json` `Optimize` default.
  - `build -Project apiproxyserver -DeployProfile <name> -Deploy` — the API
    proxy server project has its own profiles.
  - `build -Project cloudflareWorker -DeployProfile <name> -Deploy` — the
    Cloudflare Worker project has its own profiles.
- Build output is under `build/projects/repeaters/`.
- Toolchain bootstrap behavior (`make.cmd`, `ensuretoolchain.cmd`,
  `ensuretoolchain.ps1`, and the `GenXdev.PWA` `Ensure*` commands) is
  documented in
  [buildtools.md#toolchain-bootstrap](./buildtools.md#toolchain-bootstrap).
- Quick type checks without building:
  - `tsc --noEmit -p src/typescript/tsconfig.json`
  - `tsc --noEmit -p src/apiworker/tsconfig.json`
- If required toolchain or generated files are missing, ask the user to run the
  initialization step once so they can handle installation or UAC prompts.
- Build, profile, deployment, and APRS behavior are documented in
  [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md),
  [buildtools.md](./buildtools.md), and
  [feature-apiproxyserver.md](./feature-apiproxyserver.md) and
  [feature-cloudflare-worker.md](./feature-cloudflare-worker.md). Check the
  actual configuration and code rather than inferring behavior.

## Secrets

- Never store API keys or other secrets in the repository, logs, tracked
  files, profile files, or environment variables. Never print secret-bearing
  values from `repeaters.json`, stored secrets, or profile settings.
- Passwords and the Google Maps API key live in the project’s ignored
  DPAPI-encrypted secret store. Secret layout, precedence, and deployment
  behavior are documented in
  [buildtools-plugins-deployment.md](./buildtools-plugins-deployment.md).
- Keep project-local private deployment state out of deployable content and
  verify build output excludes excluded private paths.
- Verify stored secrets are actually readable and decryptable, not merely
  present.
- Outbound automated requests must carry an identifiable, non-empty
  User-Agent. Detailed Cloudflare warming behavior is in the deployment guide.

## Generated files

Never hand-edit generated files such as working `.PWA-configuration.json`,
working `repeaters.json`, `.htaccess`, `web.config`, `robots.txt`,
`sitemap.xml`, `pwa.webmanifest`, `oembed/index.json`,
`.well-known/.../index.json`, `ApplicationConfiguration.ts`,
`WorkerLocations.ts`, `image-manifest.json`,
[docs/reference-genXdev.cmdlets.json](./reference-genXdev.cmdlets.json),
generated `.psd1` data files, or build output.

## Validation and verification

- Verify every claim against the actual source, config, or files before relying
  on it: “check the code” means read the code. Do not infer behavior or file
  existence from names, documentation, or memory, and distinguish tracked
  static files from generated outputs.
- Fix the root cause at the correct layer. Do not add config hacks, disable
  checks or progress, or add workarounds to hide a symptom; prove the failing
  mechanism in code first.
- Verify fixes against the actual failing scenario or usable behavior when
  possible; otherwise explicitly say they are unverified.
- After a code or documentation fix, suggest checking the rest of the solution
  for similar problems.

## Browser investigation with GenXdev Playwright

- Use the installed `GenXdev` module’s Playwright support for browser-level
  investigation. Do not install or ensure tools as part of agent work.
- Keep opening, navigating, evaluating, and inspecting in the same PowerShell
  process. If a convenience cmdlet fails in a non-interactive shell, use the
  session’s Playwright `Page` API directly.
- Add instrumentation as an init script before navigation when wrapping
  browser APIs. Remember that `SharedWorker` code has its own JavaScript
  context, so pair browser observation with direct endpoint probes to separate
  client, proxy, and server behavior before changing code.
