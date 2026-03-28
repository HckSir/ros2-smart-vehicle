#!/usr/bin/env bash

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)

detect_arch() {
  if command -v dpkg >/dev/null 2>&1; then
    dpkg --print-architecture
    return
  fi

  case "$(uname -m)" in
    x86_64)
      echo "amd64"
      ;;
    aarch64 | arm64)
      echo "arm64"
      ;;
    *)
      echo "unknown"
      ;;
  esac
}

detect_multiarch() {
  if command -v dpkg-architecture >/dev/null 2>&1; then
    dpkg-architecture -qDEB_HOST_MULTIARCH
    return
  fi

  case "$(detect_arch)" in
    amd64)
      echo "x86_64-linux-gnu"
      ;;
    arm64)
      echo "aarch64-linux-gnu"
      ;;
    *)
      echo "unknown-linux-gnu"
      ;;
  esac
}

ARCH=$(detect_arch)
MULTIARCH=$(detect_multiarch)
LOCAL_ROOT="${ROOT_DIR}/third_party/libuvc_root/${ARCH}/usr"
export PKG_CONFIG_ALLOW_SYSTEM_LIBS=1
export PKG_CONFIG_ALLOW_SYSTEM_CFLAGS=1

prepend_path() {
  local var_name=$1
  local value=$2
  local current_value=${!var_name:-}
  if [[ -d "${value}" ]]; then
    if [[ -n "${current_value}" ]]; then
      export "${var_name}=${value}:${current_value}"
    else
      export "${var_name}=${value}"
    fi
  fi
}

prepend_path PKG_CONFIG_PATH "${LOCAL_ROOT}/lib/${MULTIARCH}/pkgconfig"
prepend_path PKG_CONFIG_PATH "${LOCAL_ROOT}/share/pkgconfig"
prepend_path LD_LIBRARY_PATH "${LOCAL_ROOT}/lib/${MULTIARCH}"
prepend_path LIBRARY_PATH "${LOCAL_ROOT}/lib/${MULTIARCH}"
prepend_path CMAKE_PREFIX_PATH "${LOCAL_ROOT}"
prepend_path CPATH "${LOCAL_ROOT}/include"

echo "已加载 ${ARCH} 架构本地依赖：${LOCAL_ROOT}"
