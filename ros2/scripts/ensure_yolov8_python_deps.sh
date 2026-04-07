#!/usr/bin/env bash

set -euo pipefail

CHECK_ONLY=0

usage() {
  cat <<'EOF'
用法：
  bash scripts/ensure_yolov8_python_deps.sh [选项]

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
  echo "[yolov8-deps] $*"
}

has_python_modules() {
  python3 - <<'PY' >/dev/null 2>&1
import ultralytics
import yaml
import numpy
import cv2

major = int(str(numpy.__version__).split(".")[0])
raise SystemExit(0 if major < 2 else 1)
PY
}

pip_supports_break_system_packages() {
  python3 -m pip install --help 2>/dev/null | grep -q -- "--break-system-packages"
}

pip_install_upgrade() {
  local extra_args=()
  if pip_supports_break_system_packages; then
    extra_args+=(--break-system-packages)
  fi

  python3 -m pip install "${extra_args[@]}" --prefer-binary --upgrade "$@"
}

pip_force_reinstall() {
  local extra_args=()
  if pip_supports_break_system_packages; then
    extra_args+=(--break-system-packages)
  fi

  python3 -m pip install "${extra_args[@]}" --prefer-binary --upgrade --force-reinstall --no-cache-dir "$@"
}

if has_python_modules; then
  log "YOLOv8 Python 依赖已满足"
  exit 0
fi

if [[ "${CHECK_ONLY}" -eq 1 ]]; then
  log "缺少 YOLOv8 Python 依赖（ultralytics / pyyaml）或 numpy 版本不兼容"
  exit 1
fi

APT_PACKAGES=(python3-pip)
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

log "强制修正 NumPy/OpenCV 到 ROS Humble 兼容组合（numpy<2, opencv-python<4.11）"
pip_force_reinstall \
  "numpy>=1.24,<2" \
  "opencv-python<4.11"

log "安装 Python 依赖：ultralytics / pyyaml（锁定 numpy<2, opencv-python<4.11）"
pip_install_upgrade \
  "pip>=24" \
  "setuptools>=68,<80" \
  wheel \
  "numpy>=1.24,<2" \
  "opencv-python<4.11" \
  "PyYAML>=6,<7" \
  "ultralytics>=8.3,<9"

if ! has_python_modules; then
  log "安装完成后仍无法满足 YOLOv8 依赖或 numpy 兼容约束"
  exit 1
fi

log "YOLOv8 Python 依赖安装完成"
