#!/usr/bin/env bash
set -euo pipefail

# Installs Apache + PHP for the GenXdev APRS server on Debian/Raspbian.
# Default port 8099 avoids conflicts with Pi-hole lighttpd on port 80.

APP_DIR="/home/rene/aprsserver"
PORT="8099"
SERVICE_USER="www-data"
SERVICE_GROUP="genxdev-aprs"
SKIP_APT=0

while [[ $# -gt 0 ]]; do
    case "$1" in
        --app-dir) APP_DIR="$2"; shift 2 ;;
        --port) PORT="$2"; shift 2 ;;
        --service-user) SERVICE_USER="$2"; shift 2 ;;
        --skip-apt) SKIP_APT=1; shift ;;
        -h|--help)
            echo "Usage: sudo bash install-apache-php.sh [--app-dir PATH] [--port PORT] [--service-user USER] [--skip-apt]"
            exit 0
            ;;
        *) echo "Unknown option: $1" >&2; exit 1 ;;
    esac
done

if [[ "$(id -u)" -ne 0 ]]; then
    echo "Run this script as root: sudo bash $0 ..." >&2
    exit 1
fi

if [[ ! -d "$APP_DIR" ]]; then
    echo "Application directory not found: $APP_DIR (deploy the aprsserver project first)" >&2
    exit 1
fi

export DEBIAN_FRONTEND=noninteractive

if [[ "$SKIP_APT" -eq 0 ]]; then
    apt-get update
    apt-get install -y --no-install-recommends apache2 php-cli php-json libapache2-mod-php
fi

if ! command -v apache2 >/dev/null 2>&1; then
    echo "apache2 is not installed" >&2
    exit 1
fi

if ! command -v php >/dev/null 2>&1; then
    echo "php is not installed" >&2
    exit 1
fi

PHP_BIN="$(command -v php)"
APACHE_USER="www-data"

getent group "$SERVICE_GROUP" >/dev/null || groupadd --system "$SERVICE_GROUP"
id "$APACHE_USER" >/dev/null 2>&1 && usermod -a -G "$SERVICE_GROUP" "$APACHE_USER" || true
if [[ -n "${SUDO_USER:-}" && "$SUDO_USER" != "root" ]]; then
    id "$SUDO_USER" >/dev/null 2>&1 && usermod -a -G "$SERVICE_GROUP" "$SUDO_USER" || true
fi
if [[ "$SERVICE_USER" != "www-data" ]]; then
    id "$SERVICE_USER" >/dev/null 2>&1 && usermod -a -G "$SERVICE_GROUP" "$SERVICE_USER" || true
fi

mkdir -p "$APP_DIR/var"
if [[ ! -f "$APP_DIR/config/config.php" ]]; then
    cp "$APP_DIR/config/config.sample.php" "$APP_DIR/config/config.php"
    echo "Created $APP_DIR/config/config.php from sample"
fi

chgrp -R "$SERVICE_GROUP" "$APP_DIR/var"
chmod 2775 "$APP_DIR/var"
chgrp "$SERVICE_GROUP" "$APP_DIR/config/config.php" || true
chmod 640 "$APP_DIR/config/config.php" || true
chmod +x "$APP_DIR/bin/aprs-ingest.php" "$APP_DIR/install-apache-php.sh" || true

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

APP_DIR="$(cd "$APP_DIR" && pwd)"
ensure_ancestor_traversal "$APP_DIR"

a2enmod rewrite headers alias >/dev/null
a2dissite 000-default >/dev/null 2>&1 || true

if [[ "$PORT" != "80" ]]; then
    sed -i -E "s/^([[:space:]]*)Listen[[:space:]]+80([[:space:]]*)$/\1Listen ${PORT}\2/" /etc/apache2/ports.conf
    if ! grep -qE "^[[:space:]]*Listen[[:space:]]+${PORT}([[:space:]]|$)" /etc/apache2/ports.conf; then
        echo "Listen ${PORT}" >> /etc/apache2/ports.conf
    fi
fi

cat > /etc/apache2/sites-available/genxdev-aprs.conf <<EOF
<VirtualHost *:${PORT}>
    ServerName localhost
    DocumentRoot ${APP_DIR}/public

    <Directory ${APP_DIR}/public>
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
        AddDefaultCharset Off
    </Directory>

    SetEnv no-gzip 1
    <Location /api/aprs/events>
        Header set Cache-Control "no-cache"
        Header set X-Accel-Buffering "no"
    </Location>

    ErrorLog \${APACHE_LOG_DIR}/genxdev-aprs-error.log
    CustomLog \${APACHE_LOG_DIR}/genxdev-aprs-access.log combined
</VirtualHost>
EOF

a2ensite genxdev-aprs >/dev/null

cat > /etc/systemd/system/genxdev-aprs-ingest.service <<EOF
[Unit]
Description=GenXdev APRS-IS ingest
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
Type=simple
User=${SERVICE_USER}
Group=${SERVICE_GROUP}
Environment=APRS_CONFIG=${APP_DIR}/config/config.php
ExecStart=${PHP_BIN} ${APP_DIR}/bin/aprs-ingest.php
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

if command -v systemctl >/dev/null 2>&1 && [[ -d /run/systemd/system ]]; then
    systemctl daemon-reload
    systemctl enable genxdev-aprs-ingest >/dev/null
    systemctl restart genxdev-aprs-ingest
    systemctl enable apache2 >/dev/null
    systemctl restart apache2
else
    service apache2 restart
    echo "systemd not detected: start the ingest manually: APRS_CONFIG=$APP_DIR/config/config.php $PHP_BIN $APP_DIR/bin/aprs-ingest.php"
fi

echo "APRS server installed."
echo "Health: http://localhost:${PORT}/api/aprs/health"
echo "Events: http://localhost:${PORT}/api/aprs/events"
echo "Config: $APP_DIR/config/config.php"
