from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription(
        [
            DeclareLaunchArgument("base_frame", default_value="base_footprint"),
            DeclareLaunchArgument("odom_frame", default_value="odom"),
            DeclareLaunchArgument("imu_frame", default_value="imu_link"),
            DeclareLaunchArgument("odom_topic", default_value="odom"),
            DeclareLaunchArgument("imu_topic", default_value="imu"),
            DeclareLaunchArgument("battery_topic", default_value="bat_vol"),
            DeclareLaunchArgument("cmd_vel_topic", default_value="cmd_vel"),
            DeclareLaunchArgument("beep_topic", default_value="beep"),
            DeclareLaunchArgument("robot_type", default_value="r20_mec"),
            DeclareLaunchArgument("pub_odom_tf", default_value="true"),
            DeclareLaunchArgument("robot_port", default_value="/dev/tarkbot_base"),
            DeclareLaunchArgument("robot_port_baud", default_value="230400"),
            Node(
                package="tarkbot_robot",
                executable="tarkbot_robot",
                name="tarkbot_robot",
                output="screen",
                parameters=[
                    {
                        "base_frame": LaunchConfiguration("base_frame"),
                        "odom_frame": LaunchConfiguration("odom_frame"),
                        "imu_frame": LaunchConfiguration("imu_frame"),
                        "odom_topic": LaunchConfiguration("odom_topic"),
                        "imu_topic": LaunchConfiguration("imu_topic"),
                        "battery_topic": LaunchConfiguration("battery_topic"),
                        "cmd_vel_topic": LaunchConfiguration("cmd_vel_topic"),
                        "beep_topic": LaunchConfiguration("beep_topic"),
                        "robot_type_send": LaunchConfiguration("robot_type"),
                        "pub_odom_tf": LaunchConfiguration("pub_odom_tf"),
                        "robot_port": LaunchConfiguration("robot_port"),
                        "robot_port_baud": LaunchConfiguration("robot_port_baud"),
                    }
                ],
            ),
        ]
    )
