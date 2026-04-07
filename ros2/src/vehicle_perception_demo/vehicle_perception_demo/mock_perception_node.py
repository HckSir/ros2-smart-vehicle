import itertools

import rclpy
from rclpy.node import Node

from vehicle_perception_interfaces.msg import PerceptionSummary, PerceptionTarget


class MockPerceptionNode(Node):
    def __init__(self) -> None:
        super().__init__("mock_perception_node")
        self.declare_parameter("topic_name", "/perception/summary")
        self.declare_parameter("mode", "demo")
        self.declare_parameter("publish_interval", 1.0)

        self._topic_name = self.get_parameter("topic_name").get_parameter_value().string_value
        self._mode = self.get_parameter("mode").get_parameter_value().string_value
        self._publish_interval = (
            self.get_parameter("publish_interval").get_parameter_value().double_value
        )

        self._publisher = self.create_publisher(PerceptionSummary, self._topic_name, 10)
        self._scenario_iterator = itertools.cycle(
            [
                {
                    "summary": "检测到绿灯，允许低速前进",
                    "primary": ("green", 0.91),
                    "targets": [
                        ("green", 0.91, 0.52, 0.30, 0.10, 0.18, "路口前方"),
                    ],
                },
                {
                    "summary": "检测到红灯，建议停车",
                    "primary": ("red", 0.96),
                    "targets": [
                        ("red", 0.96, 0.52, 0.30, 0.10, 0.18, "路口前方"),
                    ],
                },
                {
                    "summary": "检测到右转标志，执行低速右转",
                    "primary": ("right", 0.88),
                    "targets": [
                        ("right", 0.88, 0.44, 0.42, 0.16, 0.16, "右侧标志牌"),
                    ],
                },
                {
                    "summary": "检测到停止标志，停车保持",
                    "primary": ("stop", 0.93),
                    "targets": [
                        ("stop", 0.93, 0.50, 0.36, 0.18, 0.18, "前方停止标志"),
                    ],
                },
                {
                    "summary": "检测到限速标志，限制行驶速度",
                    "primary": ("speed_limit", 0.87),
                    "targets": [
                        ("speed_limit", 0.87, 0.58, 0.38, 0.14, 0.14, "前方限速标志"),
                    ],
                },
            ]
        )

        self._timer = self.create_timer(self._publish_interval, self._publish_once)
        self.get_logger().info(f"感知演示话题: {self._topic_name}")

    def _publish_once(self) -> None:
        scenario = next(self._scenario_iterator)

        message = PerceptionSummary()
        message.stamp = self.get_clock().now().to_msg()
        message.source_module = "mock_perception"
        message.mode = self._mode
        message.primary_label = scenario["primary"][0]
        message.primary_score = float(scenario["primary"][1])
        message.summary_text = scenario["summary"]

        for label, score, center_x, center_y, width, height, extra_info in scenario["targets"]:
            target = PerceptionTarget()
            target.label = label
            target.score = float(score)
            target.center_x = float(center_x)
            target.center_y = float(center_y)
            target.width = float(width)
            target.height = float(height)
            target.extra_info = extra_info
            message.targets.append(target)

        self._publisher.publish(message)


def main(args=None) -> None:
    rclpy.init(args=args)
    node = MockPerceptionNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
