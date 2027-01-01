#!/usr/bin/env sh
# setup.sh must be run before setup_oauth.sh. if you did not, the script will exit with an error.
set -eu
cd "$(dirname "$0")/.."
umask 077

source scripts/lib/helpers.sh

if [ ! -f env/backend.prod.env ]; then
  echo "Error: 'env/backend.prod.env' not found. Please run 'scripts/setup.sh' first."
  exit 1
fi

for name in GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GOOGLE_REDIRECT_URI X_CLIENT_ID X_CLIENT_SECRET X_REDIRECT_URI; do
  case "$name" in
    GOOGLE_REDIRECT_URI|X_REDIRECT_URI)
      enter_url_value env/backend.prod.env "$name"
      ;;
    *)
      enter_value env/backend.prod.env "$name"
      ;;
  esac
done