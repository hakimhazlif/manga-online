# Single-server deployment

One Ubuntu 24.04 LTS server, `www.onma.me`, a proxy or CDN in front that ends the visitor's TLS. nginx, the API, the
mail worker, Next.js, PostgreSQL and two Redis run as containers. Only nginx publishes ports (80 and 443).

This page builds the images on the server. To publish them to GHCR from another machine instead, and to import the
legacy data, follow the root [`README.md`](../README.md), sections 6 and 7.

All commands run from `deploy/`. To keep them short:

```sh
alias dc='docker compose -f docker-compose.prod.yml'
```

Service names: the API is `backend` (the frontend image has `http://backend:8500` built in), the mail worker is `worker`.

## First install

1. Install Docker Engine and the Compose plugin from
   [Docker's apt repository](https://docs.docker.com/engine/install/ubuntu/). `docker compose version` must show
   2.24.4 or newer. You also need `git` and `openssl`. Building the frontend on the server needs a few GB of free RAM
   or swap.
2. Clone the repository, then create the settings:

   ```sh
   cd manga-online/deploy
   scripts/setup.sh www.onma.me
   ```

   It writes `env/prod.env` and `env/backend.prod.env` with random secrets and a self-signed certificate in `certs/`.
   Existing files are left alone.

3. Fill in `EMAIL_FROM`, the `SMTP_*` values, and `OAUTH` configuration in `env/backend.prod.env` using these two commands:

   ```sh
   scripts/setup_smtp.sh
   scripts/setup_oauth.sh
   ```

Both scripts require `env/backend.prod.env` to exist, so make sure you run `scripts/setup.sh` first for initialize deployment. Afterward, you can run either script separately to configure or update its respective settings without affecting the other configuration.

4. Set up TLS and the proxy:

- Replace `certs/origin.crt` and `certs/origin.key` with your provider's origin certificate. The self-signed one is only accepted by a proxy that does not verify the origin.
- List your proxy's address ranges in `nginx/server.d/trusted-proxies.conf`. **Without them every visitor has the proxy's address and shares one rate limit.**
- Allow ports 80 and 443 only from the proxy, in your host's firewall. Docker's published ports bypass `ufw`.

5. Build and start:

   ```sh
   dc up -d --build --wait
   curl -k https://localhost/ready   # 200, "status":"ok"
   ```

The `migrate` service runs `prisma migrate deploy` once, before the API starts. API instances never run migrations.
To run them by hand: `dc run --rm migrate`.

### An empty database is not usable yet

The migrations create the tables but **no roles or permissions**, so sign-up and every permission check fail until the data is there. Restore the dump that you verified as described in README section 7, before opening the site.

### Uploaded files

Uploads are kept in the `media` volume. A new volume gets `img/manga`, `img/users` and `img/comments` from the image, so there is nothing to create by hand. To add the legacy images:

```sh
dc cp ./img/. backend:/app/apps/backend/public/img/
dc exec -u root backend chown -R node:node /app/apps/backend/public
```

## Updating

Each release gets its own Docker image tag (based on the Git commit), so previous images remain available for rollback.

The deployment script supports two modes:

| Mode | Command              | Description                                                                                                                                                                                        |
| ---- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1`  | `script/deploy.sh 1` | **Build images locally.** Builds Docker images from the latest source code. Use this for the first deployment or when you need to build images on the server.                                      |
| `2`  | `script/deploy.sh 2` | **Pull prebuilt images.** Downloads the corresponding Docker images from the registry. Use this for regular deployments when updated images have already been built and published to the registry. |

If no mode is provided, the script displays an interactive menu and asks you to choose.

### Deployment procedure

```sh
# Back up the database
script/save_db_backup.sh

# First deployment: build images locally
script/deploy.sh 1

# Or, for regular deployments: pull prebuilt images
script/deploy.sh 2
```

Always recreate `nginx` last. It resolves the addresses of `backend` and `frontend` when it starts, so recreating it after the application containers ensures it uses their current addresses. This also applies configuration changes.

With a single server, there may be a short interruption while containers are replaced.

## Rolling back

the `script/deploy.sh` puts the previous tag back in the three `*_IMAGE` values of `env/prod.env`, then:

```sh
dc up -d --no-deps --no-build --wait backend
dc up -d --no-deps --no-build worker
dc up -d --no-deps --no-build --wait frontend
dc up -d --no-deps --force-recreate --wait nginx
```

Migrations are not undone. If the old code cannot work with the new schema, restore the backup from before the update.
This **discards everything written since**:

```sh
dc stop backend worker
dc exec -T postgres sh -c 'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ~/manga-DATE.dump
dc start backend worker
```

Delete old images only when you no longer want to return to them: `docker image ls`, `docker image rm`.

## Logs and status

```sh
dc ps
dc logs -f --tail=100 backend worker
dc logs --since=1h nginx
dc logs backend | grep REQUEST_ID     # the X-Request-Id of a response; nginx prints it as id=
```

Each container keeps at most 5 log files of 10 MB. `GET /health` says the process answers; `GET /ready` checks the database, the queue Redis, the uploads folder and the cache.

Never run `dc down -v`: it deletes the database, the queue and the uploads.

## Environment variables

Both files stay on the server, readable only by you, and are never committed.

### `env/prod.env` (compose)

| Variable                                                                   | Meaning                                                                                                                                 |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_PORT`, `POSTGRES_PASSWORD`, `POSTGRES_DB`       | Database account. Letters, digits, `-` and `_` only. Used when the volume is created: changing them later does not change the database. |
| `REDIS_PASSWORD`, `CACHE_REDIS_PASSWORD`, `REDIS_PORT`, `CACHE_REDIS_PORT` | Queue Redis and cache Redis                                                                                                             |
| `BACKEND_IMAGE`, `BACKEND_MIGRATE_IMAGE`, `FRONTEND_IMAGE`                 | Image names with tags                                                                                                                   |
| `BACKEND_ENV_FILE`                                                         | `./env/backend.prod.env`                                                                                                                |
| `HTTP_PORT`, `HTTPS_PORT`                                                  | Published ports (default 80, 443)                                                                                                       |
| `FRONTEND_IGNORE_TYPE_ERRORS`                                              | `true` while the frontend has TypeScript errors, otherwise its image does not build                                                     |

### `env/backend.prod.env` (API and worker)

| Variable                                                                                                              | Meaning                                                                                     |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `CLIENT_URL`                                                                                                          | `https://www.onma.me`: CORS origin and the links in e-mails                                 |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_VERIFICATION_SECRET`                                                  | Token secrets, written by `setup.sh`                                                        |
| `JWT_ACCESS_EXPIRATION`, `JWT_REFRESH_EXPIRATION`, `JWT_VERIFICATION_EXPIRATION`, `JWT_RESET_PASSWORD_EXPIRATION`     | Token lifetimes                                                                             |
| `EMAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`                                              | Outgoing mail (required)                                                                    |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REDIRECT_URI` | Social sign-in; register the redirect URIs with Google and X                                |
| `LEGACY_ASSETS_URL`                                                                                                   | A host that still serves the old site's files. Not this domain.                             |
| `LOG_LEVEL`                                                                                                           | Default `info`                                                                              |
| `SHUTDOWN_DRAIN_SECONDS`                                                                                              | Delay between `/ready` failing and the API closing (default 5; compose allows 20 s to stop) |
| `SEARCH_RATE_LIMIT`, `DOWNLOAD_RATE_LIMIT`                                                                            | Requests per minute and address                                                             |

Compose sets `NODE_ENV`, `PORT`, `DATABASE_URL`, `REDIS_URL`, `CACHE_ENABLED` and `CACHE_REDIS_URL` itself.
The database pool settings (`DB_*` in `env/prod.env.example`) have working defaults; to change one, put it in
`env/backend.prod.env`.

## Limits of a proxy in front

The proxy applies its own limits before nginx does. Cloudflare, for example, accepts request bodies of [100 MB on Free and Pro plans](https://developers.cloudflare.com/workers/platform/limits/) and [waits about two minutes for a response](https://developers.cloudflare.com/fundamentals/reference/connection-limits/).
nginx allows 1 GB and 10 minutes for chapter uploads, so large chapters fail at such a proxy. Upload them through an address that bypasses it, or add chunked uploads to the application.
