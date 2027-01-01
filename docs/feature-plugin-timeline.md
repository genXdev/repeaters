# Feature — Timeline and parrot plugin

`RepeaterTimelinePlugin` reconstructs historical repeater state, plays recorded
audio, coordinates live-audio suppression, and runs parrot mode.

## Contents

- [History and playback state](#history-and-playback-state)
- [Timeline view and controls](#timeline-view-and-controls)
- [Live audio coordination](#live-audio-coordination)
- [Parrot mode](#parrot-mode)
- [Session persistence and restore](#session-persistence-and-restore)

## History and playback state

- History reconstructs repeater state at a timeline cursor from telemetry
  state, stop, and event entries. Telemetry state expires after 65 seconds
  without refresh; a stop or expired state makes playback state unavailable.
- Static history buckets are the primary history source; history index and
  bucket data are cached in IndexedDB with fresh/stale TTLs and requests fall
  back to history APIs when static buckets are unavailable. History API
  fallback responses are also cached briefly (5-second fresh TTL, 1-hour
  retention). Cache keys include the repeater's resolved history root URL so
  switching upstreams does not reuse old data. Entries carry retention
  expirations; expired entries and the oldest entries over the 2000-entry cap
  are pruned on startup, periodically, and during writes. History metadata and
  recording URL resolution go through SharedWorker RPC requests. Recording
  audio playback and live WHEP/FLV streams remain UI-thread media exceptions.
  History failures update the endpoint status groups described in
  [feature-map-status.md](./feature-map-status.md).
- During playback, the cursor selects a 5-minute telemetry bucket. If the cursor
  is in a recording segment, the audio source is `receiver` or `echolink`;
  otherwise it is unknown. Playback still runs if telemetry loading fails, with
  unavailable historical state.
- Active playback notifies live-state plugins to show historical state and
  restores live state when playback stops. Outside parrot mode, the stations
  sidebar shows only the historical active EchoLink client when the source is
  EchoLink; otherwise it is cleared. Parrot playback keeps the live stations
  sidebar.

## Timeline view and controls

- Keyboard shortcuts ignore events originating from shadow-DOM or light-DOM
  `INPUT`, `TEXTAREA`, `SELECT`, `BUTTON`, and content-editable elements.

- The timeline shows a rolling 8-hour window ending at the current time and
  refreshes every 5 seconds. Recordings are merged by id, stale recordings are
  removed, and the list stays sorted by start time.
- The canvas shows a 5-minute grid, baseline, recording and segment bands, and
  peak waveforms. Pending recordings are styled differently from ready
  recordings; receiver and EchoLink segments use distinct colors that follow
  the active theme. In the `pc7x-blue` theme, consecutive runs of the same
  source alternate palette shades.
- On mobile platforms, the canvas also draws small bottom-aligned hour labels
  (`HH:00`) centered on each exact hour. They use the audio-levels label font
  and the `--repeater-color-audio-levels-text` theme token. Desktop keeps the
  hover time labels instead.
- The toolbar has six buttons: parrot, live audiostream, play, pause, stop, and
  center. Active states reflect playback and effective stream state. Hover
  highlighting applies only on devices that support hover, so touch taps do not
  leave a highlighted button.
- Desktop uses horizontal scrolling with mouse wheel and hidden scrollbars;
  Android and iOS use native horizontal scrolling. Back/forward arrows scroll
  one hour and clamp to the timeline range. Scrolling disables auto-follow;
  scrolling while playing re-enables auto-follow when the cursor is in view.
- Auto-follow keeps the cursor centered during playback and refresh. Center
  enables auto-follow and centers the cursor without changing playback or parrot
  state.
- Hover guides and localized time labels appear for non-touch pointers and clear
  on leave, scroll start, and theme change.
- A canvas tap/click starts playback at the clicked time in the containing or
  nearest recording. If no recordings exist, playback stops and the cursor
  moves to the clicked time.

| Action | Button / key | Behavior |
| --- | --- | --- |
| Advance | Play / Space | Deactivates parrot. Playing advances to the next recording; paused resumes; stopped starts the recording containing or nearest the cursor. |
| Pause | Pause / P | Deactivates parrot. Toggles playing and paused; does nothing while stopped. |
| Stop | Stop / Q | When playing or paused, deactivates parrot and stops playback to the window end, restoring live audio. When already stopped: does nothing while parrot is active; otherwise toggles the cursor between window start and end without changing auto-follow or persisted state. |
| Center | Center / C | Enables auto-follow and centers the cursor. |
| Previous / next recording | X / Z | Moves to the adjacent recording. At an edge, stops playback and moves to the window end. |
| Previous / next block | S / A | Moves between groups of recordings separated by gaps of 15 seconds or more; blocks of 120 seconds or less are skipped. Falls back to adjacent recording navigation. |
| Timeline click/tap | Canvas | Deactivates parrot and starts the recording containing or nearest the clicked time. |

- Starting playback pauses an effectively enabled live stream unless parrot is
  active. Playback end, failure, stop, and parrot deactivation clear that
  suppression.
- Playback starts close to the clicked moment. Loading waits for media metadata
  and seeking with retries; during the brief seek guard, the cursor holds the
  clicked time until audio catches up.
- When playback ends naturally, playback advances to the next recording while
  preserving auto-follow. If there is no next recording, playback stops, the
  cursor moves to the window end, and live audio is restored. Playback failures
  stop playback and restore live audio; failures while not playing are ignored.

## Live audio coordination

- Live-stream user intent persists for the session and starts disabled. The
  effective stream state is the user intent minus parrot and historical
  playback suppression. Toggling the stream sets the user intent and clears
  suppressions; effective-state changes update the menu and timeline button.
- Parrot suppresses live audio while active. Historical playback suppresses live
  audio only when it is effectively enabled and parrot is not active.
- The timeline audiostream button reflects effective state. Clicking it while
  parrot is active disables parrot first and then toggles based on the state
  seen before deactivation.
- While the live audiostream is effectively enabled, the UI-thread API client
  delays worker event messages by 0.3 seconds using timers. Delayed events are
  flushed in order when the live stream becomes disabled or suppressed and
  before snapshot delivery, and pending timers and queues are cancelled when a
  repeater subscription is removed, the transport fails, or the page is
  hidden. SharedWorker event forwarding is not delayed, so other tabs are
  unaffected.
- The repeater-menu Audiostream item is shown only while the timeline plugin is
  disabled for the active repeater; it uses the same stream state and toggle.
- Live audio tries the shared HTTP-FLV relay first and falls back to WHEP/WebRTC
  when FLV is unavailable or fails. Failed media endpoints report through the
  endpoint status groups; a successful FLV or WHEP stream clears the audio
  transport status, and blocked autoplay does not mark the FLV endpoint
  offline.
- The map starts live audio when ready if effectively enabled and stops it on
  stream toggle, teardown, or repeater change. Detaching the timeline clears
  suppression and stops timeline audio.

## Parrot mode

- Enabling parrot synchronizes current live activity, suppresses live audio,
  stops timeline playback, moves the cursor to the window end, and flashes the
  parrot icon while active.
- Activity is transmitter keyed or any open/active receiver (including EchoLink
  reception). When the transmitter stays keyed after the receiver closes, a
  6-second transmit tail keeps the activity window open.
- Parrot records completed activity windows. After activity ends, it looks for
  recordings overlapping the window, waiting up to 45 seconds for matches. When
  recordings match, it plays them in order through the timeline and keeps
  polling for additional matching recordings. A final check runs when the queue
  drains. Multiple activity windows are queued and played sequentially.
- Disabling parrot clears activation and its timer, restores live audio, and
  stops timeline playback only when parrot was playing or finalizing.
- Play, pause, stop while playing/paused, recording or block navigation,
  timeline clicks, and the audiostream button deactivate parrot. Center,
  scrolling, refresh, and session persistence do not deactivate parrot.
- Parrot session restore preserves enabled state, queued and active windows,
  known recordings, playback queue, current playback, and resolution progress.
  Restoring an active playback resumes it when the recording still exists;
  otherwise the window is resolved again. Restoring a non-playing timeline
  stops playback and restores the saved cursor.

## Session persistence and restore

- Timeline state persists per repeater for the browser session, including play
  state, cursor, current recording, auto-follow, scroll view start, audio
  position, and parrot state.
- State is saved on `pagehide`, `beforeunload`, plugin detach, scroll end, arrow
  scroll, parrot deactivation, and debounced playback/state changes. Center and
  the stopped-state Stop cursor toggle do not persist. Invalid or missing
  stored state is ignored.
- On attach, saved parrot activation suppresses live audio immediately, the
  cursor is clamped to the current window, auto-follow defaults to enabled when
  no state exists, scroll view and buttons are restored, then recordings load
  and playback/session restore continues.
- View restore centers the cursor when auto-follow is enabled; otherwise it
  restores the saved horizontal scroll position.
- On detach, the timeline saves state, removes listeners and timers, clears
  suppression, dispatches inactive history state, stops audio and parrot,
  clears hover and pending playback state, destroys the scroll view, and clears
  recordings.
