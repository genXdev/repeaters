# Feature — Audio levels plugin

`RepeaterAudioLevelsPlugin` renders an `rms`/`peak` audio-level display and selects
between measured audio, live telemetry levels, and historical telemetry levels.

## Contents

- [Functionality](#functionality)

## Functionality

- The plugin renders audio levels without requiring map context. It listens for
  theme, resize, orientation, and level changes and redraws with throttling.
- Measured levels:
  - Active audio elements created by the repeater audio service are tracked.
    The most recently played active element wins when multiple elements play.
  - Starting live or recorded audio prepares audio measurement, resuming
    suspended audio contexts where needed.
  - Seeking clears the recent peak-hold history.
  - Measurement produces average RMS, peak, and a recent maximum (“top”) used
    for the peak hold. A suspended audio context yields no measurement until
    resumed.
  - The meter reports when measurement stops so fallback levels can resume.
- Level source precedence:
  - Measured audio values take precedence regardless of historical mode or
    telemetry events.
  - When measured audio stops, the plugin falls back to the latest historical
    `Audio:level` during historical playback (or zeros when none exists), and
    otherwise to the latest live `Audio:level` (or zeros).
  - Live `Audio:level` events always update stored live state; they display
    directly only when not historical and not measured.
  - Historical state stores the historical audio level while available and
    clears it when history ends. Fallback display updates immediately when no
    measured audio is active.
- Live audio-level availability:
  - The plugin reports the synthetic `audiolevel` service offline when it is
    attached to the active repeater, live audio is disabled, measured audio is
    not active, historical playback is not active, and no live `Audio:level`
    event has been received for 8 seconds (including none since attach).
  - A zero level is valid data and does not report an error.
  - Receiving an `Audio:level`, enabling the stream, measured audio becoming
    active, historical playback starting, detaching, or tearing
    down/changing the repeater clears the offline status immediately.
  - The status is always enabled and has no `repeaters.json` switch. It appears
    with the other services in the map status label; see
    [feature-map-status.md](./feature-map-status.md).
- Rendering:
  - Shows `rms` and `peak` rows with numeric dBFS values and a scale from −60 to
    0 dBFS. The `rms`/`peak` label column and dBFS value column are sized to their
    measured text widths with 1em of outer padding on both sides and small
    gaps, so the bars use as much horizontal width as possible. dBFS values are right-aligned in a fixed column sized for
    two-digit values, so the decimal point and unit stay at a fixed offset as
    the number of digits changes.
  - Bars change warning color as levels approach 0 dBFS. The `peak` row shows a
    hold marker for the recent maximum; the `rms` row does not.
  - A zero level displays as `−∞ dBFS`.
  - Colors come from the active theme; the background uses the same color as
    the timeline in every theme.
- Detaching stops subscriptions and cancels pending rendering work.
