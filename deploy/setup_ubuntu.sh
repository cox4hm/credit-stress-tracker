#!/usr/bin/env bash
# =====================================================================
# One-shot installer for Ubuntu 22.04 / 24.04 (no Docker needed).
#   - installs PostgreSQL and Python
#   - creates the database, user and schema
#   - creates a Python virtualenv
#   - installs systemd units for the daily loader and the web dashboard
#
# Run from the project folder:   bash deploy/setup_ubuntu.sh
# =====================================================================
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="${SUDO_USER:-$USER}"
DB_NAME="${DB_NAME:-credit_tracker}"
DB_USER="${DB_USER:-tracker}"

cd "$APP_DIR"
echo "==> Project folder: $APP_DIR (service user: $RUN_USER)"

# --- 1. Packages -------------------------------------------------------
echo "==> Installing packages (sudo)"
sudo apt-get update -y
sudo apt-get install -y postgresql postgresql-contrib python3-venv python3-pip
sudo systemctl enable --now postgresql

# --- 2. .env -----------------------------------------------------------
if [[ ! -f .env ]]; then
    DB_PASS="$(openssl rand -hex 16)"
    ADMIN_TOKEN="$(openssl rand -hex 12)"
    SECRET_KEY="$(openssl rand -hex 32)"
    read -r -p "Paste your FRED API key (free: https://fred.stlouisfed.org/docs/api/api_key.html): " FRED_KEY
    cat > .env <<EOF
DATABASE_URL=postgresql://${DB_USER}:${DB_PASS}@localhost:5432/${DB_NAME}
FRED_API_KEY=${FRED_KEY}
ADMIN_TOKEN=${ADMIN_TOKEN}
SECRET_KEY=${SECRET_KEY}
BACKFILL_START=2007-01-01
EOF
    chmod 600 .env
    echo "==> Wrote .env (admin token: ${ADMIN_TOKEN})"
else
    echo "==> Using existing .env"
fi

set -a; source .env; set +a
DB_PASS="$(python3 -c 'import os,urllib.parse as u; print(u.urlparse(os.environ["DATABASE_URL"]).password)')"

# --- 3. Database -------------------------------------------------------
echo "==> Creating database role and database"
sudo -u postgres psql -v ON_ERROR_STOP=1 <<EOF
DO \$\$
BEGIN
   IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${DB_USER}') THEN
      CREATE ROLE ${DB_USER} LOGIN PASSWORD '${DB_PASS}';
   ELSE
      ALTER ROLE ${DB_USER} WITH PASSWORD '${DB_PASS}';
   END IF;
END
\$\$;
EOF
if ! sudo -u postgres psql -lqt | cut -d '|' -f1 | grep -qw "$DB_NAME"; then
    sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
    echo "==> Loading schema"
    for f in db/init/*.sql; do
        echo "    $f"
        psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"
    done
else
    echo "==> Database $DB_NAME already exists — schema not reloaded"
fi

# --- 4. Python ---------------------------------------------------------
echo "==> Creating virtualenv"
python3 -m venv .venv
.venv/bin/pip install --upgrade pip -q
.venv/bin/pip install -r requirements.txt -q
mkdir -p logs

# --- 5. systemd --------------------------------------------------------
echo "==> Installing systemd units"
for unit in credit-tracker-loader.service credit-tracker-loader.timer credit-tracker-web.service; do
    sed -e "s#__APP_DIR__#${APP_DIR}#g" -e "s#__USER__#${RUN_USER}#g" \
        "deploy/${unit}" | sudo tee "/etc/systemd/system/${unit}" > /dev/null
done
sudo systemctl daemon-reload
sudo systemctl enable --now credit-tracker-loader.timer
sudo systemctl enable --now credit-tracker-web.service

# --- 6. First load -----------------------------------------------------
echo "==> Running first data load (full history, takes ~1 minute)"
sudo systemctl start credit-tracker-loader.service || true
journalctl -u credit-tracker-loader.service -n 20 --no-pager || true

echo
echo "Done!  Dashboard:  http://localhost:8000"
echo "       Admin page: http://localhost:8000/admin   (token is ADMIN_TOKEN in .env)"
echo "       Next loads: systemctl list-timers credit-tracker-loader.timer"
