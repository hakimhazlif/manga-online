#!/usr/bin/env sh
# First install: creates env/prod.env, env/backend.prod.env and a self-signed certificate.
# Existing files are left alone. Usage, from anywhere: deploy/scripts/setup.sh [domain]
set -eu
cd "$(dirname "$0")/.."
DOMAIN="${1:-www.onma.me}"
umask 077

source scripts/lib/helpers.sh

if [ ! -f env/prod.env ]; then
  cp env/prod.env.example env/prod.env

  echo "Enter database credentials:"
  for name in POSTGRES_USER POSTGRES_DB; do
    enter_value env/prod.env "$name"
  done

  # Database and Redis ports
  echo "Enter database and Redis ports (numeric values):"
  for name in POSTGRES_PORT REDIS_PORT REDIS_CACHE_PORT; do
    enter_port_value env/prod.env "$name"
  done

  # Automatically generate secrets for database and Redis passwords
  for name in POSTGRES_PASSWORD REDIS_PASSWORD CACHE_REDIS_PASSWORD; do
    set_value env/prod.env "$name" "$(secret)"
  done

  # Database pool and timeout settings
  echo "Enter database pool and timeout settings (numeric values):"
  echo "DB_POOL_MAX (count of connections in the pool, 10-100):"
  enter_numeric_range_value env/prod.env DB_POOL_MAX 10 100
  echo "DB_CONNECT_TIMEOUT_MS (miliseconds, 1000-30000):"
  enter_numeric_range_value env/prod.env DB_CONNECT_TIMEOUT_MS 1000 30000
  echo "DB_IDLE_TIMEOUT_MS (miliseconds, 10000-60000):"
  enter_numeric_range_value env/prod.env DB_IDLE_TIMEOUT_MS 10000 60000
  echo "DB_STATEMENT_TIMEOUT_MS (miliseconds, 5000-30000):"
  enter_numeric_range_value env/prod.env DB_STATEMENT_TIMEOUT_MS 5000 30000

  echo "created env/prod.env"
fi

if [ ! -f env/backend.prod.env ]; then
  cp env/backend.prod.env.example env/backend.prod.env
  sed -i "s|www.onma.me|$DOMAIN|g" env/backend.prod.env

  for name in JWT_ACCESS_SECRET JWT_REFRESH_SECRET JWT_VERIFICATION_SECRET; do
    set_value env/backend.prod.env "$name" "$(secret)"
  done
  echo "created env/backend.prod.env: fill in OAUTH settings, EMAIL_FROM, BREVO_* using setup_oauth.sh, setup_brevo.sh "
fi

if [ ! -f certs/origin.crt ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj "/CN=$DOMAIN" \
    -addext "subjectAltName=DNS:$DOMAIN" -keyout certs/origin.key -out certs/origin.crt 2>/dev/null
  echo "created a self-signed certificate in certs/ (replace it with your provider's origin certificate)"
fi
