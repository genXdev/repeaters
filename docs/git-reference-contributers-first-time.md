# Git workflow — First time (contributers)

First-time setup for collaborators with write access to `genXdev/repeaters`.
For every later change, use
[git-reference-contributers-workflow.md](./git-reference-contributers-workflow.md).

`main` is protected: direct pushes, force pushes, and branch deletion are
blocked. All changes enter `main` through a pull request that must pass the
**Build** workflow (`make.cmd` on `windows-2025`). No reviewer approval is
required; merge with **Squash and merge** once the check passes, or enable
auto-merge before it finishes.

Collaborators with write access push branches directly to this repository. If a
command fails, see
[If something goes wrong](./git-reference-contributers-workflow.md#if-something-goes-wrong)
before retrying.

## Contents

- [First-time setup](#first-time-setup)
- [VS Code tasks](#vs-code-tasks)
- [PowerShell cmdlets](#powershell-cmdlets)
- [Manual Git commands](#manual-git-commands)
- [Next steps](#next-steps)

<hr/>

# First-time setup

1. **Clone the repository and open the folder.**
    ```powershell
    git clone https://github.com/genXdev/repeaters.git
    cd repeaters
    ```

2. **Set your Git identity** to a name and a verified GitHub email so commits
   are attributed to your account. Replace `Your Name` and `you@example.com`
   with your values.
    ```powershell
    git config user.name "Your Name"
    git config user.email "you@example.com"
    ```
    Check the stored values with `git config user.name` and
    `git config user.email`.

3. **Initialize the build toolchain once.**
    ```bat
    .\make.cmd
    ```
    This creates the generated build files and can show UAC prompts. It only
    needs to run once before you start; you run it again after your changes in
    the build step. See
    [buildtools.md#toolchain-bootstrap](./buildtools.md#toolchain-bootstrap) for
    details.

<hr/>

# VS Code tasks

Open the repository in Visual Studio Code with
[`.\openide.cmd`](../openide.cmd) and see
[docs/vscode.md](./vscode.md#workspace-tasks) for all workspace tasks. Run a
branch task from **Terminal → Run Task**:

| Task | Action |
| --- | --- |
| `New Branch` | Runs the `New-Branch` wizard to create `<owner>/<topic>` from updated `main`. |
| `Publish Branch` | Runs the `Publish-Branch` wizard to check conflicts with the latest default branch, build, commit, push the current branch, and open the pull request page. |
| `Cleanup Branch` | Runs the `Cleanup-Branch` wizard for the current branch. |

1. **Create a branch from updated `main`.** Run the **New Branch** task from
   **Terminal → Run Task** and enter a short topic when prompted, for example
   `map-overlay`. The branch becomes `<owner>/map-overlay`. The helper checks
   for uncommitted work, branch collisions, and the current branch before
   changing anything, and offers abort choices.
2. **Make your changes.**
3. **Build, review, commit, and push.** Run the **Publish Branch** task from
   **Terminal → Run Task**. It checks the latest `origin/main` for commits
   already merged there and lists files that would conflict. When conflicts are
   found, accept the local merge offer, resolve the files in VS Code, commit
   the merge, and run the **Publish Branch** task again. Otherwise it runs
   `make.cmd`, shows the changed files, and lets you commit all changes, commit
   only already staged changes, push existing commits only, or abort. It backs
   up the Git index if committing fails and offers the pull request page.
4. **Wait for the Build check.** On the pull request page, fix any error, run
   `.\make.cmd`, and run the **Publish Branch** task again from
   **Terminal → Run Task**. The pull request updates and the Build check reruns
   automatically.
5. **Merge the pull request.** Once **Build** passes, click **Squash and merge**
   and confirm, or enable auto-merge before the check finishes.
6. **Clean up after the merge.** Run the **Cleanup Branch** task from
   **Terminal → Run Task**. It compares the branch with the latest `origin/main`,
   shows when the branch changes are already there (including after **Squash
   and merge**), switches to updated `main`, and deletes the local and remote
   branch.

If your pull request has conflicts or is out of date with `main`, follow
[Resolve PR conflicts](./git-reference-contributers-workflow.md#resolve-pr-conflicts).
The helpers take the branch owner from your Git settings; set `github.user` as
shown in [PowerShell cmdlets](#powershell-cmdlets) if your display name
is not branch-safe.

<hr/>

# PowerShell cmdlets

The branch helpers are loaded only in an interactive PowerShell session started
with [`.\opencli.cmd`](../opencli.cmd), or in the VS Code integrated terminal
after opening the workspace with [`.\openide.cmd`](../openide.cmd). Running
`.\make.cmd` in an ordinary PowerShell window initializes the toolchain but
does not load the helpers into that terminal. Start `opencli.cmd` or
`openide.cmd` from the repository root before running the commands below.

After the first-time setup, use the guided branch helpers for your change:

1. **Create a branch from updated `main`.** Replace `map-overlay` with a short
   topic; the branch becomes `<owner>/map-overlay`.
    ```powershell
    New-Branch -Topic map-overlay
    ```
    Without `-Topic`, the helper prompts for one. It checks for uncommitted work,
    branch collisions, and the current branch before changing anything, and
    offers abort choices.

2. **Make your changes.**

3. **Build, review, commit, and push.**
    ```powershell
    Publish-Branch
    ```
    Before building, the helper checks the latest remote default branch for
    commits already merged into it, warns when the branch carries them, and
    lists files that would conflict. When conflicts are found, it offers to merge
    the default branch into the branch locally so you can resolve them in VS
    Code. It then runs `make.cmd`, shows the changed files, and lets you commit
    all changes, commit only already staged changes, push existing commits only,
    or abort. It backs up the Git index if committing fails and offers the pull
    request page.

4. **Wait for the Build check.** On the pull request page, fix any error, run
   `.\make.cmd`, and run `Publish-Branch` again. The pull request updates and
   the Build check reruns automatically.

5. **Merge the pull request.** Once **Build** passes, click **Squash and merge**
   and confirm, or enable auto-merge before the check finishes.

6. **Clean up after the merge.**
    ```powershell
    Cleanup-Branch -Topic map-overlay
    ```
    The helper compares the branch with the latest remote default branch,
    detects squash-merged branches whose changes are already there, switches to
    updated `main`, and deletes the local and remote branch. Pass `-Force` to
    skip the confirmation.

Set the branch owner once if your Git display name is not branch-safe:

```powershell
git config --global github.user <your-github-username>
```

See
[PowerShell cmdlets](./git-reference-contributers-workflow.md#powershell-cmdlets)
for helper parameters. If your pull request has conflicts or is out of date
with `main`, follow
[Resolve PR conflicts](./git-reference-contributers-workflow.md#resolve-pr-conflicts).

<hr/>

# Manual Git commands

The steps below perform the same workflow with plain Git commands.

1. **Update `main`.**
    ```powershell
    git switch main
    git pull --ff-only
    ```

2. **Create a branch** named `yourname/feature`. Replace `yourname` with your
   GitHub username or name and `feature` with a short topic (for example
   `yourname/map-overlay`).
    ```powershell
    git switch -c yourname/feature
    ```
    Use `yourname/feature` consistently in the later steps, replacing `yourname`
    and `feature` with your values. If Git says the branch already exists,
    choose a new name (for example `yourname/feature-2`); do not reuse a branch
    whose pull request was already merged.

3. **Make your changes.**

4. **Build and commit.**
    ```bat
    .\make.cmd
    git add -A
    git status
    git commit -m "Describe the change"
    ```
    Fix any build error and rerun `.\make.cmd` before committing. `git status`
    shows what will be committed; `git add -A` skips ignored files. Do not use
    `git add -f`.

5. **Publish the branch.**
    ```powershell
    git push -u origin yourname/feature
    ```
    The push output prints a GitHub URL; in PowerShell, Ctrl+click it (or copy
    it into your browser). The first push may open a browser sign-in; sign in
    with the account that has write access to `genXdev/repeaters`.

6. **Create the pull request.** On GitHub, click **Create pull request**.

7. **Wait for the Build check.** On the pull request page, the **Build** check
   runs `make.cmd` on `windows-2025`. If it fails, open the failed check and
   its **Summary** or **build-log** artifact, fix the error on the same
   branch, run `.\make.cmd`, commit, and push again. The pull request updates
   and the check reruns automatically.

8. **Merge the pull request.** Once **Build** passes, click **Squash and
   merge** and confirm. You can also click **Enable auto-merge** (choose
   **Squash and merge** if asked), then **Confirm auto-merge** while the check
   is still running; GitHub merges automatically when **Build** passes. If
   the pull request has conflicts or says it is out of date with `main`,
   follow
   [Resolve PR conflicts](./git-reference-contributers-workflow.md#resolve-pr-conflicts).

9. **Clean up after the merge.**
    ```powershell
    git switch main
    git pull --ff-only
    git branch -D yourname/feature
    git fetch --prune
    ```
    `-D` is required because **Squash and merge** creates a new commit on
    `main`, so Git does not consider the branch merged. Only delete the branch
    after the pull request is merged.

<hr/>

# Next steps

For every later change, follow
[VS Code tasks](./git-reference-contributers-workflow.md#vs-code-tasks) or
[PowerShell cmdlets](./git-reference-contributers-workflow.md#powershell-cmdlets)
in [git-reference-contributers-workflow.md](./git-reference-contributers-workflow.md).
Keep the
[rules and local files](./git-reference-contributers-workflow.md#rules-and-local-files)
in mind.
