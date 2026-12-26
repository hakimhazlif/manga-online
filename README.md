# Manga Online — Environment Setup and Deployment Guide

## 1. Project Overview

Manga Online is a monorepo containing the backend, frontend, shared contracts, and Docker configuration used to run the application in three separate environments: **development**, **test**, and **production**.

| Path                 | Contents                                                                                      |
| -------------------- | --------------------------------------------------------------------------------------------- |
| `apps/backend`       | Express API (workspace name `backend`)                                                        |
| `apps/frontend`      | Next.js application (workspace name `manga-online-frontend`)                                  |
| `packages/contracts` | Enums and types shared by both applications (`@manga-online/contracts`)                       |
| `deploy`             | Docker Compose configurations, environment files, Nginx configuration, and deployment scripts |

The workspace name is the `name` field of each `package.json`. The root scripts and both Dockerfiles select workspaces with `-w <name>`, so the names must agree everywhere.

## 2. Docker Architecture

Each application has a multi-stage Dockerfile:

- `apps/backend/Dockerfile` — targets `dev`, `migrate`, `runner`
- `apps/frontend/Dockerfile` — targets `dev`, `runner`

The three environments use the same general architecture but differ in how their containers are built, configured, and operated.

| Environment | Main services                                                                      | Image strategy                          | Data persistence                 | Access                  |
| ----------- | ---------------------------------------------------------------------------------- | --------------------------------------- | -------------------------------- | ----------------------- |
| Development | Backend, frontend, contracts watcher, PostgreSQL, Redis, Redis cache, Nginx        | Built locally using development targets | Named volumes                    | `http://localhost:8080` |
| Test        | Application services, PostgreSQL, Redis, Redis cache, Nginx, and migration service | Built locally using test configuration  | Verify test volume configuration | `http://localhost:8080` |
| Production  | Backend, frontend, PostgreSQL, Redis, Redis cache, Nginx                           | Prebuilt images pulled from GHCR        | Named volumes                    | Your production domain  |

### Shared architecture

All environments use the shared Compose files:

- `compose.base.yml`: Shared infrastructure and common service configuration.
- `compose.app.yml`: Application services and their common configuration.

Environment-specific overlays provide the differences:

- `compose.dev.yml`
- `compose.test.yml`
- `compose.prod.yml`

Service names are part of the contract between the files: `postgres`, `redis`, `redis-cache`, `backend` (port 8500), `frontend` (port 3000), `nginx`. The frontend image has `http://backend:8500` built into its rewrites, so do not rename `backend`.

Nginx is the public entry point. It routes requests to the appropriate service:

| Path            | Destination         |
| --------------- | ------------------- |
| `/api/`         | Backend             |
| `/socket.io/`   | Backend Socket.IO   |
| `/img/`         | Stored manga images |
| Everything else | Frontend            |

This allows the browser to communicate with a single origin instead of accessing the backend and frontend through separate public addresses.

**Note:** Environment-specific frontend configuration must be compatible with the image strategy. Next.js values declared through `next.config.js` `env` are build-time values, so verify that production-specific URLs are not accidentally embedded in a shared image.

## 3. Environment Configuration

Environment files are stored under `deploy/env`.

### 3.1 Create the environment files

Create the following files:

```text
deploy/
└── env/
    ├── dev.env
    ├── test.env
    ├── prod.env
    ├── backend.dev.env
    ├── backend.test.env
    └── backend.prod.env
```

The root environment files provide Compose-level configuration, such as image references and environment-specific settings.

The backend environment files contain application-level configuration.

Do not commit files containing real credentials or secrets to Git.

### 3.2 Compose-level variables (`dev.env`, `test.env`, `prod.env`)

| Variable                                                   | Purpose                                                                             |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`        | PostgreSQL credentials; the connection URLs are built from them                     |
| `REDIS_PASSWORD`                                           | Password of the queue Redis                                                         |
| `CACHE_REDIS_PASSWORD`                                     | Password of the cache Redis                                                         |
| `BACKEND_IMAGE`, `BACKEND_MIGRATE_IMAGE`, `FRONTEND_IMAGE` | Image names (dev and test: tags built locally; prod: GHCR images with a commit tag) |
| `BACKEND_ENV_FILE`                                         | Path of the backend env file, for example `./env/backend.prod.env`                  |
| `HTTP_PORT` (prod only, optional)                          | Host port published by Nginx (default `80`)                                         |

Passwords must be URL-safe (letters, digits, `-` and `_`), because they are placed inside connection URLs. `openssl rand -hex 32` produces a safe value.

### 3.3 Backend variables

Create the backend environment files and configure the following variables.

| variable                        | purpose                                   | prod (example)                                  | dev (example)                                  | test                       |
| ------------------------------- | ----------------------------------------- | ----------------------------------------------- | ---------------------------------------------- | -------------------------- |
| `CLIENT_URL`                    | Frontend URL                              | `https://www.domain.com`                        | `http://localhost:8080`                        | `http://localhost:8080`    |
| `JWT_ACCESS_SECRET`             | Access token signing secret               | `<production-secret>`                           | `<development-secret>`                         | `test_access_secret`       |
| `JWT_ACCESS_EXPIRATION`         | Access token expiration (minutes)         | `15`                                            | `15`                                           | `15`                       |
| `JWT_REFRESH_SECRET`            | Refresh token signing secret              | `<production-secret>`                           | `<development-secret>`                         | `test_refresh_secret`      |
| `JWT_REFRESH_EXPIRATION`        | Refresh token expiration (days)           | `10`                                            | `10`                                           | `1`                        |
| `JWT_VERIFICATION_SECRET`       | Email verification token signing secret   | `<production-secret>`                           | `<development-secret>`                         | `test_verification_secret` |
| `JWT_VERIFICATION_EXPIRATION`   | Verification token expiration (minutes)   | `10`                                            | `10`                                           | `10`                       |
| `JWT_RESET_PASSWORD_EXPIRATION` | Password reset token expiration (minutes) | `10`                                            | `10`                                           | `10`                       |
| `GOOGLE_CLIENT_ID`              | Google OAuth client ID                    | `<google-client-id>`                            | `<google-client-id>`                           | —                          |
| `GOOGLE_CLIENT_SECRET`          | Google OAuth client secret                | `<google-client-secret>`                        | `<google-client-secret>`                       | —                          |
| `GOOGLE_REDIRECT_URI`           | Google OAuth callback URL                 | `https://www.domain.com/oauth2/google/callback` | `http://localhost:8080/oauth2/google/callback` | —                          |
| `X_CLIENT_ID`                   | X OAuth client ID                         | `<x-client-id>`                                 | `<x-client-id>`                                | —                          |
| `X_CLIENT_SECRET`               | X OAuth client secret                     | `<x-client-secret>`                             | `<x-client-secret>`                            | —                          |
| `X_REDIRECT_URI`                | X OAuth callback URL                      | `https://www.domain.com/oauth2/x/callback`      | `http://localhost:8080/oauth2/x/callback`      | —                          |
| `EMAIL_FROM`                    | Sender email address                      | `<sender@example.com>`                          | `<sender@example.com>`                         | `test@example.com`         |
| `BREVO_HOST`                    | Brevo SMTP hostname                       | `smtp-relay.brevo.com`                          | `smtp-relay.brevo.com`                         | —                          |
| `BREVO_PORT`                    | Brevo SMTP port                           | `587`                                           | `587`                                          | —                          |
| `BREVO_USERNAME`                | Brevo SMTP username                       | `<brevo-username>`                              | `<brevo-username>`                             | —                          |
| `BREVO_PASSWORD`                | Brevo SMTP password/API key               | `<brevo-password>`                              | `<brevo-password>`                             | —                          |
| `LEGACY_ASSETS_URL`             | Legacy manga assets base URL              | `https://www.domain.com`                        | `https://www.onma.me`                          | `https://www.onma.me`      |
| `SEARCH_RATE_LIMIT`             | Maximum search requests allowed           | `<configured-limit>`                            | `<configured-limit>`                           | `1000`                     |
| `DOWNLOAD_RATE_LIMIT`           | Maximum download requests allowed         | `<configured-limit>`                            | `<configured-limit>`                           | `1000`                     |

`—` means that variable is not included

`DATABASE_URL`, `REDIS_URL`, `CACHE_REDIS_URL`, `NODE_ENV` and `PORT` are set by Compose; do not put them here.

`LEGACY_ASSETS_URL` is only used to redirect a cover that is not yet in the `media` volume to `<base>/uploads/manga/<slug>/cover/cover_250x350.jpg`. It must be a host that still serves the old files, **not** the new domain. Once the images are imported it no longer matters.

Register the production callback URLs (`GOOGLE_REDIRECT_URI`, `X_REDIRECT_URI`) in the Google and X developer consoles before launch.

**Security:** replace every placeholder with a real value. Never reuse production secrets in development or test.

## 4. Development Environment

Development runs the backend and frontend **in containers** built from the same Dockerfiles (`dev` targets), with the source mounted so edits reload at once. A watcher rebuilds `packages/contracts` when its source changes.

### 4.1 Start the development environment

From the `deploy` directory:

```bash
make dev-up
```

`make dev-up` builds the images, starts everything, applies the database migrations and waits until the services are healthy. Open `http://localhost:8080`. The database starts empty; section 7 explains how to fill it with the legacy data.

| Service      | Address                 |
| ------------ | ----------------------- |
| Site (Nginx) | `http://localhost:8080` |
| Backend API  | `http://127.0.0.1:8500` |
| PostgreSQL   | `127.0.0.1:5432`        |
| Redis        | `127.0.0.1:6379`        |
| Redis cache  | `127.0.0.1:6380`        |

All ports are bound to `127.0.0.1`. They are the standard ports, so stop any PostgreSQL or Redis already running on your machine

### 4.2 Start infrastructure only

To run the backend and frontend on the host (`npm run dev` at the root) and keep only the databases in Docker:

```bash
make dev-infra
```

### 4.3 Inspect logs

```bash
make dev-logs
```

### 4.4 Stop and reset

```bash
make dev-down
```

This stops and removes the Compose containers and network while retaining named volumes.

To reset the development environment, including its named volumes:

```bash
make dev-reset
```

**Warning:** this also deletes the development volumes, including the database.

### 4.5 Dump the development database

```bash
make dev-dump         # writes ~/manga-backups/dev-<date>.dump
```

## 5. Test Environment

The test stack runs the **production images**, built from this repository, with throwaway data. It is used for the backend e2e suite and for smoke tests. It uses only `env/test.env` and `env/backend.test.env` (committed, throwaway values) and never touches development or production data.

| Service      | Address          |
| ------------ | ---------------- |
| Site (Nginx) | `127.0.0.1:8080` |
| PostgreSQL   | `127.0.0.1:5433` |
| Redis        | `127.0.0.1:6381` |
| Redis cache  | `127.0.0.1:6382` |

### 5.1 Start

```bash
make test-up
```

### 5.2 Smoke tests

```bash
make test-smoke
```

It sends six HTTP checks (health, pages, API, images) through Nginx.

### 5.3 Stop and reset

```bash
make test-down
```

This runs `down -v`: containers, the `media` volume and everything else are removed. PostgreSQL and Redis are on tmpfs, so their data disappears whenever the containers stop.

**Important:** Confirm that the test Compose configuration uses isolated test volumes and does not reference development or production data.

## 6. Production Environment

Production uses prebuilt Docker images stored in GitHub Container Registry (GHCR).

The development machine builds and publishes the images. The production server pulls those images and runs the application.

The production deployment process is divided into two parts:

```
build machine ── docker push (write token) ──▶ ghcr.io/hakimhazlif/… ◀── docker pull (read token) ── server
```

| Image                                              | Built from                                  | Used for                                 |
| -------------------------------------------------- | ------------------------------------------- | ---------------------------------------- |
| `ghcr.io/hakimhazlif/manga-online-backend`         | `apps/backend/Dockerfile`, target `runner`  | the API                                  |
| `ghcr.io/hakimhazlif/manga-online-backend-migrate` | `apps/backend/Dockerfile`, target `migrate` | the one-shot `prisma migrate deploy` job |
| `ghcr.io/hakimhazlif/manga-online-frontend`        | `apps/frontend/Dockerfile`, target `runner` | Next.js                                  |

### 6.1 Configure GitHub Container Registry

GHCR does not require manually creating a registry. The first successful image push creates the corresponding package.

#### Step 1. Create a development GitHub token

1. Open GitHub → [Personal access tokens (classic)](https://github.com/settings/tokens).
2. Click **Generate new token → Generate new token (classic)**.
3. Create these two tokens:

|            | Write token (build machine)          | Read token (server)               |
| ---------- | ------------------------------------ | --------------------------------- |
| Note       | `Manga Online GHCR push`             | `Manga Online GHCR pull (server)` |
| Expiration | 90 days                              | 90 days                           |
| Scopes     | `write:packages` and `read:packages` | `read:packages` only              |

4. Select the following scopes:
   - `write:packages`
   - `read:packages`
5. Generate the token.

#### Step 2. Securely store the token

GitHub displays the generated token only once.

Store it in a password manager, such as Bitwarden, 1Password, or KeePassXC.

Suggested entry:

| Field    | Value                                                      |
| -------- | ---------------------------------------------------------- |
| Name     | Manga Online GHCR                                          |
| Username | Your GitHub username                                       |
| Password | Generated token                                            |
| URL      | `https://ghcr.io`                                          |
| Notes    | Image publishing token (`read:packages`, `write:packages`) |

Put a reminder in your calendar a week before the expiry. An expired token shows up as `unauthorized` on the next push or pull. To renew: create a new token, log in again (6.2 or 6.5), then delete the old token on the GitHub tokens page.

Never store this token in project environment files, source code, or the Git repository.

#### Step 3. Authenticate Docker

On your development machine, run:

```bash
read -rp "GitHub username: " GH_USER
read -rsp "GHCR token: " CR_PAT
echo

echo "$CR_PAT" | docker login ghcr.io \
  -u "$GH_USER" \
  --password-stdin

unset CR_PAT
```

Expected output:

```text
Login Succeeded
```

Docker stores the credentials using the configured credential store.

On Ubuntu, using the `pass` credential helper is recommended to encrypt stored credentials with GPG.

### 6.2 Build and publish Docker images

Commit your changes first. From `deploy/`:

```bash
make images PUSH=1
```

What it does:

- builds the three images with the repository root as context;
- uses the **short commit SHA** as the tag, for example `3f9a1c7e`, and refuses to push a tag ending in `-dirty` (uncommitted changes);
- pushes the three images and prints the tag to put in `env/prod.env`.

Useful options:

| Option                                        | When                                                                                                                       |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `REGISTRY=ghcr.io/<lowercase-user>`           | another account                                                                                                            |
| `TAG=v1.0.0`                                  | a name you choose instead of the commit SHA                                                                                |
| `PLATFORM=linux/amd64`                        | the server's CPU differs from the build machine's (compare `uname -m`); otherwise containers fail with `exec format error` |
| `SOURCE_URL=https://github.com/<user>/<repo>` | links the packages to the repository                                                                                       |

Without `PUSH=1`, `make images` only builds. The images are named:

```text
ghcr.io/hakimhazlif/manga-online-backend:TAG
ghcr.io/hakimhazlif/manga-online-backend-migrate:TAG
ghcr.io/hakimhazlif/manga-online-frontend:TAG
```

**Which tag?** Use the commit SHA. One SHA is one build forever: what runs in production is traceable to a commit, and a rollback is putting the previous SHA back. `latest` moves, so it is never used in production. To name a release, add a second tag to the same build instead of rebuilding:

```bash
for i in manga-online-backend manga-online-backend-migrate manga-online-frontend; do
  docker tag ghcr.io/hakimhazlif/$i:3f9a1c7e ghcr.io/hakimhazlif/$i:v1.0.0
  docker push ghcr.io/hakimhazlif/$i:v1.0.0
done
```

The first push creates each package as **private**; keep it private. Old versions pile up: delete the ones you will never roll back to (GitHub profile → Packages → the image → Package settings), and keep the last few.

### 6.3 Configure the production server

1. Install Docker Engine, the Compose plugin (`docker compose version` must show 2.24.4 or newer) and `make`.
2. Point the domain's DNS at the server and open ports 80 and 443 in the firewall.
3. **HTTPS is required.** The backend marks its auth cookies `secure` in production, and browsers drop them on plain HTTP, so login would not work. Nginx in this repository speaks HTTP only: put a TLS-terminating proxy in front of it (Caddy, Traefik, a host Nginx with Let's Encrypt, or a CDN). If the proxy runs on the same server it needs ports 80/443, so set `HTTP_PORT=8081` in `env/prod.env`, make the proxy forward to `127.0.0.1:8081`, and block 8081 in the firewall.
4. Copy the `deploy/` folder to the server. The compose files, `nginx/`, `scripts/` and the Makefile are all needed:

The production server needs permission to pull images, but it does not need permission to publish them.

Create a separate GitHub token for the production server with:

- `read:packages`

Store it securely and authenticate Docker on the production server:

```bash
read -rp "GitHub username: " GH_USER
read -rsp "GHCR token: " CR_PAT
echo

echo "$CR_PAT" | docker login ghcr.io \
  -u "$GH_USER" \
  --password-stdin

unset CR_PAT
```

Configure the production environment file:

```text
deploy/env/prod.env
```

Set its image variables to the exact package names and tags published in the previous step.

For example, using the corresponding variables defined in the Compose configuration:

```dotenv
BACKEND_IMAGE=ghcr.io/YOUR_GITHUB_USERNAME/manga-online-backend:YOUR_TAG
BACKEND_MIGRATE_IMAGE=ghcr.io/YOUR_GITHUB_USERNAME/manga-online-backend-migrate:YOUR_TAG
FRONTEND_IMAGE=ghcr.io/YOUR_GITHUB_USERNAME/manga-online-frontend:YOUR_TAG
```

The variable names above must match the actual variable names used in `compose.app.yml`.

Also create and configure `backend.prod.env` with the production application secrets and credentials.

### 6.4 Prepare the production server (once)

1. Install Docker Engine, the Compose plugin (`docker compose version` must show 2.24.4 or newer) and `make`.
2. Point the domain's DNS at the server and open ports 80 and 443 in the firewall.
3. **HTTPS is required.** The backend marks its auth cookies `secure` in production, and browsers drop them on plain HTTP, so login would not work. Nginx in this repository speaks HTTP only: put a TLS-terminating proxy in front of it (Caddy, Traefik, a host Nginx with Let's Encrypt, or a CDN). If the proxy runs on the same server it needs ports 80/443, so set `HTTP_PORT=8081` in `env/prod.env`, make the proxy forward to `127.0.0.1:8081`, and block 8081 in the firewall.
4. Copy the `deploy/` folder to the server. The compose files, `nginx/`, `scripts/` and the Makefile are all needed:

```bash
rsync -av --exclude 'env/*.env' deploy/ user@server:/opt/manga-online/deploy/
```

5. On the server create and lock the real env files:

```bash
cd /opt/manga-online/deploy
nano env/prod.env
nano env/backend.prod.env
chmod 600 env/prod.env env/backend.prod.env
```

Fill `prod.env` with required variables that shown in [Compose-level variables](#32-compose-level-variables)
Fill `backend.prod.env` with required variables that shown in [Backend variables](#33-backend-variables)

**Important:** Set the three image variables to the tag you published, all with the **same** tag:

```dotenv
BACKEND_IMAGE=ghcr.io/hakimhazlif/manga-online-backend:3f9a1c7e
BACKEND_MIGRATE_IMAGE=ghcr.io/hakimhazlif/manga-online-backend-migrate:3f9a1c7e
FRONTEND_IMAGE=ghcr.io/hakimhazlif/manga-online-frontend:3f9a1c7e
BACKEND_ENV_FILE=./env/backend.prod.env
```

6. Check the files: `make config-prod` must print `OK`.

### 6.5 Server: log in with the read token and pull

```bash
read -rp "GitHub username: " GH_USER
read -rsp "GHCR read token: " CR_PAT
echo

echo "$CR_PAT" | docker login ghcr.io -u "$GH_USER" --password-stdin

unset CR_PAT
```

On a server without a credential helper, run `chmod 600 ~/.docker/config.json`. The server token is read-only, so a leak cannot replace your images. Then, from `deploy/`:

```bash
make prod-pull
```

This pulls the exact versions named in `env/prod.env`. If it prints `denied` or `unauthorized`, see the troubleshooting table in section 11.

**First deployment only:** do [Migrating the Old Data to PostgreSQL (first deployment only)](<#7-migrating-the-old-data-to-postgresql-(first-deployment-only)>) **before** the first `make prod-up`. Later deployments go straight to section 8.

## 7. Migrating the Old Data to PostgreSQL (first deployment only)

The old PHP site kept its data in MySQL. The new application uses PostgreSQL with UUID keys. A one-time migration copies the data and gives every row a new UUID. You run it **on your own machine** into the development PostgreSQL, check the result, and then restore the verified dump on the production server. Do not migrate straight into production: its PostgreSQL publishes no port, and a failed run would leave half-migrated data there.

The scripts are `apps/backend/database/uploadToDatabase.ts` (`npm run seed:mysql`) and `apps/backend/src/adapters/prisma/migration/migrate.ts` (`npm run migrate:uuid`). How they work: `apps/backend/docs/data-migration.md`.

**Step 2: **

- The legacy SQL files must be in `database/legacy/`. They are **not in Git**.
  Run:

```bash
cd apps/backend/database
rsync -av createsAndInserts/ user@server:/opt/manga-online/apps/backend/database/createsAndInserts/
```

- set `MYSQL_DATABASE`, `MYSQL_USER`, and `MYSQL_PASSWORD` variable in `apps/backend/.env`
- Port 3306 and the container name `manga_online_mysql` must be free (the old `apps/backend/docker-compose.yml` uses both).
- Run `npm install` at the repository root.

**Step 1: start the legacy MySQL**

```bash
cd deploy
make legacy-up
```

**Step 2: start an empty development PostgreSQL.** The migration needs an empty database:

```bash
make dev-reset         # deletes ALL development data
make dev-infra         # PostgreSQL on 127.0.0.1:5432
```

<!-- ### 6.5 Start production

```bash
make prod-up
```

This starts the production Compose stack and waits for the configured services to become healthy.

### 6.6 Inspect production logs

```bash
make prod-logs
```

### 6.7 Stop production

```bash
make prod-down
```

This stops and removes the production containers and network. Named volumes are retained.

**Warning:** Do not use `docker compose down -v` in production unless you intentionally want to delete persistent data. -->

## 7. Deployment Workflow Summary

| Action                   | Machine     | Command                |
| ------------------------ | ----------- | ---------------------- |
| Build images             | Development | `make images`          |
| Build and publish images | Development | `make images PUSH=1`   |
| Authenticate with GHCR   | Production  | `docker login ghcr.io` |
| Pull production images   | Production  | `make prod-pull`       |
| Start production         | Production  | `make prod-up`         |
| Inspect production logs  | Production  | `make prod-logs`       |

Use the same Git commit tag for all images belonging to a deployment. This makes it easier to identify which source revision is running in production and to roll back to a previous version.

## 8. Important Operational Rules

- Never use production secrets in development or test environments.
- Never commit real credentials or tokens to Git.
- Use separate databases, Redis instances, and volumes for each environment.
- Use immutable Git commit tags for production images rather than relying on `latest`.
- Keep a backup of production PostgreSQL data and manga image storage.
- Do not delete production volumes when stopping or updating containers.
- Ensure database migrations are applied before the application starts using a new database schema.
- Keep the production server's GHCR credentials read-only.
- Verify image availability and configuration before deploying.
