# Feature — Repeater timeline

The timeline reconstructs historical repeater state and audio for playback.

## History sources and state reconstruction

- Static history buckets are the primary history source because `/api/history`
  can be very slow. `RepeaterHistoryService` combines static buckets with an
  IndexedDB cache.
- `reconstructTelemetryState` builds the state at a timeline cursor and expires
  stale state.
- Timeline playback dispatches `RepeaterHistoryStateEventName`
  (`repeater-history-state`) with `{ repeaterId, active, state, at, audioSource, parrotActive }`.
  `audioSource` is the current recording segment source (`receiver` or
  `echolink`).
- While historic playback is active outside parrot mode, the right-hand stations
  sidebar is cleared, except that an EchoLink source shows only the historical
  active EchoLink callsign. Parrot mode keeps the live stations sidebar.
- Plugins that show live state (signal presenters, TX circles, site info, audio
  levels) must listen for this event, apply historical state while active, and
  restore live state when playback stops.

## Timeline audio and parrot mode

- Timeline audio and live audio share `RepeaterAudioService` patterns. Map
  segments between wall time and audio offsets so seeking starts close to the
  clicked moment.
- Parrot mode waits for live activity to end, polls recent static history
  buckets, and replays recordings created since parrot was enabled.
- The timeline toolbar has six buttons: parrot (top-left), live audiostream
  (bottom-left), play, pause, stop, and center. The audiostream button shows the
  effective live-audio state and toggles the same stream as the repeater-menu
  Audiostream item. Button hover highlighting applies only on devices that
  support hover, so touch taps do not leave a button highlighted.
- Parrot mode suppresses the live audiostream while active. Clicking the
  audiostream button while parrot is active deactivates parrot first, then
  toggles the stream based on the button state before deactivation.
- Historic playback pauses an enabled live audiostream and resumes it when
  playback stops. When playback is already stopped and parrot is not active,
  Stop moves the cursor to the end of the timeline, or to the start when the
  cursor is already at the end. While parrot is active and playing, Stop
  deactivates parrot like the parrot button; while parrot is active without
  playback, Stop does nothing.
- The repeater-menu Audiostream item is shown only while the timeline plugin is
  disabled, because the timeline toolbar provides the toggle otherwise.
- Audio level rendering rules are in
  [feature-site-info-and-audio.md](./feature-site-info-and-audio.md).
