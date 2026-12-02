#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WS_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)
PROJECT_ROOT=$(cd "${WS_DIR}/.." && pwd)

OUTPUT_DIR="${PROJECT_ROOT}/dist"
ARCHIVE_BACKUP_DIR="${OUTPUT_DIR}/archive"
BUILD_FRONTEND=1

BUNDLE_ROOT_DIR_NAME="nvidia_hck"
PRIMARY_ARCHIVE_NAME="nvidia_hck_ros2_bundle.tar.gz"
ARCHIVE_PREFIX="nvidia_hck_ros2_bundle"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)
BACKUP_ARCHIVE_NAME="${ARCHIVE_PREFIX}_${TIMESTAMP}.tar.gz"

DEPLOY_SCRIPT_SOURCE="${PROJECT_ROOT}/deploy_nvidia_hck.sh"
DEPLOY_SCRIPT_OUTPUT_NAME="deploy_nvidia_hck.sh"

log() {
  echo "[package] $*"
}

die() {
  echo "[package] ERROR: $*" >&2
  exit 1
}

usage() {
  cat <<USAGE
用法：
  bash scripts/package_ros2_bundle.sh [选项]

选项：
  --output-dir <dir>      指定输出目录，默认 ${PROJECT_ROOT}/dist
  --skip-frontend-build   跳过网页前端构建
  --help                  显示帮助
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --output-dir)
      OUTPUT_DIR="$2"
      ARCHIVE_BACKUP_DIR="${OUTPUT_DIR}/archive"
      shift 2
      ;;
    --skip-frontend-build)
      BUILD_FRONTEND=0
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

if [[ ! -f "${DEPLOY_SCRIPT_SOURCE}" ]]; then
  die "未找到独立部署脚本模板：${DEPLOY_SCRIPT_SOURCE}"
fi

mkdir -p "${OUTPUT_DIR}" "${ARCHIVE_BACKUP_DIR}"

if [[ "${BUILD_FRONTEND}" -eq 1 ]]; then
  bash "${WS_DIR}/scripts/build_vehicle_monitor_frontend.sh"
fi

WORK_TMP_DIR=$(mktemp -d)
DEPLOY_TMP_DIR="${WORK_TMP_DIR}/deploy_meta"
STAGING_DIR="${WORK_TMP_DIR}/staging"
STAGING_BUNDLE_ROOT="${STAGING_DIR}/${BUNDLE_ROOT_DIR_NAME}"
trap 'rm -rf "${WORK_TMP_DIR}"' EXIT

mkdir -p "${DEPLOY_TMP_DIR}" "${STAGING_BUNDLE_ROOT}/ros2/.deploy"

should_skip_path() {
  local rel_path="$1"
  case "${rel_path}" in
    ros2/build/*|ros2/install/*|ros2/log/*)
      return 0
      ;;
    ros2/third_party/cache/*|ros2/third_party/libuvc_root/*)
      return 0
      ;;
    ros2/src/vehicle_remote_monitor/frontend/node_modules/*)
      return 0
      ;;
    ros2/src/ros2_astra_camera/.git/*)
      return 0
      ;;
    ros2/src/*/__pycache__/*)
      return 0
      ;;
    ros2/.deploy/*)
      return 0
      ;;
  esac
  return 1
}

generate_files_manifest() {
  (
    cd "${PROJECT_ROOT}"
    find README.md LICENSE NOTICE THIRD_PARTY_NOTICES.md ros2 -type f | sort | while IFS= read -r rel_path; do
      if should_skip_path "${rel_path}"; then
        continue
      fi
      sha256sum "${rel_path}"
    done
  ) > "${DEPLOY_TMP_DIR}/files.sha256"
}

generate_packages_list() {
  if command -v colcon >/dev/null 2>&1; then
    colcon list --base-paths "${WS_DIR}/src" --names-only | sort -u > "${DEPLOY_TMP_DIR}/packages.list"
    return
  fi

  find "${WS_DIR}/src" -mindepth 2 -maxdepth 2 -name package.xml -print | sort | while IFS= read -r pkg_xml; do
    awk -F'[<>]' '/<name>/{print $3; exit}' "${pkg_xml}"
  done | sort -u > "${DEPLOY_TMP_DIR}/packages.list"
}

generate_bundle_meta() {
  local git_commit="unknown"
  if command -v git >/dev/null 2>&1; then
    git_commit=$(git -C "${PROJECT_ROOT}" rev-parse --short HEAD 2>/dev/null || echo "unknown")
  fi

  cat > "${DEPLOY_TMP_DIR}/bundle_meta.env" <<META
BUNDLE_CREATED_AT=$(date -Iseconds)
BUNDLE_CREATED_UNIX=$(date +%s)
BUNDLE_GIT_COMMIT=${git_commit}
BUNDLE_ROOT_DIR=${BUNDLE_ROOT_DIR_NAME}
BUNDLE_ARCHIVE_NAME=${PRIMARY_ARCHIVE_NAME}
META
}

stage_workspace_files() {
  tar \
    -C "${PROJECT_ROOT}" \
    --exclude='ros2/build' \
    --exclude='ros2/install' \
    --exclude='ros2/log' \
    --exclude='ros2/third_party/cache' \
    --exclude='ros2/third_party/libuvc_root' \
    --exclude='ros2/src/vehicle_remote_monitor/frontend/node_modules' \
    --exclude='ros2/src/ros2_astra_camera/.git' \
    --exclude='ros2/src/**/__pycache__' \
    --exclude='ros2/.deploy' \
    -cf - \
    README.md \
    LICENSE \
    NOTICE \
    THIRD_PARTY_NOTICES.md \
    ros2 \
  | tar -C "${STAGING_BUNDLE_ROOT}" -xf -
}

copy_deploy_metadata() {
  cp "${DEPLOY_TMP_DIR}/files.sha256" "${STAGING_BUNDLE_ROOT}/ros2/.deploy/files.sha256"
  cp "${DEPLOY_TMP_DIR}/packages.list" "${STAGING_BUNDLE_ROOT}/ros2/.deploy/packages.list"
  cp "${DEPLOY_TMP_DIR}/bundle_meta.env" "${STAGING_BUNDLE_ROOT}/ros2/.deploy/bundle_meta.env"
}

verify_staging_structure() {
  local required_paths=(
    "${STAGING_BUNDLE_ROOT}/ros2/.deploy/files.sha256"
    "${STAGING_BUNDLE_ROOT}/ros2/.deploy/packages.list"
    "${STAGING_BUNDLE_ROOT}/ros2/.deploy/bundle_meta.env"
  )

  local path
  for path in "${required_paths[@]}"; do
    if [[ ! -f "${path}" ]]; then
      die "组包结构校验失败，缺少文件：${path}"
    fi
  done

  if [[ -e "${STAGING_BUNDLE_ROOT}/ros2/.deploy/${BUNDLE_ROOT_DIR_NAME}" ]]; then
    die "组包结构校验失败，检测到非法前缀：${BUNDLE_ROOT_DIR_NAME}/ros2/.deploy/${BUNDLE_ROOT_DIR_NAME}/"
  fi
}

verify_archive_structure() {
  local archive_path="$1"
  local archive_entries="${WORK_TMP_DIR}/archive_entries.txt"

  tar -tzf "${archive_path}" > "${archive_entries}"

  local required_entries=(
    "${BUNDLE_ROOT_DIR_NAME}/ros2/.deploy/files.sha256"
    "${BUNDLE_ROOT_DIR_NAME}/ros2/.deploy/packages.list"
    "${BUNDLE_ROOT_DIR_NAME}/ros2/.deploy/bundle_meta.env"
  )

  local entry
  for entry in "${required_entries[@]}"; do
    if ! grep -Fxq "${entry}" "${archive_entries}"; then
      die "压缩包结构校验失败，缺少条目：${entry}"
    fi
  done

  if grep -Eq "^${BUNDLE_ROOT_DIR_NAME}/ros2/\\.deploy/${BUNDLE_ROOT_DIR_NAME}(/|$)" "${archive_entries}"; then
    die "压缩包结构校验失败，检测到非法前缀：${BUNDLE_ROOT_DIR_NAME}/ros2/.deploy/${BUNDLE_ROOT_DIR_NAME}/"
  fi
}

generate_files_manifest
generate_packages_list
generate_bundle_meta
stage_workspace_files
copy_deploy_metadata
verify_staging_structure

PRIMARY_ARCHIVE_PATH="${OUTPUT_DIR}/${PRIMARY_ARCHIVE_NAME}"
BACKUP_ARCHIVE_PATH="${ARCHIVE_BACKUP_DIR}/${BACKUP_ARCHIVE_NAME}"
DEPLOY_SCRIPT_OUTPUT_PATH="${OUTPUT_DIR}/${DEPLOY_SCRIPT_OUTPUT_NAME}"

log "生成压缩包：${PRIMARY_ARCHIVE_PATH}"
tar -C "${STAGING_DIR}" -czf "${PRIMARY_ARCHIVE_PATH}" "${BUNDLE_ROOT_DIR_NAME}"
verify_archive_structure "${PRIMARY_ARCHIVE_PATH}"

cp "${PRIMARY_ARCHIVE_PATH}" "${BACKUP_ARCHIVE_PATH}"
cp "${DEPLOY_SCRIPT_SOURCE}" "${DEPLOY_SCRIPT_OUTPUT_PATH}"
chmod +x "${DEPLOY_SCRIPT_OUTPUT_PATH}"

echo "打包完成：${PRIMARY_ARCHIVE_PATH}"
echo "备份包：${BACKUP_ARCHIVE_PATH}"
echo "独立部署脚本：${DEPLOY_SCRIPT_OUTPUT_PATH}"
echo "部署端执行示例："
echo "  bash ${DEPLOY_SCRIPT_OUTPUT_NAME} --bundle ./$(basename "${PRIMARY_ARCHIVE_PATH}")"
