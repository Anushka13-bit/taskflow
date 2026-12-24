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
│   ├── taskflow.service       # example systemd unit
│   └── nginx-taskflow.conf    # Nginx reverse proxy (port 80 -> 127.0.0.1:8000)
├── .github/workflows/deploy.yml   # push to main redeploys the VM
├── Dockerfile
├── docker-compose.yml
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

## Deployment on the Azure VM

This is the record of how TaskFlow was put on the Azure VM on 21 Dec 2026, in the order it actually happened: a normal Python process under systemd, then a Docker container, then an automatic deploy on every push to `main`.

The VM is named `my-vm`. SSH in as `azureuser@172.198.57.191`. It is a small Ubuntu machine (1 vCPU, 1 GB RAM). Azure only needs inbound port **80** open for the website. The app itself never listens on the public internet.

One thing stays true through all three stages. The page and the API are the same program. FastAPI serves `frontend/` (the HTML, CSS, and JavaScript) and the `/api` routes from one process on port 8000. There is no separate frontend deploy. Nginx, which was installed in the first stage and left in place afterwards, accepts public traffic on port 80 and forwards it to `127.0.0.1:8000`.

**What is running now.** The systemd service is disabled. A container named `taskflow` is started by Docker Compose. GitHub Actions rebuilds the image and restarts that container whenever `main` is pushed. Tasks are stored in `/var/lib/taskflow/taskflow.db` on the VM, outside the container, so a redeploy keeps the data. Open http://172.198.57.191/ for the page, http://172.198.57.191/docs for the API docs, and http://172.198.57.191/health for a one-line health check.

### 1. First deployment: systemd

The goal of this stage was the smallest thing that would keep the app running after I logged out, and bring it back if it crashed.

The project was copied to `/home/azureuser/taskflow`. Dependencies were installed into a virtualenv at `~/taskflow/venv`, so the app used its own packages and not whatever Python happened to be on the VM. Uvicorn, the server that runs FastAPI, was started from `backend/` because that is the folder that contains the `app` package.

systemd is Ubuntu's service manager. A unit file at `/etc/systemd/system/taskflow.service` tells it who to run as, which directory to start in, and which command to execute. `Restart=always` means a crash starts the process again. `enable` means a reboot starts it too.

```ini
[Unit]
Description=TaskFlow Python Application
After=network.target

[Service]
User=azureuser
WorkingDirectory=/home/azureuser/taskflow/backend
Environment="PATH=/home/azureuser/taskflow/venv/bin"
ExecStart=/home/azureuser/taskflow/venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
Restart=always

[Install]
WantedBy=multi-user.target
```

`--host 127.0.0.1` is deliberate. The Python process only accepts connections from the VM itself. The public entry point is Nginx.

The commands for this stage, run on the VM. The unit file above is pasted into the editor in the middle step.

```bash
cd ~/taskflow
python3 -m venv venv                          # private package folder for this app
venv/bin/pip install -r requirements.txt
sudo nano /etc/systemd/system/taskflow.service
sudo systemctl daemon-reload                  # make systemd read the new file
sudo systemctl enable --now taskflow          # start now and on every boot
journalctl -u taskflow -f                     # watch the logs
```

The first attempt failed, and systemd kept retrying until it gave up. `journalctl -u taskflow` said `Could not import module "main"`. The unit had asked Uvicorn for `main:app`. This project has no `main.py` in `backend/`. The module is `app.main`, and the object inside it is `app`, so the command has to be `app.main:app` with the working directory set to `backend/`. After that edit, at 7:38 IST, the journal showed Uvicorn listening on `127.0.0.1:8000`.

The VM was still invisible from a browser, because nothing was listening on port 80. Nginx was installed as a reverse proxy: the browser talks to Nginx, and Nginx talks to Uvicorn. The site file is `/etc/nginx/sites-available/taskflow`, with a symlink in `sites-enabled`. It listens on port 80 and proxies every path to `http://127.0.0.1:8000`, passing the original host and client address along so the app can see who called it.

```bash
sudo apt install -y nginx
sudo cp deploy/nginx-taskflow.conf /etc/nginx/sites-available/taskflow
sudo ln -sf /etc/nginx/sites-available/taskflow /etc/nginx/sites-enabled/taskflow
sudo rm -f /etc/nginx/sites-enabled/default   # remove the Nginx welcome page
sudo nginx -t && sudo systemctl reload nginx  # check the config, then apply it
```

At 7:49 IST a request from the public internet reached `/docs` and got a 200. At 7:55 IST `GET /` returned 200. That second request is the TaskFlow page, which is how the frontend first went live: the same systemd process that serves the API also serves `frontend/index.html`, `css/style.css`, and `js/app.js`.

Logs for this stage are `journalctl -u taskflow -f`. The unit file is still on the VM. It is disabled, so a reboot will not start it.

### 2. Second deployment: Docker

systemd worked, but every future machine would need the same virtualenv, the same unit file, and the same working directory. Docker packages the Python version, the installed libraries, the backend, and the frontend into one image, so the VM only has to run that image.

Docker was installed from Ubuntu's `docker.io` package. Getting the daemon to stay up took a detour. Ubuntu starts `dockerd` through a socket: the `docker.socket` unit is what actually opens the listener, and `docker.service` is triggered by it. After a restart the service came up on its own, found no socket, and exited with `no sockets found via socket activation`. Enabling `docker.socket`, clearing the failed state, and restarting `docker` fixed it. `sudo docker run hello-world` then printed `Hello from Docker!`, which confirmed the daemon could pull and run an image.

```bash
sudo apt install -y docker.io
sudo systemctl enable --now docker.socket
sudo systemctl reset-failed docker
sudo systemctl restart docker
sudo docker run hello-world
```

The TaskFlow image was built on the VM, in `~/taskflow`, with `sudo docker build -t taskflow:latest .`. The Dockerfile starts from Python 3.12, installs `requirements.txt`, and copies `backend/` and `frontend/` into the image. The build took about 18 seconds and produced an image of about 240 MB.

Port 8000 was still held by the systemd process, so that service was stopped first. The container was then started in the background, named `taskflow`, with `--restart unless-stopped` so Docker brings it back after a reboot. The port mapping was `127.0.0.1:8000:8000`: the container's port 8000 is reachable only from the VM, and Nginx continues to be the public front door. Nothing about the website's address changed.

The container log showed `Application startup complete`. A request to `127.0.0.1:8000` came back with `server: uvicorn`. A request to `127.0.0.1` (port 80) came back with `Server: nginx/1.24.0`. Both were 200, which means Nginx was still proxying and the container was the thing behind it.

systemd was then disabled. If it had stayed enabled, a reboot would have started the old Python process, grabbed port 8000, and the container would have failed to bind. From this point the container is the app. Later container logs showed `GET /health` returning 200 and `POST /api/tasks` returning 201, so the page, the health check, and creating a task all worked through the container.

The switch from systemd to the container, in order:

```bash
cd ~/taskflow
sudo docker build -t taskflow:latest .
sudo systemctl stop taskflow                  # free port 8000
sudo docker run -d --name taskflow --restart unless-stopped \
     -p 127.0.0.1:8000:8000 taskflow:latest
sudo docker logs taskflow
sudo systemctl disable taskflow               # do not start the old process on reboot
```

One gap in this stage: the `docker run` command did not mount a folder for the database. SQLite lived inside the container's own filesystem. Replacing the container would have thrown the tasks away. The next stage fixes that.

### 3. Third deployment: GitHub Actions

Building on the VM meant SSH-ing in, copying files, and running Docker by hand after every change. The VM is also too small to be a comfortable build machine. GitHub Actions moves the build to GitHub's runners and leaves the VM with only the finished image.

The workflow is `.github/workflows/deploy.yml`. It runs on every push to `main`, and it can also be started by hand with **Run workflow** on the Actions tab. The steps, in plain terms:

1. GitHub checks out the commit.
2. It builds `taskflow:latest` for `linux/amd64`, which is the VM's architecture. The image includes the backend and the frontend.
3. It connects over SSH using three repository secrets: `VM_HOST` (`172.198.57.191`), `VM_USER` (`azureuser`), and `VM_SSH_KEY` (the private key from `~/.ssh/my-vm_key.pem`). The key is stored with Unix line endings.
4. It copies `docker-compose.yml` to `~/taskflow` and writes a `.env` there. That file tells Compose to publish `127.0.0.1:8000:8000` and to store the database in `/var/lib/taskflow` on the host.
5. It streams the image to the VM (`docker save` piped into `docker load`), removes any old container named `taskflow`, and runs `docker compose up`. Compose recreates the container from the new image and attaches the host folder `/var/lib/taskflow` at `/data` inside the container. The user inside the image is uid 10001, so that folder is owned by uid 10001. The workflow then curls `/health` and fails the job if the app does not answer.

A normal update is a commit on `main` and a push. The run is listed at <https://github.com/Anushka13-bit/taskflow/actions>. When it is green, http://172.198.57.191/ is serving that commit, page and API together.

The first automatic run built the image and loaded it onto the VM, then stopped. Compose refused to create the container because the name `taskflow` was already taken by the container from the manual `docker run`. The workflow now deletes that name before starting Compose, so a hand-started container cannot block the next deploy.

The second run never reached Docker. The runner could not read the SSH key (`error in libcrypto`, then `Permission denied`). The `.pem` file on the laptop uses Windows CRLF line endings, and the runner's OpenSSH rejected the key. The secret was saved again with normal Unix newlines, and the workflow strips any remaining `\r` before it writes the key file.

The third run, at about 8:13 IST, finished in 48 seconds. `curl http://172.198.57.191/health` returned `{"status":"healthy","database":"ok","version":"1.0.0"}`. The container was `Up (healthy)` with `127.0.0.1:8000->8000/tcp`. That is the deploy that made GitHub Actions the way this app is updated.

To back up the tasks:

```bash
sudo sqlite3 /var/lib/taskflow/taskflow.db ".backup '/home/azureuser/taskflow-backup.db'"
```
