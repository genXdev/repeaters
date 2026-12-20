# APRS server (PHP 8, Apache/Linux)

It ingests APRS-IS packets, caches QRV/QRT lists and tracked stations/trails, and exposes an SSE feed of the `Proxy:*` JSON events.

The server lives in [`../projects/aprsserver`](../projects/aprsserver). This
document covers its requirements, deployment, and configuration. See also:

- [README.md](./README.md) — PWA runtime and reverse-proxy configuration,
  including the APRS paths and verification checklist.
- [root README](../README.md) — project overview and build quickstart.
- [AGENTS.md](../AGENTS.md) — agent reading protocol, subject guides, and
  feature guides.
- [feature-GenXdev.PWA-build-module.md](./feature-GenXdev.PWA-build-module.md) — build hook reference used by the
  APRS project's `.PWA-configuration.json`.
- [feature-deployment-system.md](./feature-deployment-system.md) — deployment profiles,
  transports, password storage, and the profile UI.

## Runtime behavior

- `public/index.php` serves `GET /api/aprs/events` (SSE), `/stations`
  (snapshot), and `/health`.
- [`config/config.sample.php`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/config/config.sample.php)
  has APRS-IS source filters and per-repeater QRV rules. QRV/QRT messages are
  APRS message packets, so message packet filtering must not exclude them. The
  sample filters intentionally include messages.
- `AprsStationTracker.php` normalizes QRV callsigns, matches case-insensitively,
  and keeps tracked station state. The client shows tracked APRS stations with
  at least one position.
- SSE connections are capped by `sseMaxDurationSeconds`. Clients use
  `EventSource` (`projects/repeaters/src/apiworker/SseStream.ts`), which
  reconnects automatically and sends `Last-Event-ID`. Keep event ID tracking
  working.
- Restart Apache after changing its vhost/template or after installation.

## Environment / requirements

Requirements for the APRS handler on Hobbyscoop's Apache:
- Apache 2.4 with `mod_rewrite` enabled (for `public/.htaccess`) and either `mod_php` or `mod_proxy_fcgi`/PHP-FPM (PHP 8 CLI + web with standard `json`).
- `AllowOverride FileInfo Options` (or equivalent `Alias`/vhost snippet from [`apache/genxdev-aprs.conf`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/apache/genxdev-aprs.conf)) so the provided `.htaccess` applies; if overrides are not allowed, merge the `.htaccess` rules into the vhost.
- Writable state directory outside the webroot (`storagePath` in config; default `var/aprs-state.json`), writable by both the ingest service user and the web PHP user (or both run under the same group).
- Outbound TCP access to APRS-IS port 14580 for the two amateur sources (Netherlands `r/52/05/300` and Netherlands Antilles `r/12/-69/165`, both `rotate.aprs2.net:14580`, merged by one ingest process), plus a valid APRS-IS callsign/passcode in config.
- On PHP-FPM, `php_flag`/`php_value` in `.htaccess` do not apply; set `output_buffering=0`, `zlib.output_compression=0`, `request_terminate_timeout` in the pool instead.
- QRV/QRT keyword rules and banned station lists live in [`config/config.sample.php`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/config/config.sample.php), [`config/bannedAPRSStations.json`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/config/bannedAPRSStations.json) and [`config/bannedAPRSTrackStations.json`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/config/bannedAPRSTrackStations.json).

## Automated deployment (profile-driven SSH/SFTP) and install

APRS server deployment is configured in the selected deployment profile under
`AprsServer.Deploy` (`Transport = None | Sftp | OpenSsh | Custom`). Run
`build -ChangeDeployProfile` to edit it interactively:

- `Sftp`: `Server`, `Port`, `UserName`, `RemotePath`. The password is entered
  masked (no secret-name question) and stored DPAPI-encrypted in
  `.private/deployment/secrets/aprs-<profile>.dpapi`; it is never written into
  the profile or environment variables, and is prompted once when missing,
  unreadable, or not decryptable for the current user/machine.
- `OpenSsh`: uses the system OpenSSH `ssh`/`sftp` client with SSH config,
  ssh-agent, keys, and SSH certificates (`Server`, `Port`, `UserName`,
  `RemotePath`, optional `IdentityFile`); no password is stored. During
  interactive setup an empty `RemotePath` defaults to
  `/home/<UserName>/aprsserver`.
- `Custom`: `Script` and optional `Arguments`; the script receives a context
  object with `ProfileName`, `Project`, `SourcePath`, `Optimized`, `Settings`,
  `Arguments`, and `SolutionRoot`.

Build and deploy with
`build -Project aprsserver -DeployProfile <profile> -Deploy`. The project hook
[`.powershell\8_Deployment.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/.powershell/8_Deployment.ps1)
resolves the profile and dispatches the configured transport. Sftp calls
[`.powershell\Deploy-AprsServer.ps1`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/.powershell/Deploy-AprsServer.ps1);
OpenSsh uses the shared OpenSSH upload engine. Both upload the project to the
remote app directory, create directories and a missing `config/config.php`,
protect existing banned-list files, fix script permissions, and always restart
`genxdev-aprs-ingest` through `sudo -n systemctl restart genxdev-aprs-ingest`
(passwordless sudo required; restart failure is reported as a warning because
the files are already deployed). See the
[deployment checklist](./README.md#aprs-server) for the PWA-side proxy paths and
[feature-deployment-system.md](./feature-deployment-system.md) for the profile format.

The deploy script can also be invoked directly from
`projects/aprsserver` with explicit parameters; `-ComputerName`, `-UserName`,
and `-RemotePath` are required, and it prompts for the password when
`-Password` is omitted:

```powershell
.\.powershell\Deploy-AprsServer.ps1 -ComputerName <server> -UserName <user> -RemotePath /home/<user>/aprsserver
```

The hook numbering and phases are described in [feature-GenXdev.PWA-build-module.md](./feature-GenXdev.PWA-build-module.md#custompowershellplugin) and the project build commands in the [root README](../README.md#building).

Linux server installer (Debian/Raspbian) [`install-apache-php.sh`](https://github.com/genXdev/repeaters/blob/main/projects/aprsserver/install-apache-php.sh):
- installs `apache2`, `php-cli`, `php-json`, `libapache2-mod-php`;
- enables `rewrite`, `headers`, `alias`; configures Apache on port **8099** by default so it does not collide with Pi-hole lighttpd on port 80;
- creates a dedicated vhost/document root for the app, group `genxdev-aprs`, writable `var`, protected `config/config.php`;
- checks every ancestor directory of the app root and grants directory traversal (`o+x`) where the web/ingest user cannot reach it;
- installs and starts `genxdev-aprs-ingest.service` (systemd) with `APRS_CONFIG` pointing at the deployed config.

```bash
sudo bash /home/<user>/aprsserver/install-apache-php.sh --app-dir /home/<user>/aprsserver --port 8099
```

Then check `http://<host>:8099/api/aprs/health` and `http://<host>:8099/api/aprs/events`. For the full frontend checklist, see [README.md](./README.md#verification-checklist).

## Manual deploy outline

Alternative to the automated profile transports (`Sftp`/`OpenSsh`) and
`Deploy-AprsServer.ps1`. Automated deployment creates `config/config.php` on
the server when missing; for a manual deploy you must create it yourself.

1. Copy `public/`, `src/`, and `bin/` to `/opt/genxdev-aprs/`.
2. Copy `config/config.sample.php` to `/etc/genxdev-aprs/config.php`, copy
   `config/bannedAPRSStations.json` and `config/bannedAPRSTrackStations.json`
   to `/etc/genxdev-aprs/` (or update `bannedAPRSStationsFile` and
   `bannedAPRSTrackStationsFile` in `config.php`), and set
   `APRS_CONFIG=/etc/genxdev-aprs/config.php`.
3. Create a writable `/var/lib/genxdev-aprs` state directory and point
   `storagePath` there.
4. Install the systemd unit and enable `genxdev-aprs-ingest`.
5. Add the Apache alias snippet; ensure no output buffering/compression on
   `/api/aprs/`.
6. Verify `curl https://host/api/aprs/health` and
   `curl -N https://host/api/aprs/events`.
