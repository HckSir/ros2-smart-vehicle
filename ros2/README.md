# ROS 2 工作区说明

工作区根目录：

- `/home/hck/nvidia_hck/ros2`

包目录：

- `/home/hck/nvidia_hck/ros2/src`

这是当前小车使用的 ROS 2 工作区。

## 包与节点

- `astra_pro_bringup`
  - 节点：`preview_node`
  - 功能：启动 Astra 驱动并本地预览彩色图、深度图
- `tarkbot_robot`
  - 节点：`tarkbot_robot`
  - 功能：底盘串口驱动，发布 `odom`、`imu`、`bat_vol`，订阅 `cmd_vel`、`beep`
- `tarkbot_robot_interfaces`
  - 接口：`LightSet`
  - 功能：底盘灯光控制接口定义
- `vehicle_perception_interfaces`
  - 接口：`PerceptionTarget`
  - 接口：`PerceptionSummary`
  - 功能：感知结果摘要与目标列表统一接口定义
- `vehicle_perception_demo`
  - 节点：`mock_perception_node`
  - 功能：发布演示用感知结果摘要，作为真实感知不可用时的手工回退入口
- `vehicle_perception_yolov8`
  - 节点：`unified_perception_node`
  - 功能：YOLOv8 单模型统一检测交通标志与红绿灯，发布 `/perception/summary`
  - 模型目录：`src/vehicle_perception_yolov8/models`
- `vehicle_action_interfaces`
  - 接口：`TrafficActionRule`
  - 接口：`TrafficActionConfig`
  - 接口：`TrafficActionModeStatus`
  - 接口：`TrafficActionStatus`
  - 接口：`GetTrafficActionConfig`
  - 接口：`GetTrafficActionMode`
  - 接口：`SetTrafficActionConfig`
  - 接口：`SetTrafficActionMode`
  - 功能：交通标志自动驾驶规则表、状态与网页端配置接口
- `vehicle_action_controller`
  - 节点：`cmd_vel_mux_controller`
  - 节点：`traffic_action_controller`
  - 功能：`cmd_vel` 多路复用、人工/自动控制模式裁决、自动驾驶规则执行与状态发布
  - 话题：前端人工控制发布到 `/cmd_vel_manual`，自动控制发布到 `/cmd_vel_auto`，多路复用后统一输出到 `/cmd_vel`
  - 决策：自动驾驶先按置信度过滤，再按规则面积区间筛选目标；多目标时优先执行框面积最大的可执行目标
  - 配置文件：`~/nvidia_hck_data/config/traffic_action.yaml`
- `vehicle_system_interfaces`
  - 接口：`SystemStatus`
  - 接口：`NetworkLinkStatus`
  - 接口：`SetNetworkTarget`
  - 功能：系统资源监控统一接口定义
- `vehicle_system_monitor`
  - 节点：`system_status_node`
  - 功能：发布 CPU、内存、磁盘、温度、Wi‑Fi、运行时长，以及网络链路 RTT/抖动/丢包/上下行等状态
- `vehicle_remote_monitor`
  - 节点：`depth_preview_node`
  - 节点：`webrtc_stream_server`
  - 节点：`static_web_server`
  - 功能：远程网页监控、深度伪彩图、WebRTC 视频推流、静态网页服务
  - 前端：`React + TypeScript + Vite`（源码在 `src/vehicle_remote_monitor/frontend`，构建产物输出到 `src/vehicle_remote_monitor/www`）
- `ros2_astra_camera`
  - 功能：Orbbec Astra 官方 ROS 2 驱动源码

## 常用启动

```bash
source /opt/ros/humble/setup.bash
source /home/hck/nvidia_hck/ros2/env/vehicle_remote_network.bash
source /home/hck/nvidia_hck/ros2/install/setup.bash
source /home/hck/nvidia_hck/ros2/env/astra_local_deps.bash
```

启动相机与本地预览：

```bash
ros2 launch astra_pro_bringup astra_pro_preview.launch.py
```

启动底盘：

```bash
ros2 launch tarkbot_robot robot.launch.py
```

启动远程网页监控：

```bash
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py
```

默认会启动真实统一感知节点（`start_yolov8_perception:=true`）并关闭 mock。
同时会启动 `cmd_vel_mux_controller` 和 `traffic_action_controller`（`start_action_controller:=true`），默认控制模式为 `manual`，网页初始处于“人工接管”，不会自动行驶。
自动驾驶配置为单套持久化 YAML：

- 默认路径：`~/nvidia_hck_data/config/traffic_action.yaml`
- 网页可在线配置全局阈值、默认前进速度、目标丢失宽限期以及“目标名 -> 动作规则表”
- 每条规则可配置最小/最大面积百分比；只有检测框面积落在区间内，该规则才会执行
- 多目标同时出现时，控制器会从“标签命中且面积在区间内”的目标里选择框面积最大的那个执行动作
- 命中规则执行规则动作；未命中规则按默认前进速度行驶；当前无目标时也会按默认前进速度巡航
- 目标低于动作阈值时状态显示为“目标低于阈值”，不会再混同为“无有效目标”
- 人工/自动模式是车端全局状态，通过 `/traffic_action/set_mode` 与 `/traffic_action/get_mode` 切换和同步
- 自动动作启停不写入 YAML；规则和阈值才会持久化
- 面积单位是占整幅画面的百分比，主视频叠框会直接显示该值，便于调参
- `duration`：只对 `turn_left/turn_right` 生效，表示转向持续时间
- `hold`：只对 `stop` 生效，表示停车保持时间
- `forward / speed_up / slow_down` 是连续动作，当前不会使用 `duration / hold`
启动前会先检查监控保留端口 `8080/8081/9090`：

- 若占用者是本项目旧的 `rosbridge` / `webrtc` / 静态网页进程，会先自动清理再启动
- 若占用者不是本项目进程，会直接报出 PID 与命令行并拒绝启动，避免误杀其他服务

指定“操作端 IP”作为链路延迟基准：

```bash
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py network_target_host:=<operator-ip>
```

也可以在网页右上角“桥接与链路”面板中在线修改/切回自动识别，无需改 launch 参数。

如果要手工回退到模拟感知：

```bash
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py \
  start_yolov8_perception:=false \
  start_mock_perception:=true
```

低速验证交通标志动作响应：

```bash
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py \
  start_yolov8_perception:=false \
  start_mock_perception:=true
```

打开网页后点击“自动驾驶”才会启用自动动作；点击“人工接管”或按 Space 急停会关闭自动动作并发送零速度。
网页“系统参数配置”里可以直接新增、编辑、删除、启停自动驾驶规则，并调节“目标丢失宽限期”和规则面积区间；点击“保存并立即生效”后会同步写回车端 YAML。自动动作启停只通过右侧“自动驾驶 / 人工接管”切换，不随 YAML 持久化。规则表里的面积区间、`duration / hold` 都已在前端按动作类型解释。

或直接使用脚本：

```bash
bash scripts/run_astra.sh
bash scripts/run_remote_monitor.sh
```

网页前端本地构建：

```bash
bash scripts/build_vehicle_monitor_frontend.sh
```

开发机（训练机）进行数据集整理、训练与导出：

```bash
cd /home/hck/nvidia_hck
bash ros2/scripts/ensure_yolov8_python_deps.sh
python3 model_training/stats_annotations.py
python3 model_training/run_train_pipeline.py --sync-runtime
```

推荐标注软件：

- `AnyLabeling`

当前推荐标注目录：

- `/home/hck/nvidia_hck/model_training/data/annotated/`
- 直接混放图片和同名 AnyLabeling `.json`
- 缺失 `.json` 的图片会自动作为负样本纳入训练

如果仍需走分步命令行流程：

```bash
cd /home/hck/nvidia_hck
python3 model_training/prepare_dataset.py
python3 model_training/train_yolov8.py
python3 model_training/export_onnx.py --weights /home/hck/nvidia_hck/model_training/data/runs/<run_name>/weights/best.pt
```

说明：

- 扁平标注池默认按 `15s` 采集时间窗切分，避免相邻帧同时落入 `train/val/test`
- 一键训练默认参数已调整为 `epochs=120`、`imgsz=800`、`batch=12`、`patience=40`
- 真实感知运行时默认输入尺寸也统一为 `800`
- 若手动启动远程监控并显式传参，请保持：`perception_imgsz:=800`
- 一键训练完成后会额外输出 `val/test` 两套评估摘要

完整开发机 / 部署机分工见：

```text
/home/hck/nvidia_hck/model_training/README.md
```

## 部署与脚本

- 清理旧环境：`bash scripts/cleanup_old_environment.sh`
- 配置目标机：`bash scripts/configure_jetson_nano.sh`
- 打包：`bash scripts/package_ros2_bundle.sh`
- 独立一键部署脚本模板（开发机）：`/home/hck/nvidia_hck/deploy_nvidia_hck.sh`
- WebRTC 依赖修复：`bash scripts/ensure_webrtc_python_deps.sh`
- 真实感知运行时依赖修复：`bash scripts/ensure_perception_runtime_deps.sh`
- 网页前端构建：`bash scripts/build_vehicle_monitor_frontend.sh`
- 相机快速启动：`bash scripts/run_astra.sh`
- 远程监控快速启动：`bash scripts/run_remote_monitor.sh`
- 安装开机自启：`bash scripts/install_autostart.sh`
- 开发机一键训练：`python3 /home/hck/nvidia_hck/model_training/run_train_pipeline.py --sync-runtime`

开发机打包后默认会在 `dist/` 生成两个并列文件：

- `nvidia_hck_ros2_bundle.tar.gz`
- `deploy_nvidia_hck.sh`

其中压缩包内根目录固定为 `nvidia_hck`，并包含部署清单 `ros2/.deploy/*` 供目标机识别变更包。

远程监控视频链路说明：

- 彩色图与深度预览图已改为 WebRTC 实时视频
- `rosbridge_server` 继续负责状态与控制
- 部署脚本会自动补齐 WebRTC Python 依赖（`aiortc`/`av`/`aiohttp`）
- 若手动执行 `ros2 launch` 前未跑部署脚本，可先执行 `bash scripts/ensure_webrtc_python_deps.sh`
- `vehicle_remote_monitor.launch.py` 会在启动前自动清理本项目遗留的 `8080/8081/9090` 端口占用；若端口被其他服务占用，会直接拒绝启动并打印占用 PID
- 自动驾驶规则持久化文件默认写入 `~/nvidia_hck_data/config/traffic_action.yaml`
- 控制模式状态话题默认发布到 `/traffic_action/mode_status`
- 若真实感知提示“感知未就绪”且模型文件已放置，可执行 `bash scripts/ensure_perception_runtime_deps.sh`
- 若 `src/vehicle_perception_yolov8/models/unified_perception.onnx` 尚未放置，网页会显示“感知未就绪”，但截图采集和监控页面仍可使用
- 若更换了训练输入尺寸，必须同步检查 `vehicle_remote_monitor.launch.py` 的 `perception_imgsz`，否则会出现 `640 -> 800` 之类的输入尺寸不匹配报错
- 每次替换新模型后，建议使用 `bash deploy_nvidia_hck.sh --mode clean` 重新部署，确保旧 TensorRT engine 被清理

目标机部署默认命令：

```bash
bash deploy_nvidia_hck.sh
```

如需跳过部署阶段 TensorRT engine 预生成：

```bash
bash deploy_nvidia_hck.sh --skip-engine-build
```

部署脚本默认会自动检测并处理常见问题：

- 自动判定 quick / clean
- 自动检查系统依赖（apt + rosdep）
- quick 下若检测到 `install` 缺包、残留包或 `install/setup.bash` 缺失会自动全量修复
- 构建前自动检查 Astra 原生依赖（`libuvc`/`libglog`）并按需执行 `bash scripts/fetch_local_libuvc.sh`
- 部署完成后自动更新 `~/.bashrc`，重启后新终端可直接 `ros2 launch`
- 失败时会直接给出当前阶段和下一条建议命令

若部署时提示“历史错误压缩包结构（ros2/.deploy/nvidia_hck/...）”，请在开发机重新执行 `bash scripts/package_ros2_bundle.sh` 后重传双文件。

## 远程监控入口

- 静态网页：`http://<robot-ip>:8081/`
- WebSocket：`ws://<robot-ip>:9090`
- WebRTC 信令与健康检查：`http://<robot-ip>:8080/webrtc/health`
- 截图采集上传接口：`http://<robot-ip>:8080/dataset/capture/frame`
- 页面当前支持：
  - 三分区云控布局（主视频 + 接管区 + 状态区）
  - 键盘接管控制（W/A/S/D、方向键、Q/E、Space、Shift）与急停
  - 事件时间线（会话内）
  - 主视频检测框叠加（消费 `/perception/summary`，显示标签、置信度、面积百分比）
  - 交通标志动作响应状态（消费 `/traffic_action/status`，通过 `/traffic_action/set_config` 配置）
  - 网页截图采集（单次截图 / 定时截图 / 较大尺寸图库预览 / 全屏查看 / zip 打包导出到开发机）
  - 电池电压 Sparkline 动态历史曲线（每 60 秒采样一次）
  - 网络链路监控（`/system/network_link`，RTT/抖动/丢包/上下行）
  - IMU 校准、灯光下发、蜂鸣器控制（折叠侧栏）
  - 系统资源监控（CPU、内存、磁盘、温度、Wi‑Fi、运行时长）
  - 启动时自动清理旧采集数据（`~/nvidia_hck_data/perception_v1/sessions/`）

数据采集 API：

- 截图上传：`POST http://<robot-ip>:8080/dataset/capture/frame`
- 图片列表：`GET http://<robot-ip>:8080/dataset/sessions/<session_id>/list`
- 图片访问：`GET http://<robot-ip>:8080/dataset/sessions/<session_id>/images/<filename>`
- 打包导出：`GET http://<robot-ip>:8080/dataset/sessions/<session_id>/export`（返回 zip）

## 统一感知模型放置

- 正式 ONNX：`/home/hck/nvidia_hck/ros2/src/vehicle_perception_yolov8/models/unified_perception.onnx`
- 类别表：`/home/hck/nvidia_hck/ros2/src/vehicle_perception_yolov8/models/labels.txt`
- Jetson engine 缓存：`~/.cache/nvidia_hck/tensorrt/unified_perception.engine`

首次在 Jetson 上启动真实感知时，会尝试用 `trtexec` 从 ONNX 生成 engine。
Jetson 侧真实推理直接使用 TensorRT Runtime，不再依赖 PyTorch / Ultralytics。
部署脚本默认会在部署阶段优先预生成 engine，减少首次打开网页时的等待时间。

## 数据采集与训练目录

- 开发机训练脚本目录：`/home/hck/nvidia_hck/model_training`
- 开发机训练数据目录：`/home/hck/nvidia_hck/model_training/data/`
- 开发机原始 session 归档：`/home/hck/nvidia_hck/model_training/data/raw/`
- 开发机标注整理目录：`/home/hck/nvidia_hck/model_training/data/labeling/`
- 开发机数据集目录：`/home/hck/nvidia_hck/model_training/data/dataset/`
- 开发机导出目录：`/home/hck/nvidia_hck/model_training/data/exports/`
- 开发机训练结果目录：`/home/hck/nvidia_hck/model_training/data/runs/`
- 部署机截图会话目录：`~/nvidia_hck_data/perception_v1/sessions/<session_id>/images/`
- 部署机截图元数据：`~/nvidia_hck_data/perception_v1/sessions/<session_id>/captures.jsonl`

## 常见注意事项

- `configure_jetson_nano.sh` 默认只配置环境，不会自动安装开机自启服务
- 底盘默认串口是 `/dev/tarkbot_base`
- 相机和底盘首次使用前都应先安装对应 `udev` 规则
- 如需开发机远程互通，建议两端统一：

```bash
export ROS_DOMAIN_ID=42
export ROS_LOCALHOST_ONLY=0
```
