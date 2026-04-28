#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WS_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)
ROS_DISTRO_NAME="${ROS_DISTRO:-humble}"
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
  LAUNCH_ARGS+=("$1")
  shift
done

if [[ ! -f "/opt/ros/${ROS_DISTRO_NAME}/setup.bash" ]]; then
  echo "未找到 /opt/ros/${ROS_DISTRO_NAME}/setup.bash，请先安装对应的 ROS 2 发行版。"
  exit 1
fi

if [[ -f "${WS_DIR}/scripts/ensure_webrtc_python_deps.sh" ]]; then
  if ! bash "${WS_DIR}/scripts/ensure_webrtc_python_deps.sh" --check-only >/dev/null 2>&1; then
    echo "检测到缺失 WebRTC Python 依赖，准备自动安装..."
    bash "${WS_DIR}/scripts/ensure_webrtc_python_deps.sh"
  fi
fi

if [[ -f "${WS_DIR}/scripts/ensure_perception_runtime_deps.sh" ]]; then
  if ! bash "${WS_DIR}/scripts/ensure_perception_runtime_deps.sh" --check-only >/dev/null 2>&1; then
    echo "检测到缺失真实感知运行时依赖，准备自动安装..."
    if ! bash "${WS_DIR}/scripts/ensure_perception_runtime_deps.sh"; then
      echo "警告：真实感知运行时依赖安装失败，真实感知将显示“感知未就绪”。"
    fi
  fi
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

cd "${WS_DIR}"
exec ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py "${LAUNCH_ARGS[@]}"
