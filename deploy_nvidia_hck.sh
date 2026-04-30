#!/usr/bin/env bash

set -euo pipefail

BUNDLE_PATH="./nvidia_hck_ros2_bundle.tar.gz"
WORKSPACE_PATH="${HOME}/nvidia_hck"
MODE="auto"
WITH_DEPS=0
START_AFTER_DEPLOY=0
ROS_DISTRO_NAME="${ROS_DISTRO:-humble}"
CACHE_DIR="${HOME}/.cache/nvidia_hck_deploy"
CURRENT_STAGE="初始化"
FAIL_HINT=""
SKIP_ENGINE_BUILD=0

log() {
  echo "[deploy] $*"
}

set_stage() {
  CURRENT_STAGE="$1"
  FAIL_HINT="${2:-}"
}

die() {
  echo "[deploy] ERROR[${CURRENT_STAGE}]: $*" >&2
  if [[ -n "${FAIL_HINT}" ]]; then
    echo "[deploy] NEXT: ${FAIL_HINT}" >&2
  fi
  exit 1
}

usage() {
  cat <<USAGE
用法：
  bash deploy_nvidia_hck.sh [选项]

推荐：
  直接执行 bash deploy_nvidia_hck.sh
  脚本会自动检测并处理常见问题（模式判定、依赖补齐、libuvc、udev 规则）

选项：
  --bundle <path>      压缩包路径（默认自动探测 nvidia_hck_ros2_bundle.tar.gz）
  --workspace <path>   工作区目录，默认 ~/nvidia_hck
  --mode <auto|quick|clean> 部署模式，默认 auto
  --start              部署完成后启动远程监控脚本
  --skip-engine-build  跳过部署阶段 TensorRT engine 预生成
  --ros-distro <name>  ROS 2 发行版（默认优先 ROS_DISTRO，其次 humble）
  --help               显示帮助
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --bundle)
      BUNDLE_PATH="$2"
      shift 2
      ;;
    --workspace)
      WORKSPACE_PATH="$2"
      shift 2
      ;;
    --mode)
      MODE="$2"
      shift 2
      ;;
    --with-deps)
      WITH_DEPS=1
      log "提示：当前脚本默认会自动补依赖，--with-deps 可省略"
      shift
      ;;
    --start)
      START_AFTER_DEPLOY=1
      shift
      ;;
    --skip-engine-build)
      SKIP_ENGINE_BUILD=1
      shift
      ;;
    --ros-distro)
      ROS_DISTRO_NAME="$2"
      shift 2
      ;;
    --help)
      usage
      exit 0
      ;;
    *)
      die "未知参数：$1"
      ;;
  esac
done

if [[ "${MODE}" != "auto" && "${MODE}" != "quick" && "${MODE}" != "clean" ]]; then
  die "--mode 仅支持 auto、quick 或 clean"
fi

need_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    die "未找到命令：$1"
  fi
}

need_cmd tar
need_cmd colcon
need_cmd pkg-config

abs_path() {
  local target="$1"
  if command -v realpath >/dev/null 2>&1; then
    realpath -m "${target}"
    return
  fi

  local base
  base=$(cd "$(dirname "${target}")" && pwd)
  echo "${base}/$(basename "${target}")"
}

resolve_bundle_path() {
  local requested="$1"
  if [[ -f "${requested}" ]]; then
    abs_path "${requested}"
    return
  fi

  # 仅在使用默认路径时做自动探测，避免覆盖用户显式输入。
  if [[ "${requested}" != "./nvidia_hck_ros2_bundle.tar.gz" && "${requested}" != "nvidia_hck_ros2_bundle.tar.gz" ]]; then
    return 1
  fi

  local candidates=(
    "${PWD}/nvidia_hck_ros2_bundle.tar.gz"
    "${HOME}/nvidia_hck_ros2_bundle.tar.gz"
    "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/nvidia_hck_ros2_bundle.tar.gz"
  )

  local candidate
  for candidate in "${candidates[@]}"; do
    if [[ -f "${candidate}" ]]; then
      abs_path "${candidate}"
      return
    fi
  done

  local latest=""
  latest=$(find "${PWD}" "${HOME}" -maxdepth 3 -type f -name 'nvidia_hck_ros2_bundle*.tar.gz' -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n 1 | cut -d' ' -f2- || true)
  if [[ -n "${latest}" && -f "${latest}" ]]; then
    abs_path "${latest}"
    return
  fi

  return 1
}

prune_colon_path_var() {
  local var_name="$1"
  local current_value="${!var_name:-}"
  if [[ -z "${current_value}" ]]; then
    return
  fi

  local old_ifs="${IFS}"
  IFS=':'
  read -r -a path_items <<< "${current_value}"
  IFS="${old_ifs}"

  local kept=()
  local path_item=""
  for path_item in "${path_items[@]}"; do
    [[ -z "${path_item}" ]] && continue
    if [[ -d "${path_item}" ]]; then
      kept+=("${path_item}")
    fi
  done

  if [[ "${#kept[@]}" -eq 0 ]]; then
    unset "${var_name}"
    return
  fi

  local joined=""
  local item=""
  for item in "${kept[@]}"; do
    if [[ -z "${joined}" ]]; then
      joined="${item}"
    else
      joined="${joined}:${item}"
    fi
  done
  export "${var_name}=${joined}"
}

WORKSPACE_PATH=$(abs_path "${WORKSPACE_PATH}")

set_stage "压缩包定位" "请确认 deploy_nvidia_hck.sh 与 nvidia_hck_ros2_bundle.tar.gz 在同一目录，或使用 --bundle 指定压缩包路径"
if resolved_bundle=$(resolve_bundle_path "${BUNDLE_PATH}"); then
  BUNDLE_PATH="${resolved_bundle}"
else
  die "未找到压缩包：${BUNDLE_PATH}。请把 nvidia_hck_ros2_bundle.tar.gz 放在当前目录、HOME 目录，或用 --bundle 指定"
fi

log "使用压缩包：${BUNDLE_PATH}"

TMP_DIR=$(mktemp -d)
trap 'rm -rf "${TMP_DIR}"' EXIT

set_stage "压缩包解压" "请重新传输最新的 deploy_nvidia_hck.sh 与 nvidia_hck_ros2_bundle.tar.gz 后重试"
log "解压压缩包：${BUNDLE_PATH}"
tar -xzf "${BUNDLE_PATH}" -C "${TMP_DIR}"

if [[ -d "${TMP_DIR}/nvidia_hck/ros2" ]]; then
  BUNDLE_ROOT="${TMP_DIR}/nvidia_hck"
else
  BUNDLE_ROS2_DIR=$(find "${TMP_DIR}" -mindepth 2 -maxdepth 3 -type d -name ros2 | head -n 1 || true)
  if [[ -z "${BUNDLE_ROS2_DIR}" ]]; then
    die "压缩包内未找到 ros2 目录"
  fi
  BUNDLE_ROOT=$(dirname "${BUNDLE_ROS2_DIR}")
fi

BUNDLE_WS_DIR="${BUNDLE_ROOT}/ros2"
BUNDLE_DEPLOY_DIR="${BUNDLE_WS_DIR}/.deploy"
BUNDLE_MANIFEST="${BUNDLE_DEPLOY_DIR}/files.sha256"
BUNDLE_PACKAGES="${BUNDLE_DEPLOY_DIR}/packages.list"
BUNDLE_META="${BUNDLE_DEPLOY_DIR}/bundle_meta.env"
BUNDLE_BAD_LAYOUT_HINT_DIR="${BUNDLE_DEPLOY_DIR}/nvidia_hck"

if [[ -d "${BUNDLE_BAD_LAYOUT_HINT_DIR}" ]]; then
  die "检测到历史错误压缩包结构（ros2/.deploy/nvidia_hck/...），请在开发机重新执行 bash ros2/scripts/package_ros2_bundle.sh 并重新传输 dist/deploy_nvidia_hck.sh 与 dist/nvidia_hck_ros2_bundle.tar.gz"
fi

if [[ ! -f "${BUNDLE_MANIFEST}" ]]; then
  die "压缩包缺少部署清单：${BUNDLE_MANIFEST}。请使用最新脚本重新打包：bash ros2/scripts/package_ros2_bundle.sh"
fi
if [[ ! -f "${BUNDLE_PACKAGES}" ]]; then
  die "压缩包缺少包列表：${BUNDLE_PACKAGES}。请使用最新脚本重新打包：bash ros2/scripts/package_ros2_bundle.sh"
fi

PREVIOUS_MANIFEST="${CACHE_DIR}/files.sha256"
CHANGED_FILES_TMP="${TMP_DIR}/changed_files.txt"
CHANGED_PACKAGES_TMP="${TMP_DIR}/changed_packages.txt"
MISSING_INSTALL_PACKAGES_TMP="${TMP_DIR}/missing_install_packages.txt"
STALE_INSTALL_PACKAGES_TMP="${TMP_DIR}/stale_install_packages.txt"

mapfile -t ALL_PACKAGES < "${BUNDLE_PACKAGES}"

compare_manifests() {
  if [[ ! -f "${PREVIOUS_MANIFEST}" ]]; then
    awk '{print $2}' "${BUNDLE_MANIFEST}" | sort -u > "${CHANGED_FILES_TMP}"
    return
  fi

  awk '
    NR == FNR { old[$2] = $1; next }
    {
      path = $2;
      seen[path] = 1;
      if (!(path in old) || old[path] != $1) {
        print path;
      }
    }
    END {
      for (p in old) {
        if (!(p in seen)) {
          print p;
        }
      }
    }
  ' "${PREVIOUS_MANIFEST}" "${BUNDLE_MANIFEST}" | sort -u > "${CHANGED_FILES_TMP}"
}

HIGH_RISK_CHANGE=0

detect_changed_packages() {
  : > "${CHANGED_PACKAGES_TMP}"

  if [[ ! -s "${CHANGED_FILES_TMP}" ]]; then
    return
  fi

  while IFS= read -r rel_path; do
    [[ -z "${rel_path}" ]] && continue

    if [[ "${rel_path}" =~ ^ros2/src/([^/]+)/ ]]; then
      pkg_name="${BASH_REMATCH[1]}"
      if printf '%s\n' "${ALL_PACKAGES[@]}" | grep -Fxq "${pkg_name}"; then
        echo "${pkg_name}" >> "${CHANGED_PACKAGES_TMP}"
      else
        HIGH_RISK_CHANGE=1
      fi
    fi

    if [[ "${rel_path}" =~ ^ros2/src/[^/]+/(msg|srv|action)/ ]]; then
      HIGH_RISK_CHANGE=1
    fi

    if [[ "${rel_path}" =~ ^ros2/src/[^/]+/(CMakeLists\.txt|package\.xml|setup\.py|setup\.cfg)$ ]]; then
      HIGH_RISK_CHANGE=1
    fi
  done < "${CHANGED_FILES_TMP}"

  if [[ -s "${CHANGED_PACKAGES_TMP}" ]]; then
    sort -u -o "${CHANGED_PACKAGES_TMP}" "${CHANGED_PACKAGES_TMP}"
  fi
}

detect_missing_install_packages() {
  : > "${MISSING_INSTALL_PACKAGES_TMP}"

  local install_root="${WORKSPACE_PATH}/ros2/install"
  local pkg_name=""
  for pkg_name in "${ALL_PACKAGES[@]}"; do
    [[ -z "${pkg_name}" ]] && continue
    if [[ ! -e "${install_root}/${pkg_name}" ]]; then
      echo "${pkg_name}" >> "${MISSING_INSTALL_PACKAGES_TMP}"
    fi
  done

  if [[ -s "${MISSING_INSTALL_PACKAGES_TMP}" ]]; then
    sort -u -o "${MISSING_INSTALL_PACKAGES_TMP}" "${MISSING_INSTALL_PACKAGES_TMP}"
  fi
}

detect_stale_install_packages() {
  : > "${STALE_INSTALL_PACKAGES_TMP}"

  local install_root="${WORKSPACE_PATH}/ros2/install"
  if [[ ! -d "${install_root}" ]]; then
    return
  fi

  local install_entry=""
  while IFS= read -r install_entry; do
    [[ -z "${install_entry}" ]] && continue
    if ! printf '%s\n' "${ALL_PACKAGES[@]}" | grep -Fxq "${install_entry}"; then
      echo "${install_entry}" >> "${STALE_INSTALL_PACKAGES_TMP}"
    fi
  done < <(find "${install_root}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort)

  if [[ -s "${STALE_INSTALL_PACKAGES_TMP}" ]]; then
    sort -u -o "${STALE_INSTALL_PACKAGES_TMP}" "${STALE_INSTALL_PACKAGES_TMP}"
  fi
}

compare_manifests
detect_changed_packages

EFFECTIVE_MODE="${MODE}"
MODE_REASON="手动指定"

if [[ "${MODE}" == "auto" ]]; then
  EFFECTIVE_MODE="quick"
  MODE_REASON="默认增量"

  if [[ ! -d "${WORKSPACE_PATH}/ros2/src" ]]; then
    EFFECTIVE_MODE="clean"
    MODE_REASON="检测到首次部署/工作区缺失"
  elif [[ ! -f "${PREVIOUS_MANIFEST}" ]]; then
    EFFECTIVE_MODE="clean"
    MODE_REASON="未检测到上次部署状态缓存"
  fi
fi

if [[ "${EFFECTIVE_MODE}" == "quick" && "${HIGH_RISK_CHANGE}" -eq 1 ]]; then
  MODE_REASON="检测到接口/构建关键变更"
  log "检测到接口/构建关键变更，自动切换为 clean 模式"
  EFFECTIVE_MODE="clean"
fi

stop_runtime_fallback() {
  local patterns=(
    "astra_camera_node"
    "preview_node"
    "vehicle_static_web_server"
    "vehicle_webrtc_stream_server"
    "depth_preview_node"
    "system_status_node"
    "mock_perception_node"
    "rosbridge_websocket"
    "rosbridge_server"
    "ros2 launch astra_pro_bringup"
    "ros2 launch vehicle_remote_monitor"
    "ros2 launch tarkbot_robot"
  )

  for pattern in "${patterns[@]}"; do
    pkill -f "${pattern}" 2>/dev/null || true
  done

  sudo systemctl stop astra_pro.service 2>/dev/null || true
  sudo systemctl stop vehicle_remote_monitor.service 2>/dev/null || true
}

run_cleanup() {
  local cleanup_script="${WORKSPACE_PATH}/ros2/scripts/cleanup_old_environment.sh"

  if [[ -x "${cleanup_script}" ]]; then
    if [[ "${EFFECTIVE_MODE}" == "clean" ]]; then
      log "执行完整清理"
      local cleanup_args=(
        --service-name vehicle_remote_monitor
      )
      if [[ "${SKIP_ENGINE_BUILD}" -eq 1 ]]; then
        log "检测到 clean + --skip-engine-build，清理阶段默认保留旧 TensorRT engine 缓存"
        cleanup_args+=(--preserve-engine-cache)
      fi
      bash "${cleanup_script}" "${cleanup_args[@]}"
      return
    fi

    if bash "${cleanup_script}" --help 2>/dev/null | grep -q -- "--preserve-build-artifacts"; then
      log "执行快速清理（保留 build/install/log）"
      bash "${cleanup_script}" \
        --service-name vehicle_remote_monitor \
        --preserve-build-artifacts \
        --skip-udev \
        --skip-bashrc
      return
    fi
  fi

  log "未找到可用清理脚本，执行内置清理回退"
  stop_runtime_fallback

  if [[ "${EFFECTIVE_MODE}" == "clean" ]]; then
    rm -rf "${WORKSPACE_PATH}/ros2/build" "${WORKSPACE_PATH}/ros2/install" "${WORKSPACE_PATH}/ros2/log"
    if [[ "${SKIP_ENGINE_BUILD}" -eq 1 ]]; then
      log "clean 回退清理中保留旧 TensorRT engine 缓存（因使用了 --skip-engine-build）"
    else
      rm -rf "${HOME}/.cache/nvidia_hck/tensorrt"
    fi
  fi
}

sync_workspace() {
  mkdir -p "$(dirname "${WORKSPACE_PATH}")"

  if [[ "${EFFECTIVE_MODE}" == "clean" ]]; then
    log "同步工作区（clean 模式）"
    rm -rf "${WORKSPACE_PATH}"

    if command -v rsync >/dev/null 2>&1; then
      rsync -a --delete "${BUNDLE_ROOT}/" "${WORKSPACE_PATH}/"
    else
      mkdir -p "${WORKSPACE_PATH}"
      tar -C "${BUNDLE_ROOT}" -cf - . | tar -C "${WORKSPACE_PATH}" -xf -
    fi
    return
  fi

  log "同步工作区（quick 模式，保留 build/install/log）"
  mkdir -p "${WORKSPACE_PATH}"

  if command -v rsync >/dev/null 2>&1; then
    rsync -a --delete \
      --exclude='ros2/build' \
      --exclude='ros2/install' \
      --exclude='ros2/log' \
      "${BUNDLE_ROOT}/" "${WORKSPACE_PATH}/"
  else
    log "目标机未安装 rsync，quick 模式降级为 clean 同步"
    EFFECTIVE_MODE="clean"
    rm -rf "${WORKSPACE_PATH}"
    mkdir -p "${WORKSPACE_PATH}"
    tar -C "${BUNDLE_ROOT}" -cf - . | tar -C "${WORKSPACE_PATH}" -xf -
  fi
}

restore_udev_rules_if_needed() {
  if [[ "${EFFECTIVE_MODE}" != "clean" ]]; then
    return
  fi

  local tarkbot_rule_src="${WORKSPACE_PATH}/ros2/src/tarkbot_robot/udev/80-tarkbot-base.rules"
  local tarkbot_rule_dst="/etc/udev/rules.d/80-tarkbot-base.rules"
  local astra_rule_src="${WORKSPACE_PATH}/ros2/src/ros2_astra_camera/astra_camera/scripts/56-orbbec-usb.rules"
  local astra_rule_dst="/etc/udev/rules.d/56-orbbec-usb.rules"
  local restored=0

  log "恢复 udev 规则（clean 模式）"

  if [[ -f "${tarkbot_rule_src}" ]]; then
    sudo cp "${tarkbot_rule_src}" "${tarkbot_rule_dst}"
    restored=1
  else
    log "未找到底盘 udev 规则源文件，跳过：${tarkbot_rule_src}"
  fi

  if [[ -f "${astra_rule_src}" ]]; then
    sudo cp "${astra_rule_src}" "${astra_rule_dst}"
    restored=1
  else
    log "未找到相机 udev 规则源文件，跳过：${astra_rule_src}"
  fi

  if [[ "${restored}" -eq 1 ]]; then
    sudo udevadm control --reload-rules
    sudo udevadm trigger
  fi
}

safe_source() {
  local target_file="$1"
  if [[ ! -f "${target_file}" ]]; then
    return 1
  fi

  set +u
  # shellcheck disable=SC1090
  source "${target_file}"
  set -u
}

write_bashrc_block() {
  local bashrc_path="${HOME}/.bashrc"
  local begin_mark="# >>> astra_pro_workspace >>>"
  local end_mark="# <<< astra_pro_workspace <<<"
  local temp_file

  temp_file=$(mktemp)

  if [[ -f "${bashrc_path}" ]]; then
    awk -v begin="${begin_mark}" -v end="${end_mark}" '
      $0 == begin {skip=1; next}
      $0 == end {skip=0; next}
      !skip {print}
    ' "${bashrc_path}" > "${temp_file}"
  fi

  cat >> "${temp_file}" <<EOF
${begin_mark}
source /opt/ros/${ROS_DISTRO_NAME}/setup.bash
if [ -f "${WORKSPACE_PATH}/ros2/env/vehicle_remote_network.bash" ]; then
  source "${WORKSPACE_PATH}/ros2/env/vehicle_remote_network.bash"
fi
if [ -f "${WORKSPACE_PATH}/ros2/env/astra_local_deps.bash" ]; then
  source "${WORKSPACE_PATH}/ros2/env/astra_local_deps.bash"
fi
if [ -f "${WORKSPACE_PATH}/ros2/install/setup.bash" ]; then
  source "${WORKSPACE_PATH}/ros2/install/setup.bash"
fi
${end_mark}
EOF

  mv "${temp_file}" "${bashrc_path}"
  log "已更新 ~/.bashrc 工作区环境块（新终端可直接 ros2 launch）"
}

run_full_rebuild() {
  local reason="$1"
  local clean_before_build="${2:-0}"

  log "${reason}"
  if [[ "${clean_before_build}" -eq 1 ]]; then
    rm -rf "${WORKSPACE_PATH}/ros2/build" "${WORKSPACE_PATH}/ros2/install" "${WORKSPACE_PATH}/ros2/log"
  fi
  log "执行全量编译"
  colcon build --symlink-install
}

ensure_system_dependencies() {
  log "自动检查系统依赖（apt + rosdep）"
  if [[ ! -f "/opt/ros/${ROS_DISTRO_NAME}/setup.bash" ]]; then
    die "未找到 /opt/ros/${ROS_DISTRO_NAME}/setup.bash，请先安装 ROS 2 ${ROS_DISTRO_NAME}"
  fi

  local required_packages=(
    build-essential
    cmake
    git
    pkg-config
    python3-av
    python3-aiortc
    python3-pip
    python3-psutil
    ros-${ROS_DISTRO_NAME}-rosbridge-server
    python3-aiohttp
    python3-colcon-common-extensions
    python3-rosdep
    python3-vcstool
    libuvc-dev
    libuvc0
    libgoogle-glog-dev
    libgoogle-glog0v5
    libgflags-dev
    libgflags2.2
    libunwind-dev
    nlohmann-json3-dev
    wireless-tools
  )

  local missing_packages=()
  local pkg=""
  for pkg in "${required_packages[@]}"; do
    if ! dpkg-query -W -f='${Status}' "${pkg}" 2>/dev/null | grep -q "install ok installed"; then
      missing_packages+=("${pkg}")
    fi
  done

  if [[ "${#missing_packages[@]}" -gt 0 ]]; then
    log "检测到缺失系统依赖，准备安装：${missing_packages[*]}"
    if sudo apt-get update && sudo apt-get install -y "${missing_packages[@]}"; then
      log "系统依赖安装完成"
    else
      log "系统依赖安装失败，继续后续流程（可能影响部分功能）"
    fi
  else
    log "系统依赖已满足，跳过 apt 安装"
  fi

  local ensure_webrtc_script="${WORKSPACE_PATH}/ros2/scripts/ensure_webrtc_python_deps.sh"
  if [[ -f "${ensure_webrtc_script}" ]]; then
    if bash "${ensure_webrtc_script}"; then
      log "WebRTC Python 依赖检查完成"
    else
      log "WebRTC Python 依赖安装失败，继续后续流程（视频链路可能无法启动）"
    fi
  else
    log "未找到 WebRTC 依赖检查脚本，跳过自动安装：${ensure_webrtc_script}"
  fi

  local ensure_perception_runtime_script="${WORKSPACE_PATH}/ros2/scripts/ensure_perception_runtime_deps.sh"
  if [[ -f "${ensure_perception_runtime_script}" ]]; then
    if bash "${ensure_perception_runtime_script}"; then
      log "真实感知运行时依赖检查完成"
    else
      log "真实感知运行时依赖安装失败，继续后续流程（真实感知可能无法启动）"
    fi
  else
    log "未找到真实感知运行时依赖检查脚本，跳过自动安装：${ensure_perception_runtime_script}"
  fi

  if ! command -v rosdep >/dev/null 2>&1; then
    log "未检测到 rosdep，跳过 rosdep 检查"
    return
  fi

  if [[ ! -f /etc/ros/rosdep/sources.list.d/20-default.list ]]; then
    sudo rosdep init || true
  fi

  if rosdep update --rosdistro "${ROS_DISTRO_NAME}" || rosdep update; then
    log "rosdep update 完成"
  else
    log "rosdep update 失败，继续后续流程（通常是网络抖动）"
  fi

  cd "${WORKSPACE_PATH}/ros2"
  safe_source "/opt/ros/${ROS_DISTRO_NAME}/setup.bash"
  if rosdep install \
    --from-paths src \
    --ignore-src \
    --rosdistro "${ROS_DISTRO_NAME}" \
    --skip-keys "ament_python" \
    -y; then
    log "rosdep install 完成"
  else
    log "rosdep install 失败，继续后续流程（可部署后单独重试）"
  fi
}

ensure_astra_native_deps_ready() {
  if pkg-config --exists libuvc 2>/dev/null && pkg-config --exists libglog 2>/dev/null; then
    return
  fi

  log "未检测到完整 Astra 原生依赖（libuvc/libglog），尝试安装系统依赖包"
  if sudo apt-get install -y \
    libuvc-dev \
    libuvc0 \
    libgoogle-glog-dev \
    libgoogle-glog0v5 \
    libgflags-dev \
    libgflags2.2 \
    libunwind-dev \
    nlohmann-json3-dev >/dev/null 2>&1 || sudo apt-get install -y \
    libuvc-dev \
    libuvc0 \
    libgoogle-glog-dev \
    libgoogle-glog0v5 \
    libgflags-dev \
    libgflags2.2 \
    libunwind-dev \
    nlohmann-json3-dev; then
    if pkg-config --exists libuvc 2>/dev/null && pkg-config --exists libglog 2>/dev/null; then
      log "已通过系统包修复 Astra 原生依赖"
      return
    fi
  fi

  local fetch_script="${WORKSPACE_PATH}/ros2/scripts/fetch_local_libuvc.sh"
  if [[ ! -x "${fetch_script}" ]]; then
    die "未检测到完整 Astra 原生依赖（libuvc/libglog），且找不到依赖准备脚本：${fetch_script}"
  fi

  log "自动准备本地 Astra 依赖"
  bash "${fetch_script}"

  safe_source "${WORKSPACE_PATH}/ros2/env/astra_local_deps.bash" || true
  if ! pkg-config --exists libuvc 2>/dev/null || ! pkg-config --exists libglog 2>/dev/null; then
    die "自动准备本地依赖后仍缺少 Astra 原生依赖（libuvc/libglog），请检查网络后重试：bash ${fetch_script}"
  fi
}

run_build() {
  cd "${WORKSPACE_PATH}/ros2"

  if [[ ! -f "/opt/ros/${ROS_DISTRO_NAME}/setup.bash" ]]; then
    die "未找到 /opt/ros/${ROS_DISTRO_NAME}/setup.bash，请先安装 ROS 2 ${ROS_DISTRO_NAME}"
  fi

  prune_colon_path_var AMENT_PREFIX_PATH
  prune_colon_path_var CMAKE_PREFIX_PATH
  prune_colon_path_var COLCON_PREFIX_PATH
  prune_colon_path_var LD_LIBRARY_PATH
  prune_colon_path_var LIBRARY_PATH

  safe_source "/opt/ros/${ROS_DISTRO_NAME}/setup.bash"
  safe_source "${WORKSPACE_PATH}/ros2/env/vehicle_remote_network.bash" || true
  safe_source "${WORKSPACE_PATH}/ros2/env/astra_local_deps.bash" || true
  ensure_astra_native_deps_ready

  if [[ "${EFFECTIVE_MODE}" == "quick" ]]; then
    detect_missing_install_packages
    detect_stale_install_packages

    if [[ ! -f "${WORKSPACE_PATH}/ros2/install/setup.bash" ]]; then
      run_full_rebuild "检测到 install/setup.bash 缺失，自动回退 clean 级全量编译修复工作区" 1
      return
    fi

    if [[ -s "${MISSING_INSTALL_PACKAGES_TMP}" ]]; then
      mapfile -t missing_install_packages < "${MISSING_INSTALL_PACKAGES_TMP}"
      run_full_rebuild "检测到 install 缺失包：${missing_install_packages[*]}，自动回退 clean 级全量编译修复工作区" 1
      return
    fi

    if [[ -s "${STALE_INSTALL_PACKAGES_TMP}" ]]; then
      mapfile -t stale_install_packages < "${STALE_INSTALL_PACKAGES_TMP}"
      run_full_rebuild "检测到 install 残留包：${stale_install_packages[*]}，自动回退 clean 级全量编译修复工作区" 1
      return
    fi
  fi

  if [[ "${EFFECTIVE_MODE}" == "clean" ]]; then
    run_full_rebuild "clean 模式需要全量编译" 0
    return
  fi

  if [[ ! -s "${CHANGED_PACKAGES_TMP}" ]]; then
    log "未检测到包级变更，跳过 colcon build"
    return
  fi

  mapfile -t changed_packages < "${CHANGED_PACKAGES_TMP}"
  log "执行增量编译：${changed_packages[*]}"
  if colcon build --symlink-install --packages-above-and-dependencies "${changed_packages[@]}"; then
    return
  fi

  run_full_rebuild "增量编译失败，自动回退 clean 级全量编译" 1
}

persist_state() {
  mkdir -p "${CACHE_DIR}"
  cp "${BUNDLE_MANIFEST}" "${CACHE_DIR}/files.sha256"
  cp "${BUNDLE_PACKAGES}" "${CACHE_DIR}/packages.list"
  if [[ -f "${BUNDLE_META}" ]]; then
    cp "${BUNDLE_META}" "${CACHE_DIR}/bundle_meta.env"
  fi
}

start_if_requested() {
  if [[ "${START_AFTER_DEPLOY}" -ne 1 ]]; then
    return
  fi

  local start_script="${WORKSPACE_PATH}/ros2/scripts/run_remote_monitor.sh"
  if [[ ! -x "${start_script}" ]]; then
    die "未找到启动脚本：${start_script}"
  fi

  log "部署完成，开始启动远程监控（前台）"
  bash "${start_script}"
}

prebuild_perception_engine_if_possible() {
  if [[ "${SKIP_ENGINE_BUILD}" -eq 1 ]]; then
    log "已按参数要求跳过 TensorRT engine 预生成"
    return
  fi

  local onnx_path="${WORKSPACE_PATH}/ros2/src/vehicle_perception_yolov8/models/unified_perception.onnx"
  local engine_path="${HOME}/.cache/nvidia_hck/tensorrt/unified_perception.engine"
  local prebuild_script="${WORKSPACE_PATH}/ros2/scripts/prebuild_perception_engine.sh"

  if [[ ! -f "${onnx_path}" ]]; then
    log "未找到 ONNX 模型，跳过 TensorRT engine 预生成：${onnx_path}"
    return
  fi

  if [[ ! -x "${prebuild_script}" ]]; then
    log "未找到 engine 预生成脚本，跳过：${prebuild_script}"
    return
  fi

  log "部署阶段开始预生成 TensorRT engine"
  if bash "${prebuild_script}" --onnx "${onnx_path}" --engine "${engine_path}" --imgsz 800 --force; then
    return
  fi

  log "警告：TensorRT engine 预生成失败，继续完成部署。首次启动真实感知时会尝试兜底生成 engine。"
}

log "部署模式：${EFFECTIVE_MODE}"
log "模式判定：${MODE_REASON}"
set_stage "环境清理" "如需忽略自动判定并彻底重建，可重试：bash deploy_nvidia_hck.sh --mode clean"
run_cleanup
set_stage "工作区同步" "请确认目标机磁盘空间充足，并重新传输最新压缩包后重试"
sync_workspace
set_stage "udev 规则恢复" "请确认当前用户具备 sudo 权限，并在部署完成后重新插拔设备验证 /dev/tarkbot_base"
restore_udev_rules_if_needed
set_stage "系统依赖检查" "若网络不稳定，可稍后重新执行：bash deploy_nvidia_hck.sh"
ensure_system_dependencies
set_stage "工作区构建" "如构建失败，可优先重试：bash deploy_nvidia_hck.sh --mode clean"
run_build
set_stage "TensorRT engine 预生成" "如 engine 预生成失败，可重试：bash deploy_nvidia_hck.sh --mode clean 或手工执行 bash ros2/scripts/prebuild_perception_engine.sh"
prebuild_perception_engine_if_possible
set_stage "部署状态落盘" "可删除 ~/.cache/nvidia_hck_deploy 后重新执行部署"
persist_state
set_stage "环境持久化" "若当前终端仍未生效，可手动执行：source ~/.bashrc"
write_bashrc_block

log "部署完成"
log "工作区：${WORKSPACE_PATH}/ros2"
log "可手动启动：bash ${WORKSPACE_PATH}/ros2/scripts/run_remote_monitor.sh"
log "如当前终端需要立即使用，请执行：source ${WORKSPACE_PATH}/ros2/install/setup.bash"

start_if_requested
