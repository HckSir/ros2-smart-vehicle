#!/usr/bin/env bash

set -euo pipefail

CHECK_ONLY=0

usage() {
  cat <<'EOF'
用法：
  bash scripts/ensure_perception_runtime_deps.sh [选项]

选项：
  --check-only   仅检查，不安装
  --help         显示帮助
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --check-only)
      CHECK_ONLY=1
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

log() {
  echo "[perception-runtime-deps] $*"
}

find_trtexec_path() {
  local candidates=(
    "$(command -v trtexec 2>/dev/null || true)"
    "/usr/local/bin/trtexec"
    "/usr/bin/trtexec"
    "/usr/src/tensorrt/bin/trtexec"
    "/opt/tensorrt/bin/trtexec"
  )

  local candidate=""
  for candidate in "${candidates[@]}"; do
    [[ -z "${candidate}" ]] && continue
    if [[ -x "${candidate}" ]]; then
      printf '%s\n' "${candidate}"
      return 0
    fi
  done
  return 1
}

has_runtime_modules() {
  python3 - <<'PY' >/dev/null 2>&1
import ctypes.util
import cv2
import numpy
import tensorrt

libcudart = ctypes.util.find_library("cudart")
raise SystemExit(0 if libcudart else 1)
PY
}

has_cudla_library() {
  python3 - <<'PY' >/dev/null 2>&1
import ctypes
ctypes.CDLL("libcudla.so.1")
PY
}

ensure_trtexec_symlink() {
  if command -v trtexec >/dev/null 2>&1; then
    return 0
  fi

  local source_path=""
  source_path=$(find_trtexec_path || true)
  if [[ -n "${source_path}" && "${source_path}" != "/usr/local/bin/trtexec" ]]; then
    sudo ln -sf "${source_path}" /usr/local/bin/trtexec
  fi
}

ensure_cudla_ldconfig() {
  if ldconfig -p 2>/dev/null | grep -q libcudla; then
    return 0
  fi

  if [[ -d /usr/local/cuda-12.6/targets/aarch64-linux/lib ]]; then
    echo '/usr/local/cuda-12.6/targets/aarch64-linux/lib' | sudo tee /etc/ld.so.conf.d/nvidia-cudla.conf >/dev/null
  elif [[ -d /usr/local/cuda/targets/aarch64-linux/lib ]]; then
    echo '/usr/local/cuda/targets/aarch64-linux/lib' | sudo tee /etc/ld.so.conf.d/nvidia-cudla.conf >/dev/null
  fi

  sudo ldconfig
}

runtime_ready() {
  has_runtime_modules && has_cudla_library && find_trtexec_path >/dev/null 2>&1
}

if runtime_ready; then
  log "TensorRT 运行时依赖已满足"
  exit 0
fi

if [[ "${CHECK_ONLY}" -eq 1 ]]; then
  log "缺少 TensorRT 运行时依赖（tensorrt Python / trtexec / libcudla）"
  exit 1
fi

APT_PACKAGES=(
  python3-pip
  python3-numpy
  python3-opencv
  python3-libnvinfer-dev
  tensorrt
  nvidia-l4t-cuda
  nvidia-l4t-cuda-utils
  nvidia-l4t-dla-compiler
  libcudla-12-6
)

MISSING_APT_PACKAGES=()
for package_name in "${APT_PACKAGES[@]}"; do
  if ! dpkg-query -W -f='${Status}' "${package_name}" 2>/dev/null | grep -q "install ok installed"; then
    MISSING_APT_PACKAGES+=("${package_name}")
  fi
done

if [[ "${#MISSING_APT_PACKAGES[@]}" -gt 0 ]]; then
  log "安装系统依赖：${MISSING_APT_PACKAGES[*]}"
  sudo apt-get update
  sudo apt-get install -y "${MISSING_APT_PACKAGES[@]}"
fi

ensure_trtexec_symlink
ensure_cudla_ldconfig

if ! runtime_ready; then
  log "安装完成后仍无法满足 TensorRT 运行时依赖"
  exit 1
fi

log "TensorRT 运行时依赖安装完成"
