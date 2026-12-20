# Git workflow (no-writeaccess-users)

Recurring fork workflow for contributors without write access to
`genXdev/repeaters`, after the
[first-time setup](./git-reference-no-writeaccess-users-first-time.md) is
complete.

`main` is protected: direct pushes, force pushes, and branch deletion are
blocked. All changes enter `main` through a pull request that must pass the
**Build** workflow (`make.cmd` on `windows-2025`). No reviewer approval is
required; merge with **Squash and merge** once the check passes, or enable
auto-merge before it finishes.

Replace `YOUR-USERNAME` with your GitHub username. If a command fails, see
[If something goes wrong](#if-something-goes-wrong) before retrying.

## After the first time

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
    ```powershell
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

9. **Merge the pull request.** Once **Build** passes, click **Squash and
   merge** and confirm, or click **Enable auto-merge** (choose **Squash and
   merge** if asked), then **Confirm auto-merge** while the check is still
   running.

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

## Resolve PR conflicts

When `main` moved after you branched and GitHub reports conflicts or that the
branch is out of date, rebase your branch onto the latest `main` from the main
repository. Rebase only your own feature branch and never `main`.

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
    `main`.

## If something goes wrong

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

## Rules and local files

- Never push directly to `main`, force-push `main`, or delete `main`.
- Delete merged branches; do not reuse them. Squash merge creates a new commit
  on `main`.
- Pushing a branch is allowed while **Build** is failing; only merging to
  `main` is blocked.
- Never force-add ignored local files (deployment profiles, secrets,
  generated working files); see `.gitignore`.
