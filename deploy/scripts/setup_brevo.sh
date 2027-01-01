#!/usr/bin/env bash
# setup.sh must be run before setup_brevo.sh. if you did not, the script will exit with an error.
set -eu
cd "$(dirname "$0")/.."
umask 077

source scripts/lib/helpers.sh

if [ ! -f env/backend.prod.env ]; then
  echo "Error: 'env/backend.prod.env' not found. Please run 'scripts/setup.sh' first."
  exit 1
fi


for name in EMAIL_FROM BREVO_HOST BREVO_PORT BREVO_USERNAME BREVO_PASSWORD; do
  case "$name" in
    EMAIL_FROM)
      enter_email_value env/backend.prod.env "$name"
      ;;
    BREVO_PORT)
      enter_port_value env/backend.prod.env "$name"
      ;;
    *)
      enter_value env/backend.prod.env "$name"
      ;;
  esac
done