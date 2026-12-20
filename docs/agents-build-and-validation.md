# Agent guide — Build and validation

Read this guide when the task or question touches building, deployment,
toolchain setup, generated files, type checks, validation, or root-cause fixes.

## Build and deployment permissions

- Do **not** run `Build-PWAProject`, `Build-PWAProjects`, or `dotnet build`.
  The user runs builds and deployments.
- Build, compile, deploy, and external-module changes are per-request
  permissions. Never run them after the user says not to, or after they delete
  generated files. Do not compile external GenXdev modules unless asked.
- Never call `EnsureGenXdev` (it installs software/elevates).

## Build commands

- Normal build command used by the user:
  `build -Project repeaters` (optimized non-deploy build) or
  `build -Project repeaters -DeployProfile <name> -Deploy` (build mode comes
  from the profile's `Optimized` boolean).
- Build output is under `build/projects/repeaters/`.
- For a quick type check without building:
  - `tsc --noEmit -p src/typescript/tsconfig.json`
  - `tsc --noEmit -p src/apiworker/tsconfig.json`
- On a fresh checkout, if there is no `build/` folder in the repository root
  yet, ask the user to run `make.cmd` once manually first so they can handle any
  UAC prompt. This creates the required generated files; continue with
  type-checking afterward.
- Deployment settings live in deployment profiles
  (`buildscripts/deployment.psm1`, stored as ignored
  `.private/deployment/profiles/<name>.psd1` files with the default profile name
  in `.private/deployment/deploy.settings.psd1`). Use `-DeployProfile <name>`;
  `-Deploy` without a name opens the profile menu; `-ChangeDeployProfile` opens
  the profile editor. Non-deploy builds are always optimized, and `-Deploy` uses
  the profile's `Optimized` boolean.
- Before compilation, the build wrapper generates the working
  `projects/repeaters/.PWA-configuration.json` and
  `projects/repeaters/repeaters.json` from tracked defaults in
  `projects/repeaters/.defaults-config/`, merging the active profile. Both
  working files are generated and not tracked. See
  [feature-deployment-system.md](./feature-deployment-system.md) for profile details.
- APRS server deployment uses the profile `AprsServer.Deploy` section
  (`None`, `OpenSsh`, or `Custom`) and
  [`projects/aprsserver/.powershell/8_Deployment.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/.powershell/8_Deployment.ps1).
  OpenSsh uses the shared OpenSSH upload engine, with an optional
  `PasswordSecret` supplied through the OpenSSH askpass helper
  (`buildscripts/ssh-askpass.cmd`/`ssh-askpass.ps1`). Without
  `PasswordSecret`, OpenSsh requires working non-interactive SSH config,
  ssh-agent, key, or certificate authentication. OpenSsh deployments always
  attempt to restart `genxdev-aprs-ingest` after upload.
  See [feature-aprsserver.md](./feature-aprsserver.md).
- `AGENTS.md` and `.defaults-config` are excluded from deployment.

## Secrets

- Passwords and the Google Maps API key are stored as DPAPI-encrypted files in
  ignored `.private/deployment/secrets/`, never in tracked files, profile files,
  environment variables, or logs.
- Never store API keys or other secrets in the repository or in logs. Do not
  print values from `repeaters.json`, stored secrets, or profile settings that
  contain API keys.
- For OpenSsh deployments with `PasswordSecret`, test
  readability/decryptability of the stored secret, not just file existence.

## Generated files

Never hand-edit generated files such as working `.PWA-configuration.json`,
working `repeaters.json`, `.htaccess`, `web.config`, `pwa.webmanifest`,
`oembed/index.json`, `.well-known/.../index.json`,
`ApplicationConfiguration.ts`, `WorkerLocations.ts`, `image-manifest.json`,
generated `.psd1` data files, or build output.

## Validation and verification

- Verify every claim against the actual source, config, or files before relying
  on it: "check the code" means read the code. Do not infer behavior or file
  existence from names, documentation, or memory, and distinguish tracked static
  files from generated outputs.
- Fix the root cause at the correct layer. Do not add config hacks, disable
  checks or progress, or add workarounds to hide a symptom; prove the failing
  mechanism in code first.
- Verify fixes against the actual failing scenario when possible; otherwise
  explicitly say they are unverified.
- PowerShell: test readability/decryptability, not just existence.
- Hard rule: after a code or documentation fix is implemented, suggest checking
  the rest of the solution for similar problems.
