# nvidia_hck

基于 ROS 2 Humble 的智能小车系统：Orbbec Astra Pro 深度相机、Tarkbot 底盘、YOLOv8 交通标志/红绿灯感知、交通规则动作控制、系统状态监控，以及 WebRTC 远程网页监控。

## 功能模块

- **底盘驱动**：串口驱动 Tarkbot 底盘，发布 `odom`、`imu`、`bat_vol`，订阅 `cmd_vel`、`beep`，支持底盘灯光控制。
- **相机接入**：Orbbec Astra Pro 驱动，支持彩色图、深度图与本地预览。
- **视觉感知**：YOLOv8 单模型统一检测交通标志与红绿灯，发布 `/perception/summary`；运行时使用 TensorRT 加速。
- **动作控制**：`cmd_vel` 多路复用，人工/自动模式裁决，按置信度与检测框面积执行交通规则动作。
- **系统监控**：CPU、内存、磁盘、温度、Wi-Fi、运行时长，以及网络链路 RTT/抖动/丢包/上下行状态。
- **远程监控**：WebRTC 实时视频、深度伪彩图、网页端控制与规则配置，React + TypeScript 前端。

## 目录结构

```text
nvidia_hck/
├── ros2/                       # ROS 2 工作区
│   ├── src/                    # 12 个功能包
│   ├── scripts/                # 构建、打包、部署辅助脚本
│   ├── env/                    # 环境变量脚本
│   ├── .deploy/                # 部署清单
│   └── README.md               # 工作区与包说明
├── DEPLOY_GUIDE.md             # Jetson 目标机部署说明
├── deploy_nvidia_hck.sh        # 目标机一键部署脚本
├── WEB_MONITOR_TASKS.md        # 远程监控任务说明
├── AI_HANDOFF.md               # 项目交接说明
└── AGENTS.md                   # 项目约定
```

## 环境要求

- Ubuntu 22.04（目标机）或 Ubuntu 24.04（开发机）
- ROS 2 Humble
- Python 3.10、OpenCV、`cv_bridge`
- Orbbec Astra Pro 相机、Tarkbot 底盘
- 可选：NVIDIA Jetson + TensorRT（真实感知推理）

## 构建

```bash
cd ros2
source /opt/ros/humble/setup.bash
rosdep install --from-paths src --ignore-src -r -y
colcon build --symlink-install
source install/setup.bash
```

## 运行

```bash
# 相机与本地预览
ros2 launch astra_pro_bringup astra_pro_preview.launch.py

# 底盘
ros2 launch tarkbot_robot robot.launch.py

# 远程网页监控（同时拉起感知、动作控制与 rosbridge）
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py
```

启动后打开 `http://<robot-ip>:8081/`。默认控制模式为人工接管，需要在网页切换到“自动驾驶”后才会执行交通规则动作。

回退到模拟感知：

```bash
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py \
  start_yolov8_perception:=false \
  start_mock_perception:=true
```

## 感知模型

- 模型：`ros2/src/vehicle_perception_yolov8/models/unified_perception.onnx`
- 标签：`ros2/src/vehicle_perception_yolov8/models/labels.txt`
- 默认输入尺寸：`800`
- 检测类别：交通标志与红绿灯统一检测，输出 `/perception/summary`

## 部署

打包（开发机）：

```bash
cd ros2
bash scripts/package_ros2_bundle.sh
```

部署（目标机，将 `deploy_nvidia_hck.sh` 与 `nvidia_hck_ros2_bundle.tar.gz` 放在同一目录）：

```bash
bash deploy_nvidia_hck.sh
```

强制全量重建：

```bash
bash deploy_nvidia_hck.sh --mode clean
```

详细流程、旧环境清理与验证命令见 [DEPLOY_GUIDE.md](DEPLOY_GUIDE.md)。

## 主要功能包

| 包 | 功能 |
|---|---|
| `astra_pro_bringup` | Astra 相机驱动启动与本地预览 |
| `ros2_astra_camera` | Orbbec 官方 ROS 2 驱动源码 |
| `tarkbot_robot` | Tarkbot 底盘串口驱动 |
| `tarkbot_robot_interfaces` | 底盘灯光控制接口 |
| `vehicle_perception_interfaces` | 感知结果统一接口 |
| `vehicle_perception_demo` | 模拟感知节点（调试回退） |
| `vehicle_perception_yolov8` | YOLOv8 统一感知节点 |
| `vehicle_action_interfaces` | 交通规则、模式与配置接口 |
| `vehicle_action_controller` | `cmd_vel` 多路复用与交通动作控制 |
| `vehicle_system_interfaces` | 系统状态接口 |
| `vehicle_system_monitor` | 系统资源与网络链路监控 |
| `vehicle_remote_monitor` | WebRTC 远程监控与网页服务 |

## 说明

- 模型训练与数据集管线不在本仓库内；仓库只保留运行时 ONNX 模型。
- 目标机部署默认工作区为 `~/nvidia_hck`，部署脚本会自动更新 `~/.bashrc` 中的 ROS 2 环境。

## License

[Apache-2.0](LICENSE)
