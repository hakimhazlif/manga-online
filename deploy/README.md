# Manga Online deploy

Docker Compose files and the nginx configuration for dev, test and prod. The root `README.md` explains how to use them; this file describes the contents.

```
deploy/
├── compose.base.yml     Postgres, Redis (queue), Redis (cache): the same in every environment
├── compose.app.yml      migrate job, backend, mail worker, frontend, nginx: the same wiring in every environment
├── compose.dev.yml      dev: builds the dev targets, mounts the source, contracts watcher, published ports
├── compose.test.yml     test: builds the runner targets, tmpfs data
├── compose.prod.yml     prod: builds or pulls the images, memory and log limits, the published ports
├── docker-compose.prod.yml  prod in one file: docker compose -f docker-compose.prod.yml up -d --build --wait
├── nginx/templates/     one nginx configuration for all environments
├── nginx/server.d/      prod only: the TLS listener and the trusted proxy addresses
├── nginx/snippets/      shared security headers
├── certs/               prod only: origin.crt and origin.key (not in Git)
├── env/                 env templates (see the root README)
├── scripts/smoke.sh     HTTP checks against a running stack
├── scripts/setup.sh     first install: env files with random secrets, a self-signed certificate
└── Makefile             shortcuts: dev-*, test-*, prod-*, images, config
```

Installing and updating a server: [`docs/deployment.md`](../docs/deployment.md).

Run every command from this directory. `make config` renders all three environments to catch YAML and variable errors without starting anything.

Service names are part of the contract between the files: `postgres`, `redis`, `redis-cache`, `backend` (port 8500), `worker`, `frontend` (port 3000), `nginx`. The frontend image has `http://backend:8500` built into its rewrites, so do not rename `backend`.

nginx routing (`nginx/templates/default.conf.template`):

- `/api/` and `/socket.io/` go to the backend
- `/img/` is served from the read-only `media` volume; a missing file falls back to the backend
- `/_next/static/` and everything else go to the frontend

Start order: Postgres and Redis healthy, then `migrate` (runs `prisma migrate deploy` once), then `backend`, then `frontend`, then `nginx`. The `worker` starts after `migrate` and the two Redis, independently of the `backend`.

The `worker` sends the queued e-mails; it is the backend image started with `node dist/worker.js`. Restart it alone with `docker compose ... restart worker`. In dev it is off (profile `separate-worker`) because the backend runs the worker itself.
