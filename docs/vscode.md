# Visual Studio Code workspace

Open the repository in Visual Studio Code with:

```bat
.\openide.cmd
```

[openide.cmd](../openide.cmd) runs
[buildscripts/ensureVsCode.ps1](../buildscripts/ensureVsCode.ps1) through
[buildscripts/ensuretoolchain.cmd](../buildscripts/ensuretoolchain.cmd). The
script:

- Runs the toolchain bootstrap.
- Ensures Visual Studio Code with
  `GenXdev\EnsureVSCode -AutoConsent -AutoConsentAllPackages`.
- Opens the solution root with
  `GenXdev\VSCode . -AutoConsent -AutoConsentAllPackages`.

When VS Code was not installed before the call, the script installs the
extensions recommended in
[.vscode/extensions.json](../.vscode/extensions.json) using the matching CLI.
Later runs skip extension setup.

## Contents

- [Workspace tasks](#workspace-tasks)
- [Terminal bootstrap and settings](#terminal-bootstrap-and-settings)

## Workspace tasks

[.vscode/tasks.json](../.vscode/tasks.json) provides these tasks. Run a task
from **Terminal → Run Task**:

| Task | Action |
| --- | --- |
| `Run Typescript Compiler Watchmode` | Runs [.configs/watchmode.ps1](../.configs/watchmode.ps1), watching the repeaters, service worker, and API worker TypeScript projects with `tsc --noEmit --pretty false -w`. |
| `Build Projects` | Runs [make.cmd](../make.cmd) for an optimized non-deploy build. |
| `Deploy Repeaters` | Runs `build repeaters -Deploy`; the profile is chosen in the terminal. |
| `Deploy APIProxyServer` | Runs `build apiproxyserver -Deploy`; the profile is chosen in the terminal. |
| `Deploy Cloudflare Worker` | Runs `build cloudflareWorker -Deploy`; the profile is chosen in the terminal. |
| `Edit Staging Deployment Profiles` | Runs `build -UnOptimized -ChangeDeployProfile`. |
| `Edit Production Deployment Profiles` | Runs `build -Optimized -ChangeDeployProfile`. |
| `New Branch` | Runs the `New-Branch` wizard to create `<owner>/<topic>` from updated `main`. |
| `Publish Branch` | Runs the `Publish-Branch` wizard to check conflicts with the latest default branch, build, commit, push the current branch, and open the pull request page. |
| `Cleanup Branch` | Runs the `Cleanup-Branch` wizard for the current branch. |

The compile and deploy tasks attach the PowerShell and TypeScript problem
matchers. Profile editors and branch wizards set `"problemMatcher": []` so
VS Code does not prompt to scan their output for problems. The watch task uses
background patterns so each recompilation refreshes the Problems view.

The branch tasks share one integrated terminal panel that is reused by `New
Branch`, `Publish Branch`, and `Cleanup Branch` instead of opening a new panel
for each task. It uses a profile-free PowerShell shell so the wizards can
prompt for input without the terminal profile bootstrap. They start
[buildscripts/branch.ps1](../buildscripts/branch.ps1),
which bootstraps the toolchain, imports
[buildscripts/build.psm1](../buildscripts/build.psm1), and invokes the
`New-Branch`, `Publish-Branch`, or `Cleanup-Branch` helper. See the
[collaborator workflow](./git-reference-contributers-workflow.md#powershell-cmdlets)
or the
[fork workflow](./git-reference-no-writeaccess-users-workflow.md#powershell-cmdlets)
for the helper workflow.

## Terminal bootstrap and settings

- PowerShell 7 is installed under `%ProgramFiles%\PowerShell\7`, the location
  VS Code detects for its built-in PowerShell profile. Existing PowerShell
  installations in other locations are left untouched but are no longer
  selected by `ensuretoolchain.cmd`; the Program Files directory is placed first
  in the user `PATH`. If a running PowerShell process is using the Program Files
  installation while an upgrade is needed, the launcher leaves that directory
  untouched and uses a temporary per-user copy under
  `%LOCALAPPDATA%\Programs\PowerShell\repeaters-<version>` for that run.
  Installed VS Code `bin` directories are also added to `PATH` when missing.
- [.vscode/settings.json](../.vscode/settings.json) selects the workspace
  PowerShell terminal profile and sets `terminal.integrated.cwd` to the
  repository root.
- On the first local (non-CI) run,
  [buildscripts/ensuretoolchain.ps1](../buildscripts/ensuretoolchain.ps1)
  maintains a marked `# >>> Repeaters toolchain bootstrap >>>` block at the
  beginning of the current user's PowerShell profile, preserving existing
  content and repositioning an older block.
- In VS Code terminals started inside a Repeaters checkout (detected by
  [buildscripts/ensuretoolchain.ps1](../buildscripts/ensuretoolchain.ps1) and
  [docs/reference-genXdev.cmdlets.json](./reference-genXdev.cmdlets.json)), the
  block runs the toolchain
  bootstrap, imports
  [buildscripts/build.psm1](../buildscripts/build.psm1), clears the screen,
  shows `build -?`, and returns before the rest of the profile can change the
  directory or session, matching the environment provided by
  [opencli.cmd](../opencli.cmd).
