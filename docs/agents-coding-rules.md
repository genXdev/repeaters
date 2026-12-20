# Agent guide — Coding rules

Read this guide when writing or changing source code, refactoring, moving code,
or editing configuration and UI code.

- Make minimal changes. Do not take unasked initiatives.
- Before adding code, always ask: "Can I change something that already exists
  (the exact right minimal fix) to get the requested behavior, feature, or fix,
  before adding more lines of code?" Prefer fixing the existing implementation
  over adding new helpers or layers.
- Finish a move/rename/replacement in one pass: update all consumers and remove
  the old implementation. No dead helpers or disabled originals.
- Ask/report before working around a real bug; do not hide failures or add
  speculative fallbacks.
- Do not write bug-fix explanation comments in source. Describe fixes in the
  response/commit/changelog instead. Comment style is in
  [agents-documentation-editing.md](./agents-documentation-editing.md).
- One rule, one place. Look facts up from metadata/config rather than
  reconstructing them with string surgery.
- Do not edit generated files or module manifests; the generated-file list is
  in
  [agents-build-and-validation.md](./agents-build-and-validation.md#generated-files).
- Use distinct, consistent names across code/config/UI/docs; check overloaded
  terms (for example `basePath`) before introducing fields.
- Respect the requested scope. Do not add unasked backwards compatibility,
  legacy references, removed samples, or speculative cleanup. Remove
  superseded code/docs in the same pass.
- Use editor file/search tools rather than terminal commands for reading files,
  listings, or searches. Use the terminal for commands that do something (type
  checks, git, etc.) and follow the workspace terminal command template.
- PowerShell: parenthesize array items mixing `+` and commas.
- Respect existing workspace rules from the root `AGENTS.md` when working in
  the GenXdev workspace. See [README.md](../README.md) and `docs/` for build,
  configuration, and deployment documentation.
