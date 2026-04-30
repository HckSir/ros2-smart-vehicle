#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WS_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)
SERVICE_NAME="astra_pro"
RUN_USER="$(id -un)"
RUN_GROUP="$(id -gn)"
USER_HOME="${HOME}"
RUN_ARGS="--headless"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --service-name)
      SERVICE_NAME="$2"
      shift 2
      ;;
    --user)
      RUN_USER="$2"
      shift 2
      ;;
    --group)
      RUN_GROUP="$2"
      shift 2
      ;;
    --home)
      USER_HOME="$2"
      shift 2
      ;;
    --run-args)
      RUN_ARGS="$2"
      shift 2
      ;;
    *)
      echo "未知参数：$1"
      exit 1
      ;;
  esac
done

SERVICE_PATH="/etc/systemd/system/${SERVICE_NAME}.service"

sudo tee "${SERVICE_PATH}" >/dev/null <<EOF
[Unit]
Description=Astra Pro ROS 2 Bringup
After=network.target

[Service]
Type=simple
User=${RUN_USER}
Group=${RUN_GROUP}
WorkingDirectory=${WS_DIR}
Environment=HOME=${USER_HOME}
ExecStart=${WS_DIR}/scripts/run_astra.sh ${RUN_ARGS}
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable "${SERVICE_NAME}.service"

echo "已安装开机自启服务：${SERVICE_NAME}.service"
echo "手动启动：sudo systemctl start ${SERVICE_NAME}.service"
echo "查看日志：sudo journalctl -u ${SERVICE_NAME}.service -f"
