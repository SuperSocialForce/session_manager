#!/usr/bin/env bash
set -euo pipefail

SESSION_ID="${SESSION_ID:-unknown}"
SESSION_OWNER="${SESSION_OWNER:-unknown}"
SESSION_PORT="${SESSION_PORT:-unknown}"
SESSION_CONFIG_PATH="${SESSION_CONFIG_PATH:-$(dirname "$0")/config.json}"
LOG_DIR="${SESSION_LOG_DIR:-./session_logs}"
mkdir -p "${LOG_DIR}"
LOG_FILE="${SESSION_LOG_FILE:-${LOG_DIR}/session-${SESSION_ID}.log}"

timestamp() {
  date +"%Y-%m-%dT%H:%M:%S%z"
}

read_config_value() {
  local key=$1
  if [[ ! -f "${SESSION_CONFIG_PATH}" ]]; then
    return 1
  fi
  node -e "
    const fs = require('fs');
    try {
      const keyArg = process.argv[2];
      const filePath = process.argv[3];
      const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const value = data[keyArg];
      if (value !== undefined && value !== null) {
        process.stdout.write(String(value));
      }
    } catch (error) {
      process.stderr.write(error.message);
      process.exitCode = 1;
    }
  " "${key}" "${SESSION_CONFIG_PATH}"
}

PORT_FROM_ARG=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    -p|--port)
      if [[ $# -lt 2 ]]; then
        echo "$(timestamp) missing_port_value pid=$$" >> "${LOG_FILE}"
        exit 1
      fi
      shift
      PORT_FROM_ARG="$1"
      ;;
    --)
      shift
      break
      ;;
    *)
      echo "$(timestamp) unknown_option pid=$$ option=$1" >> "${LOG_FILE}"
      exit 1
      ;;
  esac
  shift
done

if [[ -z "${PORT_FROM_ARG}" ]]; then
  echo "$(timestamp) missing_port_argument pid=$$" >> "${LOG_FILE}"
  exit 1
fi

if ! [[ "${PORT_FROM_ARG}" =~ ^[0-9]+$ ]]; then
  echo "$(timestamp) invalid_port_argument pid=$$ value=${PORT_FROM_ARG}" >> "${LOG_FILE}"
  exit 1
fi

SESSION_PORT="${PORT_FROM_ARG}"

if [[ ! -f "${SESSION_CONFIG_PATH}" ]]; then
  echo "$(timestamp) config_unavailable pid=$$ path=${SESSION_CONFIG_PATH}" >> "${LOG_FILE}"
else
  SESSION_OWNER_FROM_CONFIG="$(read_config_value owner || true)"
  if [[ -n "${SESSION_OWNER_FROM_CONFIG}" ]]; then
    SESSION_OWNER="${SESSION_OWNER_FROM_CONFIG}"
  fi
fi

echo "$(timestamp) start pid=$$ owner=${SESSION_OWNER} port=${SESSION_PORT} source=cli" >> "${LOG_FILE}"

cleanup() {
  echo "$(timestamp) stop pid=$$ owner=${SESSION_OWNER} port=${SESSION_PORT}" >> "${LOG_FILE}"
}

trap cleanup EXIT INT TERM

while true; do
  sleep 60
done
