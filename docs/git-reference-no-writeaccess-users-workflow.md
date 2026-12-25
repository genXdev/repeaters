# Git workflow (no-writeaccess-users)

Recurring fork workflow for contributors without write access to
`genXdev/repeaters`, after the
[first-time setup](./git-reference-no-writeaccess-users-first-time.md) is
complete.

`main` is protected: direct pushes, force pushes, and branch deletion are
blocked. All changes enter `main` through a pull request that must pass the
**Build** workflow (`make.cmd` on `windows-2025`). Fork pull requests require
maintainer approval; a maintainer merges with **Squash and merge** once the
check passes, or enables auto-merge before it finishes.

Replace `YOUR-USERNAME` with your GitHub username. If a command fails, see
[If something goes wrong](#if-something-goes-wrong) before retrying.

## Contents

- [VS Code tasks](#vs-code-tasks)
- [PowerShell cmdlets](#powershell-cmdlets)
- [Manual Git commands](#manual-git-commands)
- [Resolve PR conflicts](#resolve-pr-conflicts)
- [If something goes wrong](#if-something-goes-wrong)
- [Rules and local files](#rules-and-local-files)

<hr/>

# VS Code tasks

Open your fork in Visual Studio Code with
[`.\openide.cmd`](../openide.cmd) and see
[docs/vscode.md](./vscode.md#workspace-tasks) for all workspace tasks. Run a
branch task from **Terminal → Run Task**:

| Task | Action |
| --- | --- |
| `New Branch` | Runs the `New-Branch` wizard to create `<owner>/<topic>` from updated `main`. |
| `Publish Branch` | Runs the `Publish-Branch` wizard to check conflicts with the latest default branch, build, commit, push the current branch, and open the pull request page. |
| `Cleanup Branch` | Runs the `Cleanup-Branch` wizard for the current branch. |

Your fork is `origin`; the main repository is `upstream`. The tasks use
`origin` by default. The **New Branch** task therefore creates the branch from
your fork's `main`; to base it on the latest `upstream/main`, run
`New-Branch -Topic <topic> -Remote upstream` from
[PowerShell cmdlets](#powershell-cmdlets) instead.

1. **Create a branch from updated `main`.** Run the **New Branch** task from
   **Terminal → Run Task** and enter a short topic when prompted, for example
   `map-overlay`. The branch becomes `<owner>/map-overlay`.
2. **Make your changes.**
3. **Build, review, commit, and push the branch to your fork.** Run the
   **Publish Branch** task from **Terminal → Run Task**. It checks the latest
   `origin/main` for commits already merged there and lists files that would
   conflict. When conflicts are found, accept the local merge offer, resolve
   the files in VS Code, commit the merge, and run the **Publish Branch** task
   again. Otherwise it runs `make.cmd`, shows changed, new, staged, and deleted
   files, and lets you commit all changes, commit only already staged changes,
   push existing commits only, or abort. It backs up and restores the Git index
   if committing fails and offers the pull request/compare page.
4. **Create the pull request** on GitHub. Check that the base repository is
   `genXdev/repeaters` and the base branch is `main`; use **compare across
   forks** if needed. A maintainer approves and merges the pull request with
   **Squash and merge** or enables auto-merge once **Build** passes.
5. **Sync `main` and clean up after the merge.** Sync your fork's `main` from
   the main repository:
    ```powershell
    git fetch upstream
    git switch main
    git merge --ff-only upstream/main
    git push origin main
    ```
    Then run the **Cleanup Branch** task from **Terminal → Run Task**. It
    deletes the branch from your fork (`origin`) and locally. Updating and
    pushing your fork's `main` first keeps local `main`, `origin/main`, and
    `upstream/main` in sync so the **Cleanup Branch** task can switch to and
    update `main` before deleting the local and fork branch.

If your pull request has conflicts or is out of date with `main`, follow
[Resolve PR conflicts](#resolve-pr-conflicts). The helpers take the branch owner
from your Git settings; set `github.user` as shown in
[PowerShell cmdlets](#powershell-cmdlets) if your display name is not
branch-safe.

<hr/>

# PowerShell cmdlets

The optional helpers `New-Branch`, `Publish-Branch`, and `Cleanup-Branch` are
loaded only in an interactive PowerShell session started with
[`.\opencli.cmd`](../opencli.cmd), or in the VS Code integrated terminal after
opening the workspace with [`.\openide.cmd`](../openide.cmd). Running
`.\make.cmd` initializes the toolchain but does not load the helpers into an
ordinary PowerShell window. Start one of those sessions from the repository
root before running the helper commands below. In VS Code, the **New Branch**,
**Publish Branch**, and **Cleanup Branch** tasks run the same helpers; see
[docs/vscode.md](./vscode.md#workspace-tasks).

After `.\make.cmd` has initialized the toolchain, the helpers provide the
guided workflow for forks. Each helper prepares Git and GitHub CLI through
`GenXdev\EnsureGithubCLI` when invoked and checks repository state before
changing anything.

Your fork is `origin`; the main repository is `upstream`. Pass
`-Remote upstream` when updating from the main repository and
`-Remote origin` when pushing or deleting your fork branch.

1. **Create a branch from updated `upstream/main`.**
    ```powershell
    New-Branch -Topic map-overlay -Remote upstream
    ```
    Replace `map-overlay` with a short topic; the branch becomes
    `<owner>/map-overlay`. Without `-Topic`, the helper prompts for one.

2. **Make your changes.**

3. **Build, review, commit, and push the branch to your fork.**
    ```powershell
    Publish-Branch -Remote origin
    ```
    Before building, the helper checks the branch against the latest default
    branch on the remote. It warns when the branch contains commits that are
    already there under another commit ID, and simulates the merge to report
    conflicts early. When conflicts are found, it offers to merge the default
    branch into the branch locally so you can resolve them in VS Code before
    publishing. The helper then runs `make.cmd`, shows changed, new, staged, and
    deleted files, and lets you commit all changes, commit only already staged
    changes, push existing commits only, or abort. It backs up and restores the
    Git index if committing fails and offers the pull request/compare page.

4. **Create the pull request** on GitHub. Check that the base repository is
   `genXdev/repeaters` and the base branch is `main`; use **compare across
   forks** if needed. A maintainer approves and merges the pull request with
   **Squash and merge** or enables auto-merge once **Build** passes.

5. **Sync `main` and clean up after the merge.**
    ```powershell
    git fetch upstream
    git switch main
    git merge --ff-only upstream/main
    git push origin main
    Cleanup-Branch -Topic map-overlay -Remote origin
    ```
    Updating and pushing your fork's `main` first keeps local `main`,
    `origin/main`, and `upstream/main` in sync so `Cleanup-Branch` can switch
    to and update `main` before deleting the local and fork branch.

Helper parameters:

- `New-Branch -Topic <topic> [-Owner <name>] [-Remote upstream]` creates
  `<owner>/<topic>` from updated `main`. It checks branch collisions and
  current-branch commits, and offers to stash and restore uncommitted changes
  if you want to keep them. Without `-Topic`, it prompts for one.
- `Publish-Branch [-Message <text>] [-ForceWithLease] [-Owner <name>] [-Remote origin]`
  builds, lets you commit all changes, commit already staged changes, push
  existing commits only, or abort, then pushes the branch and offers the pull
  request page. It checks the latest default branch on `-Remote` first: it
  warns when the branch carries commits already merged into it, lists files
  that would conflict, and offers to merge the default branch into the branch
  locally so conflicts can be resolved in VS Code before publishing. It backs up
  and restores the Git index if committing fails and accepts clipboard or
  multiline commit messages. After a rebase, use
  `Publish-Branch -ForceWithLease -Remote origin` or push manually as described
  in [Resolve PR conflicts](#resolve-pr-conflicts).
- `Cleanup-Branch -Topic <topic|owner/branch> [-Owner <name>] [-Remote origin] [-Force]`
  switches to updated `main` and deletes the merged local and fork branch. It
  compares the branch with the latest default branch on `-Remote` and detects
  squash-merged branches whose changes are already there. Only when the branch
  changes are not confirmed to be in the default branch does it warn and
  default the confirmation to No; pass `-Force` to skip the confirmation.

Set the branch owner with
`git config --global github.user <your-github-username>` (or pass `-Owner`) if
your Git display name is not branch-safe.

<hr/>

# Manual Git commands

The repository is cloned, the Git identity is configured, and `.\make.cmd`
has completed once.

1. **Switch to `main` and update it from the main repository.**
    ```powershell
    git fetch upstream
    git switch main
    git merge --ff-only upstream/main
    ```

2. **Create a new branch** from updated `main`, replacing `yourname` with your
   GitHub username or name and `feature` with a short topic.
    ```powershell
    git switch -c yourname/feature
    ```
    Use `yourname/feature` consistently below. Branch from updated `main` every
    time; do not reuse a merged branch.

3. **Make your changes.**

4. **Build and commit.**
    ```bat
    .\make.cmd
    git add -A
    git status
    git commit -m "Describe the change"
    ```
    Fix any build error and rerun `.\make.cmd` before committing.

5. **Push the branch to your fork.**
    ```powershell
    git push -u origin yourname/feature
    ```
    The push output prints a GitHub URL; in PowerShell, Ctrl+click it (or copy
    it into your browser).

6. **Create the pull request.** Click **Create pull request** on GitHub. Check
   that the base repository is `genXdev/repeaters` and the base branch is
   `main`; if needed, use **compare across forks** to select your fork and
   branch.

7. **If `main` moved or GitHub reports conflicts, rebase your branch** as
   described in [Resolve PR conflicts](#resolve-pr-conflicts). Rebase before
   waiting on auto-merge; auto-merge pauses while the branch has conflicts.

8. **Wait for the Build check.** If it fails, open the failed check and its
   **Summary** or **build-log** artifact, fix the error on the same branch, run
   `.\make.cmd`, commit, and push again. The check reruns automatically. If the
   check is waiting for approval (common for a first pull request from a fork),
   ask a maintainer to approve the workflow run.

9. **Wait for approval and merge.** Once **Build** passes and a maintainer
   approves the pull request, the maintainer clicks **Squash and merge** and
   confirms, or enables auto-merge while the check is still running.

10. **Clean up after the merge.**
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

<hr/>

# Resolve PR conflicts

When `main` moved after you branched and GitHub reports conflicts or that the
branch is out of date, rebase your branch onto the latest `main` from the main
repository. Rebase only your own feature branch and never `main`.

When `Publish-Branch` reports conflicts before pushing, it offers to merge the
latest default branch from `-Remote` into your branch locally. If you accept
and Git stops with conflicts, resolve them in VS Code, commit the merge, and
run `Publish-Branch` again. The manual steps below use a rebase instead.

1. **Make sure the working tree is clean.** Commit your work on the branch, or
   stash it with `git stash push -m "wip"` before rebasing and restore it with
   `git stash pop` after the rebase completes.

2. **Fetch and rebase.**
    ```powershell
    git fetch upstream
    git rebase upstream/main
    ```
    If the rebase finishes without conflicts, continue at step 5.

3. **Resolve the conflicts.** `git status` lists the conflicted files under
   `both modified`. Open each file and remove the `<<<<<<<`, `=======`, and
   `>>>>>>>` conflict markers, keeping the correct code, then save the file.

4. **Stage the resolved files and continue.**
    ```powershell
    git add -A
    git rebase --continue
    ```
    Repeat steps 3 and 4 if `--continue` stops on another conflict. If an
    editor opens for the commit message, save and close it (in Vim: press
    `Esc`, type `:wq`, and press Enter). To abandon the rebase and return to
    the branch state before it started, run `git rebase --abort`.

5. **Update the pull request.**
    ```powershell
    git push --force-with-lease
    ```
    `--force-with-lease` is only for your own fork branch and is required
    after a rebase because rebase rewrites branch history. Never force-push
    `main`. You can also run
    `Publish-Branch -ForceWithLease -Remote origin` instead of the manual push.

<hr/>

# If something goes wrong

Recovery commands assume you are in the repository root. Replace branch names
with your own.

- **`git commit` says `Author identity unknown` or `Please tell me who you
  are`.** Set your identity as in step 2 of
  [git-reference-no-writeaccess-users-first-time.md](./git-reference-no-writeaccess-users-first-time.md),
  then run the commit again.

- **`git switch` or `git merge` refuses because local changes would be
  overwritten.** Your work is not lost. If the changes belong to your branch,
  commit them (`git add -A`, `git commit -m "Describe the change"`) and push.
  If you want to set them aside, stash them, finish the switch and update,
  create or switch to your branch, and restore them there:
    ```powershell
    git stash push -m "wip"
    git fetch upstream
    git switch main
    git merge --ff-only upstream/main
    git switch -c yourname/feature
    git stash pop
    ```
    Use `git switch yourname/feature` instead of `-c` if the branch already exists.
    Do not leave stashed changes on `main`; pop them on your feature branch.

- **`git merge --ff-only upstream/main` fails with `Not possible to
  fast-forward`, or you committed on `main` by mistake.** Local `main` has
  commits that are not on the main repository. Move them to a feature branch,
  then reset local `main` to `upstream/main`:
    ```powershell
    git fetch upstream
    git switch -c yourname/feature
    git branch -f main upstream/main
    ```
    `git branch -f` only changes the local `main` branch pointer, so your
    commits stay on the feature branch. If you already switched to another
    branch with your work, run `git branch -f` there.

- **A fork command says `'upstream' does not appear to be a git repository`.**
  Add the remote and retry:
    ```powershell
    git remote add upstream https://github.com/genXdev/repeaters.git
    ```

- **`git push` asks for sign-in or says `Permission denied`.** Sign in when Git
  Credential Manager opens the browser with the account that owns your fork.
  `git remote -v` should show `origin` as your fork
  (`https://github.com/YOUR-USERNAME/repeaters.git`) and `upstream` as
  `https://github.com/genXdev/repeaters.git`.

- **`git push` is rejected with `Updates were rejected because the remote
  contains work that you do not have locally` on a new branch.** The branch
  name already exists on the remote. Rename your local branch and push the new
  name:
    ```powershell
    git branch -m yourname/feature-2
    git push -u origin yourname/feature-2
    ```
    If the existing remote branch is an old merged branch of yours, update
    `main` and create a fresh branch from it instead. Never use plain `--force`
    to replace a remote branch.

- **`git push` is rejected after a rebase.** Use
  `git push --force-with-lease` as shown in
  [Resolve PR conflicts](#resolve-pr-conflicts). If `--force-with-lease` is
  rejected, run `git fetch upstream` and inspect the remote branch before
  forcing; never use plain `--force` on `main`.

- **Auto-merge did not merge the pull request.** Open the pull request page and
  read the merge box. If **Build** is failing, fix the error and push again. If
  the branch has conflicts or is out of date with `main`, follow
  [Resolve PR conflicts](#resolve-pr-conflicts). If **Build** is waiting for
  approval, ask a maintainer to approve the workflow run. If an approval is
  required, ask a maintainer to review; authors cannot approve their own pull
  requests.

<hr/>

# Rules and local files

- Never push directly to `main`, force-push `main`, or delete `main`.
- Delete merged branches; do not reuse them. Squash merge creates a new commit
  on `main`.
- Pushing a branch is allowed while **Build** is failing; only merging to
  `main` is blocked.
- Never force-add ignored local files (deployment profiles, secrets,
  generated working files); see `.gitignore`.
