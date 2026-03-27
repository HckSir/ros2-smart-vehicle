#include "tarkbot_robot/tarkbot_robot_node.hpp"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstring>
#include <functional>
#include <sstream>
#include <utility>

namespace tarkbot_robot
{

TarkbotRobotNode::TarkbotRobotNode(const rclcpp::NodeOptions & options)
: Node("tarkbot_robot_node", options)
{
  declareParameters();
  loadParameters();
  setupRosInterfaces();

  if (!openSerialPort()) {
    throw std::runtime_error("底盘串口打开失败");
  }

  running_.store(true);
  recv_thread_ = std::thread(&TarkbotRobotNode::recvCallback, this);

  if (!sendRobotType()) {
    RCLCPP_WARN(get_logger(), "车型参数下发失败，请检查底盘串口通信");
  }

  RCLCPP_INFO(
    get_logger(), "Tarkbot Robot 串口已连接: %s @ %d",
    serial_port_name_.c_str(), serial_port_baud_);
  RCLCPP_INFO(get_logger(), "里程计话题: %s", odom_topic_.c_str());
  RCLCPP_INFO(get_logger(), "IMU 话题: %s", imu_topic_.c_str());
  RCLCPP_INFO(get_logger(), "电池话题: %s", battery_topic_.c_str());
  RCLCPP_INFO(get_logger(), "速度订阅话题: %s", cmd_vel_topic_.c_str());
}

TarkbotRobotNode::~TarkbotRobotNode()
{
  if (serial_port_) {
    (void)sendVelocityCommand(0.0f, 0.0f, 0.0f);
    (void)sendBeepCommand(0);
  }

  running_.store(false);
  closeSerialPort();

  if (recv_thread_.joinable()) {
    recv_thread_.join();
  }

  RCLCPP_INFO(get_logger(), "Tarkbot Robot 已关闭");
}

void TarkbotRobotNode::declareParameters()
{
  declare_parameter<std::string>("odom_frame", "odom");
  declare_parameter<std::string>("base_frame", "base_footprint");
  declare_parameter<std::string>("imu_frame", "imu_link");
  declare_parameter<std::string>("odom_topic", "odom");
  declare_parameter<std::string>("imu_topic", "imu");
  declare_parameter<std::string>("battery_topic", "bat_vol");
  declare_parameter<std::string>("cmd_vel_topic", "cmd_vel");
  declare_parameter<std::string>("beep_topic", "beep");
  declare_parameter<std::string>("robot_port", "/dev/tarkbot_base");
  declare_parameter<int>("robot_port_baud", 230400);
  declare_parameter<bool>("pub_odom_tf", true);
  declare_parameter<std::string>("robot_type_send", "r20_mec");

  declare_parameter<bool>("imu_calibrate", false);
  declare_parameter<bool>("light_calibrate", false);
  declare_parameter<int>("RGB_M", 1);
  declare_parameter<int>("RGB_S", 1);
  declare_parameter<int>("RGB_T", 0);
  declare_parameter<int>("RGB_R", 0);
  declare_parameter<int>("RGB_G", 255);
  declare_parameter<int>("RGB_B", 0);
}

void TarkbotRobotNode::loadParameters()
{
  odom_frame_ = get_parameter("odom_frame").as_string();
  base_frame_ = get_parameter("base_frame").as_string();
  imu_frame_ = get_parameter("imu_frame").as_string();
  odom_topic_ = get_parameter("odom_topic").as_string();
  imu_topic_ = get_parameter("imu_topic").as_string();
  battery_topic_ = get_parameter("battery_topic").as_string();
  cmd_vel_topic_ = get_parameter("cmd_vel_topic").as_string();
  beep_topic_ = get_parameter("beep_topic").as_string();
  serial_port_name_ = get_parameter("robot_port").as_string();
  serial_port_baud_ = get_parameter("robot_port_baud").as_int();
  pub_odom_tf_ = get_parameter("pub_odom_tf").as_bool();
  robot_type_send_ = get_parameter("robot_type_send").as_string();

  rgb_m_ = get_parameter("RGB_M").as_int();
  rgb_s_ = get_parameter("RGB_S").as_int();
  rgb_t_ = get_parameter("RGB_T").as_int();
  rgb_r_ = get_parameter("RGB_R").as_int();
  rgb_g_ = get_parameter("RGB_G").as_int();
  rgb_b_ = get_parameter("RGB_B").as_int();
}

void TarkbotRobotNode::setupRosInterfaces()
{
  odom_publisher_ = create_publisher<nav_msgs::msg::Odometry>(odom_topic_, rclcpp::QoS(50));
  imu_publisher_ = create_publisher<sensor_msgs::msg::Imu>(imu_topic_, rclcpp::QoS(50));
  battery_publisher_ = create_publisher<std_msgs::msg::Float32>(battery_topic_, rclcpp::QoS(10));

  cmd_vel_subscription_ = create_subscription<geometry_msgs::msg::Twist>(
    cmd_vel_topic_, rclcpp::QoS(100),
    std::bind(&TarkbotRobotNode::cmdVelCallback, this, std::placeholders::_1));
  beep_subscription_ = create_subscription<std_msgs::msg::Int8>(
    beep_topic_, rclcpp::QoS(10),
    std::bind(&TarkbotRobotNode::beepCallback, this, std::placeholders::_1));

  light_service_ = create_service<LightSet>(
    "Light_Server",
    std::bind(
      &TarkbotRobotNode::lightServiceCallback, this,
      std::placeholders::_1, std::placeholders::_2));
  imu_calibration_service_ = create_service<Trigger>(
    "calibrate_imu",
    std::bind(
      &TarkbotRobotNode::imuCalibrationServiceCallback, this,
      std::placeholders::_1, std::placeholders::_2));
  light_save_service_ = create_service<Trigger>(
    "save_light_config",
    std::bind(
      &TarkbotRobotNode::lightSaveServiceCallback, this,
      std::placeholders::_1, std::placeholders::_2));

  transform_broadcaster_ = std::make_unique<tf2_ros::TransformBroadcaster>(*this);
  parameter_callback_handle_ = add_on_set_parameters_callback(
    std::bind(&TarkbotRobotNode::onParameterSet, this, std::placeholders::_1));
}

bool TarkbotRobotNode::openSerialPort()
{
  if (serial_port_) {
    RCLCPP_WARN(get_logger(), "串口已经处于打开状态");
    return false;
  }

  serial_port_ = std::make_unique<boost::asio::serial_port>(io_service_);
  serial_port_->open(serial_port_name_, error_code_);
  if (error_code_) {
    RCLCPP_ERROR(
      get_logger(), "打开串口失败: %s, error=%s",
      serial_port_name_.c_str(), error_code_.message().c_str());
    if (error_code_.value() == 2)
    {
      if (serial_port_name_ == "/dev/tarkbot_base") {
        RCLCPP_ERROR(
          get_logger(),
          "未找到 /dev/tarkbot_base。请先安装底盘 udev 规则："
          " bash /home/hck/nvidia_hck/ros2/src/tarkbot_robot/scripts/install_udev.sh");
        RCLCPP_ERROR(
          get_logger(),
          "也可以临时指定实际串口，例如：ros2 launch tarkbot_robot robot.launch.py "
          "robot_port:=/dev/ttyACM0");
      }
    } else if (error_code_.value() == 13)
    {
      RCLCPP_ERROR(
        get_logger(),
        "串口权限不足。请确认已安装底盘 udev 规则，并确保当前用户具备串口访问权限。");
      RCLCPP_ERROR(
        get_logger(),
        "常见修复方式：sudo usermod -aG dialout $USER，然后重新登录。");
    }
    serial_port_.reset();
    return false;
  }

  serial_port_->set_option(boost::asio::serial_port_base::baud_rate(serial_port_baud_));
  serial_port_->set_option(boost::asio::serial_port_base::character_size(8));
  serial_port_->set_option(boost::asio::serial_port_base::stop_bits(
    boost::asio::serial_port_base::stop_bits::one));
  serial_port_->set_option(boost::asio::serial_port_base::parity(
    boost::asio::serial_port_base::parity::none));
  serial_port_->set_option(boost::asio::serial_port_base::flow_control(
    boost::asio::serial_port_base::flow_control::none));
  return true;
}

void TarkbotRobotNode::closeSerialPort()
{
  std::scoped_lock<std::mutex> lock(serial_mutex_);
  if (serial_port_) {
    serial_port_->cancel();
    serial_port_->close();
    serial_port_.reset();
  }

  io_service_.stop();
  io_service_.reset();
}

bool TarkbotRobotNode::sendSerialPacket(const std::vector<uint8_t> & payload, uint8_t frame_id)
{
  if (payload.size() > 64) {
    RCLCPP_ERROR(get_logger(), "串口发送数据过长: %zu", payload.size());
    return false;
  }

  std::array<uint8_t, 64> tx_buffer {};
  tx_buffer[0] = 0xAA;
  tx_buffer[1] = 0x55;
  tx_buffer[2] = static_cast<uint8_t>(payload.size() + 5);
  tx_buffer[3] = frame_id;

  for (size_t index = 0; index < payload.size(); ++index) {
    tx_buffer[4 + index] = payload[index];
  }

  uint8_t checksum = 0;
  const size_t payload_end = 4 + payload.size();
  for (size_t index = 0; index < payload_end; ++index) {
    checksum = static_cast<uint8_t>(checksum + tx_buffer[index]);
  }
  tx_buffer[payload_end] = checksum;

  std::scoped_lock<std::mutex> lock(serial_mutex_);
  if (!serial_port_) {
    RCLCPP_ERROR(get_logger(), "串口未打开，无法发送数据");
    return false;
  }

  boost::asio::write(
    *serial_port_.get(),
    boost::asio::buffer(tx_buffer.data(), payload.size() + 5),
    error_code_);
  if (error_code_) {
    RCLCPP_ERROR(get_logger(), "串口发送失败: %s", error_code_.message().c_str());
    return false;
  }

  return true;
}

bool TarkbotRobotNode::sendVelocityCommand(float linear_x, float linear_y, float angular_z)
{
  std::vector<uint8_t> payload(6, 0);
  const auto linear_x_mm = static_cast<int16_t>(linear_x * 1000.0f);
  const auto linear_y_mm = static_cast<int16_t>(linear_y * 1000.0f);
  const auto angular_z_mm = static_cast<int16_t>(angular_z * 1000.0f);

  payload[0] = static_cast<uint8_t>(linear_x_mm >> 8);
  payload[1] = static_cast<uint8_t>(linear_x_mm);
  payload[2] = static_cast<uint8_t>(linear_y_mm >> 8);
  payload[3] = static_cast<uint8_t>(linear_y_mm);
  payload[4] = static_cast<uint8_t>(angular_z_mm >> 8);
  payload[5] = static_cast<uint8_t>(angular_z_mm);
  return sendSerialPacket(payload, ID_ROS2CTR_VEL);
}

bool TarkbotRobotNode::sendBeepCommand(uint8_t value)
{
  return sendSerialPacket({value}, ID_ROS2CTR_BEEP);
}

bool TarkbotRobotNode::sendRobotType()
{
  const int robot_type_code = robotTypeToCode(robot_type_send_);
  if (robot_type_code < 0) {
    RCLCPP_ERROR(get_logger(), "不支持的车型参数: %s", robot_type_send_.c_str());
    return false;
  }
  return sendSerialPacket({static_cast<uint8_t>(robot_type_code)}, ID_ROS2CTR_RTY);
}

bool TarkbotRobotNode::sendImuCalibrationCommand()
{
  return sendSerialPacket({0x55}, ID_ROS2CTR_IMU);
}

bool TarkbotRobotNode::sendLightSaveCommand()
{
  return sendSerialPacket({0x55}, ID_ROS2CTR_LST);
}

bool TarkbotRobotNode::sendLightCommand(
  int rgb_m, int rgb_s, uint8_t rgb_t, uint8_t rgb_r, uint8_t rgb_g, uint8_t rgb_b)
{
  std::string error_message;
  if (!validateLightValues(rgb_m, rgb_s, rgb_t, rgb_r, rgb_g, rgb_b, error_message)) {
    RCLCPP_ERROR(get_logger(), "%s", error_message.c_str());
    return false;
  }

  return sendSerialPacket(
    {
      static_cast<uint8_t>(rgb_m),
      static_cast<uint8_t>(rgb_s),
      rgb_t,
      rgb_r,
      rgb_g,
      rgb_b
    },
    ID_ROS2CTR_LGT);
}

void TarkbotRobotNode::recvCallback()
{
  uint8_t received = 0;

  while (running_.load()) {
    if (!serial_port_) {
      break;
    }

    error_code_.clear();
    boost::asio::read(*serial_port_.get(), boost::asio::buffer(&received, 1), error_code_);
    if (!running_.load()) {
      break;
    }

    if (error_code_) {
      RCLCPP_WARN(get_logger(), "串口读取结束: %s", error_code_.message().c_str());
      break;
    }

    if (rx_count_ < 3) {
      if (rx_count_ == 0) {
        if (received == 0xAA) {
          rx_buffer_[0] = received;
          rx_count_ = 1;
        }
      } else if (rx_count_ == 1) {
        if (received == 0x55) {
          rx_buffer_[1] = received;
          rx_count_ = 2;
        } else {
          rx_count_ = 0;
        }
      } else {
        rx_buffer_[2] = received;
        rx_count_ = 3;
        rx_checksum_ = static_cast<uint8_t>((0xAA + 0x55) + received);
      }
      continue;
    }

    if (rx_count_ < (rx_buffer_[2] - 1)) {
      rx_buffer_[rx_count_] = received;
      rx_count_++;
      rx_checksum_ = static_cast<uint8_t>(rx_checksum_ + received);
      continue;
    }

    rx_count_ = 0;
    if (received == rx_checksum_) {
      recvDataHandle(rx_buffer_.data());
    }
  }
}

void TarkbotRobotNode::recvDataHandle(const uint8_t * buffer_data)
{
  if (buffer_data[3] != ID_CPR2ROS_DATA) {
    return;
  }

  imu_data_.acc_x = static_cast<float>(
    static_cast<int16_t>(buffer_data[4] * 256 + buffer_data[5]) * ACC_RATIO);
  imu_data_.acc_y = static_cast<float>(
    static_cast<int16_t>(buffer_data[6] * 256 + buffer_data[7]) * ACC_RATIO);
  imu_data_.acc_z = static_cast<float>(
    static_cast<int16_t>(buffer_data[8] * 256 + buffer_data[9]) * ACC_RATIO);

  imu_data_.gyro_x = static_cast<float>(
    static_cast<int16_t>(buffer_data[10] * 256 + buffer_data[11]) * GYRO_RATIO);
  imu_data_.gyro_y = static_cast<float>(
    static_cast<int16_t>(buffer_data[12] * 256 + buffer_data[13]) * GYRO_RATIO);
  imu_data_.gyro_z = static_cast<float>(
    static_cast<int16_t>(buffer_data[14] * 256 + buffer_data[15]) * GYRO_RATIO);

  vel_data_.linear_x = static_cast<float>(
    static_cast<int16_t>(buffer_data[16] * 256 + buffer_data[17]) / 1000.0);
  vel_data_.linear_y = static_cast<float>(
    static_cast<int16_t>(buffer_data[18] * 256 + buffer_data[19]) / 1000.0);
  vel_data_.angular_z = static_cast<float>(
    static_cast<int16_t>(buffer_data[20] * 256 + buffer_data[21]) / 1000.0);

  battery_voltage_ = static_cast<float>(((buffer_data[22] << 8) + buffer_data[23]) / 100.0);

  pose_data_.pos_x +=
    (vel_data_.linear_x * std::cos(pose_data_.angular_z) -
    vel_data_.linear_y * std::sin(pose_data_.angular_z)) * DATA_PERIOD;
  pose_data_.pos_y +=
    (vel_data_.linear_x * std::sin(pose_data_.angular_z) +
    vel_data_.linear_y * std::cos(pose_data_.angular_z)) * DATA_PERIOD;
  pose_data_.angular_z += vel_data_.angular_z * DATA_PERIOD;

  calculateImuQuaternion(imu_data_);
  publishOdom();
  publishImu();
  publishBattery();
  publishOdomTf();
}

void TarkbotRobotNode::publishImu()
{
  imu_message_.header.stamp = now();
  imu_message_.header.frame_id = imu_frame_;
  imu_message_.angular_velocity.x = imu_data_.gyro_x;
  imu_message_.angular_velocity.y = imu_data_.gyro_y;
  imu_message_.angular_velocity.z = imu_data_.gyro_z;
  imu_message_.linear_acceleration.x = imu_data_.acc_x;
  imu_message_.linear_acceleration.y = imu_data_.acc_y;
  imu_message_.linear_acceleration.z = imu_data_.acc_z;
  imu_message_.orientation.x = 0.0;
  imu_message_.orientation.y = 0.0;
  imu_message_.orientation.z = orient_data_.z;
  imu_message_.orientation.w = orient_data_.w;

  imu_message_.orientation_covariance = {
    1e6, 0.0, 0.0,
    0.0, 1e6, 0.0,
    0.0, 0.0, 1e-6
  };
  imu_message_.angular_velocity_covariance = {
    1e6, 0.0, 0.0,
    0.0, 1e6, 0.0,
    0.0, 0.0, 1e-6
  };
  imu_message_.linear_acceleration_covariance = {
    0.0, 0.0, 0.0,
    0.0, 0.0, 0.0,
    0.0, 0.0, 0.0
  };

  imu_publisher_->publish(imu_message_);
}

void TarkbotRobotNode::publishOdom()
{
  tf2::Quaternion odom_quaternion;
  odom_quaternion.setRPY(0.0, 0.0, pose_data_.angular_z);

  odom_message_.header.stamp = now();
  odom_message_.header.frame_id = odom_frame_;
  odom_message_.child_frame_id = base_frame_;
  odom_message_.pose.pose.position.x = pose_data_.pos_x;
  odom_message_.pose.pose.position.y = pose_data_.pos_y;
  odom_message_.pose.pose.position.z = 0.0;
  odom_message_.pose.pose.orientation.x = odom_quaternion.getX();
  odom_message_.pose.pose.orientation.y = odom_quaternion.getY();
  odom_message_.pose.pose.orientation.z = odom_quaternion.getZ();
  odom_message_.pose.pose.orientation.w = odom_quaternion.getW();
  odom_message_.twist.twist.linear.x = vel_data_.linear_x;
  odom_message_.twist.twist.linear.y = vel_data_.linear_y;
  odom_message_.twist.twist.angular.z = vel_data_.angular_z;

  if (vel_data_.linear_x == 0.0f && vel_data_.linear_y == 0.0f && vel_data_.angular_z == 0.0f) {
    odom_message_.pose.covariance = {
      1e-9, 0.0, 0.0, 0.0, 0.0, 0.0,
      0.0, 1e-3, 1e-9, 0.0, 0.0, 0.0,
      0.0, 0.0, 1e6, 0.0, 0.0, 0.0,
      0.0, 0.0, 0.0, 1e6, 0.0, 0.0,
      0.0, 0.0, 0.0, 0.0, 1e6, 0.0,
      0.0, 0.0, 0.0, 0.0, 0.0, 1e-9
    };
    odom_message_.twist.covariance = {
      1e-9, 0.0, 0.0, 0.0, 0.0, 0.0,
      0.0, 1e-3, 1e-9, 0.0, 0.0, 0.0,
      0.0, 0.0, 1e6, 0.0, 0.0, 0.0,
      0.0, 0.0, 0.0, 1e6, 0.0, 0.0,
      0.0, 0.0, 0.0, 0.0, 1e6, 0.0,
      0.0, 0.0, 0.0, 0.0, 0.0, 1e-9
    };
  } else {
    odom_message_.pose.covariance = {
      1e-3, 0.0, 0.0, 0.0, 0.0, 0.0,
      0.0, 1e-3, 0.0, 0.0, 0.0, 0.0,
      0.0, 0.0, 1e6, 0.0, 0.0, 0.0,
      0.0, 0.0, 0.0, 1e6, 0.0, 0.0,
      0.0, 0.0, 0.0, 0.0, 1e6, 0.0,
      0.0, 0.0, 0.0, 0.0, 0.0, 1e3
    };
    odom_message_.twist.covariance = {
      1e-3, 0.0, 0.0, 0.0, 0.0, 0.0,
      0.0, 1e-3, 0.0, 0.0, 0.0, 0.0,
      0.0, 0.0, 1e6, 0.0, 0.0, 0.0,
      0.0, 0.0, 0.0, 1e6, 0.0, 0.0,
      0.0, 0.0, 0.0, 0.0, 1e6, 0.0,
      0.0, 0.0, 0.0, 0.0, 0.0, 1e3
    };
  }

  odom_publisher_->publish(odom_message_);
}

void TarkbotRobotNode::publishBattery()
{
  battery_message_.data = battery_voltage_;
  battery_publisher_->publish(battery_message_);
}

void TarkbotRobotNode::publishOdomTf()
{
  if (!pub_odom_tf_) {
    return;
  }

  tf2::Quaternion quaternion;
  quaternion.setRPY(0.0, 0.0, pose_data_.angular_z);

  transform_stamped_.header.stamp = now();
  transform_stamped_.header.frame_id = odom_frame_;
  transform_stamped_.child_frame_id = base_frame_;
  transform_stamped_.transform.translation.x = pose_data_.pos_x;
  transform_stamped_.transform.translation.y = pose_data_.pos_y;
  transform_stamped_.transform.translation.z = 0.0;
  transform_stamped_.transform.rotation.x = quaternion.x();
  transform_stamped_.transform.rotation.y = quaternion.y();
  transform_stamped_.transform.rotation.z = quaternion.z();
  transform_stamped_.transform.rotation.w = quaternion.w();

  transform_broadcaster_->sendTransform(transform_stamped_);
}

void TarkbotRobotNode::cmdVelCallback(const geometry_msgs::msg::Twist::SharedPtr msg)
{
  (void)sendVelocityCommand(
    static_cast<float>(msg->linear.x),
    static_cast<float>(msg->linear.y),
    static_cast<float>(msg->angular.z));
}

void TarkbotRobotNode::beepCallback(const std_msgs::msg::Int8::SharedPtr msg)
{
  (void)sendBeepCommand(static_cast<uint8_t>(msg->data));
}

void TarkbotRobotNode::lightServiceCallback(
  const std::shared_ptr<LightSet::Request> request,
  std::shared_ptr<LightSet::Response> response)
{
  std::string error_message;
  if (!validateLightValues(
      request->rgb_m, request->rgb_s, request->rgb_t, request->rgb_r,
      request->rgb_g, request->rgb_b, error_message))
  {
    response->result = error_message;
    RCLCPP_ERROR(get_logger(), "%s", error_message.c_str());
    return;
  }

  rgb_m_ = request->rgb_m;
  rgb_s_ = request->rgb_s;
  rgb_t_ = request->rgb_t;
  rgb_r_ = request->rgb_r;
  rgb_g_ = request->rgb_g;
  rgb_b_ = request->rgb_b;

  if (sendLightCommand(rgb_m_, rgb_s_, rgb_t_, rgb_r_, rgb_g_, rgb_b_)) {
    response->result = "灯光参数已发送";
  } else {
    response->result = "灯光参数发送失败";
  }
}

void TarkbotRobotNode::imuCalibrationServiceCallback(
  const std::shared_ptr<Trigger::Request> /*request*/,
  std::shared_ptr<Trigger::Response> response)
{
  response->success = sendImuCalibrationCommand();
  response->message = response->success ? "IMU 校准指令已发送" : "IMU 校准指令发送失败";
}

void TarkbotRobotNode::lightSaveServiceCallback(
  const std::shared_ptr<Trigger::Request> /*request*/,
  std::shared_ptr<Trigger::Response> response)
{
  response->success = sendLightSaveCommand();
  response->message = response->success ? "灯光保存指令已发送" : "灯光保存指令发送失败";
}

rcl_interfaces::msg::SetParametersResult TarkbotRobotNode::onParameterSet(
  const std::vector<rclcpp::Parameter> & parameters)
{
  rcl_interfaces::msg::SetParametersResult result;
  result.successful = true;
  result.reason = "success";

  auto odom_frame = odom_frame_;
  auto base_frame = base_frame_;
  auto imu_frame = imu_frame_;
  auto robot_type_send = robot_type_send_;

  int rgb_m = rgb_m_;
  int rgb_s = rgb_s_;
  int rgb_t = rgb_t_;
  int rgb_r = rgb_r_;
  int rgb_g = rgb_g_;
  int rgb_b = rgb_b_;

  bool robot_type_changed = false;
  bool light_changed = false;
  bool trigger_imu_calibration = false;
  bool trigger_light_save = false;

  for (const auto & parameter : parameters) {
    const auto & name = parameter.get_name();
    if (name == "odom_frame") {
      odom_frame = parameter.as_string();
    } else if (name == "base_frame") {
      base_frame = parameter.as_string();
    } else if (name == "imu_frame") {
      imu_frame = parameter.as_string();
    } else if (
      name == "odom_topic" || name == "imu_topic" || name == "battery_topic" ||
      name == "cmd_vel_topic" || name == "beep_topic")
    {
      result.successful = false;
      result.reason = "运行中不支持修改话题名，请通过 launch 在启动前配置";
      return result;
    } else if (name == "robot_port" || name == "robot_port_baud") {
      result.successful = false;
      result.reason = "运行中不支持修改串口参数，请重启节点";
      return result;
    } else if (name == "pub_odom_tf") {
      pub_odom_tf_ = parameter.as_bool();
    } else if (name == "robot_type_send") {
      robot_type_send = parameter.as_string();
      robot_type_changed = true;
    } else if (name == "imu_calibrate") {
      trigger_imu_calibration = parameter.as_bool();
    } else if (name == "light_calibrate") {
      trigger_light_save = parameter.as_bool();
    } else if (name == "RGB_M") {
      rgb_m = static_cast<int>(parameter.as_int());
      light_changed = true;
    } else if (name == "RGB_S") {
      rgb_s = static_cast<int>(parameter.as_int());
      light_changed = true;
    } else if (name == "RGB_T") {
      rgb_t = static_cast<int>(parameter.as_int());
      light_changed = true;
    } else if (name == "RGB_R") {
      rgb_r = static_cast<int>(parameter.as_int());
      light_changed = true;
    } else if (name == "RGB_G") {
      rgb_g = static_cast<int>(parameter.as_int());
      light_changed = true;
    } else if (name == "RGB_B") {
      rgb_b = static_cast<int>(parameter.as_int());
      light_changed = true;
    }
  }

  if (robot_type_changed && robotTypeToCode(robot_type_send) < 0) {
    result.successful = false;
    result.reason = "robot_type_send 不受支持";
    return result;
  }

  if (light_changed) {
    std::string error_message;
    if (!validateLightValues(rgb_m, rgb_s, rgb_t, rgb_r, rgb_g, rgb_b, error_message)) {
      result.successful = false;
      result.reason = error_message;
      return result;
    }
  }

  odom_frame_ = odom_frame;
  base_frame_ = base_frame;
  imu_frame_ = imu_frame;

  if (robot_type_changed) {
    robot_type_send_ = robot_type_send;
    if (!sendRobotType()) {
      result.successful = false;
      result.reason = "车型参数发送失败";
      return result;
    }
  }

  if (light_changed) {
    rgb_m_ = rgb_m;
    rgb_s_ = rgb_s;
    rgb_t_ = rgb_t;
    rgb_r_ = rgb_r;
    rgb_g_ = rgb_g;
    rgb_b_ = rgb_b;

    if (!sendLightCommand(rgb_m_, rgb_s_, rgb_t_, rgb_r_, rgb_g_, rgb_b_)) {
      result.successful = false;
      result.reason = "灯光参数发送失败";
      return result;
    }
  }

  if (trigger_imu_calibration && !sendImuCalibrationCommand()) {
    result.successful = false;
    result.reason = "IMU 校准指令发送失败";
    return result;
  }

  if (trigger_light_save && !sendLightSaveCommand()) {
    result.successful = false;
    result.reason = "灯光保存指令发送失败";
    return result;
  }

  return result;
}

void TarkbotRobotNode::calculateImuQuaternion(const ImuData & imu_input)
{
  ImuData imu = imu_input;
  const float norm =
    imu.acc_x * imu.acc_x + imu.acc_y * imu.acc_y + imu.acc_z * imu.acc_z;
  if (norm <= 0.0f) {
    return;
  }

  float recip_norm = invSqrt(norm);
  imu.acc_x *= recip_norm;
  imu.acc_y *= recip_norm;
  imu.acc_z *= recip_norm;

  const float halfvx = q1_ * q3_ - q0_ * q2_;
  const float halfvy = q0_ * q1_ + q2_ * q3_;
  const float halfvz = q0_ * q0_ - 0.5f + q3_ * q3_;

  const float halfex = (imu.acc_y * halfvz - imu.acc_z * halfvy);
  const float halfey = (imu.acc_z * halfvx - imu.acc_x * halfvz);
  const float halfez = (imu.acc_x * halfvy - imu.acc_y * halfvx);

  if (two_ki_ > 0.0f) {
    integral_fbx_ += two_ki_ * halfex * DATA_PERIOD;
    integral_fby_ += two_ki_ * halfey * DATA_PERIOD;
    integral_fbz_ += two_ki_ * halfez * DATA_PERIOD;
    imu.gyro_x += integral_fbx_;
    imu.gyro_y += integral_fby_;
    imu.gyro_z += integral_fbz_;
  } else {
    integral_fbx_ = 0.0f;
    integral_fby_ = 0.0f;
    integral_fbz_ = 0.0f;
  }

  imu.gyro_x += two_kp_ * halfex;
  imu.gyro_y += two_kp_ * halfey;
  imu.gyro_z += two_kp_ * halfez;

  imu.gyro_x *= (0.5f * DATA_PERIOD);
  imu.gyro_y *= (0.5f * DATA_PERIOD);
  imu.gyro_z *= (0.5f * DATA_PERIOD);

  const float qa = q0_;
  const float qb = q1_;
  const float qc = q2_;

  q0_ += (-qb * imu.gyro_x - qc * imu.gyro_y - q3_ * imu.gyro_z);
  q1_ += (qa * imu.gyro_x + qc * imu.gyro_z - q3_ * imu.gyro_y);
  q2_ += (qa * imu.gyro_y - qb * imu.gyro_z + q3_ * imu.gyro_x);
  q3_ += (qa * imu.gyro_z + qb * imu.gyro_y - qc * imu.gyro_x);

  recip_norm = invSqrt(q0_ * q0_ + q1_ * q1_ + q2_ * q2_ + q3_ * q3_);
  q0_ *= recip_norm;
  q1_ *= recip_norm;
  q2_ *= recip_norm;
  q3_ *= recip_norm;

  orient_data_.w = q0_;
  orient_data_.x = q1_;
  orient_data_.y = q2_;
  orient_data_.z = q3_;
}

float TarkbotRobotNode::invSqrt(float value) const
{
  if (value <= 0.0f) {
    return 0.0f;
  }

  long int_bits = *reinterpret_cast<long *>(&value);
  float half_value = value * 0.5f;
  int_bits = 0x5f375a86 - (int_bits >> 1);
  float result = *reinterpret_cast<float *>(&int_bits);
  result = result * (1.5f - (half_value * result * result));
  return result;
}

int TarkbotRobotNode::robotTypeToCode(const std::string & robot_type) const
{
  if (robot_type == "r20_mec") {
    return 1;
  }
  if (robot_type == "r20_fwd") {
    return 2;
  }
  if (robot_type == "r20_akm") {
    return 3;
  }
  if (robot_type == "r20_twd") {
    return 4;
  }
  if (robot_type == "r20_tak") {
    return 5;
  }
  if (robot_type == "r20_omni") {
    return 6;
  }
  return -1;
}

bool TarkbotRobotNode::validateLightValues(
  int rgb_m, int rgb_s, int rgb_t, int rgb_r, int rgb_g, int rgb_b,
  std::string & error_message) const
{
  if (rgb_m < 0 || rgb_m > 6) {
    error_message = "RGB_M 超出范围，允许 0 到 6";
    return false;
  }
  if (rgb_s < 0 || rgb_s > 10) {
    error_message = "RGB_S 超出范围，允许 0 到 10";
    return false;
  }
  if (rgb_t < 0 || rgb_t > 255 || rgb_r < 0 || rgb_r > 255 ||
    rgb_g < 0 || rgb_g > 255 || rgb_b < 0 || rgb_b > 255)
  {
    error_message = "RGB_T/R/G/B 超出范围，允许 0 到 255";
    return false;
  }
  return true;
}

}  // namespace tarkbot_robot

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  try {
    auto node = std::make_shared<tarkbot_robot::TarkbotRobotNode>();
    rclcpp::spin(node);
  } catch (const std::exception & exception) {
    RCLCPP_FATAL(rclcpp::get_logger("tarkbot_robot"), "节点启动失败: %s", exception.what());
  }
  rclcpp::shutdown();
  return 0;
}
