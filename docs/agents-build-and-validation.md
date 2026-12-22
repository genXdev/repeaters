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
  `build -Project repeaters` (optimized non-deploy build),
  `build -Project repeaters -DeployProfile <name> -Deploy` (build mode comes
  from `-Optimized`/`-Unoptimized` or the `.PWA-configuration.json` `Optimize`
  default; an existing profile `Optimized` value is applied when present), or
  `build -Project aprsserver -DeployProfile <name> -Deploy` (APRS project has
  its own profiles).
- Build output is under `build/projects/repeaters/`.
- Toolchain bootstrap behavior (`make.cmd`, `ensuretoolchain.cmd`,
  `ensuretoolchain.ps1`, and the `GenXdev.PWA` `Ensure*` commands) is
  documented in
  [GenXdev.PWA.md#toolchain-bootstrap](./GenXdev.PWA.md#toolchain-bootstrap).
- For a quick type check without building:
  - `tsc --noEmit -p src/typescript/tsconfig.json`
  - `tsc --noEmit -p src/apiworker/tsconfig.json`
- On a fresh checkout, if there is no `build/` folder in the repository root
  yet, ask the user to run `make.cmd` once manually first so they can handle any
  UAC prompt. This creates the required generated files; continue with
  type-checking afterward.
- Deployment settings live in project-local profiles managed by the
  `GenXdev.PWA` `DeploymentPlugin`: ignored
  `projects/<project>/.private/deployment/profiles/<name>.psd1` files with the
  default profile name in the project's
  `.private/deployment/deploy.settings.psd1`. Legacy solution-root
  `.private/deployment` state is migrated into both project stores by the first
  `ensuretoolchain.ps1` run. Use
  `build -Project <project> -DeployProfile <name> -Deploy`;
  `-Deploy` without a name opens the profile menu (existing profiles plus
  `+ New profile`, which prompts for a new name and runs the wizard);
  `-ChangeDeployProfile` manages profiles per selected project and first offers
  `All settings` (seeded guided wizard) or `Select a setting` (ordered manual
  menu).
  Non-deploy builds are always optimized; the deploy wizard does not ask
  `Optimized` (it appears in `-ChangeDeployProfile`). No custom
  `REPEATERS_DEPLOY_*` environment variables are used.
- Before compilation, the build wrapper copies the tracked
  `projects/repeaters/.defaults-config/.PWA-configuration.json` and
  `repeaters.json` templates to the working project files. For `-Deploy`,
  `DeploymentPlugin` asks standard `Transport` and `Cloudflare` questions
  before project questions, applies a profile `Optimized` value when present
  before the repeaters `.powershell/0.5_Process_DeploymentSettings.ps1` hook
  applies the remaining profile settings to the live plugins/state and writes
  the effective `repeaters.json`; the transport and standard Cloudflare
  handling run through `DeploymentPlugin`. Both working files are generated and
  not tracked. See
  [GenXdev.PWA-deployment-plugin.md](./GenXdev.PWA-deployment-plugin.md) for profile details.
- APRS server deployment uses its own profiles and the standard
  `DeploymentPlugin` questions (plus declarative `Transports.PostDeploy`
  OpenSSH commands) in
  [`projects/aprsserver/.PWA-configuration.json`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/.PWA-configuration.json).
  OpenSsh uses the shared plugin transport and an optional
  `Password` secret supplied through its ephemeral askpass helper. Without a
  stored `Password`, OpenSsh requires working non-interactive SSH config,
  ssh-agent, key, or certificate authentication and is not prompted for one
  during deployment. OpenSsh deployments always attempt to
  restart `genxdev-aprs-ingest` after upload.
  See [feature-aprsserver.md](./feature-aprsserver.md).
- `AGENTS.md` and `.defaults-config` are excluded from deployment.

## Secrets

- Passwords and the Google Maps API key are stored as DPAPI-encrypted files in
  ignored project-local `projects/<project>/.private/deployment/secrets/`,
  never in tracked files, profile files, environment variables, or logs.
  Secret files are named `<profile>-<key>.dpapi` (for example
  `<profile>-mapsapikey.dpapi`, `<profile>-password.dpapi`,
  `<profile>-apitoken.dpapi`, or `<profile>-useragent.dpapi`; lower-case
  characters outside `a-z0-9._-` are percent-encoded) and are compatible with
  `ConvertFrom-SecureString`/`ConvertTo-SecureString`.
- Never store API keys or other secrets in the repository or in logs. Do not
  print values from `repeaters.json`, stored secrets, or profile settings that
  contain API keys.
- Project-local `projects/*/.private/` is deployment state, not deployable
  content. `GenXdev.PWA` hardcodes `.private\*` / `*\.private\*` exclusions;
  keep those wildcards in build configurations and verify build output does not
  contain `.private` before deploying or warming URLs.
- For OpenSsh deployments with a `Password` secret, test
  readability/decryptability of the stored secret, not just file existence.
  Optional secrets with no file are skipped; stored undecryptable optional
  secrets prompt once and leaving the prompt empty deletes the unusable file.
- Standard Cloudflare URL warming uses secret `ApiToken` and optional secret
  `UserAgent` (`<profile>-useragent.dpapi`). Always send an identifiable
  non-empty User-Agent so parallel warm-up traffic is not mistaken for a DDoS
  source; blank generates a random `GenXDevWarmBot<10 uppercase letters>/1.0`
  value.

## Generated files

Never hand-edit generated files such as working `.PWA-configuration.json`,
working `repeaters.json`, `.htaccess`, `web.config`, `robots.txt`,
`sitemap.xml`, `pwa.webmanifest`, `oembed/index.json`,
`.well-known/.../index.json`, `ApplicationConfiguration.ts`,
`WorkerLocations.ts`, `image-manifest.json`,
`docs/reference-genXdev.cmdlets.json` (generated by `ensuretoolchain.ps1` from
the installed GenXdev module), generated `.psd1` data files, or build output.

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

## Browser investigation with GenXdev Playwright

- Use the installed `GenXdev` module's Playwright support for browser-level
  investigation (DOM state, EventSource/fetch behavior, SharedWorker traffic).
  Do not call `EnsureGenXdev` or `EnsurePlaywright` from agent work.
- Launch the bundled headless browser with:
  `Open-PlayWrightBrowser -BrowserType ChromiumPlaywright -Headless -Width 1280 -Height 900`.
  `Get-PlaywrightSessionReference -Chromium` returns the session hashtable with
  the Playwright `Page`, `BrowserContext`, and `Browser`.
- The GenXdev Playwright session lives in the current PowerShell process. Open,
  navigate, evaluate, and inspect in the same PowerShell invocation; a separate
  `pwsh` invocation does not see the previous session.
- In a real console the cmdlets `Set-WebbrowserTabLocation` and
  `Invoke-WebbrowserEvaluation` work. In non-interactive agent shells
  `Invoke-WebbrowserEvaluation` can fail on `[Console]::KeyAvailable`; use the
  session's Playwright .NET `Page` directly instead:
  - `$page = (Get-PlaywrightSessionReference -Chromium).Page`
  - `$page.GotoAsync($url).GetAwaiter().GetResult()`
  - `$page.AddInitScriptAsync($script, $null).GetAwaiter().GetResult()`
  - `$page.EvaluateAsync($expression, $null).GetAwaiter().GetResult().ToString()`
  Pass `$null` as the second `EvaluateAsync` argument to select the
  non-generic overload; call `ToString()` on the returned `JsonElement`.
- Add an init script before `GotoAsync` when instrumentation must wrap
  `EventSource`, `fetch`, or other browser APIs before application code runs.
  Remember that `SharedWorker` code has its own JavaScript context, so page
  instrumentation does not capture its network objects; probe the endpoint
  directly with `curl -N`/timed requests as well.
- Pair browser observation with direct endpoint probes (headers, TTFB, chunk
  timing, and streaming body) to separate client, proxy, and server behavior
  before changing code.
