# Feature — TX circles plugin

`RepeaterTxCirclesPlugin` animates concentric transmitter range rings while a
radio transmitter is keyed.

## Contents

- [Functionality](#functionality)

## Functionality

- TX circles are driven only by transmitter keyed state (`Logic:transmit`):
  keyed shows the rings; any other value stops them. Receiver state and
  EchoLink reception do not start or stop TX circles.
- Because receiver state is not required, autonomous repeater transmissions
  such as CW time or callsign announcements show TX circles while transmitting.
- Only radio transmitters with configured `txCircles`, a positive distance, and
  a resolvable transmitter location create rings. Each configured distance
  entry produces five evenly spaced rings; polyline entries draw arc segments
  while other entries draw circles.
- Rings are drawn in near-red (`#ff1a1a`) with a 1 px stroke to distinguish
  them from receiver circles and are animated by toggling transparency between
  0.9 (visible red ring) and 0 (hidden) in phase-shifted groups while
  transmitting, so only red rings are shown. Stopping hides all rings and
  clears the animation; transmitting again reuses the existing rings and
  phase.
- During historical playback the rings pause and become invisible. Live
  transmit events continue updating stored state; ending history resumes using
  the latest stored live transmit state.
- Rings are set up lazily on first transmission and are not retried until the
  plugin is detached and mounted again.
- There are no hover or click interactions, and the plugin does not respond to
  theme changes. Detaching removes rings and stops animation/listeners.
