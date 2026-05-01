# Jetson Nano 部署说明（独立一键脚本版）

## 目标

- 开发机打包输出固定双文件
- 小车端使用独立脚本一键部署
- 默认 auto 模式自动判定 quick/clean，必要时可强制 clean 全量重建
- 部署与启动解耦（默认不自动启动）

## 开发机打包

```bash
cd /home/hck/nvidia_hck/ros2
bash scripts/package_ros2_bundle.sh
```

打包输出目录：

```bash
/home/hck/nvidia_hck/dist
```

打包后会得到：

- `nvidia_hck_ros2_bundle.tar.gz`（固定主包名）
- `deploy_nvidia_hck.sh`（独立部署脚本，不在压缩包内）
- `archive/nvidia_hck_ros2_bundle_<timestamp>.tar.gz`（时间戳备份）

说明：

- 打包脚本会默认构建前端静态资源
- 如需跳过前端构建：`bash scripts/package_ros2_bundle.sh --skip-frontend-build`
- 压缩包内根目录固定为 `nvidia_hck`
- 压缩包内会包含部署清单 `ros2/.deploy/*`，用于部署端自动识别变更包
- 正式统一感知模型请放在：
  - `ros2/src/vehicle_perception_yolov8/models/unified_perception.onnx`
  - `ros2/src/vehicle_perception_yolov8/models/labels.txt`
- 如目标机缺少真实感知运行时依赖，可执行：`bash ros2/scripts/ensure_perception_runtime_deps.sh`
- 标注、切分、训练、导出均在开发机（训练机）执行，不在目标机执行
- 开发机推荐使用 `AnyLabeling` 做离线标注
- 当前推荐标注池目录：`/home/hck/nvidia_hck/model_training/data/annotated/`（图片和同名 AnyLabeling `.json` 直接混放）
- 缺失 `.json` 的图片会自动作为负样本纳入训练
- 扁平标注池默认按 `15s` 采集时间窗切分，避免相邻帧同时落入 `train/val/test`
- 开发机标注统计：`python3 /home/hck/nvidia_hck/model_training/stats_annotations.py`
- 开发机一键训练入口：`python3 /home/hck/nvidia_hck/model_training/run_train_pipeline.py --sync-runtime`
- 一键训练默认参数：`epochs=120`、`imgsz=800`、`batch=12`、`patience=40`
- 一键训练完成后会自动输出 `val/test` 两套评估摘要
- 当前真实感知运行时默认输入尺寸也统一为 `800`

## 小车端一键部署

把这两个文件传到小车端同一目录：

- `deploy_nvidia_hck.sh`
- `nvidia_hck_ros2_bundle.tar.gz`

### 推荐部署流程（可直接照抄）

1) 进入双文件所在目录：

```bash
cd <your_bundle_dir>
ls -l deploy_nvidia_hck.sh nvidia_hck_ros2_bundle.tar.gz
```

2) 首次部署 / 新机器 / 大版本切换：

```bash
bash deploy_nvidia_hck.sh
```

3) 日常迭代部署（同样一条命令）：

```bash
bash deploy_nvidia_hck.sh
```

4) 若需要强制全量重建（忽略自动判定）：

```bash
bash deploy_nvidia_hck.sh --mode clean
```

5) 需要部署后立即拉起远程监控时：

```bash
bash deploy_nvidia_hck.sh --start
```

6) 若本次只是前端/控制逻辑小改，且希望跳过 TensorRT engine 预生成以缩短部署时间：

```bash
bash deploy_nvidia_hck.sh --skip-engine-build
```

说明：

- 若本次部署被自动判定或手动指定为 `clean`，同时又使用了 `--skip-engine-build`，部署脚本会默认保留旧的 `~/.cache/nvidia_hck/tensorrt/unified_perception.engine`
- 这样可以避免部署阶段跳过预生成后，首次启动真实感知又在运行时重新转换 engine
- 该用法只适合**没有更换 ONNX 模型**的场景；如果模型已更新，仍建议使用不带 `--skip-engine-build` 的 `clean` 部署，确保新模型生成新 engine

7) 压缩包不在默认位置时：

```bash
bash deploy_nvidia_hck.sh --bundle /path/to/nvidia_hck_ros2_bundle.tar.gz
```

默认行为：

- auto 模式（自动判定 quick / clean）
- 保留 `build/install/log`，做增量编译
- 自动检查并补齐系统依赖（apt + rosdep；网络失败时不中断部署）
- 自动清理失效的构建环境路径变量，减少 clean 后告警
- quick 下若检测到 `install` 缺包、残留包或 `install/setup.bash` 缺失，会自动回退 clean 级全量编译修复
- 不需要手动准备 Astra 原生依赖（`libuvc`/`libglog`；先尝试系统包修复，不足时自动执行 `ros2/scripts/fetch_local_libuvc.sh`）
- 自动检查并补齐 WebRTC Python 依赖（`aiortc` / `av` / `aiohttp`）
- 部署完成后自动更新 `~/.bashrc` 工作区环境块（重启后新终端可直接 `ros2 launch`）
- 不自动启动
- 检测到 `msg/srv/action` 或关键构建文件变更时自动切换为 clean
- 远程监控 launch 会同时启动 `cmd_vel_mux_controller` 与交通标志动作节点，默认控制模式为 `manual`；需要网页端切换到“自动驾驶”后，`/cmd_vel_auto` 才会经多路复用输出到 `/cmd_vel`
- 失败时会输出当前阶段和下一条可执行命令，避免停在半成品状态
- 若提示“历史错误压缩包结构（ros2/.deploy/nvidia_hck/...）”，需在开发机重新打包并重新传输双文件

旧环境清理策略：

- quick：自动停止相关进程/服务，保留 `build/install/log`，并跳过 `udev` 清理（保留设备映射稳定性）
- clean：执行完整清理（含 `build/install/log`、`~/.cache/nvidia_hck/tensorrt/`、相关服务与规则清理）后，自动从新工作区恢复底盘/相机 `udev` 规则再全量构建

## 独立部署脚本参数

```bash
bash deploy_nvidia_hck.sh [选项]
```

- `--bundle <path>`：压缩包路径（默认自动探测当前目录/HOME/脚本目录）
- `--workspace <path>`：工作区目录（默认 `~/nvidia_hck`）
- `--mode auto|quick|clean`：部署模式（默认 `auto`）
- `--start`：部署完成后启动远程监控脚本
- `--skip-engine-build`：跳过部署阶段 TensorRT engine 预生成
  - 适合前端、网页控制逻辑、小范围 Python 逻辑迭代时使用
  - 若目标机已有 `~/.cache/nvidia_hck/tensorrt/unified_perception.engine`，后续启动会直接复用
  - 若目标机没有现成 engine，真实感知节点首次启动时仍会兜底生成 engine，但首次打开网页等待时间会更长
  - 若本次部署走 `clean`，脚本会默认保留旧 engine 缓存，避免“跳过预生成后运行时又重新转换”
- `--ros-distro <name>`：ROS 2 发行版（默认优先 `ROS_DISTRO`，其次 `humble`）
- `--with-deps`：兼容旧命令，当前可省略（脚本默认已自动补依赖）

## 模式说明

### quick

- 停相关进程/服务，但保留 `build/install/log`
- 同步覆盖工作区（保留构建缓存）
- 自动识别变更包并执行增量编译
- 若检测到接口/构建关键变更，会自动切换为 clean

### clean

- 执行完整清理
- 默认清理旧 TensorRT engine 缓存：`~/.cache/nvidia_hck/tensorrt/`
- 若同时使用 `--skip-engine-build`，会默认保留旧 engine 缓存以便复用
- 覆盖更新工作区
- 全量编译
- 若存在 `unified_perception.onnx`，部署阶段会自动预生成新的 TensorRT engine

### auto（默认）

- 自动根据工作区状态与变更风险判定使用 quick 或 clean

## 小车端验证

部署完成后，重新打开终端执行：

```bash
ros2 launch astra_pro_bringup astra_pro_preview.launch.py
ros2 launch tarkbot_robot robot.launch.py
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py
```

其中 `vehicle_remote_monitor.launch.py` 启动前会先检查监控保留端口 `8080/8081/9090`：

- 若占用者是本项目旧的 `rosbridge` / `webrtc` / 静态网页进程，会先自动清理再启动
- 若占用者不是本项目进程，会直接报出 PID 与命令行并拒绝启动，避免误杀其他服务

首次启动真实感知时：

- 若存在 `ros2/src/vehicle_perception_yolov8/models/unified_perception.onnx`
- 部署脚本会优先在部署阶段预生成 `~/.cache/nvidia_hck/tensorrt/unified_perception.engine`
- 若部署阶段被显式跳过，节点启动时仍会尝试兜底生成 engine
- 若希望后续日常部署更快，可在部署命令里加 `--skip-engine-build`；确认目标机已有可用 engine 后再这样做最稳妥
- 真实感知运行时直接使用 TensorRT engine 推理，不再依赖 Jetson 侧 PyTorch / Ultralytics
- 若未放置 ONNX 或生成失败，网页会显示“感知未就绪”，但监控与截图采集仍可使用
- 若手动 `ros2 launch` 时覆盖过 `perception_imgsz`，请与当前模型保持一致；当前默认模型输入尺寸是 `800`
- 若训练侧把 `imgsz` 改成新的尺寸，部署前要同步更新运行时 `perception_imgsz`，否则会出现 `could not broadcast input array from shape (1,3,640,640) into shape (1,3,800,800)` 这类尺寸不匹配错误

如果要回退到 mock 感知：

```bash
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py \
  start_yolov8_perception:=false \
  start_mock_perception:=true
```

交通标志动作响应验证：

```bash
ros2 topic echo /traffic_action/mode_status
ros2 topic echo /traffic_action/status
ros2 topic echo /cmd_vel_manual
ros2 topic echo /cmd_vel_auto
ros2 topic echo /cmd_vel
```

网页打开后先保持“人工接管”，此时 `/traffic_action/mode_status` 应显示 `manual`，键盘速度只会出现在 `/cmd_vel_manual`，不会再被 `/cmd_vel_auto` 抢占；点击“自动驾驶”后，`/traffic_action/mode_status` 应切换到 `auto`，mock 感知会循环发布 `green/red/right/stop/speed_limit`，`/cmd_vel_auto` 经多路复用后输出到 `/cmd_vel`。切回“人工接管”或按 Space 急停后，模式应回到 `manual`，`/cmd_vel` 立即归零。
自动驾驶规则与阈值默认持久化到：

```text
~/nvidia_hck_data/config/traffic_action.yaml
```

网页“系统参数配置”支持直接修改全局阈值、默认前进速度、目标丢失宽限期和规则表；点击“保存并立即生效”后会同步写回该文件。自动动作启停只通过右侧“自动驾驶 / 人工接管”切换，不随 YAML 持久化。目标存在但低于动作阈值时会显示“目标低于阈值”，用于区分真正无目标；当前完全无目标时会按默认前进速度巡航。规则表现在支持“最小面积 / 最大面积 (%)”，只有检测框面积落在区间内才会执行规则；前端叠框会直接显示面积百分比，便于现场调参。`duration / hold` 也会在前端按动作类型直接解释。

若要通过脚本启动远程监控：

```bash
cd ~/nvidia_hck/ros2
bash scripts/run_remote_monitor.sh
```

网页地址：

```bash
http://<robot-ip>:8081/
```

WebRTC 视频链路健康检查：

```bash
curl http://<robot-ip>:8080/webrtc/health
```

返回 `{"ok": true, ...}` 表示视频信令服务已启动。

截图采集接口验证：

```bash
curl -X OPTIONS -i http://<robot-ip>:8080/dataset/capture/frame
```

浏览器打开监控页后，执行一次“单次截图”，应能在小车端看到：

```bash
ls ~/nvidia_hck_data/perception_v1/sessions
find ~/nvidia_hck_data/perception_v1/sessions -name captures.jsonl
```

图片列表与导出验证：

```bash
# 列出某个 session 的图片
curl http://<robot-ip>:8080/dataset/sessions/<session_id>/list

# 下载整个 session 为 zip
curl -o <session_id>.zip http://<robot-ip>:8080/dataset/sessions/<session_id>/export
```

> 注意：节点每次启动时会自动清理 `~/nvidia_hck_data/perception_v1/sessions/` 下的旧数据。

开发机（训练机）后续步骤不在本部署文档内展开，统一参考：

```text
/home/hck/nvidia_hck/model_training/README.md
```

开发机训练完成后，建议按这个顺序操作：

1. 在开发机执行 `python3 /home/hck/nvidia_hck/model_training/run_train_pipeline.py --sync-runtime`
2. 回到 `/home/hck/nvidia_hck/ros2` 执行 `bash scripts/package_ros2_bundle.sh`
3. 把新的 `nvidia_hck_ros2_bundle.tar.gz` 与 `deploy_nvidia_hck.sh` 重新传到小车端
4. 在小车端重新执行 `bash deploy_nvidia_hck.sh --mode clean`

之所以推荐 `clean`，是因为模型更新后需要清理旧的 TensorRT engine 缓存：

```text
~/.cache/nvidia_hck/tensorrt/unified_perception.engine
```

如果继续复用旧 engine，小车可能仍在跑旧模型。

真实感知验证：

```bash
ros2 topic echo /perception/summary --once
```

若 engine 已生成成功，可再检查：

```bash
ls -l ~/.cache/nvidia_hck/tensorrt/unified_perception.engine
```

## 常用脚本

- 清理旧环境：`ros2/scripts/cleanup_old_environment.sh`
- 配置目标机：`ros2/scripts/configure_jetson_nano.sh`
- WebRTC 依赖修复：`ros2/scripts/ensure_webrtc_python_deps.sh`
- 真实感知运行时依赖修复：`ros2/scripts/ensure_perception_runtime_deps.sh`
- TensorRT engine 预生成：`ros2/scripts/prebuild_perception_engine.sh`
- 打包：`ros2/scripts/package_ros2_bundle.sh`
- 前端构建：`ros2/scripts/build_vehicle_monitor_frontend.sh`
- 相机启动：`ros2/scripts/run_astra.sh`
- 网页监控启动：`ros2/scripts/run_remote_monitor.sh`
- 安装开机自启：`ros2/scripts/install_autostart.sh`
