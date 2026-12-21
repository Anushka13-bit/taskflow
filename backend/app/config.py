"""Runtime configuration, read from environment variables (no secrets in code)."""
import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]  # backend/app/config.py -> project root

DATA_DIR = Path(
    os.getenv("TASKFLOW_DATA_DIR", str(PROJECT_ROOT / "database" / "data"))
).expanduser().resolve()
DB_PATH = DATA_DIR / "taskflow.db"

FRONTEND_DIR = Path(
    os.getenv("TASKFLOW_FRONTEND_DIR", str(PROJECT_ROOT / "frontend"))
).resolve()

CORS_ORIGINS = [o.strip() for o in os.getenv("TASKFLOW_CORS_ORIGINS", "").split(",") if o.strip()]
