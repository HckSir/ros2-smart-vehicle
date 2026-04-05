#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WS_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)
ROS_DISTRO_NAME="${ROS_DISTRO:-humble}"
ONNX_PATH=""
ENGINE_PATH="${HOME}/.cache/nvidia_hck/tensorrt/unified_perception.engine"
IMGSZ="800"
FORCE_REBUILD=0

usage() {
  cat <<EOF
用法：
  bash scripts/prebuild_perception_engine.sh [选项]

选项：
  --onnx <path>          指定 ONNX 路径
  --engine <path>        指定 engine 输出路径
  --imgsz <value>        输入尺寸，默认 800
  --force                强制重建，即使 engine 已存在且比 ONNX 新
  --help                 显示帮助
EOF
}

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

log() {
  echo "[prebuild-engine] $*"
}

run_trtexec_build() {
  local -a command=(
    "${TRTEXEC_PATH}"
    "--onnx=${ONNX_PATH}"
    "--saveEngine=${ENGINE_PATH}"
    "--skipInference"
    "--fp16"
  )

  if [[ $# -gt 0 ]]; then
    command+=("$@")
  fi

  "${command[@]}"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --onnx)
      ONNX_PATH="$2"
      shift 2
      ;;
    --engine)
      ENGINE_PATH="$2"
      shift 2
      ;;
    --imgsz)
      IMGSZ="$2"
      shift 2
      ;;
    --force)
      FORCE_REBUILD=1
      shift
      ;;
    --help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数：$1" >&2
      usage
      exit 1
      ;;
  esac
done

if [[ -z "${ONNX_PATH}" ]]; then
  ONNX_PATH="${WS_DIR}/src/vehicle_perception_yolov8/models/unified_perception.onnx"
fi

if [[ ! -f "/opt/ros/${ROS_DISTRO_NAME}/setup.bash" ]]; then
  echo "未找到 /opt/ros/${ROS_DISTRO_NAME}/setup.bash，请先安装对应的 ROS 2 发行版。"
  exit 1
fi

if [[ -f "${WS_DIR}/scripts/ensure_perception_runtime_deps.sh" ]]; then
  bash "${WS_DIR}/scripts/ensure_perception_runtime_deps.sh"
fi

safe_source "/opt/ros/${ROS_DISTRO_NAME}/setup.bash"
if [[ -f "${WS_DIR}/env/astra_local_deps.bash" ]]; then
  safe_source "${WS_DIR}/env/astra_local_deps.bash" || true
fi
if [[ -f "${WS_DIR}/env/vehicle_remote_network.bash" ]]; then
  safe_source "${WS_DIR}/env/vehicle_remote_network.bash" || true
fi
if [[ -f "${WS_DIR}/install/setup.bash" ]]; then
  safe_source "${WS_DIR}/install/setup.bash"
fi

TRTEXEC_PATH=""
if command -v trtexec >/dev/null 2>&1; then
  TRTEXEC_PATH=$(command -v trtexec)
elif [[ -x /usr/src/tensorrt/bin/trtexec ]]; then
  TRTEXEC_PATH=/usr/src/tensorrt/bin/trtexec
elif [[ -x /opt/tensorrt/bin/trtexec ]]; then
  TRTEXEC_PATH=/opt/tensorrt/bin/trtexec
fi

if [[ -z "${TRTEXEC_PATH}" ]]; then
  echo "未找到 trtexec，无法预生成 TensorRT engine。"
  exit 1
fi

if [[ ! -f "${ONNX_PATH}" ]]; then
  echo "未找到 ONNX 模型文件：${ONNX_PATH}"
  exit 1
fi

mkdir -p "$(dirname "${ENGINE_PATH}")"

if [[ "${FORCE_REBUILD}" -ne 1 && -f "${ENGINE_PATH}" && "${ENGINE_PATH}" -nt "${ONNX_PATH}" ]]; then
  log "现有 engine 已是最新，跳过重建：${ENGINE_PATH}"
  exit 0
fi

log "开始预生成 TensorRT engine"
log "ONNX: ${ONNX_PATH}"
log "ENGINE: ${ENGINE_PATH}"

rm -f "${ENGINE_PATH}"

if run_trtexec_build; then
  :
else
  log "默认构建失败，尝试兼容旧动态模型参数重新生成"
  if ! run_trtexec_build "--shapes=images:1x3x${IMGSZ}x${IMGSZ}"; then
    echo "TensorRT engine 预生成失败：默认模式与显式 shapes 模式均未成功。" >&2
    exit 1
  fi
fi

if [[ ! -f "${ENGINE_PATH}" ]]; then
  echo "trtexec 已执行完成，但未发现 engine 输出文件：${ENGINE_PATH}"
  exit 1
fi

log "TensorRT engine 预生成完成：${ENGINE_PATH}"
