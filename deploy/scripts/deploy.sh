
#!/usr/bin/env bash

set -euo pipefail

DEPLOY_MODE="${1:-}"

if [[ "$DEPLOY_MODE" != "1" && "$DEPLOY_MODE" != "2" ]]; then
    echo "Select deployment mode:"
    echo "1) First-time deployment: Build Docker images locally."
    echo "   Use this when setting up the server or building images from source."
    echo
    echo "2) Regular deployment: Pull prebuilt Docker images."
    echo "   Use this when updated images have already been published to the registry."
    echo

    read -rp "Choose deployment mode [1/2]: " DEPLOY_MODE
fi

case "$DEPLOY_MODE" in
    1)
        BUILD_MODE=true
        ;;
    2)
        BUILD_MODE=false
        ;;
    *)
        echo "Error: Invalid choice. Please select 1 or 2." | tee -a "$LOG_FILE" >&2
        exit 1
        ;;
esac

MAIN_DIR="$HOME/var/www/manga-online"
ENV_FILE="$MAIN_DIR/deploy/env/prod.env"
LOG_DIR="$HOME/var/logs/manga-online"
LOG_FILE="$LOG_DIR/deploy.log"

mkdir -p "$LOG_DIR"

if [[ ! -d "$MAIN_DIR" ]]; then
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Error: Directory $MAIN_DIR does not exist yet." | tee -a "$LOG_FILE" >&2
    echo "Clone the repository first in $HOME/var/www/ directory." | tee -a "$LOG_FILE" >&2
    exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
    echo "Error: Environment file $ENV_FILE does not exist." | tee -a "$LOG_FILE" >&2
    exit 1
fi

exec 2> >(tee -a "$LOG_FILE" >&2)

# Move to deployment root.
cd "$MAIN_DIR"

PREVIOUS_TAG=$(grep '^BACKEND_IMAGE=' "$ENV_FILE" | sed 's/.*://')

# Rollback if any deployment command fails.
rollback() {
    echo "Deployment failed. Rolling back to tag: $PREVIOUS_TAG" | tee -a "$LOG_FILE" >&2

    sed -i -E \
      "s#^((BACKEND|BACKEND_MIGRATE|FRONTEND)_IMAGE=.*):[^:/]*\$#\1:$PREVIOUS_TAG#" \
      "$ENV_FILE"

    dc up -d --no-deps --wait backend
    dc up -d --no-deps worker
    dc up -d --no-deps --wait frontend
    dc up -d --no-deps --force-recreate --wait nginx

    dc stop backend worker
    dc exec -T postgres sh -c 'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < ~/manga-DATE.dump
    dc start backend worker

    echo "Rollback completed." | tee -a "$LOG_FILE"
}

trap 'rollback' ERR

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Deployment started:" | tee -a "$LOG_FILE"

git pull
echo "==> Latest changes pulled."  | tee -a "$LOG_FILE"

TAG=$(git rev-parse --short HEAD)
grep '_IMAGE=' "$ENV_FILE"
sed -i -E \
  "s#^((BACKEND|BACKEND_MIGRATE|FRONTEND)_IMAGE=.*):[^:/]*\$#\1:$TAG#" \
  "$ENV_FILE"
echo "==> Docker images Updated to tag: $TAG" | tee -a "$LOG_FILE"

if [[ "$BUILD_MODE" == true ]]; then
    dc build
    echo "==> Docker images built successfully." | tee -a "$LOG_FILE"
else
    dc pull
    echo "==> Latest Docker images pulled successfully." | tee -a "$LOG_FILE"
fi

dc run --rm migrate
echo "==> Database migrations completed." | tee -a "$LOG_FILE"

dc up -d --no-deps --wait backend
echo "==> Backend image Restarted" | tee -a "$LOG_FILE"

dc up -d --no-deps worker
echo "==> Worker image Restarted" | tee -a "$LOG_FILE"

dc up -d --no-deps --wait frontend
echo "==> Frontend image Restarted" | tee -a "$LOG_FILE"

dc up -d --no-deps --force-recreate --wait nginx
echo "==> NGINX image Restarted" | tee -a "$LOG_FILE"

trap - ERR

echo "Deployment completed successfully!" | tee -a "$LOG_FILE"
