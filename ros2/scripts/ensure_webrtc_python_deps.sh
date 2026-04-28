#!/usr/bin/env bash

set -euo pipefail

CHECK_ONLY=0

usage() {
  cat <<'EOF'
用法：
  bash scripts/ensure_webrtc_python_deps.sh [选项]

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
  echo "[webrtc-deps] $*"
}

has_apt_modules() {
  python3 - <<'PY' >/dev/null 2>&1
import aiohttp
import aiortc
import av
PY
}

has_python_modules() {
  python3 - <<'PY' >/dev/null 2>&1
import aiohttp
import aiortc
import av
import numpy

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
  else
    log "当前 pip 不支持 --break-system-packages，自动使用兼容模式安装"
  fi

  python3 -m pip install "${extra_args[@]}" --upgrade "$@"
}

pip_force_reinstall() {
  local extra_args=()
  if pip_supports_break_system_packages; then
    extra_args+=(--break-system-packages)
  else
    log "当前 pip 不支持 --break-system-packages，自动使用兼容模式安装"
  fi

  python3 -m pip install "${extra_args[@]}" --upgrade --force-reinstall --no-cache-dir "$@"
}

ensure_setuptools_compatible() {
  python3 - <<'PY'
import sys

try:
    import setuptools
except Exception:
    sys.exit(1)

version = getattr(setuptools, "__version__", "0")
parts = []
for token in version.split("."):
    if token.isdigit():
        parts.append(int(token))
    else:
        break

major = parts[0] if parts else 0
sys.exit(0 if major < 80 else 1)
PY
}

if has_python_modules; then
  log "WebRTC Python 依赖已满足"
  exit 0
fi

if [[ "${CHECK_ONLY}" -eq 1 ]]; then
  log "缺少 WebRTC Python 依赖（aiortc / av / aiohttp）"
  exit 1
fi

APT_PACKAGES=(
  python3-pip
  python3-aiohttp
  python3-aiortc
  python3-av
  build-essential
  pkg-config
  python3-dev
  ffmpeg
  libavcodec-dev
  libavdevice-dev
  libavfilter-dev
  libavformat-dev
  libavutil-dev
  libswresample-dev
  libswscale-dev
  libopus-dev
  libvpx-dev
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
else
  log "系统依赖已满足，跳过 apt 安装"
fi

log "强制修正 NumPy 到 ROS Humble 兼容版本 (<2)"
pip_force_reinstall "numpy>=1.24,<2"

if ! has_apt_modules; then
  log "系统包未完全满足，回退安装 Python 依赖：aiohttp / av / aiortc"
  pip_install_upgrade \
    "pip>=24" \
    "setuptools>=68,<80" \
    wheel \
    "aiohttp>=3.8,<4" \
    "av>=8,<11" \
    "aiortc>=1.3,<1.4"
fi

if ! has_python_modules; then
  log "安装完成后仍无法满足 WebRTC 依赖或 numpy 兼容约束"
  exit 1
fi

if ! ensure_setuptools_compatible; then
  log "检测到 setuptools 与 colcon 版本约束冲突，回退到兼容版本"
  pip_install_upgrade "setuptools>=68,<80"
fi

log "WebRTC Python 依赖安装完成"
