# Git workflow — First time (no-writeaccess-users)

First-time setup for contributors without write access to `genXdev/repeaters`.
Work on a fork and open pull requests from the fork to `main`. For every later
change, use
[git-reference-no-writeaccess-users-workflow.md](./git-reference-no-writeaccess-users-workflow.md).

`main` is protected: direct pushes, force pushes, and branch deletion are
blocked. All changes enter `main` through a pull request that must pass the
**Build** workflow (`make.cmd` on `windows-2025`). No reviewer approval is
required; merge with **Squash and merge** once the check passes, or enable
auto-merge before it finishes.

Replace `YOUR-USERNAME` with your GitHub username. If a command fails, see
[If something goes wrong](./git-reference-no-writeaccess-users-workflow.md#if-something-goes-wrong)
before retrying.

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
    ```powershell
    .\make.cmd
    ```
    This creates the generated build files and can show UAC prompts. It only
    needs to run once before you start; you run it again after your changes in
    the build step. See
    [GenXdev.PWA.md#toolchain-bootstrap](./GenXdev.PWA.md#toolchain-bootstrap) for
    details.

4. **Update `main` from the main repository.**
    ```powershell
    git fetch upstream
    git switch main
    git merge --ff-only upstream/main
    ```

5. **Create a branch** named `yourname/feature`. Replace `yourname` with your
   GitHub username or name and `feature` with a short topic (for example
   `yourname/map-overlay`).
    ```powershell
    git switch -c yourname/feature
    ```
    Use `yourname/feature` consistently in the later steps, replacing `yourname`
    and `feature` with your values. If Git says the branch already exists,
    choose a new name (for example `yourname/feature-2`); do not reuse a branch
    whose pull request was already merged.

6. **Make your changes.**

7. **Build and commit.**
    ```powershell
    .\make.cmd
    git add -A
    git status
    git commit -m "Describe the change"
    ```
    Fix any build error and rerun `.\make.cmd` before committing. `git status`
    shows what will be committed; `git add -A` skips ignored files. Do not use
    `git add -f`.

8. **Publish the branch to your fork.**
    ```powershell
    git push -u origin yourname/feature
    ```
    The push output prints a GitHub URL; in PowerShell, Ctrl+click it (or copy
    it into your browser). The first push may open a browser sign-in; sign in
    with the account that owns the fork.

9. **Create the pull request.** On GitHub, click **Create pull request**.
   Check that the base repository is `genXdev/repeaters` and the base branch is
   `main`; if the page targets your fork instead, click **compare across
   forks**, select your fork and branch as the head, then click **Create pull
   request**.

10. **Wait for the Build check.** On the pull request page, the **Build** check
    runs `make.cmd` on `windows-2025`. If it fails, open the failed check and
    its **Summary** or **build-log** artifact, fix the error on the same
    branch, run `.\make.cmd`, commit, and push again. The pull request updates
    and the check reruns automatically. If the check is waiting for approval
    (common for a first pull request from a fork), ask a maintainer to approve
    the workflow run.

11. **Merge the pull request.** Once **Build** passes, click **Squash and
    merge** and confirm. You can also click **Enable auto-merge** (choose
    **Squash and merge** if asked), then **Confirm auto-merge** while the check
    is still running; GitHub merges automatically when **Build** passes. If
    the pull request has conflicts or says it is out of date with `main`,
    follow
    [Resolve PR conflicts](./git-reference-no-writeaccess-users-workflow.md#resolve-pr-conflicts).

12. **Clean up after the merge.**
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
[After the first time](./git-reference-no-writeaccess-users-workflow.md#after-the-first-time)
in [git-reference-no-writeaccess-users-workflow.md](./git-reference-no-writeaccess-users-workflow.md).
Keep the
[rules and local files](./git-reference-no-writeaccess-users-workflow.md#rules-and-local-files)
in mind.
