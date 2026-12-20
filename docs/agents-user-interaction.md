# Agent guide — User interaction

Read this guide when the task or question touches app UX, interactive map
behaviors, platform-specific UI, CLI prompts, or PowerShell interactive output.

## App interaction

- Match the old PC7X visual behavior and UX where applicable. Intentionally
  removed features are listed in the project context in
  [AGENTS.md](../AGENTS.md).
- Android and iOS detection lives in
  `src/typescript/RepeaterPlatform.ts`. Site info is disabled by default on
  those platforms. The timeline uses native horizontal scrolling there instead
  of iScroll.
- Signal bar/circle/label hover and click dispatch the receiver interaction
  events in [feature-signal-presenters.md](./feature-signal-presenters.md).
  The site-info sidebar shows the hovered or pinned receiver's location image;
  see [feature-site-info-and-audio.md](./feature-site-info-and-audio.md).
- Timeline playback state events and restore-live behavior are documented in
  [feature-repeater-timeline.md](./feature-repeater-timeline.md).
- Site-info background selection and manual transmitter selection behavior are
  documented in
  [feature-site-info-and-audio.md](./feature-site-info-and-audio.md).

## CLI UX

- Derive names/defaults, skip single-choice menus, and ask only necessary
  questions.
- Explain purpose, options, and limitations above prompts; show examples;
  validate early; preserve drafts.
- PowerShell: escape Spectre markup; never `exit` from interactive cmdlets;
  keep console output and progress streams clean.
