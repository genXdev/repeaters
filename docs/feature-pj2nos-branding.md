# Feature — PJ2NOS client branding

`shared/pj2nosHelper.ts` switches PI2NOS UI branding to PJ2NOS for Caribbean
client IP ranges.

## Contents

- [Detection](#detection)
- [Branding changes](#branding-changes)

## Detection

- `RepeaterApp` starts IPv4 range detection asynchronously on connect through
  one non-blocking `fetch` of `https://www.cloudflare.com/cdn-cgi/trace`. The
  default PI2NOS UI is shown immediately while detection is pending, and any
  failure, timeout (5 seconds), missing `ip=` line, or IPv6 address keeps the
  default PI2NOS branding.
- The client IP matches hardcoded IPv4 CIDR ranges for Curaçao, Bonaire / Sint
  Eustatius / Saba, Aruba, and Sint Maarten.
- Detection runs once per page; matching enables branding globally and
  dispatches `repeater-pj2nos-branding-changed`.
- Branding applies only to the `pi2nos` repeater id and does not affect PI3UTR.

## Branding changes

- The map overlay image name `pi2nos.png` resolves to `pj2nos.png`; if branding
  activates after the map is created, image overlays are rebuilt with the
  branded image.
- The main menu header title and first-menu PI2NOS item label use `PJ2NOS`.
- The browser tab title uses `PJ2NOS` when active (replacing any `PI2NOS` token
  in the original title). The URL hash deep link remains unchanged.
- The site-info sidebar header shows `PJ2NOS` and `PJ2NOS repeater`. Enabling or
  disabling the site-info plugin, changing language, or changing orientation
  preserves the active branding.
