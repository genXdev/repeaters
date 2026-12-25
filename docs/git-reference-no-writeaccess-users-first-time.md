# Git workflow — First time (no-writeaccess-users)

First-time setup for contributors without write access to `genXdev/repeaters`.
Work on a fork and open pull requests from the fork to `main`. For every later
change, use
[git-reference-no-writeaccess-users-workflow.md](./git-reference-no-writeaccess-users-workflow.md).

`main` is protected: direct pushes, force pushes, and branch deletion are
blocked. All changes enter `main` through a pull request that must pass the
**Build** workflow (`make.cmd` on `windows-2025`). Fork pull requests require
maintainer approval; a maintainer merges with **Squash and merge** once the
check passes, or enables auto-merge before it finishes.

Replace `YOUR-USERNAME` with your GitHub username. If a command fails, see
[If something goes wrong](./git-reference-no-writeaccess-users-workflow.md#if-something-goes-wrong)
before retrying.

## Contents

- [First-time setup](#first-time-setup)
- [Recommended method: branch helpers](#recommended-method-branch-helpers)
- [Manual Git workflow (experienced users)](#manual-git-workflow-experienced-users)
- [Next steps](#next-steps)

## First-time setup

1. **Fork, clone, and open the folder.** Click **Fork** on
   <https://github.com/genXdev/repeaters> first, then clone your fork and add
   the main repository as `upstream`:
    ```powershell
    git clone https://github.com/YOUR-USERNAME/repeaters.git
    cd repeaters
    git remote add upstream https://github.com/genXdev/repeaters.git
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

## Recommended method: branch helpers

The branch helpers are loaded only in an interactive PowerShell session started
with [`.\opencli.cmd`](../opencli.cmd), or in the VS Code integrated terminal
after opening the workspace with [`.\openide.cmd`](../openide.cmd). Running
`.\make.cmd` in an ordinary PowerShell window initializes the toolchain but
does not load the helpers into that terminal. Start `opencli.cmd` or
`openide.cmd` from the repository root before running the commands below.

After the first-time setup, use the guided branch helpers for your change.
Your fork is `origin`; the main repository is `upstream`. Pass
`-Remote upstream` when updating from the main repository and
`-Remote origin` when pushing or deleting your fork branch.

1. **Create a branch from updated `upstream/main`.** Replace `map-overlay` with
   a short topic; the branch becomes `<owner>/map-overlay`.
    ```powershell
    New-Branch map-overlay -Remote upstream
    ```
    With no topic, the helper prompts for one. It checks for uncommitted work,
    branch collisions, and the current branch before changing anything, and
    offers abort choices.

2. **Make your changes.**

3. **Build, review, commit, and push the branch to your fork.**
    ```powershell
    Publish-Branch -Remote origin
    ```
    The helper runs `make.cmd`, shows changed, new, staged, and deleted files,
    and lets you commit all changes, commit only already staged changes, push
    existing commits only, or abort. It backs up the Git index if committing
    fails and offers the pull request/compare page.

4. **Create the pull request.** On GitHub, open a pull request from your fork's
   branch to `genXdev/repeaters` branch `main`. If the page targets your fork,
   use **compare across forks** and select your fork and branch as the head.

5. **Wait for the Build check and maintainer approval.** Fix any Build error,
   run `.\make.cmd`, and run `Publish-Branch -Remote origin` again. A
   maintainer approves the pull request and merges it with **Squash and
   merge**, or enables auto-merge while the check is running.

6. **Sync `main` and clean up after the merge.**
    ```powershell
    git fetch upstream
    git switch main
    git merge --ff-only upstream/main
    git push origin main
    Cleanup-Branch map-overlay -Remote origin
    ```
    `Cleanup-Branch` deletes the branch from your fork (`origin`) and locally.
    Update and push your fork's `main` first so local `main`, `origin/main`,
    and `upstream/main` agree.

Set the branch owner once if your Git display name is not branch-safe:

```powershell
git config --global github.user <your-github-username>
```

See
[Recommended method: branch helpers](./git-reference-no-writeaccess-users-workflow.md#recommended-method-branch-helpers)
for helper parameters. If your pull request has conflicts or is out of date
with `main`, follow
[Resolve PR conflicts](./git-reference-no-writeaccess-users-workflow.md#resolve-pr-conflicts)
and update your fork branch with
`Publish-Branch -ForceWithLease -Remote origin` or the manual push.

## Manual Git workflow (experienced users)

The steps below perform the same workflow with plain Git commands.

1. **Update `main` from the main repository.**
    ```powershell
    git fetch upstream
    git switch main
    git merge --ff-only upstream/main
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

5. **Publish the branch to your fork.**
    ```powershell
    git push -u origin yourname/feature
    ```
    The push output prints a GitHub URL; in PowerShell, Ctrl+click it (or copy
    it into your browser). The first push may open a browser sign-in; sign in
    with the account that owns the fork.

6. **Create the pull request.** On GitHub, click **Create pull request**.
   Check that the base repository is `genXdev/repeaters` and the base branch is
   `main`; if the page targets your fork instead, click **compare across
   forks**, select your fork and branch as the head, then click **Create pull
   request**.

7. **Wait for the Build check.** On the pull request page, the **Build** check
   runs `make.cmd` on `windows-2025`. If it fails, open the failed check and
   its **Summary** or **build-log** artifact, fix the error on the same
   branch, run `.\make.cmd`, commit, and push again. The pull request updates
   and the check reruns automatically. If the check is waiting for approval
   (common for a first pull request from a fork), ask a maintainer to approve
   the workflow run.

8. **Wait for approval and merge.** Once **Build** passes, a maintainer
   approves the pull request and merges it with **Squash and merge**, or
   enables auto-merge while the check is still running. If the pull request
   has conflicts or says it is out of date with `main`, follow
   [Resolve PR conflicts](./git-reference-no-writeaccess-users-workflow.md#resolve-pr-conflicts).

9. **Clean up after the merge.**
    ```powershell
    git fetch upstream
    git switch main
    git merge --ff-only upstream/main
    git branch -D yourname/feature
    git fetch --prune
    ```
    `-D` is required because **Squash and merge** creates a new commit on
    `main`, so Git does not consider the branch merged. Only delete the branch
    after the pull request is merged.

## Next steps

For every later change, follow
[Recommended method: branch helpers](./git-reference-no-writeaccess-users-workflow.md#recommended-method-branch-helpers)
in
[git-reference-no-writeaccess-users-workflow.md](./git-reference-no-writeaccess-users-workflow.md).
Keep the
[rules and local files](./git-reference-no-writeaccess-users-workflow.md#rules-and-local-files)
in mind.
