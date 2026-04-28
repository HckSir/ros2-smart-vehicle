import os
import signal
import time
from pathlib import Path

from ament_index_python.packages import PackageNotFoundError, get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, IncludeLaunchDescription, OpaqueFunction
from launch.conditions import IfCondition
from launch.launch_description_sources import AnyLaunchDescriptionSource
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def _read_text(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return ""


def _read_cmdline(proc_dir: Path) -> list[str]:
    return [part for part in _read_text(proc_dir / "cmdline").split("\0") if part]


def _read_parent_pid(proc_dir: Path) -> int:
    for line in _read_text(proc_dir / "status").splitlines():
        if line.startswith("PPid:"):
            try:
                return int(line.split(":", 1)[1].strip())
            except ValueError:
                return 0
    return 0


def _parse_launch_port(raw_value: str, argument_name: str) -> int:
    try:
        port = int(str(raw_value).strip())
    except ValueError as exc:
        raise RuntimeError(f"启动参数 `{argument_name}` 不是合法端口: {raw_value}") from exc

    if not 1 <= port <= 65535:
        raise RuntimeError(f"启动参数 `{argument_name}` 超出合法端口范围: {port}")
    return port


def _find_listening_socket_inodes(port: int) -> set[str]:
    inodes: set[str] = set()
    for proc_net in (Path("/proc/net/tcp"), Path("/proc/net/tcp6")):
        lines = _read_text(proc_net).splitlines()
        for line in lines[1:]:
            parts = line.split()
            if len(parts) < 10:
                continue

            local_address = parts[1]
            state = parts[3]
            inode = parts[9]
            if state != "0A":
                continue

            try:
                _, port_hex = local_address.rsplit(":", 1)
                local_port = int(port_hex, 16)
            except ValueError:
                continue

            if local_port == port:
                inodes.add(inode)
    return inodes


def _find_listening_processes_by_port(port: int):
    target_inodes = _find_listening_socket_inodes(port)
    if not target_inodes:
        return []

    matches = []
    for proc_dir in Path("/proc").iterdir():
        if not proc_dir.name.isdigit():
            continue

        fd_dir = proc_dir / "fd"
        try:
            fd_entries = list(fd_dir.iterdir())
        except OSError:
            continue

        matched_inode = None
        for fd_entry in fd_entries:
            try:
                target = os.readlink(fd_entry)
            except OSError:
                continue

            if not target.startswith("socket:[") or not target.endswith("]"):
                continue

            inode = target[len("socket:[") : -1]
            if inode in target_inodes:
                matched_inode = inode
                break

        if matched_inode is None:
            continue

        argv = _read_cmdline(proc_dir)
        exe_path = ""
        try:
            exe_path = os.readlink(proc_dir / "exe")
        except OSError:
            exe_path = ""

        matches.append(
            {
                "pid": int(proc_dir.name),
                "ppid": _read_parent_pid(proc_dir),
                "argv": argv,
                "exe": exe_path,
                "cmdline": " ".join(argv) if argv else exe_path or f"[pid {proc_dir.name}]",
                "cgroup": _read_text(proc_dir / "cgroup"),
                "inode": matched_inode,
            }
        )

    matches.sort(key=lambda item: item["pid"])
    return matches


def _is_managed_monitor_port_process(proc: dict, workspace_dir: Path) -> bool:
    cmdline = proc["cmdline"]
    exe_path = proc["exe"]
    managed_tokens = (
        "rosbridge_websocket",
        "rosbridge_server",
        "vehicle_webrtc_stream_server",
        "webrtc_stream_server",
        "vehicle_static_web_server",
        "static_web_server",
        "ros2 launch vehicle_remote_monitor",
        "run_remote_monitor.sh",
    )
    if any(token in cmdline for token in managed_tokens):
        return True

    workspace_prefix = str(workspace_dir)
    if workspace_prefix and workspace_prefix in cmdline:
        return True
    if workspace_prefix and workspace_prefix in exe_path:
        return True

    return False


def _wait_for_process_exit(pids: list[int], timeout_seconds: float) -> list[int]:
    deadline = time.monotonic() + timeout_seconds
    remaining = list(pids)
    while time.monotonic() < deadline:
        remaining = [pid for pid in remaining if Path(f"/proc/{pid}").exists()]
        if not remaining:
            return []
        time.sleep(0.1)
    return [pid for pid in remaining if Path(f"/proc/{pid}").exists()]


def _cleanup_managed_monitor_port_processes(port: int, processes: list[dict]) -> None:
    if not processes:
        return

    pid_list = [proc["pid"] for proc in processes]
    details = ", ".join(f"{proc['pid']}:{proc['cmdline']}" for proc in processes)
    print(
        "[vehicle_remote_monitor.launch] "
        f"检测到监控保留端口 {port} 被旧进程占用，先发送 SIGTERM 清理: {details}"
    )
    for proc in processes:
        try:
            os.kill(proc["pid"], signal.SIGTERM)
        except ProcessLookupError:
            continue

    remaining_pids = _wait_for_process_exit(pid_list, timeout_seconds=2.5)
    if not remaining_pids:
        return

    remaining_processes = [proc for proc in processes if proc["pid"] in remaining_pids]
    remaining_details = ", ".join(f"{proc['pid']}:{proc['cmdline']}" for proc in remaining_processes)
    print(
        "[vehicle_remote_monitor.launch] "
        f"端口 {port} 占用进程未响应 SIGTERM，升级为 SIGKILL: {remaining_details}"
    )
    for proc in remaining_processes:
        try:
            os.kill(proc["pid"], signal.SIGKILL)
        except ProcessLookupError:
            continue

    _wait_for_process_exit(remaining_pids, timeout_seconds=0.5)


def _guard_monitor_ports(workspace_dir: Path, ports: list[int]) -> None:
    for port in sorted(set(ports)):
        occupied = _find_listening_processes_by_port(port)
        if not occupied:
            continue

        managed = [proc for proc in occupied if _is_managed_monitor_port_process(proc, workspace_dir)]
        unmanaged = [proc for proc in occupied if not _is_managed_monitor_port_process(proc, workspace_dir)]
        if unmanaged:
            details = "；".join(
                f"端口 {port}: PID {proc['pid']} -> {proc['cmdline']}" for proc in unmanaged
            )
            raise RuntimeError(
                "检测到监控保留端口被非本项目进程占用，已停止自动清理。"
                f"{details}。请先手动停止占用进程，或修改 launch 端口参数后再启动。"
            )

        _cleanup_managed_monitor_port_processes(port, managed)
        remaining = _find_listening_processes_by_port(port)
        if remaining:
            details = "；".join(
                f"端口 {port}: PID {proc['pid']} -> {proc['cmdline']}" for proc in remaining
            )
            raise RuntimeError(
                "监控保留端口清理后仍被占用。"
                f"{details}。请手动处理旧进程后重试。"
            )


def _find_workspace_astra_processes(astra_executable: Path):
    matches = []
    executable = str(astra_executable)

    for proc_dir in Path("/proc").iterdir():
        if not proc_dir.name.isdigit():
            continue

        argv = _read_cmdline(proc_dir)
        if not argv or argv[0] != executable:
            continue

        matches.append(
            {
                "pid": int(proc_dir.name),
                "ppid": _read_parent_pid(proc_dir),
                "cgroup": _read_text(proc_dir / "cgroup"),
            }
        )

    return matches


def _cleanup_stale_astra_processes(astra_executable: Path) -> None:
    # Only reap orphaned interactive leftovers. Do not kill service-managed camera drivers.
    stale = [
        proc
        for proc in _find_workspace_astra_processes(astra_executable)
        if proc["ppid"] == 1 and ".service" not in proc["cgroup"]
    ]
    if not stale:
        return

    stale_pids = [proc["pid"] for proc in stale]
    print(
        "[vehicle_remote_monitor.launch] "
        f"检测到残留 Astra 进程 {stale_pids}，启动前先发送 SIGTERM 清理。"
    )
    for pid in stale_pids:
        try:
            os.kill(pid, signal.SIGTERM)
        except ProcessLookupError:
            continue

    deadline = time.monotonic() + 2.0
    while time.monotonic() < deadline:
        remaining = [
            proc
            for proc in _find_workspace_astra_processes(astra_executable)
            if proc["pid"] in stale_pids
        ]
        if not remaining:
            return
        time.sleep(0.1)

    remaining = [
        proc
        for proc in _find_workspace_astra_processes(astra_executable)
        if proc["pid"] in stale_pids
    ]
    if not remaining:
        return

    remaining_pids = [proc["pid"] for proc in remaining]
    print(
        "[vehicle_remote_monitor.launch] "
        f"Astra 残留进程 {remaining_pids} 未响应 SIGTERM，升级为 SIGKILL。"
    )
    for proc in remaining:
        try:
            os.kill(proc["pid"], signal.SIGKILL)
        except ProcessLookupError:
            continue

    time.sleep(0.1)


def _ensure_webrtc_runtime_available(share_dir: Path) -> None:
    try:
        import aiortc  # noqa: F401
        import av  # noqa: F401
        import aiohttp  # noqa: F401
    except ModuleNotFoundError as exc:
        workspace_dir = share_dir.parents[2].parent
        helper_script = workspace_dir / "scripts" / "ensure_webrtc_python_deps.sh"
        raise RuntimeError(
            "缺少 WebRTC Python 依赖 "
            f"({exc.name})。请先执行 `bash {helper_script}`，"
            "或重新运行一键部署脚本后再启动远程监控。"
        ) from exc


def _ensure_numpy_cv_bridge_compatible(share_dir: Path) -> None:
    workspace_dir = share_dir.parents[2].parent
    helper_scripts = [
        workspace_dir / "scripts" / "ensure_webrtc_python_deps.sh",
        workspace_dir / "scripts" / "ensure_perception_runtime_deps.sh",
    ]
    try:
        import numpy  # noqa: F401

        major = int(str(numpy.__version__).split(".", 1)[0])
        if major >= 2:
            raise RuntimeError(
                "检测到 NumPy 2.x，与 ROS Humble 的 cv_bridge 二进制扩展不兼容。"
            )

        import cv_bridge  # noqa: F401
    except Exception as exc:
        helper_text = "；".join(f"`bash {script}`" for script in helper_scripts if script.exists())
        raise RuntimeError(
            "当前 Python 运行环境与 cv_bridge 不兼容。"
            f"{exc}。请先执行 {helper_text} 后重新打开终端，再启动远程监控。"
        ) from exc


def _guard_camera_launch() -> None:
    share_dir = Path(get_package_share_directory("vehicle_remote_monitor")).resolve()
    _ensure_numpy_cv_bridge_compatible(share_dir)
    _ensure_webrtc_runtime_available(share_dir)
    install_prefix = share_dir.parents[2]
    astra_executable = install_prefix / "astra_camera" / "lib" / "astra_camera" / "astra_camera_node"
    if not astra_executable.exists():
        return

    _cleanup_stale_astra_processes(astra_executable)
    active_processes = _find_workspace_astra_processes(astra_executable)
    if not active_processes:
        return

    active_pids = ", ".join(str(proc["pid"]) for proc in active_processes)
    raise RuntimeError(
        "检测到已有 Astra 驱动进程正在运行 "
        f"(PID: {active_pids})。如果希望复用现有相机驱动，请使用 "
        "`start_camera:=false`；否则请先停止旧进程后再启动远程监控。"
    )


def _launch_setup(context, *args, **kwargs):
    actions = []
    monitor_share_dir = Path(get_package_share_directory("vehicle_remote_monitor")).resolve()
    workspace_dir = monitor_share_dir.parents[2].parent
    _ensure_numpy_cv_bridge_compatible(monitor_share_dir)

    start_camera = LaunchConfiguration("start_camera")
    start_base = LaunchConfiguration("start_base")
    start_yolov8_perception = LaunchConfiguration("start_yolov8_perception")
    start_mock_perception = LaunchConfiguration("start_mock_perception")
    start_system_monitor = LaunchConfiguration("start_system_monitor")
    start_action_controller = LaunchConfiguration("start_action_controller")
    rosbridge_port = LaunchConfiguration("rosbridge_port").perform(context)
    stream_port = LaunchConfiguration("stream_port").perform(context)
    web_port = LaunchConfiguration("web_port").perform(context)
    perception_share_dir = Path(get_package_share_directory("vehicle_perception_yolov8")).resolve()

    perception_model_path = LaunchConfiguration("perception_model_path").perform(context)
    perception_labels_path = LaunchConfiguration("perception_labels_path").perform(context)
    perception_engine_cache_path = LaunchConfiguration("perception_engine_cache_path").perform(context)
    dataset_capture_root = LaunchConfiguration("dataset_capture_root").perform(context)

    if not perception_model_path:
        perception_model_path = str(perception_share_dir / "models" / "unified_perception.onnx")
    if not perception_labels_path:
        perception_labels_path = str(perception_share_dir / "models" / "labels.txt")
    if not perception_engine_cache_path:
        perception_engine_cache_path = str(
            Path.home() / ".cache" / "nvidia_hck" / "tensorrt" / "unified_perception.engine"
        )
    if not dataset_capture_root:
        dataset_capture_root = str(Path.home() / "nvidia_hck_data" / "perception_v1")

    _guard_monitor_ports(
        workspace_dir,
        ports=[
            _parse_launch_port(rosbridge_port, "rosbridge_port"),
            _parse_launch_port(stream_port, "stream_port"),
            _parse_launch_port(web_port, "web_port"),
        ],
    )

    try:
        rosbridge_share = get_package_share_directory("rosbridge_server")
    except PackageNotFoundError as exc:
        raise RuntimeError(
            "未找到 rosbridge_server，请先安装 ros-humble-rosbridge-server。"
        ) from exc

    rosbridge_launch = os.path.join(rosbridge_share, "launch", "rosbridge_websocket_launch.xml")
    if not os.path.exists(rosbridge_launch):
        raise RuntimeError("未找到 rosbridge_server 的 rosbridge_websocket_launch.xml 启动文件。")

    actions.append(
        IncludeLaunchDescription(
            AnyLaunchDescriptionSource(rosbridge_launch),
            launch_arguments={"port": rosbridge_port}.items(),
        )
    )

    actions.append(
        Node(
            package="vehicle_remote_monitor",
            executable="depth_preview_node",
            name="depth_preview_node",
            output="screen",
            parameters=[
                {
                    "depth_topic": LaunchConfiguration("depth_topic"),
                    "preview_topic": LaunchConfiguration("depth_preview_topic"),
                    "colormap": LaunchConfiguration("depth_colormap"),
                }
            ],
        )
    )

    actions.append(
        Node(
            package="vehicle_remote_monitor",
            executable="webrtc_stream_server",
            name="vehicle_webrtc_stream_server",
            output="screen",
            parameters=[
                {
                    "host": LaunchConfiguration("stream_host"),
                    "port": LaunchConfiguration("stream_port"),
                    "color_topic": LaunchConfiguration("color_topic"),
                    "depth_topic": LaunchConfiguration("depth_preview_topic"),
                    "frame_width": LaunchConfiguration("stream_frame_width"),
                    "frame_height": LaunchConfiguration("stream_frame_height"),
                    "dataset_root": dataset_capture_root,
                }
            ],
        )
    )

    actions.append(
        Node(
            package="vehicle_system_monitor",
            executable="system_status_node",
            name="vehicle_system_status",
            output="screen",
            condition=IfCondition(start_system_monitor),
            parameters=[
                {
                    "topic_name": LaunchConfiguration("system_status_topic"),
                    "publish_interval": LaunchConfiguration("system_status_interval"),
                    "disk_path": LaunchConfiguration("system_disk_path"),
                    "wifi_interface": LaunchConfiguration("wifi_interface"),
                    "network_topic_name": LaunchConfiguration("network_link_topic"),
                    "network_target_host": LaunchConfiguration("network_target_host"),
                    "network_publish_interval": LaunchConfiguration("network_publish_interval"),
                    "rosbridge_port": LaunchConfiguration("rosbridge_port"),
                }
            ],
        )
    )

    actions.append(
        Node(
            package="vehicle_perception_yolov8",
            executable="unified_perception_node",
            name="yolov8_unified_perception",
            output="screen",
            condition=IfCondition(start_yolov8_perception),
            parameters=[
                {
                    "image_topic": LaunchConfiguration("color_topic"),
                    "topic_name": LaunchConfiguration("perception_topic"),
                    "model_path": perception_model_path,
                    "labels_path": perception_labels_path,
                    "backend": LaunchConfiguration("perception_backend"),
                    "conf_threshold": LaunchConfiguration("perception_conf_threshold"),
                    "iou_threshold": LaunchConfiguration("perception_iou_threshold"),
                    "imgsz": LaunchConfiguration("perception_imgsz"),
                    "frame_skip": LaunchConfiguration("perception_frame_skip"),
                    "engine_cache_path": perception_engine_cache_path,
                }
            ],
        )
    )

    actions.append(
        Node(
            package="vehicle_perception_demo",
            executable="mock_perception_node",
            name="mock_perception_node",
            output="screen",
            condition=IfCondition(start_mock_perception),
            parameters=[
                {
                    "topic_name": LaunchConfiguration("perception_topic"),
                    "mode": LaunchConfiguration("perception_mode"),
                }
            ],
        )
    )

    actions.append(
        Node(
            package="vehicle_action_controller",
            executable="cmd_vel_mux_controller",
            name="cmd_vel_mux_controller",
            output="screen",
            condition=IfCondition(start_action_controller),
            parameters=[
                {
                    "manual_cmd_vel_topic": LaunchConfiguration("cmd_vel_manual_topic"),
                    "auto_cmd_vel_topic": LaunchConfiguration("cmd_vel_auto_topic"),
                    "output_cmd_vel_topic": LaunchConfiguration("cmd_vel_topic"),
                    "mode_status_topic": LaunchConfiguration("traffic_action_mode_status_topic"),
                    "set_mode_service": LaunchConfiguration("traffic_action_set_mode_service"),
                    "get_mode_service": LaunchConfiguration("traffic_action_get_mode_service"),
                    "default_mode": LaunchConfiguration("traffic_action_default_mode"),
                }
            ],
        )
    )

    actions.append(
        Node(
            package="vehicle_action_controller",
            executable="traffic_action_controller",
            name="traffic_action_controller",
            output="screen",
            condition=IfCondition(start_action_controller),
            parameters=[
                {
                    "perception_topic": LaunchConfiguration("perception_topic"),
                    "cmd_vel_topic": LaunchConfiguration("cmd_vel_auto_topic"),
                    "status_topic": LaunchConfiguration("traffic_action_status_topic"),
                    "config_service": LaunchConfiguration("traffic_action_config_service"),
                    "get_config_service": LaunchConfiguration("traffic_action_get_config_service"),
                    "mode_status_topic": LaunchConfiguration("traffic_action_mode_status_topic"),
                    "confidence_threshold": LaunchConfiguration("traffic_action_confidence_threshold"),
                    "stable_frames": LaunchConfiguration("traffic_action_stable_frames"),
                    "perception_timeout_seconds": LaunchConfiguration("traffic_action_perception_timeout_seconds"),
                    "default_forward_speed": LaunchConfiguration("traffic_action_default_forward_speed"),
                    "target_loss_grace_seconds": LaunchConfiguration("traffic_action_target_loss_grace_seconds"),
                    "traffic_action_config_path": LaunchConfiguration("traffic_action_config_path"),
                }
            ],
        )
    )

    actions.append(
        Node(
            package="vehicle_remote_monitor",
            executable="static_web_server",
            name="vehicle_static_web_server",
            output="screen",
            parameters=[
                {
                    "host": LaunchConfiguration("web_host"),
                    "port": LaunchConfiguration("web_port"),
                }
            ],
        )
    )

    if start_camera.perform(context).lower() in ("1", "true", "yes", "on"):
        _guard_camera_launch()

    actions.append(
        IncludeLaunchDescription(
            AnyLaunchDescriptionSource(
                os.path.join(
                    get_package_share_directory("astra_pro_bringup"),
                    "launch",
                    "astra_pro_driver.launch.py",
                )
            ),
            condition=IfCondition(start_camera),
            launch_arguments={
                "driver_package": LaunchConfiguration("driver_package").perform(context),
                "sensor_model": LaunchConfiguration("sensor_model").perform(context),
                "driver_launch_file": LaunchConfiguration("driver_launch_file").perform(context),
                "camera_name": LaunchConfiguration("camera_name").perform(context),
                "serial_number": LaunchConfiguration("serial_number").perform(context),
                "device_num": LaunchConfiguration("device_num").perform(context),
                "cleanup_shm": LaunchConfiguration("cleanup_shm").perform(context),
            }.items(),
        )
    )

    actions.append(
        IncludeLaunchDescription(
            AnyLaunchDescriptionSource(
                os.path.join(
                    get_package_share_directory("tarkbot_robot"),
                    "launch",
                    "robot.launch.py",
                )
            ),
            condition=IfCondition(start_base),
            launch_arguments={
                "base_frame": LaunchConfiguration("base_frame").perform(context),
                "odom_frame": LaunchConfiguration("odom_frame").perform(context),
                "imu_frame": LaunchConfiguration("imu_frame").perform(context),
                "odom_topic": LaunchConfiguration("robot_odom_topic").perform(context),
                "imu_topic": LaunchConfiguration("robot_imu_topic").perform(context),
                "battery_topic": LaunchConfiguration("battery_topic").perform(context),
                "cmd_vel_topic": LaunchConfiguration("cmd_vel_topic").perform(context),
                "beep_topic": LaunchConfiguration("beep_topic").perform(context),
                "robot_type": LaunchConfiguration("robot_type").perform(context),
                "pub_odom_tf": LaunchConfiguration("pub_odom_tf").perform(context),
                "robot_port": LaunchConfiguration("robot_port").perform(context),
                "robot_port_baud": LaunchConfiguration("robot_port_baud").perform(context),
            }.items(),
        )
    )

    return actions


def generate_launch_description():
    return LaunchDescription(
        [
            DeclareLaunchArgument("start_camera", default_value="true"),
            DeclareLaunchArgument("start_base", default_value="true"),
            DeclareLaunchArgument("start_yolov8_perception", default_value="true"),
            DeclareLaunchArgument("start_mock_perception", default_value="false"),
            DeclareLaunchArgument("start_system_monitor", default_value="true"),
            DeclareLaunchArgument("start_action_controller", default_value="true"),
            DeclareLaunchArgument("driver_package", default_value="astra_camera"),
            DeclareLaunchArgument("sensor_model", default_value="astra_pro"),
            DeclareLaunchArgument("driver_launch_file", default_value=""),
            DeclareLaunchArgument("camera_name", default_value="camera"),
            DeclareLaunchArgument("serial_number", default_value=""),
            DeclareLaunchArgument("device_num", default_value="1"),
            DeclareLaunchArgument("cleanup_shm", default_value="true"),
            DeclareLaunchArgument("color_topic", default_value="/camera/color/image_raw"),
            DeclareLaunchArgument("depth_topic", default_value="/camera/depth/image_raw"),
            DeclareLaunchArgument("depth_preview_topic", default_value="/camera/depth/image_web_preview"),
            DeclareLaunchArgument("depth_colormap", default_value="turbo"),
            DeclareLaunchArgument("base_frame", default_value="base_footprint"),
            DeclareLaunchArgument("odom_frame", default_value="odom"),
            DeclareLaunchArgument("imu_frame", default_value="imu_link"),
            DeclareLaunchArgument("robot_odom_topic", default_value="odom"),
            DeclareLaunchArgument("robot_imu_topic", default_value="imu"),
            DeclareLaunchArgument("battery_topic", default_value="bat_vol"),
            DeclareLaunchArgument("cmd_vel_topic", default_value="cmd_vel"),
            DeclareLaunchArgument("cmd_vel_manual_topic", default_value="/cmd_vel_manual"),
            DeclareLaunchArgument("cmd_vel_auto_topic", default_value="/cmd_vel_auto"),
            DeclareLaunchArgument("beep_topic", default_value="beep"),
            DeclareLaunchArgument("robot_type", default_value="r20_mec"),
            DeclareLaunchArgument("pub_odom_tf", default_value="true"),
            DeclareLaunchArgument("robot_port", default_value="/dev/tarkbot_base"),
            DeclareLaunchArgument("robot_port_baud", default_value="230400"),
            DeclareLaunchArgument("rosbridge_port", default_value="9090"),
            DeclareLaunchArgument("stream_host", default_value="0.0.0.0"),
            DeclareLaunchArgument("stream_port", default_value="8080"),
            DeclareLaunchArgument("stream_frame_width", default_value="640"),
            DeclareLaunchArgument("stream_frame_height", default_value="480"),
            DeclareLaunchArgument("dataset_capture_root", default_value=""),
            DeclareLaunchArgument("web_host", default_value="0.0.0.0"),
            DeclareLaunchArgument("web_port", default_value="8081"),
            DeclareLaunchArgument("perception_topic", default_value="/perception/summary"),
            DeclareLaunchArgument("perception_mode", default_value="demo"),
            DeclareLaunchArgument("perception_model_path", default_value=""),
            DeclareLaunchArgument("perception_labels_path", default_value=""),
            DeclareLaunchArgument("perception_backend", default_value="tensorrt"),
            DeclareLaunchArgument("perception_conf_threshold", default_value="0.35"),
            DeclareLaunchArgument("perception_iou_threshold", default_value="0.45"),
            DeclareLaunchArgument("perception_imgsz", default_value="800"),
            DeclareLaunchArgument("perception_frame_skip", default_value="1"),
            DeclareLaunchArgument("perception_engine_cache_path", default_value=""),
            DeclareLaunchArgument("traffic_action_status_topic", default_value="/traffic_action/status"),
            DeclareLaunchArgument("traffic_action_config_service", default_value="/traffic_action/set_config"),
            DeclareLaunchArgument("traffic_action_get_config_service", default_value="/traffic_action/get_config"),
            DeclareLaunchArgument("traffic_action_mode_status_topic", default_value="/traffic_action/mode_status"),
            DeclareLaunchArgument("traffic_action_set_mode_service", default_value="/traffic_action/set_mode"),
            DeclareLaunchArgument("traffic_action_get_mode_service", default_value="/traffic_action/get_mode"),
            DeclareLaunchArgument("traffic_action_default_mode", default_value="manual"),
            DeclareLaunchArgument("traffic_action_confidence_threshold", default_value="0.35"),
            DeclareLaunchArgument("traffic_action_stable_frames", default_value="3"),
            DeclareLaunchArgument("traffic_action_perception_timeout_seconds", default_value="1.5"),
            DeclareLaunchArgument("traffic_action_default_forward_speed", default_value="0.12"),
            DeclareLaunchArgument("traffic_action_target_loss_grace_seconds", default_value="0.4"),
            DeclareLaunchArgument(
                "traffic_action_config_path",
                default_value=str(Path.home() / "nvidia_hck_data" / "config" / "traffic_action.yaml"),
            ),
            DeclareLaunchArgument("system_status_topic", default_value="/system/status"),
            DeclareLaunchArgument("system_status_interval", default_value="1.0"),
            DeclareLaunchArgument("system_disk_path", default_value="/"),
            DeclareLaunchArgument("wifi_interface", default_value="auto"),
            DeclareLaunchArgument("network_link_topic", default_value="/system/network_link"),
            DeclareLaunchArgument("network_target_host", default_value="auto"),
            DeclareLaunchArgument("network_publish_interval", default_value="1.0"),
            OpaqueFunction(function=_launch_setup),
        ]
    )
