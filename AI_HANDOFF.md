# 项目交接说明

## 项目目标

这个项目的整体目标是构建一个面向小车的 ROS 2 工作区，部署目标机默认是 Jetson Nano。当前已经完成的第一阶段能力是接入 Orbbec Astra Pro 深度相机，发布彩色图和深度图话题，并提供本地预览能力。后续会继续在同一个工作区里扩展更多功能包，不会只停留在深度摄像头。

后续可能扩展的方向包括但不限于：

- 底盘驱动与控制包
- IMU、雷达、编码器、GNSS 等传感器驱动包
- 小车 bringup 包
- 定位、建图、导航包
- 感知、决策、任务逻辑包

## 当前结构

- 项目根目录：`/home/hck/nvidia_hck`
- ROS 2 工作区：`/home/hck/nvidia_hck/ros2`
- 统一包目录：`/home/hck/nvidia_hck/ros2/src`
- 原始 ROS 1 底盘包参考目录：`/home/hck/nvidia_hck/tarkbot_robot`
- 自定义启动包：`/home/hck/nvidia_hck/ros2/src/astra_pro_bringup`
- 上游相机驱动：`/home/hck/nvidia_hck/ros2/src/ros2_astra_camera`
- ROS 2 底盘驱动包：`/home/hck/nvidia_hck/ros2/src/tarkbot_robot`
- ROS 2 底盘接口包：`/home/hck/nvidia_hck/ros2/src/tarkbot_robot_interfaces`
- 感知接口包：`/home/hck/nvidia_hck/ros2/src/vehicle_perception_interfaces`
- 感知演示包：`/home/hck/nvidia_hck/ros2/src/vehicle_perception_demo`
- 系统监控接口包：`/home/hck/nvidia_hck/ros2/src/vehicle_system_interfaces`
- 系统监控节点包：`/home/hck/nvidia_hck/ros2/src/vehicle_system_monitor`
- 远程网页监控包：`/home/hck/nvidia_hck/ros2/src/vehicle_remote_monitor`
- 目标机部署脚本：`/home/hck/nvidia_hck/ros2/scripts`

## 关键功能

- `astra_pro_bringup`
  - 统一拉起 Astra 驱动和预览节点
  - 入口 launch：`astra_pro_preview.launch.py`
  - 预览节点：`preview_node.py`
- `ros2_astra_camera`
  - 第三方 Orbbec Astra ROS 2 驱动源码
  - 当前项目依赖它提供实际相机驱动能力
- `tarkbot_robot`
  - 已迁移到 ROS 2 的底盘驱动包
  - 负责串口对接底盘控制板，发布 `odom`、`imu`、`bat_vol`，订阅 `cmd_vel`、`beep`
  - Launch 文件：`robot.launch.py`
  - 默认依赖 `udev` 规则把底盘串口映射成 `/dev/tarkbot_base`
- `tarkbot_robot_interfaces`
  - `tarkbot_robot` 使用的 ROS 2 自定义接口包
  - 当前包含灯光控制服务 `LightSet`
- `vehicle_perception_interfaces`
  - 小车感知结果统一接口包
  - 当前包含：
    - `PerceptionTarget`
    - `PerceptionSummary`
- `vehicle_perception_demo`
  - 感知结果演示节点
  - 当前通过 `mock_perception_node` 周期性发布演示结果，供网页先接通感知展示链路
- `vehicle_system_interfaces`
  - 小车系统资源监控接口包
  - 当前包含：
    - `SystemStatus`
- `vehicle_system_monitor`
  - 系统资源采集节点
  - 当前发布 CPU、内存、磁盘、温度、Wi‑Fi、运行时长等状态
- `vehicle_remote_monitor`
  - 小车端静态网页监控包
  - 网页前端已迁移为 `React + TypeScript + Vite`
  - 前端源码目录：`ros2/src/vehicle_remote_monitor/frontend`
  - 静态产物目录：`ros2/src/vehicle_remote_monitor/www`
  - 启动 `rosbridge_server`、`web_video_server`、深度伪彩图节点、静态网页服务
  - 默认网页入口：`http://<robot-ip>:8081/`
- `ros2/scripts`
  - 负责整个小车 ROS 2 工作区的打包、部署、快速启动与开机自启
  - 当前不是“只给深度相机单独服务”的临时脚本，而是后续可以持续扩展的工作区部署入口

## 部署约定

- 目标机默认是 Jetson Nano
- 当前工作区默认 ROS 2 发行版是 `humble`
- 根目录部署说明文档：
  - `DEPLOY_GUIDE.md`
- 目标机一键配置脚本：
  - `ros2/scripts/configure_jetson_nano.sh`
- 目标机快速启动脚本：
  - `ros2/scripts/run_astra.sh`
- 远程监控启动脚本：
  - `ros2/scripts/run_remote_monitor.sh`
- 旧环境清理脚本：
  - `ros2/scripts/cleanup_old_environment.sh`
- 开机自启安装脚本：
  - `ros2/scripts/install_autostart.sh`
- 一键打包脚本：
  - `ros2/scripts/package_ros2_bundle.sh`
- 独立一键部署脚本模板（开发机产物来源）：
  - `deploy_nvidia_hck.sh`
- 网页前端构建脚本：
  - `ros2/scripts/build_vehicle_monitor_frontend.sh`

## 重要注意事项

- 这个项目的 ROS 2 工作区根目录固定是 `ros2/`，不要再把包放回项目根目录。
- 后续新增功能包时，统一继续放到 `ros2/src/`，不要在根目录或其他并行目录另起一套 ROS 工作区。
- 这个项目现在应被理解为“小车 ROS 2 工作区”，深度相机只是当前已完成的第一个能力包，不要把项目边界误判成“仅相机驱动样例”。
- 根目录下保留的 `tarkbot_robot/` 是 ROS 1 原始底盘包，仅作为迁移参考，不是当前工作区的运行入口。
- 第三方驱动 `ros2/src/ros2_astra_camera` 尽量少改，只在明确必要时修改。
- 底盘默认串口名是 `/dev/tarkbot_base`。该名字不是系统天然自带的，而是通过
  `ros2/src/tarkbot_robot/udev/80-tarkbot-base.rules` 创建的稳定软链接。
- 底盘 `udev` 安装脚本是：
  - `ros2/src/tarkbot_robot/scripts/install_udev.sh`
- 远程监控默认使用同局域网直连，不通过 SSH 隧道转发图像。
- 感知结果展示后续统一优先使用 `vehicle_perception_interfaces/PerceptionSummary` 作为网页摘要接口。
- 远程网页监控默认端口：
  - `8081`：静态网页
  - `9090`：`rosbridge_server`
  - `8080`：`web_video_server`
- 远程网页当前已支持：
  - 电池折线图
  - 速度与轨迹图
  - 感知结果摘要
  - IMU 校准
  - 灯光颜色控制
  - 蜂鸣器触发
  - 键盘接管
  - 网页急停按钮
  - 系统资源监控
- 两端网络环境约定：
  - `ROS_DOMAIN_ID=42`
  - `ROS_LOCALHOST_ONLY=0`
- 本地依赖目录已经改成按架构区分：
  - `ros2/third_party/cache/<arch>`
  - `ros2/third_party/libuvc_root/<arch>`
- 这样做是为了避免开发机 `amd64` 和目标机 `arm64` 的依赖混用。
- 打包脚本默认不会打包 `build/install/log`，也不会打包当前机器架构的本地依赖缓存，避免把 x86 产物错误带到 Jetson Nano。
- 打包脚本默认会先构建网页前端，再把 `vehicle_remote_monitor/www` 静态资源一并打包；小车端仍按静态网页方式部署，不需要运行 Node/Vite。
- 打包脚本默认输出固定主包名 `nvidia_hck_ros2_bundle.tar.gz`，压缩包内根目录固定为 `nvidia_hck`，并在 `dist/` 同时输出独立部署脚本 `deploy_nvidia_hck.sh`（脚本不打进压缩包）。
- 压缩包内 `ros2/.deploy/` 固定包含 `files.sha256`、`packages.list`、`bundle_meta.env`，用于目标机识别变更包并做增量构建。
- 部署脚本默认 `auto` 模式：自动判定 quick/clean，并在检测到 `msg/srv/action` 或关键构建文件变更时自动降级为 clean 全量构建。
- 部署脚本会自动检查系统依赖（apt + rosdep）与 Astra 原生依赖（`libuvc`/`libglog`）；若缺失会自动执行 `ros2/scripts/fetch_local_libuvc.sh` 准备本地依赖。
- 部署脚本在 quick 路径下会检测 `install` 缺包、残留包与 `install/setup.bash` 缺失，必要时自动回退 clean 级全量编译修复。
- 部署脚本完成后会自动写入 `~/.bashrc` 工作区 source 区块，保证重启后新终端可直接 `ros2 launch`。
- 部署脚本失败时会输出当前阶段和下一条建议命令，减少手工排查成本。
- 若部署脚本提示“历史错误压缩包结构（ros2/.deploy/nvidia_hck/...）”，说明使用了旧错误包，需在开发机重新打包并重传双文件。
- 目标机首次运行仍然需要 ROS 2 基础环境存在在 `/opt/ros/<distro>`。当前的一键脚本负责项目部署，不负责为所有 Jetson 系统完整安装 ROS 2。
- 一键配置脚本默认不安装开机自启服务，部署完成后由开发人员手动启动节点。
- 如果后续显式安装开机自启服务，则默认走无界面模式，也就是只发布话题，不弹出图像预览窗口。
- 打包和部署脚本现在是按“整个工作区”来设计的。后续新增包后，应优先复用现有打包/部署脚本，而不是另起一套单独流程。

## 推荐接手方式

- 优先先读：
  - `README.md`
  - `DEPLOY_GUIDE.md`
  - `ros2/README.md`
  - `AI_HANDOFF.md`
- 再看部署脚本：
  - `ros2/scripts/configure_jetson_nano.sh`
  - `ros2/scripts/package_ros2_bundle.sh`
  - `ros2/scripts/build_vehicle_monitor_frontend.sh`
- 如需看网页监控，优先看 `vehicle_remote_monitor` 包和 `run_remote_monitor.sh`。
- 如需扩展小车功能，优先在 `ros2/src/` 下新增自己的功能包或 bringup 包。
- 如需修改底盘驱动，优先看 `ros2/src/tarkbot_robot`，只有在核对协议时才回头参考根目录的 ROS 1 旧包。
- 如需改相机接入能力，优先改 `astra_pro_bringup`，不要先动第三方驱动。
