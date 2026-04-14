import time
from dataclasses import dataclass

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node

from vehicle_action_interfaces.msg import TrafficActionModeStatus
from vehicle_action_interfaces.srv import GetTrafficActionMode, SetTrafficActionMode


CONTROL_MODE_MANUAL = "manual"
CONTROL_MODE_AUTO = "auto"
VALID_CONTROL_MODES = {CONTROL_MODE_MANUAL, CONTROL_MODE_AUTO}


def normalize_control_mode(value: object) -> str:
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized in VALID_CONTROL_MODES:
            return normalized
    return CONTROL_MODE_MANUAL


def clamp_float(value: object, *, default: float, minimum: float, maximum: float) -> float:
    try:
        parsed = float(value)
    except (TypeError, ValueError):
        return default
    if parsed < minimum:
        return minimum
    if parsed > maximum:
        return maximum
    return parsed


def build_zero_twist() -> Twist:
    message = Twist()
    message.linear.x = 0.0
    message.linear.y = 0.0
    message.linear.z = 0.0
    message.angular.x = 0.0
    message.angular.y = 0.0
    message.angular.z = 0.0
    return message


@dataclass(frozen=True)
class TwistSnapshot:
    linear_x: float
    linear_y: float
    linear_z: float
    angular_x: float
    angular_y: float
    angular_z: float

    def to_msg(self) -> Twist:
        message = Twist()
        message.linear.x = self.linear_x
        message.linear.y = self.linear_y
        message.linear.z = self.linear_z
        message.angular.x = self.angular_x
        message.angular.y = self.angular_y
        message.angular.z = self.angular_z
        return message


def snapshot_from_twist(message: Twist) -> TwistSnapshot:
    return TwistSnapshot(
        linear_x=float(message.linear.x),
        linear_y=float(message.linear.y),
        linear_z=float(message.linear.z),
        angular_x=float(message.angular.x),
        angular_y=float(message.angular.y),
        angular_z=float(message.angular.z),
    )


def choose_output_snapshot(
    *,
    active_mode: str,
    manual_snapshot: TwistSnapshot | None,
    auto_snapshot: TwistSnapshot | None,
    manual_fresh: bool,
    auto_fresh: bool,
) -> tuple[TwistSnapshot | None, str]:
    if active_mode == CONTROL_MODE_MANUAL:
        if manual_fresh and manual_snapshot is not None:
            return manual_snapshot, "人工接管控制中"
        return None, "人工接管模式下无新速度指令，输出零速度"

    if auto_fresh and auto_snapshot is not None:
        return auto_snapshot, "自动驾驶控制中"
    return None, "自动驾驶模式下自动速度指令超时，输出零速度"


class CmdVelMuxController(Node):
    def __init__(self) -> None:
        super().__init__("cmd_vel_mux_controller")

        self.declare_parameter("manual_cmd_vel_topic", "/cmd_vel_manual")
        self.declare_parameter("auto_cmd_vel_topic", "/cmd_vel_auto")
        self.declare_parameter("output_cmd_vel_topic", "/cmd_vel")
        self.declare_parameter("mode_status_topic", "/traffic_action/mode_status")
        self.declare_parameter("set_mode_service", "/traffic_action/set_mode")
        self.declare_parameter("get_mode_service", "/traffic_action/get_mode")
        self.declare_parameter("default_mode", "manual")
        self.declare_parameter("cmd_timeout_seconds", 0.5)
        self.declare_parameter("publish_interval_seconds", 0.05)

        self._manual_topic = str(self.get_parameter("manual_cmd_vel_topic").value)
        self._auto_topic = str(self.get_parameter("auto_cmd_vel_topic").value)
        self._output_topic = str(self.get_parameter("output_cmd_vel_topic").value)
        self._mode_topic = str(self.get_parameter("mode_status_topic").value)
        self._set_mode_service = str(self.get_parameter("set_mode_service").value)
        self._get_mode_service = str(self.get_parameter("get_mode_service").value)
        self._active_mode = normalize_control_mode(self.get_parameter("default_mode").value)
        self._cmd_timeout_seconds = clamp_float(
            self.get_parameter("cmd_timeout_seconds").value,
            default=0.5,
            minimum=0.05,
            maximum=5.0,
        )
        publish_interval = clamp_float(
            self.get_parameter("publish_interval_seconds").value,
            default=0.05,
            minimum=0.02,
            maximum=1.0,
        )

        self._last_manual_cmd: TwistSnapshot | None = None
        self._last_auto_cmd: TwistSnapshot | None = None
        self._last_manual_time: float | None = None
        self._last_auto_time: float | None = None
        self._last_mode_reason = "系统启动默认人工模式"
        self._last_output_snapshot: TwistSnapshot | None = None

        self._cmd_publisher = self.create_publisher(Twist, self._output_topic, 10)
        self._status_publisher = self.create_publisher(TrafficActionModeStatus, self._mode_topic, 10)
        self._manual_subscription = self.create_subscription(
            Twist,
            self._manual_topic,
            self._on_manual_cmd,
            10,
        )
        self._auto_subscription = self.create_subscription(
            Twist,
            self._auto_topic,
            self._on_auto_cmd,
            10,
        )
        self._set_mode = self.create_service(
            SetTrafficActionMode,
            self._set_mode_service,
            self._on_set_mode,
        )
        self._get_mode = self.create_service(
            GetTrafficActionMode,
            self._get_mode_service,
            self._on_get_mode,
        )
        self._timer = self.create_timer(publish_interval, self._on_timer)

        self.get_logger().info(
            "cmd_vel 多路复用节点已启动: "
            f"manual={self._manual_topic}, auto={self._auto_topic}, output={self._output_topic}, "
            f"default_mode={self._active_mode}"
        )

    def _on_manual_cmd(self, message: Twist) -> None:
        self._last_manual_cmd = snapshot_from_twist(message)
        self._last_manual_time = time.monotonic()

    def _on_auto_cmd(self, message: Twist) -> None:
        self._last_auto_cmd = snapshot_from_twist(message)
        self._last_auto_time = time.monotonic()

    def _is_fresh(self, last_time: float | None, now: float) -> bool:
        if last_time is None:
            return False
        return now - last_time <= self._cmd_timeout_seconds

    def _publish_zero_velocity(self) -> None:
        self._cmd_publisher.publish(build_zero_twist())
        self._last_output_snapshot = snapshot_from_twist(build_zero_twist())

    def _publish_mode_status(self, *, now: float, reason: str) -> None:
        message = TrafficActionModeStatus()
        message.stamp = self.get_clock().now().to_msg()
        message.active_mode = self._active_mode
        message.reason = reason
        message.manual_cmd_fresh = self._is_fresh(self._last_manual_time, now)
        message.auto_cmd_fresh = self._is_fresh(self._last_auto_time, now)
        self._status_publisher.publish(message)

    def _switch_mode(self, next_mode: str, reason: str) -> None:
        self._active_mode = next_mode
        self._last_mode_reason = reason
        self._publish_zero_velocity()
        self._publish_mode_status(now=time.monotonic(), reason=reason)

    def _on_set_mode(
        self,
        request: SetTrafficActionMode.Request,
        response: SetTrafficActionMode.Response,
    ) -> SetTrafficActionMode.Response:
        next_mode = normalize_control_mode(request.mode)
        if next_mode is None:
            response.success = False
            response.message = f"无效控制模式: {request.mode}"
            response.active_mode = self._active_mode
            return response

        if next_mode == self._active_mode:
            response.success = True
            response.message = f"控制模式保持为 {self._active_mode}"
            response.active_mode = self._active_mode
            self._publish_mode_status(now=time.monotonic(), reason=response.message)
            return response

        reason = f"控制模式切换为 {next_mode}"
        self._switch_mode(next_mode, reason)
        response.success = True
        response.message = reason
        response.active_mode = self._active_mode
        return response

    def _on_get_mode(
        self,
        request: GetTrafficActionMode.Request,
        response: GetTrafficActionMode.Response,
    ) -> GetTrafficActionMode.Response:
        del request
        response.success = True
        response.message = self._last_mode_reason
        response.active_mode = self._active_mode
        return response

    def _on_timer(self) -> None:
        now = time.monotonic()
        manual_fresh = self._is_fresh(self._last_manual_time, now)
        auto_fresh = self._is_fresh(self._last_auto_time, now)
        selected_snapshot, reason = choose_output_snapshot(
            active_mode=self._active_mode,
            manual_snapshot=self._last_manual_cmd,
            auto_snapshot=self._last_auto_cmd,
            manual_fresh=manual_fresh,
            auto_fresh=auto_fresh,
        )

        if selected_snapshot is None:
            self._cmd_publisher.publish(build_zero_twist())
            self._last_output_snapshot = snapshot_from_twist(build_zero_twist())
        else:
            self._cmd_publisher.publish(selected_snapshot.to_msg())
            self._last_output_snapshot = selected_snapshot

        self._publish_mode_status(now=now, reason=reason)


def main(args=None) -> None:
    rclpy.init(args=args)
    node = CmdVelMuxController()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
