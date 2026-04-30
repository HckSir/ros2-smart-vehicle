#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WS_DIR=$(cd "${SCRIPT_DIR}/.." && pwd)
ROS_DISTRO_NAME="${ROS_DISTRO:-humble}"
SERVICE_NAME="astra_pro"
ENABLE_AUTOSTART=0
INSTALL_UDEV=1
INSTALL_BASHRC=1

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

usage() {
  cat <<EOF
用法：
  bash scripts/configure_jetson_nano.sh [选项]

选项：
  --ros-distro <name>       指定 ROS 2 发行版，默认 humble
  --service-name <name>     指定 systemd 服务名，默认 astra_pro
  --enable-autostart        安装开机自启服务，默认关闭
  --skip-udev               不安装设备 udev 规则
  --skip-bashrc             不写入 ~/.bashrc 自动 source 配置
  --help                    显示帮助
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --ros-distro)
      ROS_DISTRO_NAME="$2"
      shift 2
      ;;
    --service-name)
      SERVICE_NAME="$2"
      shift 2
      ;;
    --enable-autostart)
      ENABLE_AUTOSTART=1
      shift
      ;;
    --skip-udev)
      INSTALL_UDEV=0
      shift
      ;;
    --skip-bashrc)
      INSTALL_BASHRC=0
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

if [[ ! -f "/opt/ros/${ROS_DISTRO_NAME}/setup.bash" ]]; then
  echo "未找到 /opt/ros/${ROS_DISTRO_NAME}/setup.bash。"
  echo "此脚本默认假设目标机已经安装了 ROS 2 ${ROS_DISTRO_NAME}。"
  echo "如果你的 Jetson Nano 还没有安装，请先完成 ROS 2 基础环境安装后再运行本脚本。"
  exit 1
fi

install_base_packages() {
  sudo apt-get update
  sudo apt-get install -y \
    build-essential \
    cmake \
    git \
    pkg-config \
    python3-av \
    python3-aiortc \
    python3-pip \
    python3-aiohttp \
    python3-psutil \
    ros-${ROS_DISTRO_NAME}-rosbridge-server \
    python3-colcon-common-extensions \
    python3-rosdep \
    python3-vcstool \
    wireless-tools
}

init_rosdep() {
  if [[ ! -f /etc/ros/rosdep/sources.list.d/20-default.list ]]; then
    sudo rosdep init || true
  fi

  rosdep update --rosdistro "${ROS_DISTRO_NAME}" || rosdep update
}

install_ros_dependencies() {
  cd "${WS_DIR}"
  safe_source "/opt/ros/${ROS_DISTRO_NAME}/setup.bash"
  rosdep install \
    --from-paths src \
    --ignore-src \
    --rosdistro "${ROS_DISTRO_NAME}" \
    --skip-keys "ament_python" \
    -y
}

prepare_local_deps() {
  cd "${WS_DIR}"
  bash scripts/fetch_local_libuvc.sh
}

build_workspace() {
  cd "${WS_DIR}"
  safe_source "/opt/ros/${ROS_DISTRO_NAME}/setup.bash"
  safe_source "${WS_DIR}/env/astra_local_deps.bash"
  colcon build --symlink-install
}

install_udev_rules() {
  local camera_install_script="${WS_DIR}/src/ros2_astra_camera/astra_camera/scripts/install.sh"
  local tarkbot_install_script="${WS_DIR}/src/tarkbot_robot/scripts/install_udev.sh"

  if [[ -f "${camera_install_script}" ]]; then
    sudo bash "${camera_install_script}"
    sudo udevadm control --reload-rules
    sudo udevadm trigger
  else
    echo "未找到 Astra 相机 udev 安装脚本，跳过。"
  fi

  if [[ -f "${tarkbot_install_script}" ]]; then
    bash "${tarkbot_install_script}"
  else
    echo "未找到底盘 udev 安装脚本，跳过。"
  fi

  sudo usermod -aG dialout "$(id -un)" || true
  echo "已尝试将当前用户加入 dialout 组。若串口权限仍未生效，请重新登录一次。"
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
if [ -f "${WS_DIR}/env/vehicle_remote_network.bash" ]; then
  source "${WS_DIR}/env/vehicle_remote_network.bash"
fi
if [ -f "${WS_DIR}/env/astra_local_deps.bash" ]; then
  source "${WS_DIR}/env/astra_local_deps.bash"
fi
if [ -f "${WS_DIR}/install/setup.bash" ]; then
  source "${WS_DIR}/install/setup.bash"
fi
${end_mark}
EOF

  mv "${temp_file}" "${bashrc_path}"
  echo "已写入 ~/.bashrc，后续新终端可以直接 ros2 launch。"
}

install_autostart_service() {
  bash "${WS_DIR}/scripts/install_autostart.sh" \
    --service-name "${SERVICE_NAME}" \
    --user "$(id -un)" \
    --group "$(id -gn)" \
    --home "${HOME}" \
    --run-args "--headless"
}

echo "开始为 Jetson Nano 配置小车 ROS 2 工作区。"
install_base_packages
bash "${WS_DIR}/scripts/ensure_webrtc_python_deps.sh"
bash "${WS_DIR}/scripts/ensure_perception_runtime_deps.sh"
init_rosdep
install_ros_dependencies
prepare_local_deps
build_workspace

if [[ "${INSTALL_UDEV}" -eq 1 ]]; then
  install_udev_rules
fi

if [[ "${INSTALL_BASHRC}" -eq 1 ]]; then
  write_bashrc_block
fi

if [[ "${ENABLE_AUTOSTART}" -eq 1 ]]; then
  install_autostart_service
fi

echo "配置完成。"
echo "当前工作区：${WS_DIR}"
echo "手动启动命令：bash ${WS_DIR}/scripts/run_astra.sh"
echo "远程监控启动命令：bash ${WS_DIR}/scripts/run_remote_monitor.sh"
echo "默认不会安装开机自启服务，后续由开发人员手动启动节点。"
echo "如果需要安装开机自启，请执行：bash scripts/configure_jetson_nano.sh --enable-autostart"
echo "如果已经重新打开终端，也可以直接执行："
echo "  ros2 launch astra_pro_bringup astra_pro_preview.launch.py"
echo "  ros2 launch tarkbot_robot robot.launch.py"
echo "  ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py"
