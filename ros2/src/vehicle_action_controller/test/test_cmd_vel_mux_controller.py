from vehicle_action_controller.cmd_vel_mux_controller import (
    CONTROL_MODE_AUTO,
    CONTROL_MODE_MANUAL,
    TwistSnapshot,
    choose_output_snapshot,
    normalize_control_mode,
)


def test_normalize_control_mode_falls_back_to_manual() -> None:
    assert normalize_control_mode("auto") == CONTROL_MODE_AUTO
    assert normalize_control_mode(" manual ") == CONTROL_MODE_MANUAL
    assert normalize_control_mode("invalid") == CONTROL_MODE_MANUAL


def test_choose_output_snapshot_prefers_manual_in_manual_mode() -> None:
    manual = TwistSnapshot(0.3, 0.0, 0.0, 0.0, 0.0, 0.1)
    auto = TwistSnapshot(0.1, 0.0, 0.0, 0.0, 0.0, -0.2)

    selected, reason = choose_output_snapshot(
        active_mode=CONTROL_MODE_MANUAL,
        manual_snapshot=manual,
        auto_snapshot=auto,
        manual_fresh=True,
        auto_fresh=True,
    )

    assert selected == manual
    assert reason == "人工接管控制中"


def test_choose_output_snapshot_ignores_manual_in_auto_mode() -> None:
    manual = TwistSnapshot(0.3, 0.0, 0.0, 0.0, 0.0, 0.1)
    auto = TwistSnapshot(0.1, 0.0, 0.0, 0.0, 0.0, -0.2)

    selected, reason = choose_output_snapshot(
        active_mode=CONTROL_MODE_AUTO,
        manual_snapshot=manual,
        auto_snapshot=auto,
        manual_fresh=True,
        auto_fresh=True,
    )

    assert selected == auto
    assert reason == "自动驾驶控制中"


def test_choose_output_snapshot_returns_zero_when_selected_source_stale() -> None:
    manual = TwistSnapshot(0.3, 0.0, 0.0, 0.0, 0.0, 0.1)

    selected, reason = choose_output_snapshot(
        active_mode=CONTROL_MODE_MANUAL,
        manual_snapshot=manual,
        auto_snapshot=None,
        manual_fresh=False,
        auto_fresh=False,
    )

    assert selected is None
    assert reason == "人工接管模式下无新速度指令，输出零速度"
