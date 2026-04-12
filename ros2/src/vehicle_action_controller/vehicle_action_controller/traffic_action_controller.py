import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import rclpy
import yaml
from geometry_msgs.msg import Twist
from rclpy.node import Node

from vehicle_action_interfaces.msg import (
    TrafficActionConfig as TrafficActionConfigMsg,
    TrafficActionModeStatus,
    TrafficActionRule as TrafficActionRuleMsg,
    TrafficActionStatus,
)
from vehicle_action_interfaces.srv import GetTrafficActionConfig, SetTrafficActionConfig
from vehicle_perception_interfaces.msg import PerceptionSummary, PerceptionTarget


CONTROL_MODE_MANUAL = "manual"
CONTROL_MODE_AUTO = "auto"
VALID_CONTROL_MODES = {CONTROL_MODE_MANUAL, CONTROL_MODE_AUTO}

ACTION_TYPES = {
    "forward",
    "speed_up",
    "slow_down",
    "turn_left",
    "turn_right",
    "stop",
}
CONTINUOUS_ACTION_TYPES = {"forward", "speed_up", "slow_down"}
ONE_SHOT_ACTION_TYPES = {"stop", "turn_left", "turn_right"}

ACTION_REASON_TEXT = {
    "forward": "保持前进",
    "speed_up": "加速前进",
    "slow_down": "减速前进",
    "turn_left": "左转",
    "turn_right": "右转",
    "stop": "停车",
}

DEFAULT_FORWARD_SPEED = 0.12
DEFAULT_TURN_LINEAR_SPEED = 0.08
DEFAULT_TURN_ANGULAR_SPEED = -0.45
DEFAULT_TURN_DURATION_SECONDS = 1.5
DEFAULT_SLOW_DOWN_SPEED = 0.08
DEFAULT_STOP_HOLD_SECONDS = 2.0
DEFAULT_CONFIDENCE_THRESHOLD = 0.35
DEFAULT_TARGET_LOSS_GRACE_SECONDS = 0.4
DEFAULT_CMD_VEL_TOPIC = "/cmd_vel_auto"
DEFAULT_MODE_STATUS_TOPIC = "/traffic_action/mode_status"
DEFAULT_CONFIG_PATH = Path.home() / "nvidia_hck_data" / "config" / "traffic_action.yaml"


def normalize_label_value(label: str) -> str:
    return label.strip().lower()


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


def clamp_int(value: object, *, default: int, minimum: int, maximum: int) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    if parsed < minimum:
        return minimum
    if parsed > maximum:
        return maximum
    return parsed


def action_rule_to_dict(rule: "ActionRule") -> dict[str, Any]:
    return {
        "id": rule.id,
        "enabled": rule.enabled,
        "target_label": rule.target_label,
        "action_type": rule.action_type,
        "linear_x": rule.linear_x,
        "angular_z": rule.angular_z,
        "duration_seconds": rule.duration_seconds,
        "hold_seconds": rule.hold_seconds,
        "min_area_percent": rule.min_area_percent,
        "max_area_percent": rule.max_area_percent,
    }


def traffic_action_config_to_dict(config: "ActionConfig") -> dict[str, Any]:
    return {
        "confidence_threshold": config.confidence_threshold,
        "stable_frames": config.stable_frames,
        "perception_timeout_seconds": config.perception_timeout_seconds,
        "default_forward_speed": config.default_forward_speed,
        "target_loss_grace_seconds": config.target_loss_grace_seconds,
        "rules": [action_rule_to_dict(rule) for rule in config.rules],
    }


@dataclass(frozen=True)
class ActionRule:
    id: str
    enabled: bool
    target_label: str
    action_type: str
    linear_x: float
    angular_z: float
    duration_seconds: float
    hold_seconds: float
    min_area_percent: float
    max_area_percent: float

    @property
    def normalized_target_label(self) -> str:
        return normalize_label_value(self.target_label)

    def contains_area_percent(self, area_percent: float) -> bool:
        return self.min_area_percent <= area_percent <= self.max_area_percent


@dataclass(frozen=True)
class ActionConfig:
    confidence_threshold: float
    stable_frames: int
    perception_timeout_seconds: float
    default_forward_speed: float
    target_loss_grace_seconds: float
    rules: list[ActionRule]


@dataclass(frozen=True)
class SelectedTarget:
    label: str
    normalized_label: str
    score: float
    width: float
    height: float
    center_x: float
    center_y: float

    @property
    def area(self) -> float:
        return self.width * self.height

    @property
    def area_percent(self) -> float:
        return self.area * 100.0


@dataclass(frozen=True)
class RuleMatchedTarget:
    target: SelectedTarget
    rule: ActionRule


@dataclass(frozen=True)
class ActionDecision:
    action: str
    label: str
    score: float
    linear_x: float
    angular_z: float
    reason: str


@dataclass(frozen=True)
class OneShotLatch:
    target_label: str
    display_label: str
    score: float
    running_action: str
    latched_action: str
    linear_x: float
    angular_z: float
    until_monotonic: float
    reason: str


def build_default_action_config(
    *,
    confidence_threshold: float,
    stable_frames: int,
    perception_timeout_seconds: float,
    default_forward_speed: float,
    target_loss_grace_seconds: float,
) -> ActionConfig:
    return ActionConfig(
        confidence_threshold=confidence_threshold,
        stable_frames=stable_frames,
        perception_timeout_seconds=perception_timeout_seconds,
        default_forward_speed=default_forward_speed,
        target_loss_grace_seconds=target_loss_grace_seconds,
        rules=[
            ActionRule(
                id="green_forward",
                enabled=True,
                target_label="green",
                action_type="forward",
                linear_x=default_forward_speed,
                angular_z=0.0,
                duration_seconds=0.0,
                hold_seconds=0.0,
                min_area_percent=0.0,
                max_area_percent=100.0,
            ),
            ActionRule(
                id="red_stop",
                enabled=True,
                target_label="red",
                action_type="stop",
                linear_x=0.0,
                angular_z=0.0,
                duration_seconds=0.0,
                hold_seconds=DEFAULT_STOP_HOLD_SECONDS,
                min_area_percent=0.0,
                max_area_percent=100.0,
            ),
            ActionRule(
                id="stop_stop",
                enabled=True,
                target_label="stop",
                action_type="stop",
                linear_x=0.0,
                angular_z=0.0,
                duration_seconds=0.0,
                hold_seconds=DEFAULT_STOP_HOLD_SECONDS,
                min_area_percent=0.0,
                max_area_percent=100.0,
            ),
            ActionRule(
                id="right_turn",
                enabled=True,
                target_label="right",
                action_type="turn_right",
                linear_x=DEFAULT_TURN_LINEAR_SPEED,
                angular_z=DEFAULT_TURN_ANGULAR_SPEED,
                duration_seconds=DEFAULT_TURN_DURATION_SECONDS,
                hold_seconds=0.0,
                min_area_percent=0.0,
                max_area_percent=100.0,
            ),
            ActionRule(
                id="speed_limit_slow_down",
                enabled=True,
                target_label="speed_limit",
                action_type="slow_down",
                linear_x=DEFAULT_SLOW_DOWN_SPEED,
                angular_z=0.0,
                duration_seconds=0.0,
                hold_seconds=0.0,
                min_area_percent=0.0,
                max_area_percent=100.0,
            ),
        ],
    )


def ensure_rule_id(value: str, index: int) -> str:
    normalized = value.strip()
    if normalized:
        return normalized
    return f"rule_{index + 1}"


def action_rule_from_dict(data: Any, index: int) -> ActionRule:
    root = data if isinstance(data, dict) else {}
    action_type = normalize_label_value(str(root.get("action_type", "forward")))
    if action_type not in ACTION_TYPES:
        raise ValueError(f"规则 {index + 1} 的动作类型无效: {action_type}")

    target_label = str(root.get("target_label", "")).strip()
    if not normalize_label_value(target_label):
        raise ValueError(f"规则 {index + 1} 的目标名不能为空")

    return ActionRule(
        id=ensure_rule_id(str(root.get("id", "")), index),
        enabled=bool(root.get("enabled", True)),
        target_label=target_label,
        action_type=action_type,
        linear_x=clamp_float(root.get("linear_x"), default=0.0, minimum=0.0, maximum=1.5),
        angular_z=clamp_float(root.get("angular_z"), default=0.0, minimum=-3.0, maximum=3.0),
        duration_seconds=clamp_float(root.get("duration_seconds"), default=0.0, minimum=0.0, maximum=10.0),
        hold_seconds=clamp_float(root.get("hold_seconds"), default=0.0, minimum=0.0, maximum=20.0),
        min_area_percent=clamp_float(root.get("min_area_percent"), default=0.0, minimum=0.0, maximum=100.0),
        max_area_percent=clamp_float(root.get("max_area_percent"), default=100.0, minimum=0.0, maximum=100.0),
    )


def action_config_from_dict(data: Any, default_config: ActionConfig) -> ActionConfig:
    root = data if isinstance(data, dict) else {}
    rules_value = root.get("rules", default_config.rules)
    rules_raw = rules_value if isinstance(rules_value, list) else default_config.rules
    rules = [
        action_rule_from_dict(item, index)
        for index, item in enumerate(rules_raw)
    ]
    return ActionConfig(
        confidence_threshold=clamp_float(
            root.get("confidence_threshold"),
            default=default_config.confidence_threshold,
            minimum=0.01,
            maximum=1.0,
        ),
        stable_frames=clamp_int(
            root.get("stable_frames"),
            default=default_config.stable_frames,
            minimum=1,
            maximum=30,
        ),
        perception_timeout_seconds=clamp_float(
            root.get("perception_timeout_seconds"),
            default=default_config.perception_timeout_seconds,
            minimum=0.2,
            maximum=10.0,
        ),
        default_forward_speed=clamp_float(
            root.get("default_forward_speed"),
            default=default_config.default_forward_speed,
            minimum=0.0,
            maximum=1.5,
        ),
        target_loss_grace_seconds=clamp_float(
            root.get("target_loss_grace_seconds"),
            default=default_config.target_loss_grace_seconds,
            minimum=0.0,
            maximum=5.0,
        ),
        rules=rules,
    )


def action_rule_from_msg(message: TrafficActionRuleMsg, index: int) -> ActionRule:
    return action_rule_from_dict(
        {
            "id": message.id,
            "enabled": message.enabled,
            "target_label": message.target_label,
            "action_type": message.action_type,
            "linear_x": message.linear_x,
            "angular_z": message.angular_z,
            "duration_seconds": message.duration_seconds,
            "hold_seconds": message.hold_seconds,
            "min_area_percent": message.min_area_percent,
            "max_area_percent": message.max_area_percent,
        },
        index,
    )


def action_config_from_msg(message: TrafficActionConfigMsg, default_config: ActionConfig) -> ActionConfig:
    return ActionConfig(
        confidence_threshold=clamp_float(
            message.confidence_threshold,
            default=default_config.confidence_threshold,
            minimum=0.01,
            maximum=1.0,
        ),
        stable_frames=clamp_int(
            message.stable_frames,
            default=default_config.stable_frames,
            minimum=1,
            maximum=30,
        ),
        perception_timeout_seconds=clamp_float(
            message.perception_timeout_seconds,
            default=default_config.perception_timeout_seconds,
            minimum=0.2,
            maximum=10.0,
        ),
        default_forward_speed=clamp_float(
            message.default_forward_speed,
            default=default_config.default_forward_speed,
            minimum=0.0,
            maximum=1.5,
        ),
        target_loss_grace_seconds=clamp_float(
            message.target_loss_grace_seconds,
            default=default_config.target_loss_grace_seconds,
            minimum=0.0,
            maximum=5.0,
        ),
        rules=[
            action_rule_from_msg(rule_message, index)
            for index, rule_message in enumerate(message.rules)
        ],
    )


def action_rule_to_msg(rule: ActionRule) -> TrafficActionRuleMsg:
    message = TrafficActionRuleMsg()
    message.id = rule.id
    message.enabled = bool(rule.enabled)
    message.target_label = rule.target_label
    message.action_type = rule.action_type
    message.linear_x = float(rule.linear_x)
    message.angular_z = float(rule.angular_z)
    message.duration_seconds = float(rule.duration_seconds)
    message.hold_seconds = float(rule.hold_seconds)
    message.min_area_percent = float(rule.min_area_percent)
    message.max_area_percent = float(rule.max_area_percent)
    return message


def action_config_to_msg(config: ActionConfig) -> TrafficActionConfigMsg:
    message = TrafficActionConfigMsg()
    message.confidence_threshold = float(config.confidence_threshold)
    message.stable_frames = int(config.stable_frames)
    message.perception_timeout_seconds = float(config.perception_timeout_seconds)
    message.default_forward_speed = float(config.default_forward_speed)
    message.target_loss_grace_seconds = float(config.target_loss_grace_seconds)
    message.rules = [action_rule_to_msg(rule) for rule in config.rules]
    return message


def collect_targets(
    targets: list[PerceptionTarget],
    *,
    confidence_threshold: float,
) -> list[SelectedTarget]:
    candidates: list[SelectedTarget] = []
    for target in targets:
        normalized_label = normalize_label_value(target.label)
        score = float(target.score)
        width = max(0.0, float(target.width))
        height = max(0.0, float(target.height))
        if not normalized_label or score < confidence_threshold or width <= 0.0 or height <= 0.0:
            continue

        candidates.append(
            SelectedTarget(
                label=target.label,
                normalized_label=normalized_label,
                score=score,
                width=width,
                height=height,
                center_x=float(target.center_x),
                center_y=float(target.center_y),
            )
        )
    return candidates


def select_largest_area_target(candidates: list[SelectedTarget]) -> SelectedTarget | None:
    selected: SelectedTarget | None = None
    for candidate in candidates:
        if selected is None or candidate.area > selected.area:
            selected = candidate
            continue
        if candidate.area == selected.area and candidate.score > selected.score:
            selected = candidate
    return selected


def match_rule_targets(
    candidates: list[SelectedTarget],
    rule_lookup: dict[str, ActionRule],
) -> tuple[list[RuleMatchedTarget], list[RuleMatchedTarget]]:
    matched_in_range: list[RuleMatchedTarget] = []
    matched_out_of_range: list[RuleMatchedTarget] = []
    for candidate in candidates:
        rule = rule_lookup.get(candidate.normalized_label)
        if rule is None:
            continue
        matched = RuleMatchedTarget(target=candidate, rule=rule)
        if rule.contains_area_percent(candidate.area_percent):
            matched_in_range.append(matched)
        else:
            matched_out_of_range.append(matched)
    return matched_in_range, matched_out_of_range


def select_largest_actionable_target(matches: list[RuleMatchedTarget]) -> RuleMatchedTarget | None:
    selected: RuleMatchedTarget | None = None
    for matched in matches:
        candidate = matched.target
        if selected is None or candidate.area > selected.target.area:
            selected = matched
            continue
        if candidate.area == selected.target.area and candidate.score > selected.target.score:
            selected = matched
    return selected


class TrafficActionController(Node):
    def __init__(self) -> None:
        super().__init__("traffic_action_controller")

        self.declare_parameter("perception_topic", "/perception/summary")
        self.declare_parameter("cmd_vel_topic", DEFAULT_CMD_VEL_TOPIC)
        self.declare_parameter("status_topic", "/traffic_action/status")
        self.declare_parameter("config_service", "/traffic_action/set_config")
        self.declare_parameter("get_config_service", "/traffic_action/get_config")
        self.declare_parameter("mode_status_topic", DEFAULT_MODE_STATUS_TOPIC)
        self.declare_parameter("confidence_threshold", DEFAULT_CONFIDENCE_THRESHOLD)
        self.declare_parameter("stable_frames", 3)
        self.declare_parameter("perception_timeout_seconds", 1.5)
        self.declare_parameter("default_forward_speed", DEFAULT_FORWARD_SPEED)
        self.declare_parameter("target_loss_grace_seconds", DEFAULT_TARGET_LOSS_GRACE_SECONDS)
        self.declare_parameter("traffic_action_config_path", str(DEFAULT_CONFIG_PATH))
        self.declare_parameter("control_interval_seconds", 0.1)

        self._perception_topic = str(self.get_parameter("perception_topic").value)
        self._cmd_vel_topic = str(self.get_parameter("cmd_vel_topic").value)
        self._status_topic = str(self.get_parameter("status_topic").value)
        self._config_service = str(self.get_parameter("config_service").value)
        self._get_config_service = str(self.get_parameter("get_config_service").value)
        self._mode_status_topic = str(self.get_parameter("mode_status_topic").value)
        self._config_path = Path(
            str(self.get_parameter("traffic_action_config_path").value)
        ).expanduser()
        control_interval = clamp_float(
            self.get_parameter("control_interval_seconds").value,
            default=0.1,
            minimum=0.05,
            maximum=2.0,
        )

        self._default_config = build_default_action_config(
            confidence_threshold=clamp_float(
                self.get_parameter("confidence_threshold").value,
                default=DEFAULT_CONFIDENCE_THRESHOLD,
                minimum=0.01,
                maximum=1.0,
            ),
            stable_frames=clamp_int(
                self.get_parameter("stable_frames").value,
                default=3,
                minimum=1,
                maximum=30,
            ),
            perception_timeout_seconds=clamp_float(
                self.get_parameter("perception_timeout_seconds").value,
                default=1.5,
                minimum=0.2,
                maximum=10.0,
            ),
            default_forward_speed=clamp_float(
                self.get_parameter("default_forward_speed").value,
                default=DEFAULT_FORWARD_SPEED,
                minimum=0.0,
                maximum=1.5,
            ),
            target_loss_grace_seconds=clamp_float(
                self.get_parameter("target_loss_grace_seconds").value,
                default=DEFAULT_TARGET_LOSS_GRACE_SECONDS,
                minimum=0.0,
                maximum=5.0,
            ),
        )
        self._config = self._load_or_initialize_config()
        self._rule_lookup: dict[str, ActionRule] = {}
        self._rebuild_rule_lookup()

        self._active_mode = CONTROL_MODE_MANUAL
        self._last_perception_monotonic: float | None = None
        self._last_perception_mode = "--"
        self._last_any_target: SelectedTarget | None = None
        self._last_high_conf_observed_target: SelectedTarget | None = None
        self._last_high_conf_target: SelectedTarget | None = None
        self._last_out_of_range_target: SelectedTarget | None = None
        self._candidate_label = ""
        self._stable_label = ""
        self._stable_count = 0
        self._oneshot_latch: OneShotLatch | None = None

        self._cmd_vel_publisher = self.create_publisher(Twist, self._cmd_vel_topic, 10)
        self._status_publisher = self.create_publisher(TrafficActionStatus, self._status_topic, 10)
        self._perception_subscription = self.create_subscription(
            PerceptionSummary,
            self._perception_topic,
            self._on_perception_summary,
            10,
        )
        self._mode_subscription = self.create_subscription(
            TrafficActionModeStatus,
            self._mode_status_topic,
            self._on_mode_status,
            10,
        )
        self._set_service = self.create_service(
            SetTrafficActionConfig,
            self._config_service,
            self._on_set_config,
        )
        self._get_service = self.create_service(
            GetTrafficActionConfig,
            self._get_config_service,
            self._on_get_config,
        )
        self._timer = self.create_timer(control_interval, self._on_timer)

        self.get_logger().info(
            "交通标志动作控制已启动: "
            f"control_mode={self._active_mode}, perception={self._perception_topic}, "
            f"cmd_vel={self._cmd_vel_topic}, status={self._status_topic}, "
            f"config_path={self._config_path}, rules={len(self._config.rules)}"
        )

    def _load_or_initialize_config(self) -> ActionConfig:
        self._config_path.parent.mkdir(parents=True, exist_ok=True)
        if not self._config_path.exists():
            self._save_config_to_disk(self._default_config)
            return self._default_config

        try:
            loaded = yaml.safe_load(self._config_path.read_text(encoding="utf-8"))
            config = action_config_from_dict(loaded, self._default_config)
            self._validate_config(config)
            return config
        except Exception as exc:
            self.get_logger().error(
                f"加载自动驾驶配置失败，回退默认配置: {self._config_path} -> {exc}"
            )
            self._save_config_to_disk(self._default_config)
            return self._default_config

    def _save_config_to_disk(self, config: ActionConfig) -> None:
        payload = traffic_action_config_to_dict(config)
        temp_path: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w",
                encoding="utf-8",
                dir=str(self._config_path.parent),
                prefix=f"{self._config_path.name}.",
                suffix=".tmp",
                delete=False,
            ) as handle:
                yaml.safe_dump(
                    payload,
                    handle,
                    allow_unicode=True,
                    sort_keys=False,
                )
                temp_path = Path(handle.name)
            temp_path.replace(self._config_path)
        finally:
            if temp_path is not None and temp_path.exists():
                temp_path.unlink(missing_ok=True)

    def _validate_config(self, config: ActionConfig) -> None:
        seen_labels: set[str] = set()
        for rule in config.rules:
            normalized_label = rule.normalized_target_label
            if not normalized_label:
                raise ValueError(f"规则 {rule.id} 的目标名不能为空")
            if rule.action_type not in ACTION_TYPES:
                raise ValueError(f"规则 {rule.id} 的动作类型无效: {rule.action_type}")
            if rule.min_area_percent > rule.max_area_percent:
                raise ValueError(
                    f"规则 {rule.id} 的面积区间无效: {rule.min_area_percent:.2f}% > {rule.max_area_percent:.2f}%"
                )
            if normalized_label in seen_labels:
                raise ValueError(f"检测到重复目标名规则: {rule.target_label}")
            seen_labels.add(normalized_label)

    def _rebuild_rule_lookup(self) -> None:
        self._rule_lookup = {
            rule.normalized_target_label: rule
            for rule in self._config.rules
            if rule.enabled
        }

    def _clear_runtime_state(self, *, clear_targets: bool) -> None:
        self._candidate_label = ""
        self._stable_label = ""
        self._stable_count = 0
        self._oneshot_latch = None
        if clear_targets:
            self._last_any_target = None
            self._last_high_conf_observed_target = None
            self._last_high_conf_target = None
            self._last_out_of_range_target = None

    def _on_mode_status(self, message: TrafficActionModeStatus) -> None:
        next_mode = normalize_control_mode(message.active_mode)
        if next_mode == self._active_mode:
            return
        self._active_mode = next_mode
        self._clear_runtime_state(clear_targets=False)

    def _on_set_config(
        self,
        request: SetTrafficActionConfig.Request,
        response: SetTrafficActionConfig.Response,
    ) -> SetTrafficActionConfig.Response:
        try:
            next_config = action_config_from_msg(request.config, self._default_config)
            self._validate_config(next_config)
            self._save_config_to_disk(next_config)
            self._config = next_config
            self._rebuild_rule_lookup()
            self._clear_runtime_state(clear_targets=False)
            response.success = True
            response.message = "自动驾驶规则配置已保存并生效"
        except Exception as exc:
            response.success = False
            response.message = f"自动驾驶规则配置保存失败: {exc}"
            response.config = action_config_to_msg(self._config)
            return response

        response.config = action_config_to_msg(self._config)
        return response

    def _on_get_config(
        self,
        request: GetTrafficActionConfig.Request,
        response: GetTrafficActionConfig.Response,
    ) -> GetTrafficActionConfig.Response:
        del request
        response.success = True
        response.message = "当前自动驾驶规则配置已返回"
        response.config = action_config_to_msg(self._config)
        return response

    def _on_perception_summary(self, message: PerceptionSummary) -> None:
        now = time.monotonic()
        self._last_perception_monotonic = now
        self._last_perception_mode = message.mode

        if message.mode == "not_ready":
            self._clear_runtime_state(clear_targets=True)
            return

        targets = list(message.targets)
        all_candidates = collect_targets(targets, confidence_threshold=0.0)
        high_conf_candidates = collect_targets(
            targets,
            confidence_threshold=self._config.confidence_threshold,
        )
        matched_in_range, matched_out_of_range = match_rule_targets(
            high_conf_candidates,
            self._rule_lookup,
        )
        selected_match = select_largest_actionable_target(matched_in_range)
        selected_out_of_range = select_largest_actionable_target(matched_out_of_range)

        self._last_any_target = select_largest_area_target(all_candidates)
        self._last_high_conf_observed_target = select_largest_area_target(high_conf_candidates)
        self._last_out_of_range_target = (
            selected_out_of_range.target if selected_out_of_range is not None else None
        )
        self._last_high_conf_target = selected_match.target if selected_match is not None else None
        if self._last_high_conf_target is None:
            self._candidate_label = ""
            self._stable_label = ""
            self._stable_count = 0
            return

        selected = self._last_high_conf_target
        if selected.normalized_label == self._candidate_label:
            self._stable_count += 1
        else:
            self._candidate_label = selected.normalized_label
            self._stable_label = ""
            self._stable_count = 1

        if self._stable_count >= self._config.stable_frames:
            self._stable_label = selected.normalized_label

    def _on_timer(self) -> None:
        decision = self._decide()
        if self._active_mode == CONTROL_MODE_AUTO:
            self._publish_velocity(decision.linear_x, decision.angular_z)
        self._publish_status(decision)

    def _decide(self) -> ActionDecision:
        now = time.monotonic()
        current_target = (
            self._last_high_conf_target
            or self._last_high_conf_observed_target
            or self._last_any_target
        )
        current_label = current_target.label if current_target is not None else ""
        current_score = current_target.score if current_target is not None else 0.0

        if self._last_perception_monotonic is None:
            return self._safe_stop("waiting", current_label, current_score, "等待感知消息")

        if now - self._last_perception_monotonic > self._config.perception_timeout_seconds:
            self._clear_runtime_state(clear_targets=True)
            return self._safe_stop("timeout", "", 0.0, "感知消息超时，停止输出")

        if self._last_perception_mode == "not_ready":
            self._clear_runtime_state(clear_targets=True)
            return self._safe_stop("not_ready", "", 0.0, "感知未就绪，停止输出")

        if self._oneshot_latch is not None:
            latch_decision = self._decide_from_latch(now)
            if latch_decision is not None:
                return latch_decision

        if self._last_high_conf_target is None:
            if self._last_high_conf_observed_target is None:
                if self._last_any_target is not None:
                    return self._safe_stop(
                        "low_confidence",
                        current_label,
                        current_score,
                        f"目标低于动作阈值 {current_score:.2f} < {self._config.confidence_threshold:.2f}",
                    )
                return ActionDecision(
                    action="default_forward",
                    label="",
                    score=0.0,
                    linear_x=self._config.default_forward_speed,
                    angular_z=0.0,
                    reason="当前无目标，按默认前进速度巡航",
                )

            if self._last_out_of_range_target is not None:
                return ActionDecision(
                    action="default_forward",
                    label=self._last_out_of_range_target.label,
                    score=self._last_out_of_range_target.score,
                    linear_x=self._config.default_forward_speed,
                    angular_z=0.0,
                    reason=(
                        f"目标面积 {self._last_out_of_range_target.area_percent:.2f}% "
                        "不在规则区间内，按默认前进速度巡航"
                    ),
                )

            return ActionDecision(
                action="default_forward",
                label=current_label,
                score=current_score,
                linear_x=self._config.default_forward_speed,
                angular_z=0.0,
                reason="高置信目标未命中规则，按默认前进速度巡航",
            )

        if not self._stable_label or self._stable_label != self._last_high_conf_target.normalized_label:
            return self._safe_stop(
                "waiting_stable",
                current_label,
                current_score,
                f"等待稳定识别 {self._stable_count}/{self._config.stable_frames}",
            )

        matched_rule = self._rule_lookup.get(self._stable_label)
        if matched_rule is None:
            return ActionDecision(
                action="default_forward",
                label=self._last_high_conf_target.label,
                score=self._last_high_conf_target.score,
                linear_x=self._config.default_forward_speed,
                angular_z=0.0,
                reason="未命中规则，按默认前进速度行驶",
            )

        return self._decide_from_rule(matched_rule, now)

    def _decide_from_rule(self, rule: ActionRule, now: float) -> ActionDecision:
        assert self._last_high_conf_target is not None
        label = self._last_high_conf_target.label
        score = self._last_high_conf_target.score
        area_percent = self._last_high_conf_target.area_percent

        if rule.action_type in CONTINUOUS_ACTION_TYPES:
            return ActionDecision(
                action=rule.action_type,
                label=label,
                score=score,
                linear_x=rule.linear_x,
                angular_z=rule.angular_z,
                reason=(
                    f"规则命中 {label}，面积 {area_percent:.2f}% ，"
                    f"执行{ACTION_REASON_TEXT.get(rule.action_type, rule.action_type)}"
                ),
            )

        if rule.action_type == "stop":
            self._oneshot_latch = OneShotLatch(
                target_label=rule.normalized_target_label,
                display_label=label,
                score=score,
                running_action="stop_hold",
                latched_action="stop_latched",
                linear_x=0.0,
                angular_z=0.0,
                until_monotonic=now + rule.hold_seconds,
                reason=f"规则命中 {label}，面积 {area_percent:.2f}% ，执行停车保持",
            )
            return self._decide_from_latch(now) or self._safe_stop("stop_latched", label, score, "停车保持结束")

        if rule.action_type in {"turn_left", "turn_right"}:
            self._oneshot_latch = OneShotLatch(
                target_label=rule.normalized_target_label,
                display_label=label,
                score=score,
                running_action=rule.action_type,
                latched_action="turn_latched",
                linear_x=rule.linear_x,
                angular_z=rule.angular_z,
                until_monotonic=now + rule.duration_seconds,
                reason=(
                    f"规则命中 {label}，面积 {area_percent:.2f}% ，"
                    f"执行{ACTION_REASON_TEXT.get(rule.action_type, rule.action_type)}"
                ),
            )
            return self._decide_from_latch(now) or self._safe_stop("turn_latched", label, score, "转向动作结束")

        return self._safe_stop("unknown", label, score, "未识别到可执行动作")

    def _decide_from_latch(self, now: float) -> ActionDecision | None:
        assert self._oneshot_latch is not None
        if now < self._oneshot_latch.until_monotonic:
            return ActionDecision(
                action=self._oneshot_latch.running_action,
                label=self._oneshot_latch.display_label,
                score=self._oneshot_latch.score,
                linear_x=self._oneshot_latch.linear_x,
                angular_z=self._oneshot_latch.angular_z,
                reason=self._oneshot_latch.reason,
            )

        if (
            self._last_high_conf_target is not None
            and self._last_high_conf_target.normalized_label == self._oneshot_latch.target_label
        ):
            return self._safe_stop(
                self._oneshot_latch.latched_action,
                self._oneshot_latch.display_label,
                self._oneshot_latch.score,
                f"{self._oneshot_latch.display_label} 动作已完成，等待目标消失或被更近目标取代",
            )

        self._oneshot_latch = None
        return None

    def _safe_stop(self, action: str, label: str, score: float, reason: str) -> ActionDecision:
        return ActionDecision(
            action=action,
            label=label,
            score=score,
            linear_x=0.0,
            angular_z=0.0,
            reason=reason,
        )

    def _publish_velocity(self, linear_x: float, angular_z: float) -> None:
        message = Twist()
        message.linear.x = float(linear_x)
        message.linear.y = 0.0
        message.linear.z = 0.0
        message.angular.x = 0.0
        message.angular.y = 0.0
        message.angular.z = float(angular_z)
        self._cmd_vel_publisher.publish(message)

    def _publish_status(self, decision: ActionDecision) -> None:
        message = TrafficActionStatus()
        message.stamp = self.get_clock().now().to_msg()
        message.enabled = self._active_mode == CONTROL_MODE_AUTO
        message.action = decision.action
        message.label = decision.label
        message.score = float(decision.score)
        message.stable_count = int(self._stable_count)
        message.linear_x = float(decision.linear_x)
        message.angular_z = float(decision.angular_z)
        message.reason = decision.reason
        self._status_publisher.publish(message)


def main(args=None) -> None:
    rclpy.init(args=args)
    node = TrafficActionController()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
