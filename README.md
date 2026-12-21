# TaskFlow – Personal Task Management System

A small, dependency-light task manager built for a 1 vCPU / 1 GB RAM VM.

- **Backend:** Python FastAPI + SQLAlchemy
- **Database:** SQLite (single file, WAL mode)
- **Frontend:** plain HTML, CSS and vanilla JavaScript (no build step), served by FastAPI itself
- **Runs on:** `127.0.0.1:8000` (put Nginx in front for public access)

## Project structure

```
taskflow/
├── backend/app/
│   ├── main.py        # FastAPI app, routes, static file serving
│   ├── config.py      # env-based settings (data dir, CORS)
│   ├── database.py    # SQLAlchemy engine/session, SQLite pragmas
│   ├── models.py      # Task table
│   └── schemas.py     # Pydantic validation models
├── frontend/          # index.html, css/style.css, js/app.js
├── database/          # notes; local DB file lives in database/data/ (git-ignored)
├── deploy/
│   ├── taskflow.service       # systemd unit
│   └── nginx-taskflow.conf    # Nginx reverse proxy (port 80 -> 127.0.0.1:8000)
├── requirements.txt
└── .env.example
```

## Run locally

Requires Python 3.10+.

```bash
cd taskflow
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Open <http://127.0.0.1:8000>. Interactive API docs: <http://127.0.0.1:8000/docs>.
The database is created automatically at `database/data/taskflow.db`.

## Configuration (environment variables)

| Variable | Default | Purpose |
|---|---|---|
| `TASKFLOW_DATA_DIR` | `<project>/database/data` | Where `taskflow.db` is stored |
| `TASKFLOW_CORS_ORIGINS` | *(empty)* | Comma-separated allowed origins. Not needed: the UI is served from the same origin |

There are no secrets in this app. If you add any later, put them in `/etc/taskflow/taskflow.env` (not in git).

## API

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Health check (200 healthy, 503 if DB unreachable) |
| GET | `/api/tasks?status=&priority=` | List tasks (both filters optional) |
| GET | `/api/tasks/{id}` | Get one task |
| POST | `/api/tasks` | Create (`title` required; `description`, `priority`, `status`, `due_date` optional) |
| PUT | `/api/tasks/{id}` | Update; send only the fields to change (`due_date: null` clears it) |
| DELETE | `/api/tasks/{id}` | Delete (204) |
| GET | `/api/stats` | Counts: total, pending, in_progress, completed |

Values: `priority` ∈ `low|medium|high`; `status` ∈ `pending|in_progress|completed`; `due_date` is `YYYY-MM-DD`.
Errors: `404` unknown id, `422` invalid input (JSON body explains which field).

Quick test:

```bash
curl -s localhost:8000/health
curl -s -X POST localhost:8000/api/tasks -H 'Content-Type: application/json' \
     -d '{"title":"Write report","priority":"high","due_date":"2026-12-31"}'
curl -s localhost:8000/api/tasks
```

## Deploying to an Ubuntu VM (when you're ready)

The provided files assume: code in `/opt/taskflow`, a system user `taskflow`, data in `/var/lib/taskflow`.

```bash
# 1. Packages
sudo apt update && sudo apt install -y python3-venv nginx

# 2. Copy the project to /opt/taskflow (e.g. git clone or scp), then:
sudo useradd --system --home /opt/taskflow --shell /usr/sbin/nologin taskflow
cd /opt/taskflow
sudo python3 -m venv .venv
sudo .venv/bin/pip install -r requirements.txt
sudo chown -R root:root /opt/taskflow   # code is read-only for the service user

# 3. systemd (starts on boot, restarts on crash)
sudo cp deploy/taskflow.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now taskflow
sudo systemctl status taskflow
curl -s http://127.0.0.1:8000/health

# 4. Nginx
sudo cp deploy/nginx-taskflow.conf /etc/nginx/sites-available/taskflow
sudo ln -sf /etc/nginx/sites-available/taskflow /etc/nginx/sites-enabled/taskflow
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

Also open **inbound port 80** in the Azure Network Security Group. Logs: `journalctl -u taskflow -f`.
Reboot test: `sudo reboot`, then check `curl http://<vm-public-ip>/health`.

Backups: `sudo sqlite3 /var/lib/taskflow/taskflow.db ".backup '/home/$USER/taskflow-backup.db'"`.
