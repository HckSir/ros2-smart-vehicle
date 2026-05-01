# 小车远程监控与交互平台计划（单车云控 V1）

## 进度看板（实时）

- 最后更新：2026-03-30
- 维护规则：每次功能开发、联调、部署验证完成后，必须同步更新本文件勾选状态。
- 勾选约定：`[x]` 已完成，`[ ]` 未完成。

### 阶段进度

- [x] 第一阶段：监控平台可用（基础链路打通）
- [x] 第二阶段：前端框架升级（React + TypeScript + Vite，静态部署不变）
- [x] 第三阶段：单车云控作战台 V1（视频+接管同屏、急停优先、时间线）
- [ ] 第四阶段：YOLOv8 综合感知接入（交通标志 + 红绿灯 + 采集训练部署）

## 平台定位（当前统一口径）

- 这是一个**毕业设计单车版**“无人车远程监控与接管平台”。
- 当前目标是模拟无人驾驶远程云控平台的核心体验，不追求生产级多车调度。
- 第四阶段主线已切换为：**真实感知闭环优先**，即截图采集、数据整理、训练导出、车端部署、网页叠框一条线打通。

### 当前范围

- [x] 内网单车远程监控与接管演示
- [x] 桌面端优先（手机仅降级可视）
- [x] 统一感知模型覆盖交通标志与红绿灯
- [x] 网页承担截图采集入口

### 非当前范围

- [x] 不做公网暴露
- [x] 不做完整登录权限系统（仅实验声明）
- [x] 不做在线标注编辑
- [x] 不做多模型聚合与在线学习

## 总体架构

### 小车端职责

- 运行 ROS 2 功能节点
- 运行桥接服务（`rosbridge_server`、WebRTC 图像流服务）
- 运行系统监控节点（资源与网络链路）
- 运行 YOLOv8 统一感知节点（交通标志 + 红绿灯）
- 提供静态网页资源与截图保存接口

### 开发机职责

- 使用浏览器访问监控平台
- 通过网页连接部署机并执行截图采集
- 使用根目录 `model_training/` 内的离线工具做标注、数据集切分、训练与 ONNX 导出
- 使用 RViz 做高精度调试
- 使用 SSH 做远程维护和部署操作

### 职责分离原则

- 网页负责：接管操作、关键状态监控、告警可视化、截图采集、感知叠框展示
- 开发机训练工具负责：数据整理、数据集切分、模型训练、ONNX 导出
- 小车端负责：真实推理、截图落盘、engine 缓存、部署验证
- RViz 负责：原始图像调试、点云调试、TF 调试、高精度开发分析

## 数据链路规划

### 数值与控制链路

- [x] 小车端运行 `rosbridge_server`
- [x] 网页通过 WebSocket 读取 ROS 2 数据
- [x] 网页通过 WebSocket 调用 ROS 2 服务与发布控制指令

### 图像链路

- [x] 小车端提供 WebRTC 图像流服务
- [x] 网页通过 WebRTC 查看彩色图和深度伪彩图
- [x] 原始图像调试继续交给 RViz

### 感知链路

- [x] 网页订阅 `/perception/summary`
- [x] 前端按归一化框坐标叠加检测框
- [ ] 真实 YOLOv8 节点输出交通标志与红绿灯结果
- [ ] Jetson 首次部署自动生成 TensorRT engine

### 数据采集链路

- [x] 网页主视频支持单次截图
- [x] 网页主视频支持定时截图
- [x] 截图文件通过 HTTP 上传到车端
- [x] 车端保存 `captures.jsonl` 元数据

## 平台功能分层（勾选清单）

## 一、监控层

### P0

- [x] 主彩色实时视频流
- [x] 深度伪彩实时视频流
- [x] 小车轨迹图
- [x] 电池电压数值
- [x] 速度与位姿数值卡片
- [x] IMU 摘要
- [x] 话题延迟与超时告警

### P1

- [x] 感知结果展示（统一订阅 `/perception/summary`）
- [x] 主视频检测框叠加
- [x] 感知状态区分（模型未启动 / 感知未就绪 / 在线无目标 / 话题超时）
- [ ] 真实交通标志结果展示
- [ ] 真实红绿灯三态结果展示
- [ ] 节点在线状态
- [ ] 数据更新时间（按节点维度）

### P2

- [ ] 感知结果历史列表
- [ ] 目标类别统计
- [ ] 图像帧率细分（视频 / 感知）

## 二、交互层

### P0

- [x] 单击接管 / 释放接管 / 急停优先级闭环
- [x] 沉浸式键盘控制（`W/S/A/D/Q/E/方向键/Space/Shift`）
- [x] 松手即停
- [x] 当前控制状态显示
- [x] 当前输出速度显示
- [x] 控制安全告警可视化（模式冲突/链路风险）

### P1

- [x] IMU 校准按钮
- [x] 灯光颜色控制
- [x] 灯光模式切换
- [x] 蜂鸣器触发
- [x] 非紧急控制折叠侧栏（IMU/灯光/蜂鸣）
- [x] 自动模式切换
- [x] 自动识别模式切换

## 三、数据采集与训练层

### P0

- [x] 网页截图采集工具条
- [x] 单次截图
- [x] 定时截图
- [x] 车端截图落盘（`~/nvidia_hck_data/perception_v1/sessions/<session_id>/images/`）
- [x] 截图元数据索引（`captures.jsonl`）

### P1

- [ ] 自采数据首轮冻结
- [ ] 按采集会话切分 `train/val/test = 8/1/1`
- [ ] 统一 `labels.txt` 冻结
- [ ] YOLO detection 标注流程稳定
- [ ] 单模型训练（交通标志 + 红绿灯）
- [ ] 验证指标通过首轮验收
- [ ] 导出 `best.onnx`

### P2

- [ ] 误检漏检样例留档
- [ ] 混淆矩阵留档
- [ ] 数据集增量补采流程

## 四、系统监控层

### P1

- [x] CPU 使用率
- [x] 内存使用率
- [x] 磁盘占用
- [x] 系统温度
- [x] Wi-Fi 信号强度
- [x] 网络上下行速率
- [x] RTT / 抖动 / 丢包
- [x] 系统运行时间

## 当前基础能力检查

### 已接通能力

- [x] `/bat_vol`
- [x] `/odom`
- [x] `/imu`
- [x] `/system/status`
- [x] `/system/network_link`
- [x] `/perception/summary`（前端订阅链路已接通）
- [x] `/calibrate_imu`
- [x] `LightSet`
- [x] 彩色图话题
- [x] 深度伪彩图话题
- [x] `rosbridge_server`
- [x] WebRTC 图像流服务
- [x] 小车端静态网页服务
- [x] 网页截图上传接口 `POST /dataset/capture/frame`

### 尚缺关键能力

- [ ] 真实 ONNX 模型就位
- [ ] Jetson engine 成功生成
- [ ] 真实统一感知结果稳定输出
- [ ] 红绿灯三态与交通标志联合验证通过
- [ ] 自采数据集首轮冻结

## 数据目录约定

- 开发机训练脚本固定放在 `/home/hck/nvidia_hck/model_training/`
- 开发机训练数据固定放在 `/home/hck/nvidia_hck/model_training/data/`
- 开发机原始 session 归档：`/home/hck/nvidia_hck/model_training/data/raw/`
- 开发机标注整理目录：`/home/hck/nvidia_hck/model_training/data/labeling/`
- 开发机训练数据集目录：`/home/hck/nvidia_hck/model_training/data/dataset/`
- 开发机 ONNX 与导出目录：`/home/hck/nvidia_hck/model_training/data/exports/`
- 开发机训练产物目录：`/home/hck/nvidia_hck/model_training/data/runs/`
- 部署机截图原始落盘仍在 `~/nvidia_hck_data/perception_v1/sessions/`

## 训练与部署约定

- 第一版基础模型固定使用 `YOLOv8n`
- 第一版采用单模型统一检测交通标志与红绿灯
- 红绿灯第一版固定区分：`traffic_light_red`、`traffic_light_yellow`、`traffic_light_green`
- 标注、切分、训练、导出全部在开发机（训练机）执行
- 部署机（小车）只负责网页采图、保存截图、加载 ONNX、生成 engine、运行真实推理
- 开发机导出的 `best.onnx` 与冻结后的 `labels.txt` 需要回传到 `ros2/src/vehicle_perception_yolov8/models/`
- 正式部署物固定包含 `best.onnx` 与 `labels.txt`
- Jetson 首次部署后本机生成 `~/.cache/nvidia_hck/tensorrt/unified_perception.engine`

## 约束

- [x] 每次新增平台功能后，必须评估部署与文档影响
- [x] 控制类能力上线前必须补安全约束（限速、停止优先级、自动/手动冲突处理）
- [x] 网页优先服务内网开发环境，不考虑公网暴露
- [x] 单车毕设场景优先，不扩展多车调度复杂度
- [x] 原始数据、大模型文件、训练运行目录不进入仓库

## 下一步执行清单（按优先级）

- [ ] 放置正式 `best.onnx` 与完整 `labels.txt`
- [ ] 用网页截图工具完成首轮实采
- [ ] 完成交通标志与红绿灯标注
- [ ] 用会话级切分工具生成 `train/val/test`
- [ ] 训练 YOLOv8n 单模型并导出 `best.onnx`
- [ ] 在 Jetson 上验证 engine 生成与真实检测输出
