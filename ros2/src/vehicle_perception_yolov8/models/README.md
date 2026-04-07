# 统一感知模型目录

- `unified_perception.onnx`：工作站导出的正式 ONNX 模型，部署时放到这里。
- `labels.txt`：统一类别表，训练、部署、网页显示共用。

首次在 Jetson 上启动真实感知节点时，会尝试用 `trtexec` 将 `unified_perception.onnx`
转换为 `~/.cache/nvidia_hck/tensorrt/unified_perception.engine`。
运行时推理直接使用 TensorRT engine，不依赖 Jetson 侧 PyTorch / Ultralytics。
推荐优先在部署阶段执行 `bash ros2/scripts/prebuild_perception_engine.sh` 预生成 engine。
