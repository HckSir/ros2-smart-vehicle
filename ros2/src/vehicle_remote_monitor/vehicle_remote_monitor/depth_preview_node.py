import numpy as np
import cv2
import rclpy
from cv_bridge import CvBridge, CvBridgeError
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image


class DepthPreviewNode(Node):
    def __init__(self) -> None:
        super().__init__("depth_preview_node")
        self.declare_parameter("depth_topic", "/camera/depth/image_raw")
        self.declare_parameter("preview_topic", "/camera/depth/image_web_preview")
        self.declare_parameter("colormap", "turbo")

        self._depth_topic = self.get_parameter("depth_topic").get_parameter_value().string_value
        self._preview_topic = self.get_parameter("preview_topic").get_parameter_value().string_value
        self._colormap_name = self.get_parameter("colormap").get_parameter_value().string_value.lower()

        self._bridge = CvBridge()
        self._publisher = self.create_publisher(Image, self._preview_topic, qos_profile_sensor_data)
        self._subscriber = self.create_subscription(
            Image,
            self._depth_topic,
            self._on_depth_image,
            qos_profile_sensor_data,
        )

        self.get_logger().info(f"深度输入话题: {self._depth_topic}")
        self.get_logger().info(f"网页预览输出话题: {self._preview_topic}")

    def _on_depth_image(self, msg: Image) -> None:
        try:
            depth_image = self._bridge.imgmsg_to_cv2(msg, desired_encoding="passthrough")
            preview = self._make_preview(depth_image)
            preview_msg = self._bridge.cv2_to_imgmsg(preview, encoding="bgr8")
            preview_msg.header = msg.header
            self._publisher.publish(preview_msg)
        except CvBridgeError as exc:
            self.get_logger().error(f"深度图转换失败: {exc}")

    def _make_preview(self, depth_image: np.ndarray) -> np.ndarray:
        depth = np.asarray(depth_image)
        if depth.ndim == 3:
            depth = depth[:, :, 0]

        valid_mask = np.isfinite(depth) & (depth > 0)
        if not np.any(valid_mask):
            return np.zeros((depth.shape[0], depth.shape[1], 3), dtype=np.uint8)

        depth_float = depth.astype(np.float32, copy=False)
        valid_depth = depth_float[valid_mask]

        lower = float(np.percentile(valid_depth, 2.0))
        upper = float(np.percentile(valid_depth, 98.0))
        if upper <= lower:
            lower = float(valid_depth.min())
            upper = float(valid_depth.max())

        scaled = np.zeros(depth.shape, dtype=np.uint8)
        if upper <= lower:
            scaled[valid_mask] = 255
        else:
            clipped = np.clip(depth_float, lower, upper)
            normalized = (clipped - lower) * 255.0 / (upper - lower)
            scaled[valid_mask] = normalized[valid_mask].astype(np.uint8)

        colormap = cv2.COLORMAP_TURBO if self._colormap_name == "turbo" else cv2.COLORMAP_JET
        return cv2.applyColorMap(scaled, colormap)


def main(args=None) -> None:
    rclpy.init(args=args)
    node = DepthPreviewNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
