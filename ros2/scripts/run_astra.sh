#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WS_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)
ROS_DISTRO_NAME="${ROS_DISTRO:-humble}"
HEADLESS=0
LAUNCH_ARGS=()

safe_source() {
  local target_file="$1"

  if [[ ! -f "${target_file}" ]]; then
    echo "未找到需要加载的环境文件：${target_file}"
    return 1
  fi

  set +u
  # shellcheck disable=SC1090
  source "${target_file}"
  set -u
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --headless)
      HEADLESS=1
      shift
      ;;
    *)
      LAUNCH_ARGS+=("$1")
      shift
      ;;
  esac
done

if [[ ! -f "/opt/ros/${ROS_DISTRO_NAME}/setup.bash" ]]; then
  echo "未找到 /opt/ros/${ROS_DISTRO_NAME}/setup.bash，请先安装对应的 ROS 2 发行版。"
  exit 1
fi

safe_source "/opt/ros/${ROS_DISTRO_NAME}/setup.bash"

if [[ -f "${WS_DIR}/env/astra_local_deps.bash" ]]; then
  safe_source "${WS_DIR}/env/astra_local_deps.bash"
fi

if [[ -f "${WS_DIR}/env/vehicle_remote_network.bash" ]]; then
  safe_source "${WS_DIR}/env/vehicle_remote_network.bash"
fi

if [[ ! -f "${WS_DIR}/install/setup.bash" ]]; then
  echo "未找到工作区安装结果，请先执行构建。"
  exit 1
fi

safe_source "${WS_DIR}/install/setup.bash"

if [[ "${HEADLESS}" -eq 1 ]]; then
  LAUNCH_ARGS+=("show_color:=false" "show_depth:=false")
fi

cd "${WS_DIR}"
exec ros2 launch astra_pro_bringup astra_pro_preview.launch.py "${LAUNCH_ARGS[@]}"
