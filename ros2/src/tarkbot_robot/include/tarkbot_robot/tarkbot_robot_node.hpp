#ifndef TARKBOT_ROBOT__TARKBOT_ROBOT_NODE_HPP_
#define TARKBOT_ROBOT__TARKBOT_ROBOT_NODE_HPP_

#include <array>
#include <atomic>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include <boost/asio.hpp>
#include <boost/system/error_code.hpp>

#include <geometry_msgs/msg/transform_stamped.hpp>
#include <geometry_msgs/msg/twist.hpp>
#include <nav_msgs/msg/odometry.hpp>
#include <rcl_interfaces/msg/set_parameters_result.hpp>
#include <rclcpp/rclcpp.hpp>
#include <sensor_msgs/msg/imu.hpp>
#include <std_msgs/msg/float32.hpp>
#include <std_msgs/msg/int8.hpp>
#include <std_srvs/srv/trigger.hpp>
#include <tarkbot_robot_interfaces/srv/light_set.hpp>
#include <tf2/LinearMath/Quaternion.h>
#include <tf2_ros/transform_broadcaster.h>

namespace tarkbot_robot
{

struct ImuData
{
  float acc_x {0.0f};
  float acc_y {0.0f};
  float acc_z {0.0f};
  float gyro_x {0.0f};
  float gyro_y {0.0f};
  float gyro_z {0.0f};
};

struct ImuOrientationData
{
  float w {1.0f};
  float x {0.0f};
  float y {0.0f};
  float z {0.0f};
};

struct VelocityData
{
  float linear_x {0.0f};
  float linear_y {0.0f};
  float angular_z {0.0f};
};

struct PoseData
{
  float pos_x {0.0f};
  float pos_y {0.0f};
  float angular_z {0.0f};
};

class TarkbotRobotNode : public rclcpp::Node
{
public:
  explicit TarkbotRobotNode(const rclcpp::NodeOptions & options = rclcpp::NodeOptions());
  ~TarkbotRobotNode() override;

private:
  using LightSet = tarkbot_robot_interfaces::srv::LightSet;
  using Trigger = std_srvs::srv::Trigger;
  using SerialPortPtr = std::unique_ptr<boost::asio::serial_port>;

  static constexpr uint8_t ID_CPR2ROS_DATA = 0x10;
  static constexpr uint8_t ID_ROS2CTR_VEL = 0x50;
  static constexpr uint8_t ID_ROS2CTR_IMU = 0x51;
  static constexpr uint8_t ID_ROS2CTR_LGT = 0x52;
  static constexpr uint8_t ID_ROS2CTR_LST = 0x53;
  static constexpr uint8_t ID_ROS2CTR_BEEP = 0x54;
  static constexpr uint8_t ID_ROS2CTR_RTY = 0x5a;
  static constexpr float PI = 3.1415926f;
  static constexpr float ACC_RATIO = (2.0f * 9.8f / 32768.0f);
  static constexpr float GYRO_RATIO = ((500.0f * PI / 180.0f) / 32768.0f);
  static constexpr float DATA_PERIOD = 0.02f;

  void declareParameters();
  void loadParameters();
  void setupRosInterfaces();

  bool openSerialPort();
  void closeSerialPort();
  bool sendSerialPacket(const std::vector<uint8_t> & payload, uint8_t frame_id);
  bool sendVelocityCommand(float linear_x, float linear_y, float angular_z);
  bool sendBeepCommand(uint8_t value);
  bool sendRobotType();
  bool sendImuCalibrationCommand();
  bool sendLightSaveCommand();
  bool sendLightCommand(int rgb_m, int rgb_s, uint8_t rgb_t, uint8_t rgb_r, uint8_t rgb_g, uint8_t rgb_b);

  void recvCallback();
  void recvDataHandle(const uint8_t * buffer_data);

  void publishImu();
  void publishOdom();
  void publishBattery();
  void publishOdomTf();

  void cmdVelCallback(const geometry_msgs::msg::Twist::SharedPtr msg);
  void beepCallback(const std_msgs::msg::Int8::SharedPtr msg);
  void lightServiceCallback(
    const std::shared_ptr<LightSet::Request> request,
    std::shared_ptr<LightSet::Response> response);
  void imuCalibrationServiceCallback(
    const std::shared_ptr<Trigger::Request> request,
    std::shared_ptr<Trigger::Response> response);
  void lightSaveServiceCallback(
    const std::shared_ptr<Trigger::Request> request,
    std::shared_ptr<Trigger::Response> response);

  rcl_interfaces::msg::SetParametersResult onParameterSet(
    const std::vector<rclcpp::Parameter> & parameters);

  void calculateImuQuaternion(const ImuData & imu_data);
  float invSqrt(float value) const;
  int robotTypeToCode(const std::string & robot_type) const;
  bool validateLightValues(
    int rgb_m, int rgb_s, int rgb_t, int rgb_r, int rgb_g, int rgb_b,
    std::string & error_message) const;

  std::string odom_frame_;
  std::string base_frame_;
  std::string imu_frame_;
  std::string odom_topic_;
  std::string imu_topic_;
  std::string battery_topic_;
  std::string cmd_vel_topic_;
  std::string beep_topic_;
  std::string serial_port_name_;
  int serial_port_baud_ {230400};
  bool pub_odom_tf_ {true};
  std::string robot_type_send_;

  int rgb_m_ {1};
  int rgb_s_ {1};
  int rgb_t_ {0};
  int rgb_r_ {0};
  int rgb_g_ {255};
  int rgb_b_ {0};

  ImuData imu_data_;
  ImuOrientationData orient_data_;
  VelocityData vel_data_;
  PoseData pose_data_;
  float battery_voltage_ {0.0f};

  nav_msgs::msg::Odometry odom_message_;
  sensor_msgs::msg::Imu imu_message_;
  std_msgs::msg::Float32 battery_message_;
  geometry_msgs::msg::TransformStamped transform_stamped_;

  rclcpp::Publisher<nav_msgs::msg::Odometry>::SharedPtr odom_publisher_;
  rclcpp::Publisher<sensor_msgs::msg::Imu>::SharedPtr imu_publisher_;
  rclcpp::Publisher<std_msgs::msg::Float32>::SharedPtr battery_publisher_;

  rclcpp::Subscription<geometry_msgs::msg::Twist>::SharedPtr cmd_vel_subscription_;
  rclcpp::Subscription<std_msgs::msg::Int8>::SharedPtr beep_subscription_;

  rclcpp::Service<LightSet>::SharedPtr light_service_;
  rclcpp::Service<Trigger>::SharedPtr imu_calibration_service_;
  rclcpp::Service<Trigger>::SharedPtr light_save_service_;

  std::unique_ptr<tf2_ros::TransformBroadcaster> transform_broadcaster_;
  OnSetParametersCallbackHandle::SharedPtr parameter_callback_handle_;

  SerialPortPtr serial_port_;
  boost::asio::io_service io_service_;
  boost::system::error_code error_code_;
  std::thread recv_thread_;
  std::atomic<bool> running_ {false};
  std::mutex serial_mutex_;

  uint8_t rx_count_ {0};
  uint8_t rx_checksum_ {0};
  std::array<uint8_t, 60> rx_buffer_ {};

  float two_kp_ {1.0f};
  float two_ki_ {0.0f};
  float q0_ {1.0f};
  float q1_ {0.0f};
  float q2_ {0.0f};
  float q3_ {0.0f};
  float integral_fbx_ {0.0f};
  float integral_fby_ {0.0f};
  float integral_fbz_ {0.0f};
};

}  // namespace tarkbot_robot

#endif  // TARKBOT_ROBOT__TARKBOT_ROBOT_NODE_HPP_
