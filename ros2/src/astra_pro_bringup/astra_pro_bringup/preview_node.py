import os
from typing import Optional

import cv2
import numpy as np
import rclpy
from cv_bridge import CvBridge, CvBridgeError
from rclpy.node import Node
from sensor_msgs.msg import Image


class PreviewNode(Node):
    def __init__(self) -> None:
        super().__init__("astra_preview")

        self.declare_parameter("color_topic", "/camera/color/image_raw")
        self.declare_parameter("depth_topic", "/camera/depth/image_raw")
        self.declare_parameter("show_color", True)
        self.declare_parameter("show_depth", True)

        self._color_topic = self.get_parameter("color_topic").get_parameter_value().string_value
        self._depth_topic = self.get_parameter("depth_topic").get_parameter_value().string_value
        self._show_color = self.get_parameter("show_color").get_parameter_value().bool_value
        self._show_depth = self.get_parameter("show_depth").get_parameter_value().bool_value

        self._bridge = CvBridge()
        self._last_color_frame: Optional[np.ndarray] = None
        self._last_depth_frame: Optional[np.ndarray] = None
        self._has_gui = bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))

        if not self._show_color and not self._show_depth:
            self.get_logger().warn("Both preview windows are disabled. The node will subscribe only.")

        if not self._has_gui:
            self.get_logger().warn("No GUI display detected. Preview windows will not be shown.")

        if self._show_color:
            self.create_subscription(Image, self._color_topic, self._on_color_image, 10)
        if self._show_depth:
            self.create_subscription(Image, self._depth_topic, self._on_depth_image, 10)

        self._timer = self.create_timer(0.03, self._render_frames)

        self.get_logger().info(f"Color topic: {self._color_topic}")
        self.get_logger().info(f"Depth topic: {self._depth_topic}")

    def _on_color_image(self, msg: Image) -> None:
        try:
            self._last_color_frame = self._bridge.imgmsg_to_cv2(msg, desired_encoding="bgr8")
        except CvBridgeError as exc:
            self.get_logger().error(f"Failed to convert color image: {exc}")

    def _on_depth_image(self, msg: Image) -> None:
        try:
            self._last_depth_frame = self._bridge.imgmsg_to_cv2(msg, desired_encoding="passthrough")
        except CvBridgeError as exc:
            self.get_logger().error(f"Failed to convert depth image: {exc}")

    def _render_frames(self) -> None:
        if not self._has_gui:
            return

        if self._show_color and self._last_color_frame is not None:
            cv2.imshow("astra_color", self._last_color_frame)

        if self._show_depth and self._last_depth_frame is not None:
            cv2.imshow("astra_depth", self._normalize_depth(self._last_depth_frame))

        cv2.waitKey(1)

    def _normalize_depth(self, depth_image: np.ndarray) -> np.ndarray:
        depth = np.asarray(depth_image)
        if depth.ndim == 3:
            depth = depth[:, :, 0]

        valid_mask = np.isfinite(depth) & (depth > 0)
        if not np.any(valid_mask):
            return np.zeros(depth.shape, dtype=np.uint8)

        depth_float = depth.astype(np.float32, copy=False)
        valid_depth = depth_float[valid_mask]
        min_depth = float(valid_depth.min())
        max_depth = float(valid_depth.max())

        scaled = np.zeros(depth.shape, dtype=np.uint8)
        if max_depth <= min_depth:
            scaled[valid_mask] = 255
        else:
            scaled_values = (valid_depth - min_depth) * 255.0 / (max_depth - min_depth)
            scaled[valid_mask] = scaled_values.astype(np.uint8)

        return cv2.applyColorMap(scaled, cv2.COLORMAP_JET)

    def destroy_node(self) -> bool:
        if self._has_gui:
            cv2.destroyAllWindows()
        return super().destroy_node()


def main(args=None) -> None:
    rclpy.init(args=args)
    node = PreviewNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.shutdown()
