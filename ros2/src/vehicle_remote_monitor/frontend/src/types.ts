import type { LucideIcon } from "lucide-react";

export type TopicHealth = "waiting" | "good" | "warn" | "bad";
export type TopicKey = "battery" | "odom" | "imu" | "system" | "perception" | "network" | "action" | "mode";
export type ControlMode = "manual" | "auto";
export type TimelineLevel = "info" | "success" | "warn" | "error";
export type BottomPanelTab = "timeline" | "targets";

export type MessageMeta = {
  receivedAt: number | null;
  stampMs: number | null;
};

export type ServiceResponse = {
  ok: boolean;
  message: string;
  values?: Record<string, unknown>;
};

export type PendingCall = {
  resolve: (response: ServiceResponse) => void;
  timerId: number;
};

export type BridgeState = {
  text: string;
  health: TopicHealth;
  meta: string;
};

export type OdomState = {
  vx: number;
  vy: number;
  wz: number;
  x: number;
  y: number;
  yawDeg: number;
};

export type ImuState = {
  gx: number;
  gy: number;
  gz: number;
  ax: number;
  ay: number;
  az: number;
};

export type SystemState = {
  cpuPercent: number | null;
  memoryPercent: number | null;
  diskPercent: number | null;
  temperatureC: number | null;
  wifiDbm: number | null;
  wifiQualityPercent: number | null;
  uptimeSeconds: number | null;
  hostname: string;
  ipAddress: string;
};

export type PerceptionTarget = {
  label: string;
  score: number | null;
  centerX: number | null;
  centerY: number | null;
  width: number | null;
  height: number | null;
  extraInfo: string;
};

export type PerceptionState = {
  sourceModule: string;
  mode: string;
  primaryLabel: string;
  primaryScore: number | null;
  summaryText: string;
  targets: PerceptionTarget[];
};

export type NetworkState = {
  interfaceName: string;
  targetHost: string;
  reachable: boolean | null;
  rttMs: number | null;
  jitterMs: number | null;
  packetLossPercent: number | null;
  txKbps: number | null;
  rxKbps: number | null;
};

export type TrajectoryPoint = {
  x: number;
  y: number;
};

export type TeleopConfig = {
  linear: number;
  lateral: number;
  angular: number;
  turbo: number;
};

export type TeleopOutput = {
  vx: number;
  vy: number;
  wz: number;
};

export type ActionType =
  | "forward"
  | "speed_up"
  | "slow_down"
  | "turn_left"
  | "turn_right"
  | "stop";

export type ActionRule = {
  id: string;
  enabled: boolean;
  targetLabel: string;
  actionType: ActionType;
  linearX: number;
  angularZ: number;
  durationSeconds: number;
  holdSeconds: number;
  minAreaPercent: number;
  maxAreaPercent: number;
};

export type ActionConfig = {
  confidenceThreshold: number;
  stableFrames: number;
  perceptionTimeoutSeconds: number;
  defaultForwardSpeed: number;
  targetLossGraceSeconds: number;
  rules: ActionRule[];
};

export type ActionModeState = {
  activeMode: ControlMode;
  reason: string;
  manualCmdFresh: boolean;
  autoCmdFresh: boolean;
};

export type ActionStatus = {
  enabled: boolean;
  action: string;
  label: string;
  score: number | null;
  stableCount: number;
  linearX: number;
  angularZ: number;
  reason: string;
};

export type TimelineEvent = {
  id: string;
  timestamp: number;
  level: TimelineLevel;
  title: string;
  detail: string;
};

export type FeedbackState = {
  text: string;
  ok: boolean;
};

export type TopicRateHistory = Record<TopicKey, number[]>;

export type PanOffset = {
  x: number;
  y: number;
};
