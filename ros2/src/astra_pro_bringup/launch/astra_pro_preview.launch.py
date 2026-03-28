import os

from ament_index_python.packages import PackageNotFoundError, get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, IncludeLaunchDescription, OpaqueFunction
from launch.launch_description_sources import AnyLaunchDescriptionSource
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def _launch_setup(context, *args, **kwargs):
    driver_package = LaunchConfiguration("driver_package").perform(context)
    sensor_model = LaunchConfiguration("sensor_model").perform(context)
    driver_launch_file = LaunchConfiguration("driver_launch_file").perform(context).strip()
    camera_name = LaunchConfiguration("camera_name").perform(context)
    serial_number = LaunchConfiguration("serial_number").perform(context)
    device_num = LaunchConfiguration("device_num").perform(context)
    cleanup_shm = LaunchConfiguration("cleanup_shm").perform(context).lower() in ("1", "true", "yes", "on")

    if not driver_launch_file:
        driver_launch_file = f"{sensor_model}.launch.xml"

    try:
        driver_share = get_package_share_directory(driver_package)
    except PackageNotFoundError as exc:
        raise RuntimeError(
            f"Required driver package '{driver_package}' was not found. "
            "Import the official ros2_astra_camera repository into this workspace first."
        ) from exc

    driver_launch_path = os.path.join(driver_share, "launch", driver_launch_file)
    if not os.path.exists(driver_launch_path):
        raise RuntimeError(
            f"Driver launch file '{driver_launch_file}' was not found under package '{driver_package}'."
        )

    actions = []
    if cleanup_shm:
        actions.append(
            Node(
                package=driver_package,
                executable="clean_shm_node",
                name="clean_shm_node",
                output="screen",
            )
        )

    include_arguments = {
        "camera_name": camera_name,
        "serial_number": serial_number,
        "device_num": device_num,
    }
    actions.append(
        IncludeLaunchDescription(
            AnyLaunchDescriptionSource(driver_launch_path),
            launch_arguments=include_arguments.items(),
        )
    )

    actions.append(
        Node(
            package="astra_pro_bringup",
            executable="preview_node",
            name="preview_node",
            output="screen",
            parameters=[
                {
                    "color_topic": LaunchConfiguration("color_topic"),
                    "depth_topic": LaunchConfiguration("depth_topic"),
                    "show_color": LaunchConfiguration("show_color"),
                    "show_depth": LaunchConfiguration("show_depth"),
                }
            ],
        )
    )
    return actions


def generate_launch_description():
    return LaunchDescription(
        [
            DeclareLaunchArgument("driver_package", default_value="astra_camera"),
            DeclareLaunchArgument("sensor_model", default_value="astra_pro"),
            DeclareLaunchArgument("driver_launch_file", default_value=""),
            DeclareLaunchArgument("camera_name", default_value="camera"),
            DeclareLaunchArgument("serial_number", default_value=""),
            DeclareLaunchArgument("device_num", default_value="1"),
            DeclareLaunchArgument("cleanup_shm", default_value="true"),
            DeclareLaunchArgument("color_topic", default_value="/camera/color/image_raw"),
            DeclareLaunchArgument("depth_topic", default_value="/camera/depth/image_raw"),
            DeclareLaunchArgument("show_color", default_value="true"),
            DeclareLaunchArgument("show_depth", default_value="true"),
            OpaqueFunction(function=_launch_setup),
        ]
    )
