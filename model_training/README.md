# 模型训练目录

本目录只给开发机（训练机）使用，不再提供开发机 Web 标注/训练门户。

> 公开仓库只包含训练脚本、类别表与说明，不包含数据集、`*.pt` 权重和训练产物。数据默认放在 `model_training/data/`，已被 `.gitignore` 忽略。
>
> 训练依赖见 `requirements.txt`。Ultralytics YOLOv8 采用 AGPL-3.0，本仓库整体也按 AGPL-3.0 发布。

当前推荐流程是：

1. 小车端网页监控页负责截图采集与导出 `session zip`
2. 开发机把要训练的图片和同名 AnyLabeling `JSON` 整理到一个扁平目录
3. 开发机先统计标注数量，再运行一键脚本完成数据集切分、训练、ONNX 导出
4. 将模型同步到 `ros2/src/vehicle_perception_yolov8/models/`
5. 重新打包并部署到小车

## 1. 推荐标注软件

推荐使用 `AnyLabeling`。

原因：

- 仍在维护，支持桌面端运行
- 支持矩形框标注，适合当前目标检测任务
- 支持导出 YOLO 标注格式

官方资料：

- 文档：`https://anylabeling.nrl.ai/`
- 安装说明：`https://anylabeling.nrl.ai/docs/installation`
- 数据导出：`https://anylabeling.nrl.ai/docs/data-exporting`
- GitHub：`https://github.com/vietanhdev/anylabeling`

不推荐再把 `labelImg` 作为主流程工具，原因是其官方仓库已在 2024-02-29 归档为只读：

- `https://github.com/HumanSignal/labelImg`

安装示例：

```bash
python3 -m pip install anylabeling
anylabeling
```

如果你更喜欢免安装，也可以直接下载 AnyLabeling 官方发布的桌面二进制包。

## 2. 训练前先冻结类别表

训练、部署和网页显示必须共用同一份类别顺序。

先编辑：

```text
~/nvidia_hck/model_training/labels.txt
```

要求：

- 一行一个类别
- 顺序一旦开始标注，尽量不要再改
- 导出到小车前，要把同一份类别表同步到：

```text
~/nvidia_hck/ros2/src/vehicle_perception_yolov8/models/labels.txt
```

## 3. 目录结构

```text
model_training/
├── README.md
├── requirements.txt
├── labels.txt
├── annotation_utils.py
├── stats_annotations.py
├── prepare_dataset.py
├── train_yolov8.py
├── evaluate_training.py
├── export_onnx.py
├── run_train_pipeline.py
└── data/
    ├── raw/
    ├── annotated/
    ├── labeling/
    ├── dataset/
    ├── runs/
    └── exports/
```

各目录用途：

- `data/raw/`：保存从小车端导回的原始 `session zip`
- `data/annotated/`：当前推荐标注池，直接混放图片和同名 AnyLabeling `JSON`
- `data/labeling/<session_id>/images/`：旧版 session 标注目录，脚本仍兼容
- `data/labeling/<session_id>/labels/`：旧版 session 标签目录，脚本仍兼容
- `data/dataset/`：切分后的 `train/val/test`
- `data/runs/`：训练输出目录，保存 `best.pt`
- `data/exports/`：ONNX 导出目录

当前推荐结构：

```text
data/annotated/
├── image_0001.png
├── image_0001.json
├── image_0002.jpg
└── image_0002.json
```

要求：

- 图片和标注同目录混放
- 图片与标注必须严格同名，例如 `abc.png` 对应 `abc.json`
- 当前推荐直接保留 AnyLabeling 原生 `JSON`
- 训练脚本会在切分数据集时自动把 `JSON` 转成 YOLO detection `txt`
- 若某张图片暂时没有 `JSON`，会自动作为负样本（空标注）纳入训练
- 如仍保留历史 `data/labeling/<session_id>/images + labels` 目录，脚本也能继续读取

## 4. 标注流程

### 4.1 从小车端导出原始采集数据

在开发机浏览器访问：

```text
http://<robot-ip>:8081/
```

通过网页右侧截图采集工具完成：

- 设置 `session_name`
- 单次截图或定时截图
- 采完后执行 zip 导出

把导出的压缩包归档到：

```text
~/nvidia_hck/model_training/data/raw/
```

### 4.2 解压并整理到统一标注目录

推荐结构：

```text
~/nvidia_hck/model_training/data/raw/extracted/<session_id>/
~/nvidia_hck/model_training/data/annotated/
```

你可以手工解压，也可以用自己熟悉的文件管理器整理。关键是最终把所有要训练的图片和对应 AnyLabeling `.json` 都放到：

```text
~/nvidia_hck/model_training/data/annotated/
```

### 4.3 使用 AnyLabeling 做框选标注

建议操作：

1. 在 AnyLabeling 中打开 `data/annotated/`
2. 优先按 `model_training/labels.txt` 里的类别顺序创建标签
3. 使用矩形框完成目标检测标注
4. 直接保存 AnyLabeling 原生 `JSON`

说明：

- 训练脚本支持直接读取 AnyLabeling `JSON`
- 目前只接受 `rectangle` 标注
- 训练前会自动把 `JSON` 转成 YOLO `txt`
- 若 `model_training/labels.txt` 已存在，则类别顺序按该文件严格冻结
- 若 `model_training/labels.txt` 不存在，脚本会按“项目推荐顺序优先 + 新标签追加到末尾”自动生成

### 4.4 标注完成后先统计标签数量

先执行：

```bash
cd ~/nvidia_hck
python3 model_training/stats_annotations.py
```

默认会统计：

- 每个类别的框数量
- 每个类别出现过多少张图
- 总图片数
- 缺失标签文件数量
- 空标签文件数量
- 负样本图片数量
- 非法标注行数量

如需 JSON：

```bash
python3 model_training/stats_annotations.py --json
```

## 5. 一键划分数据集并训练

首次训练前，建议先补齐 Python 依赖：

```bash
cd ~/nvidia_hck/ros2
bash scripts/ensure_yolov8_python_deps.sh
```

回到项目根目录后执行：

```bash
cd ~/nvidia_hck
python3 model_training/run_train_pipeline.py --sync-runtime
```

默认行为：

1. 默认从 `model_training/data/annotated/` 读取所有已标注图片和同名 `JSON`
2. 自动识别当前数据源布局：
   - 扁平目录：自动读取 `JSON` 并转换成 YOLO `txt`，缺失 `JSON` 的图片自动作为负样本，并按 `15s` 采集时间窗切分 `train/val/test = 8/1/1`
   - 旧 session 目录：优先按 session 切分，不足时回退按图片切分
3. 默认训练 `YOLOv8n`，默认参数为 `epochs=120`、`imgsz=800`、`batch=12`、`patience=40`
4. 训练完成后自动评估 `val` 和 `test`
5. 导出 ONNX 到 `model_training/data/exports/<run_name>/best.onnx`
6. 把 `best.onnx` 和当前 `labels.txt` 同步到运行时模型目录

常用参数：

```bash
python3 model_training/run_train_pipeline.py \
  --train-ratio 0.8 \
  --val-ratio 0.1 \
  --test-ratio 0.1 \
  --model yolov8n.pt \
  --epochs 120 \
  --imgsz 800 \
  --batch 12 \
  --name unified_perception \
  --sync-runtime
```

如果你仍在使用旧的 session 目录结构，只训练指定 session：

```bash
python3 model_training/run_train_pipeline.py \
  --session-id session_20260408_101500 \
  --session-id session_20260408_103000 \
  --sync-runtime
```

如果你只想手工分步执行，也可以继续使用：

```bash
python3 model_training/prepare_dataset.py
python3 model_training/train_yolov8.py
python3 model_training/export_onnx.py --weights ~/nvidia_hck/model_training/data/runs/<run_name>/weights/best.pt
```

日常最简流程就是两条命令：

```bash
cd ~/nvidia_hck
python3 model_training/stats_annotations.py
python3 model_training/run_train_pipeline.py --sync-runtime
```

## 6. 训练完成后如何部署到小车

如果上一步使用了 `--sync-runtime`，开发机上的运行时模型目录已经更新为：

```text
~/nvidia_hck/ros2/src/vehicle_perception_yolov8/models/unified_perception.onnx
~/nvidia_hck/ros2/src/vehicle_perception_yolov8/models/labels.txt
```

然后执行：

```bash
cd ~/nvidia_hck/ros2
bash scripts/package_ros2_bundle.sh
```

把以下两个文件传到小车端同一目录：

- `dist/nvidia_hck_ros2_bundle.tar.gz`
- `dist/deploy_nvidia_hck.sh`

小车端部署：

```bash
bash deploy_nvidia_hck.sh --mode clean
```

这里推荐 `clean`，原因是模型更新后需要清理旧的 TensorRT engine 缓存，否则小车可能继续复用旧 engine：

```text
~/.cache/nvidia_hck/tensorrt/unified_perception.engine
```

如果你已经用 `quick` 部署过，也至少要在小车端手工删除旧 engine 后再重启真实感知节点。

## 7. 小车端验证

部署后在小车端执行：

```bash
ros2 launch vehicle_remote_monitor vehicle_remote_monitor.launch.py
```

然后检查：

```bash
ros2 topic echo /perception/summary --once
ls -l ~/.cache/nvidia_hck/tensorrt/unified_perception.engine
```

浏览器打开：

```text
http://<robot-ip>:8081/
```

如果网页不再显示“感知未就绪”，并且 `/perception/summary` 能输出真实检测结果，就说明部署成功。
