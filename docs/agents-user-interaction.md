# Agent guide — User interaction

Read this guide when the task or question touches app UX, interactive map
behaviors, platform-specific UI, CLI prompts, or PowerShell interactive output.

## Contents

- [App interaction](#app-interaction)
- [CLI UX](#cli-ux)

## App interaction

- Platform-specific behavior belongs behind platform helpers and must match
  the documented feature contracts. See
  [feature-plugin-timeline.md](./feature-plugin-timeline.md) and
  [feature-plugins.md](./feature-plugins.md).
- Receiver interaction, site-info selection, timeline controls, and map plugin
  behavior are documented in
  [feature-plugin-receiver-bars.md](./feature-plugin-receiver-bars.md),
  [feature-plugin-receiver-circles.md](./feature-plugin-receiver-circles.md),
  [feature-plugin-site-info.md](./feature-plugin-site-info.md),
  [feature-plugin-stations.md](./feature-plugin-stations.md),
  [feature-plugins.md](./feature-plugins.md), and
  [feature-plugin-timeline.md](./feature-plugin-timeline.md).

## CLI UX

- Derive names/defaults, skip single-choice menus, and ask only necessary
  questions.
- Do not ask the user to confirm facts the helper can check itself, such as
  whether a pull request is merged. State what was detected and give one clear
  recommended action; reserve strong warnings for states that need attention.
- Explain purpose, options, and limitations above prompts; show examples;
  validate early; preserve drafts.
- Escape dynamic output for the active console framework, never terminate the
  interactive host from a command, and keep console/progress streams clean.
