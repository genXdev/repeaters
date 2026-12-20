# Agent guide — Documentation editing

Read this guide when the task or question touches documentation, README files,
documentation links or indexes, source comments, or behavior that documentation
describes.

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
  omit implementation details users do not need.

## Where information belongs

- `docs/agents-*.md` files contain working rules and reading guidance for
  agents.
- `docs/feature-*.md` files contain current application feature behavior,
  contracts, and invariants.
- Domain guides (`docs/README.md`, `docs/feature-aprsserver.md`,
  `docs/feature-GenXdev.PWA-build-module.md`, `docs/feature-deployment-system.md`) document runtime,
  deployment, build, and server operation.
- One rule, one place: link to the canonical document instead of copying its
  content. When information moves, update consumers and remove the old copy.
- Update documentation maps and cross-references when adding, renaming, or
  moving documents: root [AGENTS.md](../AGENTS.md),
  [docs/README.md](./README.md), [README.md](../README.md), and related
  document lists.

## Language and comments

- Use simplified technical English in comments and documentation.
- Comments should be short what-comments, not historical explanations.
- Keep examples copyable and valid for the target shell.
- Use consistent names in code, configuration, UI, and documentation; check
  overloaded terms before introducing a new field.
