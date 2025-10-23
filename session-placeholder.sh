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

if [[ ! -f "${SESSION_CONFIG_PATH}" ]]; then
  echo "$(timestamp) missing_config pid=$$ path=${SESSION_CONFIG_PATH}" >> "${LOG_FILE}"
  exit 1
fi

read_config_value() {
  local key=$1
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

SESSION_PORT_FROM_CONFIG="$(read_config_value port || true)"
SESSION_OWNER_FROM_CONFIG="$(read_config_value owner || true)"

if [[ -n "${SESSION_PORT_FROM_CONFIG}" ]]; then
  SESSION_PORT="${SESSION_PORT_FROM_CONFIG}"
fi

if [[ -n "${SESSION_OWNER_FROM_CONFIG}" ]]; then
  SESSION_OWNER="${SESSION_OWNER_FROM_CONFIG}"
fi

if [[ "${SESSION_PORT}" == "unknown" ]]; then
  echo "$(timestamp) invalid_config pid=$$ path=${SESSION_CONFIG_PATH}" >> "${LOG_FILE}"
  exit 1
fi

echo "$(timestamp) start pid=$$ owner=${SESSION_OWNER} port=${SESSION_PORT} config=${SESSION_CONFIG_PATH}" >> "${LOG_FILE}"

cleanup() {
  echo "$(timestamp) stop pid=$$ owner=${SESSION_OWNER} port=${SESSION_PORT}" >> "${LOG_FILE}"
}

trap cleanup EXIT INT TERM

while true; do
  sleep 60
done
