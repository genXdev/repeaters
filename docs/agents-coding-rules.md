# Agent guide — Coding rules

Read this guide when writing or changing source code, refactoring, moving code,
or editing configuration and UI code.

## Contents

- [Coding rules](#coding-rules)

## Coding rules

- Make minimal changes. Do not take unasked initiatives.
- Before adding code, always ask: "Can I change something that already exists
  (the exact right minimal fix) to get the requested behavior, feature, or fix,
  before adding more lines of code?" Prefer fixing the existing implementation
  over adding new helpers or layers.
- Finish a move/rename/replacement in one pass: update all consumers and remove
  the old implementation. No dead helpers or disabled originals.
- Ask/report before working around a real bug; do not hide failures or add
  speculative fallbacks.
- Comments describe current behavior; change history and rationale belong in
  the response, commit message, or changelog. Comment style is in
  [agents-documentation-editing.md](./agents-documentation-editing.md).
- One rule, one place. Look facts up from metadata/config rather than
  reconstructing them with string surgery.
- Write module imports and asset path strings with double quotes. The build's
  cache-busting reference rewrite only updates double-quoted strings; single
  quotes break hashed file references at runtime.
- Do not edit generated files or module manifests; the generated-file list is
  in
  [agents-build-and-validation.md](./agents-build-and-validation.md#generated-files).
- Use distinct, consistent names across code/config/UI/docs; check overloaded
  terms (for example `basePath`) before introducing fields.
- Respect the requested scope. Do not add unasked backwards compatibility,
  legacy references, removed samples, or speculative cleanup. Remove
  superseded code/docs in the same pass.
- Use purpose-built inspection tools for reading, searching, and listing files;
  use the terminal for actions and verification.
- Make PowerShell operator precedence explicit when composing arrays or
  expressions; do not rely on implicit parsing.
- Follow the workspace rules and linked documentation for build, configuration,
  and deployment.
