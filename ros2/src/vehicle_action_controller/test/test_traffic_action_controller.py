from vehicle_action_controller.traffic_action_controller import (
    ActionRule,
    action_config_from_dict,
    action_rule_from_dict,
    build_default_action_config,
    collect_targets,
    match_rule_targets,
    normalize_label_value,
    select_largest_actionable_target,
    select_largest_area_target,
    traffic_action_config_to_dict,
)
from vehicle_perception_interfaces.msg import PerceptionTarget


def make_target(label: str, score: float, width: float, height: float) -> PerceptionTarget:
    target = PerceptionTarget()
    target.label = label
    target.score = score
    target.width = width
    target.height = height
    target.center_x = 0.5
    target.center_y = 0.5
    return target


def make_rule(label: str, min_area: float, max_area: float) -> ActionRule:
    return ActionRule(
        id=f"{label}_rule",
        enabled=True,
        target_label=label,
        action_type="forward",
        linear_x=0.12,
        angular_z=0.0,
        duration_seconds=0.0,
        hold_seconds=0.0,
        min_area_percent=min_area,
        max_area_percent=max_area,
    )


def test_normalize_label_value_keeps_exact_text_shape() -> None:
    assert normalize_label_value(" Red ") == "red"
    assert normalize_label_value("red_light_x") == "red_light_x"


def test_action_rule_from_dict_defaults_area_range() -> None:
    rule = action_rule_from_dict(
        {
            "id": "red_stop",
            "enabled": True,
            "target_label": "red",
            "action_type": "stop",
            "linear_x": 0.0,
            "angular_z": 0.0,
            "duration_seconds": 0.0,
            "hold_seconds": 2.0,
        },
        0,
    )

    assert rule.min_area_percent == 0.0
    assert rule.max_area_percent == 100.0


def test_action_config_from_dict_allows_empty_rule_list() -> None:
    default_config = build_default_action_config(
        confidence_threshold=0.35,
        stable_frames=3,
        perception_timeout_seconds=1.5,
        default_forward_speed=0.12,
        target_loss_grace_seconds=0.4,
    )

    config = action_config_from_dict(
        {
            "confidence_threshold": 0.7,
            "stable_frames": 4,
            "perception_timeout_seconds": 2.0,
            "default_forward_speed": 0.18,
            "target_loss_grace_seconds": 0.6,
            "rules": [],
        },
        default_config,
    )

    assert config.confidence_threshold == 0.7
    assert config.stable_frames == 4
    assert config.perception_timeout_seconds == 2.0
    assert config.default_forward_speed == 0.18
    assert config.target_loss_grace_seconds == 0.6
    assert config.rules == []


def test_traffic_action_config_to_dict_persists_area_range() -> None:
    config = build_default_action_config(
        confidence_threshold=0.35,
        stable_frames=3,
        perception_timeout_seconds=1.5,
        default_forward_speed=0.12,
        target_loss_grace_seconds=0.4,
    )

    payload = traffic_action_config_to_dict(config)

    assert payload["rules"][0]["min_area_percent"] == 0.0
    assert payload["rules"][0]["max_area_percent"] == 100.0


def test_collect_targets_filters_low_confidence() -> None:
    targets = [
        make_target("red", 0.20, 0.50, 0.50),
        make_target("green", 0.80, 0.30, 0.40),
    ]

    candidates = collect_targets(targets, confidence_threshold=0.5)

    assert len(candidates) == 1
    assert candidates[0].label == "green"


def test_select_largest_area_target_prefers_area_then_score() -> None:
    targets = [
        make_target("red", 0.95, 0.20, 0.20),
        make_target("green", 0.80, 0.60, 0.60),
        make_target("stop", 0.99, 0.10, 0.10),
    ]

    candidates = collect_targets(targets, confidence_threshold=0.5)
    selected = select_largest_area_target(candidates)

    assert selected is not None
    assert selected.label == "green"
    assert round(selected.area_percent, 2) == 36.0


def test_match_rule_targets_separates_area_in_and_out_of_range() -> None:
    candidates = collect_targets(
        [
            make_target("green", 0.90, 0.20, 0.20),  # 4%
            make_target("stop", 0.92, 0.05, 0.05),   # 0.25%
        ],
        confidence_threshold=0.5,
    )
    rule_lookup = {
        "green": make_rule("green", 2.0, 10.0),
        "stop": make_rule("stop", 1.0, 10.0),
    }

    matched_in_range, matched_out_of_range = match_rule_targets(candidates, rule_lookup)

    assert [item.target.label for item in matched_in_range] == ["green"]
    assert [item.target.label for item in matched_out_of_range] == ["stop"]


def test_select_largest_actionable_target_prefers_nearer_larger_box() -> None:
    candidates = collect_targets(
        [
            make_target("green", 0.75, 0.30, 0.30),  # 9%
            make_target("stop", 0.95, 0.08, 0.08),   # 0.64%
        ],
        confidence_threshold=0.5,
    )
    rule_lookup = {
        "green": make_rule("green", 1.0, 20.0),
        "stop": make_rule("stop", 0.0, 1.0),
    }

    matched_in_range, _ = match_rule_targets(candidates, rule_lookup)
    selected = select_largest_actionable_target(matched_in_range)

    assert selected is not None
    assert selected.target.label == "green"
