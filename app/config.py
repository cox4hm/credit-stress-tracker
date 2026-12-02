"""Configuration read from environment variables (see .env.example)."""
import os

DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://tracker:tracker@localhost:5432/credit_tracker"
)
# Optional. With a key the loader uses FRED's API; without one it downloads the
# same public CSV files the FRED website offers.
FRED_API_KEY = os.environ.get("FRED_API_KEY", "").strip()
if FRED_API_KEY.startswith("paste-"):
    FRED_API_KEY = ""
ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "")
SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-change-me")

# First date pulled for every series. 2000 covers the dot-com bust, 2008 and 2020.
BACKFILL_START = os.environ.get("BACKFILL_START", "2000-01-01")

# On normal daily runs, re-pull this many days so FRED revisions are picked up.
REVISION_WINDOW_DAYS = int(os.environ.get("REVISION_WINDOW_DAYS", "45"))

# Docker scheduler: local time (container TZ) to run the daily load, HH:MM.
SCHEDULE_AT = os.environ.get("SCHEDULE_AT", "08:15")

# Footer links
PORTFOLIO_URL = os.environ.get("PORTFOLIO_URL", "https://cox4hm.github.io/")
SOURCE_URL = os.environ.get("SOURCE_URL", "https://github.com/cox4hm/credit-stress-tracker")
