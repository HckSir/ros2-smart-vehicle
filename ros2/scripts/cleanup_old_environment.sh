#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WS_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)
SERVICE_NAMES=("astra_pro")
REMOVE_UDEV=1
REMOVE_BASHRC=1
PRESERVE_BUILD_ARTIFACTS=0
PRESERVE_ENGINE_CACHE=0
DRY_RUN=0

usage() {
  cat <<USAGE
用法：
  bash scripts/cleanup_old_environment.sh [选项]

选项：
  --service-name <name>  额外清理的 systemd 服务名（可重复）
  --skip-udev            不清理 udev 规则
  --skip-bashrc          不清理 ~/.bashrc 中的工作区 source 区块
  --preserve-build-artifacts  保留 build/install/log（用于增量编译快速部署）
  --preserve-engine-cache 保留 ~/.cache/nvidia_hck/tensorrt（用于复用旧 TensorRT engine）
  --dry-run              仅打印将执行的动作，不实际修改
  --help                 显示帮助
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --service-name)
      SERVICE_NAMES+=("$2")
      shift 2
      ;;
    --skip-udev)
      REMOVE_UDEV=0
      shift
      ;;
    --skip-bashrc)
      REMOVE_BASHRC=0
      shift
      ;;
    --preserve-build-artifacts)
      PRESERVE_BUILD_ARTIFACTS=1
      shift
      ;;
    --preserve-engine-cache)
      PRESERVE_ENGINE_CACHE=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数：$1"
      usage
      exit 1
      ;;
  esac
done

log_action() {
  echo "[cleanup] $*"
}

run_cmd() {
  local command="$1"
  if [[ "${DRY_RUN}" -eq 1 ]]; then
    log_action "DRY-RUN: ${command}"
    return 0
  fi
  eval "${command}"
}

cleanup_build_artifacts() {
  if [[ "${PRESERVE_BUILD_ARTIFACTS}" -eq 1 ]]; then
    log_action "保留工作区构建产物（build/install/log）"
    return
  fi

  log_action "清理工作区构建产物（build/install/log）"
  run_cmd "rm -rf '${WS_DIR}/build' '${WS_DIR}/install' '${WS_DIR}/log'"
  if [[ "${PRESERVE_ENGINE_CACHE}" -eq 1 ]]; then
    log_action "保留 TensorRT engine 缓存（~/.cache/nvidia_hck/tensorrt）"
  else
    run_cmd "rm -rf '${HOME}/.cache/nvidia_hck/tensorrt'"
  fi
}

cleanup_runtime_processes() {
  log_action "清理常见遗留进程"
  local patterns=(
    "astra_camera_node"
    "preview_node"
    "vehicle_static_web_server"
    "vehicle_webrtc_stream_server"
    "depth_preview_node"
    "system_status_node"
    "yolov8_unified_perception"
    "unified_perception_node"
    "mock_perception_node"
    "rosbridge_websocket"
    "rosbridge_server"
    "ros2 launch astra_pro_bringup"
    "ros2 launch vehicle_remote_monitor"
    "ros2 launch tarkbot_robot"
  )

  for pattern in "${patterns[@]}"; do
    run_cmd "pkill -f '${pattern}' 2>/dev/null || true"
  done
}

cleanup_systemd_services() {
  log_action "清理 systemd 服务"
  local seen=""
  for service_name in "${SERVICE_NAMES[@]}"; do
    if [[ " ${seen} " == *" ${service_name} "* ]]; then
      continue
    fi
    seen+=" ${service_name}"
    run_cmd "sudo systemctl stop '${service_name}.service' 2>/dev/null || true"
    run_cmd "sudo systemctl disable '${service_name}.service' 2>/dev/null || true"
    run_cmd "sudo rm -f '/etc/systemd/system/${service_name}.service'"
  done
  run_cmd "sudo systemctl daemon-reload"
  run_cmd "sudo systemctl reset-failed"
}

cleanup_udev_rules() {
  if [[ "${REMOVE_UDEV}" -ne 1 ]]; then
    log_action "跳过 udev 清理"
    return
  fi

  log_action "清理旧 udev 规则"
  run_cmd "sudo rm -f /etc/udev/rules.d/80-tarkbot-base.rules"
  run_cmd "sudo rm -f /etc/udev/rules.d/56-orbbec-usb.rules"
  run_cmd "sudo udevadm control --reload-rules"
  run_cmd "sudo udevadm trigger"
}

cleanup_bashrc_block() {
  if [[ "${REMOVE_BASHRC}" -ne 1 ]]; then
    log_action "跳过 ~/.bashrc 区块清理"
    return
  fi

  local bashrc_path="${HOME}/.bashrc"
  local begin_mark="# >>> astra_pro_workspace >>>"
  local end_mark="# <<< astra_pro_workspace <<<"

  if [[ ! -f "${bashrc_path}" ]]; then
    log_action "未找到 ~/.bashrc，跳过"
    return
  fi

  log_action "清理 ~/.bashrc 中历史工作区 source 区块"
  if [[ "${DRY_RUN}" -eq 1 ]]; then
    log_action "DRY-RUN: 从 ${bashrc_path} 删除 ${begin_mark} 到 ${end_mark}"
    return
  fi

  local temp_file
  temp_file=$(mktemp)
  awk -v begin="${begin_mark}" -v end="${end_mark}" '
    $0 == begin {skip=1; next}
    $0 == end {skip=0; next}
    !skip {print}
  ' "${bashrc_path}" > "${temp_file}"
  mv "${temp_file}" "${bashrc_path}"
}

main() {
  log_action "开始清理旧环境：${WS_DIR}"
  cleanup_build_artifacts
  cleanup_runtime_processes
  cleanup_systemd_services
  cleanup_udev_rules
  cleanup_bashrc_block
  log_action "旧环境清理完成"
}

main
