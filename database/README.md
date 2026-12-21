# database/

SQLite needs no server. The database file (`taskflow.db`) is created automatically on first start.

- Local development: `database/data/taskflow.db` (git-ignored)
- Production (systemd): `/var/lib/taskflow/taskflow.db` (set via `TASKFLOW_DATA_DIR`)

Schema is defined in `backend/app/models.py` and created by `Base.metadata.create_all()` at startup.

Back up with: `sqlite3 /var/lib/taskflow/taskflow.db ".backup '/home/azureuser/taskflow-backup.db'"`
