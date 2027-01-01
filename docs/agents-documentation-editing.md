# Agent guide — Documentation editing

Read this guide when the task or question touches documentation, README files,
documentation links or indexes, source comments, or behavior that documentation
describes.

## Contents

- [Documentation-first checks](#documentation-first-checks)
- [Where information belongs](#where-information-belongs)
- [Language and comments](#language-and-comments)

## Documentation-first checks

- For feature and coding work, check the `docs/` folder for the relevant feature
  domain before proposing or making changes. Use the feature guides
  (`docs/feature-*.md`), the domain guides in this folder, and the routing table
  in [AGENTS.md](../AGENTS.md).
- Documentation is a map, not proof. Verify every path, option, field, behavior,
  and contract in the code before changing code or documentation.
- Updating the affected documentation is mandatory in the same change as the
  code.
- Keep documentation strictly current: every path, command, example, and option
  must exist and work. Never mention nonexistent switches or removed files, and
  omit implementation details users do not need from quickstarts and domain
  guides.
- Feature guides (`docs/feature-*.md`) exist to make features and their small
  behavior details discoverable without reading all source code. Keep
  functionality details and small technical details there; do not strip them
  as bloat.

## Where information belongs

- `docs/agents-*.md` files contain working rules and reading guidance for
  agents.
- `docs/feature-*.md` files contain current application feature behavior,
  contracts, and invariants, including small details that make features easy to
  discover.
- Domain guides ([docs/README.md](./README.md),
  [docs/feature-apiproxyserver.md](./feature-apiproxyserver.md),
  [docs/buildtools.md](./buildtools.md),
  `docs/buildtools-plugins-*.md`) document runtime, deployment, build,
  toolchain, and server operation.
- Tool-specific setup belongs in its own subject document, for example
  [docs/vscode.md](./vscode.md) for Visual Studio Code, not inside an
  unrelated module or plugin reference. Add the document to the documentation
  indexes.
- One rule, one place: link to the canonical document instead of copying its
  content. When information moves, update consumers and remove the old copy.
  Unbloat by removing duplicated or overgrown text from quickstarts and domain
  guides, not by trimming feature behavior details.
- Keep root `README.md` quickstart and getting-started sections minimal.
  Mention each optional or new tool once and link to its dedicated document.
- Update [changelog.md](./changelog.md) per merge/pull request. Refresh the
  remote default branch first (`git fetch origin main`, or the remote that hosts
  `main` in a fork) and compare against `origin/main`, never a possibly stale
  local `main`: inspect `git diff origin/main -- docs/changelog.md` and the
  `##` headings in `git show origin/main:docs/changelog.md`. Keep exactly one
  section for the unmerged changes: if the branch already has a section that is
  not on `origin/main`, update that existing section instead of adding another;
  otherwise add one new section. Never add or edit entries in a section that is
  already in `origin/main`; record the change in the current branch's section
  instead. Group entries for the same feature or change into one item; avoid
  duplicate sections and repeated bullets.
- Treat the unmerged changelog section as the net change against `origin/main`,
  not as a work log. Do not add separate entries for fixes or shortcomings of
  features that the same unmerged section introduces (for example, “made search
  respect Tracks and QRV only” when the same section adds Tracks and QRV only); fold
  the finished behavior into that feature's entry. Reserve fix wording for
  behavior that already exists in `origin/main` or an earlier merged release.
- Every Markdown document except [changelog.md](./changelog.md) has a
  `## Contents` table of contents near the top with links to all internal
  sections. Update it whenever headings are added, renamed, moved, or removed.
- Format repository file and section references as links whenever the target
  exists.
- Update documentation maps and cross-references when adding, renaming, or
  moving documents: root [AGENTS.md](../AGENTS.md),
  [docs/README.md](./README.md), [README.md](../README.md), and related
  document lists.

## Language and comments

- Use simplified technical English in comments and documentation.
- Comments should be short what-comments, not historical explanations.
- Keep examples copyable and valid for the target shell.
- Label fenced code blocks by the language of the code they contain, not the
  shell or launcher that invokes it.
- Use consistent names in code, configuration, UI, and documentation; check
  overloaded terms before introducing a new field.
