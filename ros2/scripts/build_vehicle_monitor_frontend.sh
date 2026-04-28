#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WS_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)
FRONTEND_DIR="${WS_DIR}/src/vehicle_remote_monitor/frontend"

if [[ ! -d "${FRONTEND_DIR}" ]]; then
  echo "未找到前端工程目录：${FRONTEND_DIR}"
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "未找到 npm，请先安装 Node.js/npm 后再执行前端构建。"
  exit 1
fi

cd "${FRONTEND_DIR}"

if [[ -f package-lock.json ]]; then
  npm ci
else
  npm install
fi

npm run build

echo "前端构建完成，静态产物目录：${WS_DIR}/src/vehicle_remote_monitor/www"
