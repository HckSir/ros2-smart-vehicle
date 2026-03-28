#!/usr/bin/env bash

set -euo pipefail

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
CACHE_DIR="${ROOT_DIR}/third_party/cache/${ARCH}"
EXTRACT_DIR="${ROOT_DIR}/third_party/libuvc_root/${ARCH}"
LOCAL_USR="${EXTRACT_DIR}/usr"

mkdir -p "${CACHE_DIR}" "${EXTRACT_DIR}"

cd "${CACHE_DIR}"
apt download \
  libuvc-dev \
  libuvc0 \
  libgoogle-glog-dev \
  libgoogle-glog0v5 \
  libgflags-dev \
  libgflags2.2 \
  libunwind-dev \
  nlohmann-json3-dev

for deb in \
  libuvc-dev_*.deb \
  libuvc0_*.deb \
  libgoogle-glog-dev_*.deb \
  libgoogle-glog0v5_*.deb \
  libgflags-dev_*.deb \
  libgflags2.2_*.deb \
  libunwind-dev_*.deb \
  nlohmann-json3-dev_*.deb; do
  dpkg-deb -x "${deb}" "${EXTRACT_DIR}"
done

for pc in "${LOCAL_USR}"/lib/"${MULTIARCH}"/pkgconfig/*.pc "${LOCAL_USR}"/lib/pkgconfig/*.pc; do
  if [[ -f "${pc}" ]]; then
    sed -i "s#^prefix=/usr#prefix=${LOCAL_USR}#g" "${pc}"
    sed -i "s#^libdir=/usr/lib/${MULTIARCH}#libdir=${LOCAL_USR}/lib/${MULTIARCH}#g" "${pc}"
    sed -i "s#^includedir=/usr/include#includedir=${LOCAL_USR}/include#g" "${pc}"
  fi
done

echo "已为 ${ARCH} 架构准备本地依赖目录：${EXTRACT_DIR}"
echo "构建或运行 Astra 驱动前，请先执行：source ${ROOT_DIR}/env/astra_local_deps.bash"
