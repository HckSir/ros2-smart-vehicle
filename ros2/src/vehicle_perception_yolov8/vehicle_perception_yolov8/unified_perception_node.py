import time
from pathlib import Path

import rclpy
from cv_bridge import CvBridge, CvBridgeError
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image

from vehicle_perception_interfaces.msg import PerceptionSummary, PerceptionTarget

from .inference_backends import (
    Detection,
    InferenceBackendError,
    build_backend,
)


class UnifiedPerceptionNode(Node):
    def __init__(self) -> None:
        super().__init__("yolov8_unified_perception")
        self.declare_parameter("image_topic", "/camera/color/image_raw")
        self.declare_parameter("topic_name", "/perception/summary")
        self.declare_parameter("model_path", "")
        self.declare_parameter("labels_path", "")
        self.declare_parameter("backend", "tensorrt")
        self.declare_parameter("conf_threshold", 0.35)
        self.declare_parameter("iou_threshold", 0.45)
        self.declare_parameter("imgsz", 800)
        self.declare_parameter("frame_skip", 1)
        self.declare_parameter("engine_cache_path", "~/.cache/nvidia_hck/tensorrt/unified_perception.engine")
        self.declare_parameter("heartbeat_interval", 1.0)

        self._image_topic = self.get_parameter("image_topic").get_parameter_value().string_value
        self._topic_name = self.get_parameter("topic_name").get_parameter_value().string_value
        self._model_path = Path(
            self.get_parameter("model_path").get_parameter_value().string_value
        ).expanduser()
        self._labels_path = Path(
            self.get_parameter("labels_path").get_parameter_value().string_value
        ).expanduser()
        self._backend = self.get_parameter("backend").get_parameter_value().string_value or "tensorrt"
        self._conf_threshold = (
            self.get_parameter("conf_threshold").get_parameter_value().double_value
        )
        self._iou_threshold = self.get_parameter("iou_threshold").get_parameter_value().double_value
        self._imgsz = self.get_parameter("imgsz").get_parameter_value().integer_value
        self._frame_skip = max(
            1,
            self.get_parameter("frame_skip").get_parameter_value().integer_value,
        )
        self._engine_cache_path = Path(
            self.get_parameter("engine_cache_path").get_parameter_value().string_value
        ).expanduser()
        self._heartbeat_interval = (
            self.get_parameter("heartbeat_interval").get_parameter_value().double_value
        )

        self._bridge = CvBridge()
        self._publisher = self.create_publisher(PerceptionSummary, self._topic_name, 10)
        self._subscription = self.create_subscription(
            Image,
            self._image_topic,
            self._on_image,
            qos_profile_sensor_data,
        )
        self._heartbeat_timer = self.create_timer(self._heartbeat_interval, self._publish_heartbeat)

        self._labels = self._load_labels(self._labels_path)
        self._backend_runtime = None
        self._model_runtime_path: Path | None = None
        self._frame_counter = 0
        self._has_seen_image = False
        self._last_publish_monotonic = 0.0
        self._readiness_error = ""
        self._last_summary = "等待模型初始化"
        self._source_module = "yolov8_unified_perception"
        self._processing = False

        self._initialize_model()

        self.get_logger().info(f"真实感知输入话题: {self._image_topic}")
        self.get_logger().info(f"真实感知输出话题: {self._topic_name}")
        self.get_logger().info(f"推理后端: {self._backend}")
        self.get_logger().info(f"模型路径: {self._model_path}")
        self.get_logger().info(f"标签路径: {self._labels_path}")
        self.get_logger().info(f"Engine 缓存路径: {self._engine_cache_path}")

    def _dependency_hint(self) -> str:
        workspace_root = self._guess_workspace_root()
        if workspace_root is not None:
            helper_script = workspace_root / "scripts" / "ensure_perception_runtime_deps.sh"
            return f"请先执行 `bash {helper_script}`"
        return "请先执行 `bash ros2/scripts/ensure_perception_runtime_deps.sh`"

    def _guess_workspace_root(self) -> Path | None:
        search_roots = []
        if self._model_path:
            search_roots.extend(self._model_path.parents)
        search_roots.extend(Path(__file__).resolve().parents)

        for candidate in search_roots:
            scripts_dir = candidate / "scripts"
            if scripts_dir.is_dir() and (scripts_dir / "ensure_perception_runtime_deps.sh").exists():
                return candidate
        return None

    def _load_labels(self, labels_path: Path) -> list[str]:
        if not labels_path.exists():
            self.get_logger().warn(f"未找到标签文件，将使用默认 class_<id> 标签: {labels_path}")
            return []
        labels = [
            line.strip()
            for line in labels_path.read_text(encoding="utf-8").splitlines()
            if line.strip() and not line.lstrip().startswith("#")
        ]
        self.get_logger().info(f"已加载 {len(labels)} 个标签")
        return labels

    def _initialize_model(self) -> None:
        try:
            self._backend_runtime = build_backend(
                backend_name=self._backend,
                model_path=self._model_path,
                engine_cache_path=self._engine_cache_path,
                imgsz=int(self._imgsz),
                conf_threshold=float(self._conf_threshold),
                iou_threshold=float(self._iou_threshold),
            )
            self._model_runtime_path = (
                self._engine_cache_path
                if self._backend == "tensorrt" and self._engine_cache_path.exists()
                else self._model_path
            )
            self._readiness_error = ""
            self._last_summary = "模型已加载，等待图像输入"
            self.get_logger().info(f"真实感知模型加载完成: {self._model_runtime_path}")
        except InferenceBackendError as exc:
            self._readiness_error = f"{exc}；{self._dependency_hint()}"
            self.get_logger().error(self._readiness_error)
        except Exception as exc:  # pragma: no cover - depends on runtime environment
            self._readiness_error = f"模型加载失败: {exc}"
            self.get_logger().error(self._readiness_error)

    def _publish_summary(self, *, mode: str, summary_text: str, targets: list[PerceptionTarget]) -> None:
        message = PerceptionSummary()
        message.stamp = self.get_clock().now().to_msg()
        message.source_module = self._source_module
        message.mode = mode
        message.summary_text = summary_text
        message.targets = targets

        if targets:
            primary_target = max(targets, key=lambda item: item.score)
            message.primary_label = primary_target.label
            message.primary_score = float(primary_target.score)
        else:
            message.primary_label = "--"
            message.primary_score = 0.0

        self._publisher.publish(message)
        self._last_publish_monotonic = time.monotonic()
        self._last_summary = summary_text

    def _publish_heartbeat(self) -> None:
        if self._readiness_error:
            self._publish_summary(
                mode="not_ready",
                summary_text=f"感知未就绪：{self._readiness_error}",
                targets=[],
            )
            return

        now = time.monotonic()
        if self._has_seen_image:
            if now - self._last_publish_monotonic >= self._heartbeat_interval * 1.5:
                self._publish_summary(
                    mode=self._backend,
                    summary_text="模型在线，当前无目标",
                    targets=[],
                )
            return

        self._publish_summary(
            mode=self._backend,
            summary_text="模型已启动，等待图像输入",
            targets=[],
        )

    def _on_image(self, msg: Image) -> None:
        self._has_seen_image = True
        if self._readiness_error or self._backend_runtime is None:
            return

        self._frame_counter += 1
        if self._frame_counter % self._frame_skip != 0:
            return

        if self._processing:
            return

        self._processing = True
        try:
            frame = self._bridge.imgmsg_to_cv2(msg, desired_encoding="bgr8")
            targets = self._run_inference(frame)
            if targets:
                self._publish_summary(
                    mode=self._backend,
                    summary_text=f"检测到 {targets[0].label} 等 {len(targets)} 个目标",
                    targets=targets,
                )
            else:
                self._publish_summary(
                    mode=self._backend,
                    summary_text="模型在线，当前无目标",
                    targets=[],
                )
        except CvBridgeError as exc:
            self.get_logger().error(f"图像转换失败: {exc}")
        except Exception as exc:  # pragma: no cover - depends on external runtime
            self._readiness_error = f"推理失败: {exc}"
            self.get_logger().error(self._readiness_error)
        finally:
            self._processing = False

    def _run_inference(self, frame) -> list[PerceptionTarget]:
        if self._backend_runtime is None:
            return []

        detections = self._backend_runtime.predict(frame)
        targets: list[PerceptionTarget] = []
        for detection in detections:
            targets.append(self._detection_to_msg(detection))
        targets.sort(key=lambda item: item.score, reverse=True)
        return targets

    def _detection_to_msg(self, detection: Detection) -> PerceptionTarget:
        target = PerceptionTarget()
        target.label = self._resolve_label(detection.class_index)
        target.score = float(detection.score)
        target.center_x = float(detection.center_x)
        target.center_y = float(detection.center_y)
        target.width = float(detection.width)
        target.height = float(detection.height)
        target.extra_info = ""
        return target

    def _resolve_label(self, cls_index: int) -> str:
        if 0 <= cls_index < len(self._labels):
            return self._labels[cls_index]
        return f"class_{cls_index}"

    def destroy_node(self) -> bool:
        if self._backend_runtime is not None:
            try:
                self._backend_runtime.close()
            except Exception:
                pass
        return super().destroy_node()


def main(args=None) -> None:
    rclpy.init(args=args)
    node = UnifiedPerceptionNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
