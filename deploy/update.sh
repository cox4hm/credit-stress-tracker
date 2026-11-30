#!/usr/bin/env bash
# =====================================================================
# Apply an updated version of the project to an existing install.
#   1. unzip the new version over the old folder:  unzip -o credit-stress-tracker.zip
#   2. cd credit-stress-tracker && bash deploy/update.sh
# Your .env and database are kept. Migrations are safe to re-run.
# =====================================================================
set -euo pipefail
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"
set -a; source .env; set +a

echo "==> Applying database migrations"
for f in db/migrations/*.sql; do
    echo "    $f"
    psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$f"
done

echo "==> Updating Python packages"
.venv/bin/pip install -r requirements.txt -q

echo "==> Loading any new series (full history for series with no data yet)"
.venv/bin/python -m app.loader --source update || true

echo "==> Restarting the web dashboard"
sudo systemctl restart credit-tracker-web.service
sleep 2
systemctl --no-pager --lines=0 status credit-tracker-web.service | head -3

echo
echo "Done. Refresh http://localhost:8000"
