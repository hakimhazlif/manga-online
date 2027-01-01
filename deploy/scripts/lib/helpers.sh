#!/usr/bin/env bash

# --------------------------------------------------
# Environment file helpers
# --------------------------------------------------

set_value() {
  local file="$1"
  local key="$2"
  local value="$3"

  if [[ ! -f "$file" ]]; then
    echo "Error: File '$file' does not exist." >&2
    return 1
  fi

  # Escape special characters in the sed replacement.
  value="${value//\\/\\\\}"
  value="${value//&/\\&}"
  value="${value//|/\\|}"

  if grep -q "^${key}=" "$file"; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$file"
  else
    printf '%s=%s\n' "$key" "$value" >> "$file"
  fi
}

secret() {
  openssl rand -hex 32
}

# --------------------------------------------------
# General input
# --------------------------------------------------

enter_value() {
  local file="$1"
  local key="$2"
  local value

  read -r -s -p "Enter ${key}: " value
  echo

  if [[ -z "$value" ]]; then
    echo "Error: ${key} cannot be empty." >&2
    return 1
  fi

  set_value "$file" "$key" "$value"
}

# --------------------------------------------------
# Numeric validation
# --------------------------------------------------

enter_numeric_range_value() {
  local file="$1"
  local key="$2"
  local min="$3"
  local max="$4"
  local value
  local number

  while true; do
    read -r -p "Enter ${key} (${min}-${max}): " value

    if [[ ! "$value" =~ ^[0-9]+$ ]]; then
      echo "Error: ${key} must contain only numbers." >&2
      continue
    fi

    # Avoid arithmetic overflow and leading-zero issues.
    if (( ${#value} > 9 )); then
      echo "Error: ${key} is outside the allowed range." >&2
      continue
    fi

    number=$((10#$value))

    if (( number < min || number > max )); then
      echo "Error: ${key} must be between ${min} and ${max}." >&2
      continue
    fi

    break
  done

  set_value "$file" "$key" "$number"
}

enter_port_value() {
  local file="$1"
  local key="$2"

  enter_numeric_range_value "$file" "$key" 1 65535
}

# --------------------------------------------------
# URL validation
# --------------------------------------------------

enter_url_value() {
  local file="$1"
  local key="$2"
  local value

  # Accept HTTP/HTTPS URLs with a hostname and optional port/path.
  local url_regex='^https?://([a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?)(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'

  while true; do
    read -r -p "Enter ${key}: " value

    if [[ -z "$value" ]]; then
      echo "Error: ${key} cannot be empty." >&2
      continue
    fi

    if [[ ! "$value" =~ $url_regex ]]; then
      echo "Error: ${key} must be a valid HTTP or HTTPS URL." >&2
      continue
    fi

    # Validate an explicitly supplied port.
    if [[ "$value" =~ :([0-9]{1,5})(/|\\?|#|$) ]]; then
      local port="${BASH_REMATCH[1]}"

      if (( 10#$port < 1 || 10#$port > 65535 )); then
        echo "Error: URL port must be between 1 and 65535." >&2
        continue
      fi
    fi

    break
  done

  set_value "$file" "$key" "$value"
}

# --------------------------------------------------
# Email validation
# --------------------------------------------------

enter_email_value() {
  local file="$1"
  local key="$2"
  local value

  # Basic email validation.
  local email_regex='^[a-zA-Z0-9.!#$%&'\''*+/=?^_`{|}~-]+@[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+$'

  while true; do
    read -r -p "Enter ${key}: " value

    if [[ -z "$value" ]]; then
      echo "Error: ${key} cannot be empty." >&2
      continue
    fi

    if [[ ! "$value" =~ $email_regex ]]; then
      echo "Error: ${key} must be a valid email address." >&2
      continue
    fi

    break
  done

  set_value "$file" "$key" "$value"
}