# ROS 2 智能小车 · 交通识别与远程监控

面向低速实验场景的 ROS 2 智能小车平台：Orbbec Astra Pro 深度相机、YOLOv8 五类交通目标感知、TensorRT 边缘部署、规则化动作控制，以及 WebRTC 远程网页监控。

![ROS 2](https://img.shields.io/badge/ROS_2-Humble-22314E?logo=ros)
![Ubuntu](https://img.shields.io/badge/Ubuntu-22.04-E95420?logo=ubuntu)
![Python](https://img.shields.io/badge/Python-3.10-3776AB?logo=python)
![YOLOv8](https://img.shields.io/badge/YOLOv8-nano-00FFFF)
![TensorRT](https://img.shields.io/badge/TensorRT-Jetson-76B900?logo=nvidia)
![License](https://img.shields.io/badge/License-AGPL_3.0-blue)

## 项目展示

| 实车平台 | 远程监控网页端 |
|:---:|:---:|
| <img src="docs/images/assembly.jpg" width="390"> | <img src="docs/images/web-ui.jpg" width="470"> |

*左：Jetson Orin Nano + Astra 相机 + Tarkbot 麦轮底盘；右：浏览器端实机界面，含实时视频、检测叠框、深度图、底盘状态与人工/自动切换。*

**五类交通目标识别效果（实测）**

<img src="docs/images/detection.jpg" width="100%">

*绿灯 0.92、红灯 0.91、右转 0.87、停止 0.93、限速 0.88。*

## 核心指标

| 指标 | 数值 | 说明 |
|---|---:|---|
| 测试集 mAP50-95 | **0.794** | 5 类交通目标，384 张数据集 |
| 测试集 Precision | **0.989** | 负样本已纳入评估 |
| 测试集 Recall | **0.986** | — |
| 验证集 mAP50-95 | **0.818** | 最佳轮次 epoch 93 |
| TensorRT 单帧推理 | 25–35 ms | Jetson Orin Nano |
| 网页控制链路延迟 | 30–45 ms | 同一 Wi-Fi 局域网 |
| 前端视频帧率 | 22–28 FPS | WebRTC 彩色视频 |
| 连接建立 | rosbridge 1.2 s / WebRTC 首帧 1.8 s | 浏览器首次打开 |

> 性能数据为 Jetson Orin Nano + 局域网环境下的阶段性观察记录，用于说明平台运行状态，不作为通用基准。

## 系统架构

<img src="docs/images/architecture.jpg" width="100%">

系统按四层拆分：

- **感知层**：Astra 相机驱动、深度预览、YOLOv8 统一感知节点。
- **决策控制层**：交通规则控制器、`cmd_vel` 多路仲裁、底盘串口驱动。
- **监控层**：系统资源、Wi-Fi 与网络链路状态采集。
- **通信与展示层**：WebRTC 视频、rosbridge 状态与控制、HTTP 截图接口、浏览器监控页面。

数据流上，感知结果以 `/perception/summary` 发布，动作控制器生成 `/cmd_vel_auto`；网页键盘产生 `/cmd_vel_manual`；两者经 `cmd_vel_mux_controller` 仲裁后统一输出 `/cmd_vel`。

<img src="docs/images/data-flow.jpg" width="100%">

## 功能模块

- **底盘驱动**：串口解析 Tarkbot 底盘协议，发布 `odom`、`imu`、`bat_vol`，订阅 `cmd_vel`、`beep`，支持灯光控制。
- **相机接入**：Orbbec Astra Pro 彩色图、深度图与本地预览，配套 udev 规则与 libuvc 依赖脚本。
- **视觉感知**：YOLOv8n 单模型统一检测绿灯、红灯、右转、停止、限速五类目标，输出检测摘要。
- **动作控制**：人工/自动模式状态机，按置信度与检测框面积区间执行前进、停车、转向、加减速等动作。
- **系统监控**：CPU、内存、磁盘、温度、Wi-Fi、运行时长，以及 RTT、抖动、丢包、上下行速率。
- **远程监控**：WebRTC 实时视频、深度伪彩图、键盘接管、急停、规则配置、截图采集与 session 导出。

## 关键技术点

**1. 单模型统一检测 + TensorRT 边缘部署**

把红绿灯与交通标志放进同一个检测头，避免两套模型和两次推理；训练侧统一导出 ONNX，车端用 TensorRT 加载并预生成 engine。部署脚本会处理输入尺寸（800×800）、engine 缓存失效和模型更新后的重建，避免出现 640/800 尺寸不匹配。

**2. `cmd_vel` 多路仲裁与安全切换**

人工控制与自动控制分别发布到 `/cmd_vel_manual` 和 `/cmd_vel_auto`，由仲裁节点按模式状态机选择输出。人工接管优先，切回人工或触发急停时 `/cmd_vel` 立即归零，避免网页与自动规则同时抢底盘。

<img src="docs/images/control-flow.jpg" width="62%">

*交通标志动作响应与 `cmd_vel` 仲裁流程：低置信度降速、连续帧稳定判定、一次性动作锁存。*

**3. WebRTC 与 rosbridge 双链路分离**

视频走 WebRTC，控制与状态走 rosbridge，视频短时波动不会阻塞控制链路。启动前检查 `8080/8081/9090` 端口占用，只清理本项目旧进程，避免误杀其他服务。

**4. 一键打包与目标机部署**

开发机打包 bundle 与部署清单，目标机脚本自动判定 `quick/clean`：增量编译或全量重建，清理旧 `build/install/log`、systemd 服务、udev 规则与 TensorRT engine 缓存，并自动补齐系统依赖。

## 硬件与软件环境

| 类别 | 配置 |
|---|---|
| 边缘计算 | NVIDIA Jetson Orin Nano |
| 相机 | Orbbec Astra Pro（RGB-D，USB 3.0） |
| 底盘 | Tarkbot 四轮底盘 + OpenCTR H60 控制器 |
| 供电 | 锂电池 |
| 目标机系统 | Ubuntu 22.04 + ROS 2 Humble |
| 开发机 | Ubuntu 24.04 + RTX 4060 Laptop（训练） |
| 主要依赖 | Python 3.10、OpenCV、cv_bridge、aiortc、rosbridge、TensorRT |

<img src="docs/images/hardware.jpg" width="92%">

*车体上下视图：计算板、控制板、Astra 相机、锂电池与麦轮。*

## 快速开始

```bash
cd ros2
source /opt/ros/humble/setup.bash
rosdep install --from-paths src --ignore-src -r -y
colcon build --symlink-install
source install/setup.bash
```

启动相机、底盘与远程监控：

```bash
# 相机与本地预览
ros2 launch astra_pro_bringup astra_pro_preview.launch.py

# 底盘
ros2 launch tarkbot_robot robot.launch.py

# 远程监控（同时拉起感知、动作控制与 rosbridge）
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py
```

浏览器打开 `http://<robot-ip>:8081/`。默认是人工接管模式，需要在网页切换到“自动驾驶”后才会执行交通规则动作。

回退到模拟感知：

```bash
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py \
  start_yolov8_perception:=false \
  start_mock_perception:=true
```

## 目标机部署

<img src="docs/images/deploy-flow.jpg" width="100%">

*开发机打包 → 目标机依赖检查、清理旧环境、`colcon build`、预生成 TensorRT engine → 网页端验证。*

部署脚本支持 `quick` / `clean` 两种模式；`clean` 会清理旧 `build/install/log`、systemd 服务、udev 规则与 TensorRT engine 缓存。完整步骤见 [DEPLOY_GUIDE.md](DEPLOY_GUIDE.md)。

## 数据与模型

数据集为实验室场景采集的交通目标图片，按 15 秒采集时间窗切分，避免相邻帧同时落入训练集和测试集。

<img src="docs/images/pipeline.jpg" width="100%">

*数据闭环：网页端采集 → AnyLabeling 标注 → YOLOv8n 训练评估 → ONNX / TensorRT 部署。*

训练、数据集切分与 ONNX 导出脚本在 [`model_training/`](model_training/README.md)；数据、权重与训练产物不随仓库发布。

| 项目 | 数值 |
|---|---:|
| 训练 / 验证 / 测试 | 302 / 38 / 44 |
| 类别数 | 5 |
| 标注框总数 | 709 |
| 负样本 | 7 |
| 模型 | YOLOv8n |
| 输入尺寸 | 800 × 800 |
| 训练轮次 | 120（最佳 93） |
| Batch | 12 |
| 训练设备 | RTX 4060 Laptop，约 7 分钟 |

测试集分类别 mAP50-95：

| 类别 | mAP50-95 |
|---|---:|
| green | 0.850 |
| red | 0.721 |
| right | 0.762 |
| stop | 0.777 |
| speed5 | 0.859 |

> 红灯与右转是当前弱类，远距离、小目标、逆光和角度变化时更容易出现置信度下降或框偏移。

## 测试结果

功能测试覆盖 10 项：相机采集、视频显示、识别叠框、动作响应、状态监控、键盘控制、截图采集、断线重连、模拟感知回退、相机恢复。关键链路均已闭环。

交通动作链路：`相机 → 统一感知 → /perception/summary → traffic_action_controller → /cmd_vel_auto → cmd_vel_mux_controller → /cmd_vel → 底盘`。

## 目录结构

<details>
<summary>展开查看</summary>

```text
nvidia_hck/
├── ros2/
│   ├── src/
│   │   ├── astra_pro_bringup/            # Astra 启动与预览
│   │   ├── ros2_astra_camera/            # Orbbec 官方驱动
│   │   ├── tarkbot_robot/                # 底盘串口驱动
│   │   ├── tarkbot_robot_interfaces/     # 灯光控制接口
│   │   ├── vehicle_perception_interfaces/# 感知结果接口
│   │   ├── vehicle_perception_demo/      # 模拟感知
│   │   ├── vehicle_perception_yolov8/    # YOLOv8 统一感知
│   │   ├── vehicle_action_interfaces/    # 交通规则接口
│   │   ├── vehicle_action_controller/    # 仲裁与动作控制
│   │   ├── vehicle_system_interfaces/    # 系统状态接口
│   │   ├── vehicle_system_monitor/       # 系统与网络监控
│   │   └── vehicle_remote_monitor/       # WebRTC 远程监控
│   ├── scripts/                          # 构建、打包、部署脚本
│   └── env/                              # 环境变量脚本
├── model_training/                       # 数据集切分、训练、评估与 ONNX 导出
├── docs/images/                          # README 图片
├── DEPLOY_GUIDE.md                       # 目标机部署说明
├── THIRD_PARTY_NOTICES.md                # 第三方组件许可说明
├── deploy_nvidia_hck.sh                  # 一键部署脚本
├── NOTICE
├── LICENSE
└── README.md
```

</details>

## 文档

- [ROS 2 工作区与包说明](ros2/README.md)
- [Jetson 目标机部署与验证](DEPLOY_GUIDE.md)
- [模型训练、评估与 ONNX 导出](model_training/README.md)
- [第三方组件许可说明](THIRD_PARTY_NOTICES.md)

## 局限与后续

- 数据集规模有限（384 张），红灯和右转仍偏弱，需要补充远距离、小目标、逆光样本。
- 仅在局域网环境验证，尚未覆盖复杂网络与弱网场景。
- 决策以规则映射为主，未引入 SLAM、路径规划和端到端行为决策。
- 后续可尝试 INT8 量化、多目标跟踪、更多交通标志类别与公开数据集对比。

## 说明

本项目为个人独立完成的作品，覆盖硬件接入、ROS 2 软件架构、模型训练与部署、控制逻辑、Web 前端与目标机部署全链路。

## License

Original code is licensed under [AGPL-3.0](LICENSE). Vendored third-party components retain their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
