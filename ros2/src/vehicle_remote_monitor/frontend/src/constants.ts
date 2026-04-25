import type { ActionConfig, ActionType, MessageMeta, TopicHealth, TopicKey, TopicRateHistory } from "./types";

export const MOCK_VERSION = "v1.0-华灿宽毕业设计版";
export const BRIDGE_URL = `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.hostname || "localhost"}:9090`;
export const WEBRTC_BASE = `${window.location.protocol}//${window.location.hostname || "localhost"}:8080/webrtc`;
export const DATASET_CAPTURE_ENDPOINT = `${window.location.protocol}//${window.location.hostname || "localhost"}:8080/dataset/capture/frame`;
export const DATASET_API_BASE = `${window.location.protocol}//${window.location.hostname || "localhost"}:8080/dataset`;
export const VOLTAGE_HISTORY_LENGTH = 50;
export const VOLTAGE_PUSH_INTERVAL_MS = 60_000;

export const TOPIC_DESC: Record<TopicKey, string> = {
  battery: "车端供电电压与电池状态",
  odom: "底盘轮式里程计与运动学数据",
  imu: "六轴惯性测量单元位姿反馈",
  system: "下位机运行负载及硬件温度",
  perception: "YOLOv8 交通标志与红绿灯识别结果",
  network: "远端图传链路与信号诊断",
  action: "交通标志自动动作响应状态",
  mode: "自动驾驶控制模式与 cmd_vel 裁决状态",
};

export const TOPICS = {
  battery: "/bat_vol",
  odom: "/odom",
  imu: "/imu",
  system: "/system/status",
  perception: "/perception/summary",
  network: "/system/network_link",
  action: "/traffic_action/status",
  mode: "/traffic_action/mode_status",
} as const;

export const CMD_VEL_TOPIC = "/cmd_vel_manual";
export const BEEP_TOPIC = "/beep";
export const TRAFFIC_ACTION_CONFIG_SERVICE = "/traffic_action/set_config";
export const TRAFFIC_ACTION_GET_CONFIG_SERVICE = "/traffic_action/get_config";
export const TRAFFIC_ACTION_SET_MODE_SERVICE = "/traffic_action/set_mode";
export const TRAFFIC_ACTION_GET_MODE_SERVICE = "/traffic_action/get_mode";

export const TOPIC_TIMEOUT_MS: Record<TopicKey, number> = {
  battery: 3000,
  odom: 4000,
  imu: 4000,
  system: 3000,
  perception: 5000,
  network: 3000,
  action: 3000,
  mode: 3000,
};

export const TOPIC_KEYS: TopicKey[] = ["battery", "odom", "imu", "system", "perception", "network", "action", "mode"];

export const INITIAL_META: Record<TopicKey, MessageMeta> = {
  battery: { receivedAt: null, stampMs: null },
  odom: { receivedAt: null, stampMs: null },
  imu: { receivedAt: null, stampMs: null },
  system: { receivedAt: null, stampMs: null },
  perception: { receivedAt: null, stampMs: null },
  network: { receivedAt: null, stampMs: null },
  action: { receivedAt: null, stampMs: null },
  mode: { receivedAt: null, stampMs: null },
};

export const INITIAL_TOPIC_HEALTH: Record<TopicKey, TopicHealth> = {
  battery: "waiting",
  odom: "waiting",
  imu: "waiting",
  system: "waiting",
  perception: "waiting",
  network: "waiting",
  action: "waiting",
  mode: "waiting",
};

export const TRAJECTORY_DOWNSAMPLE_THRESHOLD = 2000;
export const TIMELINE_LIMIT = 200;

export const KEY_ALLOWLIST = new Set([
  "w",
  "a",
  "s",
  "d",
  "q",
  "e",
  "arrowup",
  "arrowdown",
  "arrowleft",
  "arrowright",
  "shift",
  "space",
]);

export const COLOR_STREAM_ENDPOINT = `${WEBRTC_BASE}/offer/color`;
export const DEPTH_STREAM_ENDPOINT = `${WEBRTC_BASE}/offer/depth`;
export const COLOR_STREAM_FALLBACK_FPS = 30;
export const FPS_IDLE_RESET_MS = 3000;
export const TOPIC_RATE_SAMPLE_LIMIT = 10;
export const VIDEO_RATIO_FALLBACK = 4 / 3;
export const DEFAULT_CAPTURE_INTERVAL_SECONDS = 2;

export const DEFAULT_ACTION_CONFIG: ActionConfig = {
  confidenceThreshold: 0.35,
  stableFrames: 3,
  perceptionTimeoutSeconds: 1.5,
  defaultForwardSpeed: 0.12,
  targetLossGraceSeconds: 0.4,
  rules: [
    {
      id: "green_forward",
      enabled: true,
      targetLabel: "green",
      actionType: "forward",
      linearX: 0.12,
      angularZ: 0.0,
      durationSeconds: 0.0,
      holdSeconds: 0.0,
      minAreaPercent: 0.0,
      maxAreaPercent: 100.0,
    },
    {
      id: "red_stop",
      enabled: true,
      targetLabel: "red",
      actionType: "stop",
      linearX: 0.0,
      angularZ: 0.0,
      durationSeconds: 0.0,
      holdSeconds: 2.0,
      minAreaPercent: 0.0,
      maxAreaPercent: 100.0,
    },
    {
      id: "stop_stop",
      enabled: true,
      targetLabel: "stop",
      actionType: "stop",
      linearX: 0.0,
      angularZ: 0.0,
      durationSeconds: 0.0,
      holdSeconds: 2.0,
      minAreaPercent: 0.0,
      maxAreaPercent: 100.0,
    },
    {
      id: "right_turn",
      enabled: true,
      targetLabel: "right",
      actionType: "turn_right",
      linearX: 0.08,
      angularZ: -0.45,
      durationSeconds: 1.5,
      holdSeconds: 0.0,
      minAreaPercent: 0.0,
      maxAreaPercent: 100.0,
    },
    {
      id: "speed_limit_slow_down",
      enabled: true,
      targetLabel: "speed_limit",
      actionType: "slow_down",
      linearX: 0.08,
      angularZ: 0.0,
      durationSeconds: 0.0,
      holdSeconds: 0.0,
      minAreaPercent: 0.0,
      maxAreaPercent: 100.0,
    },
  ],
};

export const ACTION_TYPE_LABELS: Record<ActionType, string> = {
  forward: "保持前进",
  speed_up: "加速前进",
  slow_down: "减速前进",
  turn_left: "左转",
  turn_right: "右转",
  stop: "停止",
};

export const LIGHT_MODE_OPTIONS = [
  { value: "1", label: "模式 1 (常亮)" },
  { value: "2", label: "模式 2 (呼吸灯)" },
  { value: "3", label: "模式 3 (流水灯)" },
  { value: "4", label: "模式 4 (闪烁警告)" },
  { value: "5", label: "模式 5" },
  { value: "6", label: "模式 6" },
];

export const MOTION_FIELDS: Array<{
  key: keyof import("./types").TeleopConfig;
  label: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: "linear", label: "前进/后退速度", min: 0.05, max: 1.5, step: 0.05 },
  { key: "lateral", label: "左右侧移速度", min: 0.05, max: 1.5, step: 0.05 },
  { key: "angular", label: "旋转速度", min: 0.1, max: 3.0, step: 0.1 },
  { key: "turbo", label: "Shift 加速倍率", min: 1.0, max: 4.0, step: 0.1 },
];

export const INITIAL_TOPIC_RATE_HISTORY: TopicRateHistory = {
  battery: [],
  odom: [],
  imu: [],
  system: [],
  perception: [],
  network: [],
  action: [],
  mode: [],
};
