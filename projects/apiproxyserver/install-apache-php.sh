#!/usr/bin/env bash
set -euo pipefail

# Installs Apache + PHP for the GenXdev API proxy server on Debian/Raspbian.
# Installs the APRS ingest daemon and the shared live-events/FLV relay daemon.
# Default port 8099 avoids conflicts with Pi-hole lighttpd on port 80.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR=""
PORT="8099"
SERVICE_USER="www-data"
SERVICE_GROUP="genxdev-apiproxyserver"
SKIP_APT=0
SHARED_APACHE=0

usage() {
    cat <<EOF
Usage: sudo bash $0 [--app-dir PATH] [--port PORT] [--service-user USER] [--skip-apt] [--shared-apache]

Options:
  --app-dir PATH       Application directory (default: directory containing this script)
  --port PORT          Apache listen port (default: 8099)
  --service-user USER  User for the ingest and relay systemd services (default: www-data)
  --skip-apt           Skip apt-get update/install (packages must already be installed)
  --shared-apache      Do not modify /etc/apache2/ports.conf or disable 000-default;
                       Apache must already listen on PORT when using this mode
  -h, --help           Show this help
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --app-dir)
            if [[ $# -lt 2 ]]; then echo "Missing value for --app-dir" >&2; exit 1; fi
            APP_DIR="$2"; shift 2 ;;
        --port)
            if [[ $# -lt 2 ]]; then echo "Missing value for --port" >&2; exit 1; fi
            PORT="$2"; shift 2 ;;
        --service-user)
            if [[ $# -lt 2 ]]; then echo "Missing value for --service-user" >&2; exit 1; fi
            SERVICE_USER="$2"; shift 2 ;;
        --skip-apt) SKIP_APT=1; shift ;;
        --shared-apache) SHARED_APACHE=1; shift ;;
        -h|--help)
            usage
            exit 0
            ;;
        *) echo "Unknown option: $1" >&2; exit 1 ;;
    esac
done

if [[ -z "$APP_DIR" ]]; then
    APP_DIR="$SCRIPT_DIR"
fi
if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1 || PORT > 65535 )); then
    echo "Invalid port: $PORT (expected 1-65535)" >&2
    exit 1
fi

if [[ "$(id -u)" -ne 0 ]]; then
    echo "Run this script as root: sudo bash $0 ..." >&2
    exit 1
fi

if [[ ! -d "$APP_DIR" ]]; then
    echo "Application directory not found: $APP_DIR (deploy the apiproxyserver project first)" >&2
    exit 1
fi
APP_DIR="$(cd "$APP_DIR" && pwd)"
if [[ ! -f "$APP_DIR/bin/api-relay.php" || ! -f "$APP_DIR/public/index.php" || ! -f "$APP_DIR/config/config.sample.php" ]]; then
    echo "Deploy the apiproxyserver project to $APP_DIR first (required files are missing)" >&2
    exit 1
fi

export DEBIAN_FRONTEND=noninteractive

if [[ "$SKIP_APT" -eq 0 ]]; then
    apt-get update
    apt-get install -y --no-install-recommends apache2 php-cli php-json php-curl libapache2-mod-php
fi

if ! command -v apache2 >/dev/null 2>&1; then
    echo "apache2 is not installed" >&2
    exit 1
fi

if ! command -v php >/dev/null 2>&1; then
    echo "php is not installed" >&2
    exit 1
fi

if ! php -r 'exit(PHP_MAJOR_VERSION >= 8 ? 0 : 1);' >/dev/null 2>&1; then
    PHP_VERSION="$(php -r 'echo PHP_VERSION;' 2>/dev/null || echo unknown)"
    echo "PHP 8 or newer is required (found ${PHP_VERSION})" >&2
    exit 1
fi

if ! php -m 2>/dev/null | grep -qi '^curl$'; then
    echo "The PHP curl extension is required (install php-curl)" >&2
    exit 1
fi

PHP_BIN="$(command -v php)"
APACHE_USER="www-data"
if ! id "$APACHE_USER" >/dev/null 2>&1; then
    echo "Apache user not found: $APACHE_USER" >&2
    exit 1
fi
if ! id "$SERVICE_USER" >/dev/null 2>&1; then
    echo "Service user not found: $SERVICE_USER" >&2
    exit 1
fi

getent group "$SERVICE_GROUP" >/dev/null || groupadd --system "$SERVICE_GROUP"
usermod -a -G "$SERVICE_GROUP" "$APACHE_USER" || true
if [[ -n "${SUDO_USER:-}" && "$SUDO_USER" != "root" ]]; then
    id "$SUDO_USER" >/dev/null 2>&1 && usermod -a -G "$SERVICE_GROUP" "$SUDO_USER" || true
fi
if [[ "$SERVICE_USER" != "$APACHE_USER" ]]; then
    usermod -a -G "$SERVICE_GROUP" "$SERVICE_USER" || true
fi

mkdir -p "$APP_DIR/var/cache"
if [[ ! -f "$APP_DIR/config/config.php" ]]; then
    cp "$APP_DIR/config/config.sample.php" "$APP_DIR/config/config.php"
    echo "Created $APP_DIR/config/config.php from sample"
fi

chgrp -R "$SERVICE_GROUP" "$APP_DIR/var"
chmod 2775 "$APP_DIR/var" "$APP_DIR/var/cache"
chgrp "$SERVICE_GROUP" "$APP_DIR/config/config.php" || true
chmod 640 "$APP_DIR/config/config.php" || true
if [[ -f "$APP_DIR/config/deployment.json" ]]; then
    chgrp "$SERVICE_GROUP" "$APP_DIR/config/deployment.json" || true
    chmod 640 "$APP_DIR/config/deployment.json" || true
fi
chmod +x "$APP_DIR/bin/aprs-ingest.php" "$APP_DIR/bin/api-relay.php" "$APP_DIR/install-apache-php.sh" || true

# Ensure Apache can traverse every ancestor directory to the application root.
can_traverse_path() {
    local user="$1"
    local path="$2"
    if command -v runuser >/dev/null 2>&1; then
        runuser -u "$user" -- test -x "$path" 2>/dev/null
    else
        sudo -u "$user" test -x "$path" 2>/dev/null
    fi
}

ensure_ancestor_traversal() {
    local path="$1"
    while [[ "$path" != "/" ]]; do
        if ! can_traverse_path "$APACHE_USER" "$path"; then
            chmod o+x "$path"
            echo "Granted execute permission on $path for $APACHE_USER"
        fi
        if [[ "$SERVICE_USER" != "$APACHE_USER" ]] && id "$SERVICE_USER" >/dev/null 2>&1; then
            if ! can_traverse_path "$SERVICE_USER" "$path"; then
                chmod o+x "$path"
                echo "Granted execute permission on $path for $SERVICE_USER"
            fi
        fi
        local parent
        parent="$(dirname "$path")"
        if [[ "$parent" == "$path" ]]; then
            break
        fi
        path="$parent"
    done
}

ensure_ancestor_traversal "$APP_DIR"

a2enmod rewrite headers alias >/dev/null
if [[ "$SHARED_APACHE" -eq 0 ]]; then
    echo "Managed Apache mode: disabling 000-default and configuring Listen ${PORT} in /etc/apache2/ports.conf"
    a2dissite 000-default >/dev/null 2>&1 || true
fi
if [[ -f /etc/apache2/sites-available/genxdev-aprs.conf || -L /etc/apache2/sites-enabled/genxdev-aprs.conf ]]; then
    a2dissite genxdev-aprs >/dev/null 2>&1 || true
    rm -f /etc/apache2/sites-available/genxdev-aprs.conf /etc/apache2/sites-enabled/genxdev-aprs.conf
fi
if [[ -f /etc/systemd/system/genxdev-aprs-ingest.service ]]; then
    if command -v systemctl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
        systemctl disable --now genxdev-aprs-ingest >/dev/null 2>&1 || true
    fi
    rm -f /etc/systemd/system/genxdev-aprs-ingest.service /etc/systemd/system/multi-user.target.wants/genxdev-aprs-ingest.service
fi

if [[ "$SHARED_APACHE" -eq 0 ]]; then
    if [[ "$PORT" != "80" ]]; then
        sed -i -E "s/^([[:space:]]*)Listen[[:space:]]+80([[:space:]]*)$/\1Listen ${PORT}\2/" /etc/apache2/ports.conf
        if ! grep -qE "^[[:space:]]*Listen[[:space:]]+${PORT}([[:space:]]|$)" /etc/apache2/ports.conf; then
            echo "Listen ${PORT}" >> /etc/apache2/ports.conf
        fi
    fi
else
    echo "Shared Apache mode: /etc/apache2/ports.conf and 000-default are left unchanged; ensure Apache already listens on ${PORT}"
fi

cat > /etc/apache2/sites-available/genxdev-apiproxyserver.conf <<EOF
<VirtualHost *:${PORT}>
    ServerName localhost
    DocumentRoot ${APP_DIR}/public

    <Directory ${APP_DIR}/public>
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
        AddDefaultCharset Off
        php_value output_buffering 0
        php_value max_execution_time 0
        php_flag zlib.output_compression off
    </Directory>

    SetEnv no-gzip 1
    <LocationMatch "^/(?:.*/)?api/(?:events|live/flv|aprs/events)$">
        Header set Cache-Control "no-cache, no-transform"
        Header set X-Accel-Buffering "no"
    </LocationMatch>

    ErrorLog \${APACHE_LOG_DIR}/genxdev-apiproxyserver-error.log
    CustomLog \${APACHE_LOG_DIR}/genxdev-apiproxyserver-access.log combined
</VirtualHost>
EOF

a2ensite genxdev-apiproxyserver >/dev/null

write_service() {
    local name="$1"
    local description="$2"
    local script="$3"
    cat > "/etc/systemd/system/${name}.service" <<EOF
[Unit]
Description=${description}
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_GROUP}
Environment=APIPROXYSERVER_CONFIG=${APP_DIR}/config/config.php
ExecStart=${PHP_BIN} ${APP_DIR}/bin/${script}
Restart=always
RestartSec=10
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=full
ReadWritePaths=${APP_DIR}/var
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
}

write_service "genxdev-apiproxyserver-ingest" "GenXdev API proxy server APRS-IS ingest" "aprs-ingest.php"
write_service "genxdev-apiproxyserver-relay" "GenXdev API proxy server live events and FLV relay" "api-relay.php"

if command -v systemctl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
    systemctl daemon-reload
    systemctl enable genxdev-apiproxyserver-ingest >/dev/null
    systemctl enable genxdev-apiproxyserver-relay >/dev/null
    systemctl restart genxdev-apiproxyserver-ingest
    systemctl restart genxdev-apiproxyserver-relay
    systemctl enable apache2 >/dev/null
    systemctl restart apache2
else
    service apache2 restart
    echo "systemd not detected: start the daemons manually:"
    echo "  APIPROXYSERVER_CONFIG=$APP_DIR/config/config.php $PHP_BIN $APP_DIR/bin/aprs-ingest.php"
    echo "  APIPROXYSERVER_CONFIG=$APP_DIR/config/config.php $PHP_BIN $APP_DIR/bin/api-relay.php"
fi

echo "API proxy server installed."
echo "Health: http://localhost:${PORT}/pi2nos/api/aprs/health"
echo "APRS events: http://localhost:${PORT}/pi2nos/api/aprs/events"
echo "Live events: http://localhost:${PORT}/pi2nos/api/events"
echo "Live FLV: http://localhost:${PORT}/pi2nos/api/live/flv"
echo "Config: $APP_DIR/config/config.php"
echo
echo "Next steps:"
echo "  - Review $APP_DIR/config/config.php (and config/deployment.json when present) for allowed origins/referers,"
echo "    repeater prefixes, cache TTLs, and APRS settings."
echo "  - Restart after config changes: sudo systemctl restart genxdev-apiproxyserver-ingest genxdev-apiproxyserver-relay"
echo "  - Point the repeaters deployment profile ApiProxyServerUrl at this server (for example http://<server>:${PORT}/)."
echo "  - For a public DNS-failover hostname, configure Apache TLS and the matching ServerName (see docs/feature-apiproxyserver.md)."
