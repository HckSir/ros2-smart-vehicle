# ros2_astra_camera

这是一个用于 Orbbec 三维相机的 ROS 2 驱动。

## 安装依赖

### ROS 2

请参考官方安装文档：
[ROS 2 安装指南](https://docs.ros.org/en/galactic/Installation/Ubuntu-Install-Debians.html)

### 其他依赖

安装依赖时请注意与你当前的 ROS 发行版保持一致。

```bash
# 默认假设你已经 source 了 ROS 环境，下面命令同理
sudo apt install libgflags-dev ros-$ROS_DISTRO-image-geometry ros-$ROS_DISTRO-camera-info-manager \
ros-$ROS_DISTRO-image-transport ros-$ROS_DISTRO-image-publisher libgoogle-glog-dev libusb-1.0-0-dev libeigen3-dev
```

安装 `libuvc`：

```bash
git clone https://github.com/libuvc/libuvc.git
cd libuvc
mkdir build && cd build
cmake .. && make -j4
sudo make install
sudo ldconfig # 刷新动态链接库缓存
```

## 快速开始

### 基本用法

创建一个新的 ROS 2 工作区：

```bash
mkdir -p ~/ros2_ws/src
```

将 `openNISDk_ROS2_xxx.tar.gz` 解压并拷贝到 `~/ros2_ws/src/`。

安装 `libusb` 规则：

```bash
cd ~/ros2_ws/src/ros2_astra_camera/astra_camera/scripts
sudo bash install.sh
sudo udevadm control --reload-rules && sudo udevadm trigger
```

编译：

```bash
cd ~/ros2_ws
source /opt/ros/galactic/setup.bash
colcon build --event-handlers console_direct+ --cmake-args -DCMAKE_BUILD_TYPE=Release
```

启动相机：

终端 1：

```bash
source /opt/ros/galactic/setup.bash
source ./install/setup.bash
ros2 launch astra_camera astra.launch.xml
```

终端 2：

```bash
source /opt/ros/galactic/setup.bash
source ./install/setup.bash
rviz2
```

在新的终端中查看话题、服务和参数：

```bash
source /opt/ros/galactic/setup.bash
ros2 topic list
ros2 service list
ros2 param list
```

按需选择你要显示的话题。

获取相机参数：

```bash
ros2 service call /camera/get_camera_info astra_camera_msgs/srv/GetCameraInfo '{}'
```

检查相机参数。字段含义可参考 ROS 文档中的
[camera info](http://docs.ros.org/en/melodic/api/sensor_msgs/html/msg/CameraInfo.html)：

```bash
ros2 topic echo /camera/depth/camera_info
ros2 topic echo /camera/color/camera_info
```

查看设备信息：

```bash
ros2 service call /camera/get_device_info astra_camera_msgs/srv/GetDeviceInfo '{}'
```

查看 SDK 版本：

```bash
ros2 service call /camera/get_sdk_version astra_camera_msgs/srv/GetString "{}"
```

设置或读取曝光与自动曝光：

```bash
# 自动曝光开关。手动设置曝光前，请先关闭自动曝光
ros2 service call /camera/set_color_auto_exposure std_srvs/srv/SetBool '{data: false}'
ros2 service call /camera/set_uvc_auto_exposure std_srvs/srv/SetBool '{data: false}'
ros2 service call /camera/set_ir_auto_exposure std_srvs/srv/SetBool "{data: false}"

# 设置曝光值
ros2 service call /camera/set_ir_exposure astra_camera_msgs/srv/SetInt32 "{data: 2000}"
ros2 service call /camera/set_color_exposure astra_camera_msgs/srv/SetInt32 "{data: 2000}"
ros2 service call /camera/set_uvc_exposure astra_camera_msgs/srv/SetInt32 "{data: 2000}"

# 读取曝光值
ros2 service call /camera/get_ir_exposure astra_camera_msgs/srv/GetInt32 "{}"
ros2 service call /camera/get_color_exposure astra_camera_msgs/srv/GetInt32 "{}"
ros2 service call /camera/get_uvc_exposure astra_camera_msgs/srv/GetInt32 "{}"
```

设置或读取增益：

```bash
# 读取增益
ros2 service call /camera/get_color_gain astra_camera_msgs/srv/GetInt32 '{}' # OpenNI 相机
ros2 service call /camera/get_ir_gain astra_camera_msgs/srv/GetInt32 '{}' # OpenNI 相机
ros2 service call /camera/get_uvc_gain astra_camera_msgs/srv/GetInt32 "{}" # UVC 相机

# 设置增益
ros2 service call /camera/set_color_gain astra_camera_msgs/srv/SetInt32 "{data: 200}"
ros2 service call /camera/set_ir_gain astra_camera_msgs/srv/SetInt32 "{data: 200}"
ros2 service call /camera/set_uvc_gain astra_camera_msgs/srv/SetInt32 "{data: 200}"
```

设置镜像模式：

```bash
ros2 service call /camera/set_color_mirror std_srvs/srv/SetBool '{data: true}'
ros2 service call /camera/set_ir_mirror std_srvs/srv/SetBool '{data: true}'
ros2 service call /camera/set_depth_mirror std_srvs/srv/SetBool '{data: true}'
ros2 service call /camera/set_uvc_color_mirror std_srvs/srv/SetBool '{data: true}'
```

设置或读取自动白平衡：

```bash
ros2 service call /camera/get_color_auto_white_balance astra_camera_msgs/srv/GetInt32 '{}' # 返回 0 或 1
ros2 service call /camera/set_color_auto_white_balance std_srvs/srv/SetBool '{data: false}'
```

开启或关闭激光：

```bash
ros2 service call /camera/set_laser_enable std_srvs/srv/SetBool '{data: true}' # 开启
ros2 service call /camera/set_laser_enable std_srvs/srv/SetBool '{data: false}' # 关闭
```

开启或关闭风扇：

```bash
ros2 service call /camera/set_fan_mode std_srvs/srv/SetBool '{data: true}' # 开启
ros2 service call /camera/set_fan_mode std_srvs/srv/SetBool '{data: false}' # 关闭
```

开启或关闭 LDP：

```bash
ros2 service call /camera/set_ldp_enable std_srvs/srv/SetBool '{data: true}'
ros2 service call /camera/set_ldp_enable std_srvs/srv/SetBool '{data: false}'
```

开启或关闭各路传感器：

```bash
ros2 service call /camera/toggle_ir std_srvs/srv/SetBool "{data: true}"
ros2 service call /camera/toggle_color std_srvs/srv/SetBool "{data: true}"
ros2 service call /camera/toggle_depth std_srvs/srv/SetBool "{data: true}"
ros2 service call /camera/toggle_uvc_camera std_srvs/srv/SetBool "{data : true}"
```

## 多相机

先插入相机并运行下面的命令获取序列号：

```bash
ros2 run astra_camera list_devices_node
```

然后把 `device_num` 参数设置为相机数量。

再进入 `ros2_astra_camera/launch/multi_xxx.launch` 修改序列号。目前不同相机主要依靠序列号区分：

```xml
<launch>
    <!-- 唯一的相机名称 -->
    <arg name="camera_name" default="camera"/>
    <!-- 硬件级深度配准 -->
    <arg name="3d_sensor" default="astra"/>
    <!-- 可选：stereo_s_u3、astrapro、astra -->
    <arg name="camera1_prefix" default="01"/>
    <arg name="camera2_prefix" default="02"/>
    <arg name="camera1_serila_number" default="ADA611300CE"/>
    <arg name="camera2_serila_number" default="sn123456789"/>
    <arg name="device_num" default="2"/>
    <node name="camera" pkg="astra_camera" type="cleanup_shm_node" output="screen"/>
    <include file="$(find-pkg-share astra_camera)/launch/$(arg 3d_sensor).launch.xml">
        <arg name="camera_name" value="$(var camera_name)_$(var camera1_prefix)"/>
        <arg name="serial_number" value="$(arg camera1_serila_number)"/>
        <arg name="device_num" value="$(arg device_num)"/>
    </include>

    <include file="$(ind-pkg-share astra_camera)/launch/$(var 3d_sensor).launch.xml">
        <arg name="camera_name" value="$(var camera_name)_$(var camera2_prefix)"/>
        <arg name="serial_number" value="$(var camera2_serila_number)"/>
        <arg name="device_num" value="$(var device_num)"/>
    </include>
    <node pkg="tf2_ros" exec="static_transform_publisher" name="camera_tf"
          args="0 0 0 0 0 0 camera01_link camera02_link"/>
</launch>
```

`astra_camera` 会使用信号量做进程同步。如果相机启动失败，可能会在 `/dev/shm` 里残留信号量文件，
导致下一次启动卡住。启动前请先运行：

```bash
ros2 run astra_camera cleanup_shm_node
```

清理 `/dev/shm/`。

多相机启动命令：

```bash
ros2 launch astra_camera multi_astra.launch.xml
```

## 使用标定参数

在对应的 `xxx.launch` 中设置相机标定文件地址：

```xml
<launch>
    <!--...-->
    <arg name="ir_info_url" default="file:///you_ir_camera_calib_path/depth_camera.yaml"/>
    <arg name="color_info_url" default="file:///you_depth_camera_calib_path/rgb_camera.yaml"/>
    <!--...-->
</launch>
```

标定文件格式可以参考下面这个例子：

> 注意相机名称必须正确。彩色相机名固定为 `rgb_camera`，深度/红外相机名固定为 `ir_camera`。

```yaml
image_width: 640
image_height: 480
# 相机名称是固定的。彩色相机为 rgb_camera，深度/红外相机为 ir_camera
camera_name: rgb_camera
camera_matrix:
  rows: 3
  cols: 3
  data: [517.301, 0, 326.785, 0, 519.291, 244.563, 0, 0, 1]
distortion_model: plumb_bob
distortion_coefficients:
  rows: 1
  cols: 5
  data: [-0.41527, 0.31874, -0.00197, 0.00071, 0]
rectification_matrix:
  rows: 3
  cols: 3
  data: [0.999973, 0.00612598, -0.00406652, -0.00610201, 0.999964, 0.00588094, 0.0041024, -0.00585596, 0.999974 ]
projection_matrix:
  rows: 3
  cols: 4
  data: [517.301, 0, 326.785, -25.3167, 0, 519.291, 244.563, 0.282065, 0, 0, 1, 0.0777703]
```

## Launch 参数

- `connection_delay`：设备断开后重新打开前的等待时间，单位秒。有些设备初始化更慢，例如 Astra mini，
  如果热插拔后立刻重连，可能会导致固件异常。
- `enable_point_cloud`：是否启用点云。
- `enable_colored_point_cloud`：是否启用彩色点云。
- `point_cloud_qos`、`[color|depth|ir]_qos`、`[color|depth|ir]_camera_info_qos`：ROS 2 消息 QoS。
  可设置为 `SYSTEM_DEFAULT`、`DEFAULT`、`PARAMETER_EVENTS`、`SERVICES_DEFAULT`、`PARAMETERS`、
  `SENSOR_DATA`，分别对应 `rmw_qos_profile_system_default`、`rmw_qos_profile_default`、
  `rmw_qos_profile_parameter_events`、`rmw_qos_profile_services_default`、
  `rmw_qos_profile_parameters`、`SENSOR_DATA`，大小写不敏感。
- `enable_d2c_viewer`：是否发布 D2C 叠加图像，仅用于测试。
- `device_num`：设备数量，使用多相机时需要设置。
- `color_width`、`color_height`、`color_fps`：彩色流分辨率和帧率。
- `ir_width`、`ir_height`、`ir_fps`：红外流分辨率和帧率。
- `depth_width`、`depth_height`、`depth_fps`：深度流分辨率和帧率。
- `enable_color`：是否启用 RGB 相机。如果 RGB 相机走的是 UVC 协议，这个参数不会生效。
- `enable_depth`：是否启用深度相机。
- `enable_ir`：是否启用红外相机。
- `depth_registration`：是否启用硬件级深度对齐到彩色，需要先开启 RGB 点云。
- `depth_scale`：深度图缩放比例。例如设为 `2` 表示把 `320x240` 的深度图对齐到 `640x480` 的 RGB。
- `color_roi_x`、`color_roi_y`、`color_roi_width`、`color_roi_height`：是否裁剪 RGB 图像，默认值为 `-1`。
  这个参数主要用于 RGB 分辨率大于深度分辨率，且需要做对齐时。例如要把 `640x400` 的深度图对齐到
  `640x480` 的 RGB，需要设置 `color_roi_x: 0`、`color_roi_y: 0`、`color_roi_width: 640`、
  `color_roi_height: 400`，这样会截取 RGB 顶部 400 像素作为对应的深度 ROI。
- `color_depth_synchronization`：是否启用彩色与深度同步。
- `use_uvc_camera`：如果 RGB 相机走 UVC 协议，则设为 `true`。目前如 `dabai`、`dabai_dcw` 等都属于这类。
- `uvc_product_id`：UVC 相机的 PID。
- `uvc_camera_format`：UVC 相机图像格式。
- `uvc_retry_count`：有些 UVC 相机热插拔后不会立即重连成功，需要多次重试。
- `enable_publish_extrinsic`：是否发布相机外参。
- `oni_log_level`：OpenNI 日志级别，可选 `verbose`、`info`、`warning`、`error`、`none`。
- `oni_log_to_console`：是否把 OpenNI 日志输出到控制台。
- `oni_log_to_file`：是否把 OpenNI 日志输出到文件。默认会保存在当前运行程序路径下的 `Log` 文件夹。

## DDS 调优

默认 DDS 配置（Galactic）在大数据量传输时可能不够高效。不同的 DDS 配置会影响性能。这里以
CycloneDDS 为例，详细说明请参考
[ROS DDS Tuning](https://docs.ros.org/en/humble/How-To-Guides/DDS-tuning.html)。

编辑 CycloneDDS 配置文件：

```bash
sudo gedit /etc/cyclonedds/config.xml
```

加入下面的内容：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<CycloneDDS xmlns="https://cdds.io/config" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
            xsi:schemaLocation="https://cdds.io/confighttps://raw.githubusercontent.com/eclipse-cyclonedds/cyclonedds/master/etc/cyclonedds.xsd">
    <Domain id="any">
        <General>
            <NetworkInterfaceAddress>lo</NetworkInterfaceAddress>
            <AllowMulticast>false</AllowMulticast>
        </General>
        <Internal>
            <MinimumSocketReceiveBufferSize>16MB</MinimumSocketReceiveBufferSize>
        </Internal>
        <Discovery>
            <ParticipantIndex>auto</ParticipantIndex>
            <MaxAutoParticipantIndex>30</MaxAutoParticipantIndex>
            <Peers>
                <Peer address="localhost"/>
            </Peers>
        </Discovery>
    </Domain>
</CycloneDDS>
```

设置环境变量，并把它们写进 `.zshrc` 或 `.bashrc`：

```bash
export ROS_DOMAIN_ID=42 # 可选范围 0 到 232
export ROS_LOCALHOST_ONLY=1
export CYCLONEDDS_URI=file:///etc/cyclonedds/config.xml
```

补充说明：如果你想知道为什么 `ROS_DOMAIN_ID` 最大是 232，可以参考
[The ROS DOMAIN ID](https://docs.ros.org/en/humble/Concepts/About-Domain-ID.html)。

增大 UDP 接收缓冲区，编辑：

```bash
/etc/sysctl.d/10-cyclone-max.conf
```

加入：

```bash
net.core.rmem_max=2147483647
net.core.rmem_default=2147483647
```

## 常见问题

### Rviz2 里看不到点云或图像

- 默认外发消息的 QoS 是 `sensor_data`，也就是 `Reliability Policy = Best Effort`。请检查 Rviz2
  里的 `Reliability Policy` 是否设置为 `Best Effort`，同时也可以通过
  `ros2 topic info -v /xxx/topic` 检查消息 QoS 是否匹配。

### 多相机没有图像

- 可能是供电不足，不要把所有相机都接在同一个 Hub 上，建议使用带独立供电的 Hub。
- 也可能是分辨率设置过高，可以先调低再试。
- 如果彩色相机走的是 UVC 协议，也可能是 UVC 相机的序列号没有正确设置。

## 许可证

Copyright 2023 Orbbec Ltd.

本项目遵循 Apache License 2.0。除非符合该许可证，否则你不能使用本项目。许可证全文见：

[http://www.apache.org/licenses/LICENSE-2.0](http://www.apache.org/licenses/LICENSE-2.0)

除非法律要求或书面约定，本软件按“原样”分发，不附带任何明示或暗示的担保或条件。详细条款以许可证正文为准。

**其他名称和品牌可能属于其各自所有者**
