# Feature — Site info and audio

## Site-info sidebar

- The site-info sidebar background shows the strongest active/open receiver for
  live audio, and the strongest receiver from reconstructed historical telemetry
  while replaying a recording.
- Manual transmitter selection overrides the automatic image; deselecting
  returns to the current automatic image.
- The sidebar shows the hovered or pinned receiver's location image. Signal
  presenter hover/click events are in
  [feature-signal-presenters.md](./feature-signal-presenters.md).
- Coverage images are shown only when present in the generated image manifest;
  see [feature-images-and-assets.md](./feature-images-and-assets.md).

## Audio levels

- Audio levels use `RepeaterAudioLevelMeter` for both live streams and timeline
  recordings.
- Do not assume live audio is a plain URL element; WHEP uses `srcObject` with a
  `MediaStream`, and FLV is a fallback.
- Timeline audio/state timing rules are in
  [feature-repeater-timeline.md](./feature-repeater-timeline.md).
- Platform behavior for site info is in
  [agents-user-interaction.md](./agents-user-interaction.md).
