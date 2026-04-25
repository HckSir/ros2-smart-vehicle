import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  TopicKey, TopicHealth, TimelineLevel,
  MessageMeta, OdomState, ImuState, SystemState, PerceptionState,
  NetworkState, TrajectoryPoint, TeleopConfig, TeleopOutput,
  TimelineEvent, FeedbackState, TopicRateHistory, ActionConfig, ActionRule, ActionStatus, ActionType, ActionModeState, ControlMode,
} from "./types";
import {
  TOPICS, TOPIC_TIMEOUT_MS, TOPIC_KEYS, INITIAL_META, INITIAL_TOPIC_HEALTH,
  TRAJECTORY_DOWNSAMPLE_THRESHOLD, TIMELINE_LIMIT, KEY_ALLOWLIST,
  CMD_VEL_TOPIC, BEEP_TOPIC, TOPIC_RATE_SAMPLE_LIMIT,
  INITIAL_TOPIC_RATE_HISTORY,
  DATASET_CAPTURE_ENDPOINT,
  DATASET_API_BASE,
  VOLTAGE_HISTORY_LENGTH,
  VOLTAGE_PUSH_INTERVAL_MS,
  DEFAULT_CAPTURE_INTERVAL_SECONDS,
  DEFAULT_ACTION_CONFIG,
  TRAFFIC_ACTION_CONFIG_SERVICE,
  TRAFFIC_ACTION_GET_CONFIG_SERVICE,
  TRAFFIC_ACTION_SET_MODE_SERVICE,
  TRAFFIC_ACTION_GET_MODE_SERVICE,
} from "./constants";
import {
  asRecord, asNumber, asBoolean, asString, getPath,
  normalizeTopic, normalizeKey, stampToMs, quaternionToYawDeg,
  ageFromNow, computeTopicHealth, computeNetworkQuality,
  sanitizePositiveMetric, formatPercent, formatLatencyMs,
  downsampleTrajectory,
} from "./utils";
import { useRosBridge } from "./hooks/useRosBridge";
import { Header } from "./components/Header";
import { LeftPanel } from "./components/LeftPanel";
import { RightPanel } from "./components/RightPanel";
import { MainView } from "./components/MainView";
import { Footer } from "./components/Footer";
import { LogsModal } from "./components/modals/LogsModal";
import { ManualModal } from "./components/modals/ManualModal";
import { SettingsModal } from "./components/modals/SettingsModal";
import { LightSettingsModal } from "./components/modals/LightSettingsModal";
import { ImagePreviewModal } from "./components/modals/ImagePreviewModal";

// ─── 类型 ───

type CapturedImage = {
  filename: string;
  url: string;
};

type CaptureResponse = {
  ok: boolean;
  file_name?: string;
  session_count?: number;
  message?: string;
};

type SessionListResponse = {
  ok: boolean;
  session_id: string;
  images: Array<{ filename: string; url: string }>;
  count: number;
};

const CAPTURE_SESSION_STORAGE_KEY = "vehicle_remote_monitor.capture_session_id";

// ─── 辅助函数 ───

function buildDefaultSessionId() {
  const now = new Date();
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");
  const time = [
    String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0"),
    String(now.getSeconds()).padStart(2, "0"),
  ].join("");
  return `session_${date}_${time}`;
}

function normalizeSessionId(input: string) {
  const normalized = input.trim().replace(/[^a-zA-Z0-9_-]+/g, "_");
  return normalized || buildDefaultSessionId();
}

function getInitialCaptureSessionId() {
  if (typeof window === "undefined") {
    return buildDefaultSessionId();
  }

  try {
    const saved = window.localStorage.getItem(CAPTURE_SESSION_STORAGE_KEY);
    if (saved && saved.trim() !== "") {
      return saved;
    }
  } catch {
    // ignore localStorage access errors
  }

  return buildDefaultSessionId();
}

function buildActionRuleId() {
  return `rule_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
}

function normalizeActionType(value: unknown): ActionType {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "speed_up" || text === "slow_down" || text === "turn_left" || text === "turn_right" || text === "stop") {
    return text;
  }
  return "forward";
}

function parseActionRule(raw: unknown, fallbackLinearX: number): ActionRule | null {
  const record = asRecord(raw);
  if (!record) return null;

  return {
    id: asString(record.id, buildActionRuleId()),
    enabled: asBoolean(record.enabled) ?? true,
    targetLabel: asString(record.target_label, ""),
    actionType: normalizeActionType(record.action_type),
    linearX: asNumber(record.linear_x) ?? fallbackLinearX,
    angularZ: asNumber(record.angular_z) ?? 0,
    durationSeconds: asNumber(record.duration_seconds) ?? 0,
    holdSeconds: asNumber(record.hold_seconds) ?? 0,
    minAreaPercent: asNumber(record.min_area_percent) ?? 0,
    maxAreaPercent: asNumber(record.max_area_percent) ?? 100,
  };
}

function parseActionConfig(raw: unknown, fallback: ActionConfig): ActionConfig {
  const record = asRecord(raw);
  if (!record) return fallback;

  const defaultForwardSpeed = asNumber(record.default_forward_speed) ?? fallback.defaultForwardSpeed;
  const hasRulesField = Array.isArray(record.rules);
  const rawRules: unknown[] = hasRulesField ? (record.rules as unknown[]) : fallback.rules;
  const parsedRules = rawRules
    .map((item) => parseActionRule(item, defaultForwardSpeed))
    .filter((item): item is ActionRule => item !== null);

  return {
    confidenceThreshold: asNumber(record.confidence_threshold) ?? fallback.confidenceThreshold,
    stableFrames: Math.max(1, Math.round(asNumber(record.stable_frames) ?? fallback.stableFrames)),
    perceptionTimeoutSeconds: asNumber(record.perception_timeout_seconds) ?? fallback.perceptionTimeoutSeconds,
    defaultForwardSpeed,
    targetLossGraceSeconds: asNumber(record.target_loss_grace_seconds) ?? fallback.targetLossGraceSeconds,
    rules: hasRulesField ? parsedRules : fallback.rules,
  };
}

function toActionConfigServiceArgs(config: ActionConfig): Record<string, unknown> {
  return {
    config: {
      confidence_threshold: config.confidenceThreshold,
      stable_frames: config.stableFrames,
      perception_timeout_seconds: config.perceptionTimeoutSeconds,
      default_forward_speed: config.defaultForwardSpeed,
      target_loss_grace_seconds: config.targetLossGraceSeconds,
      rules: config.rules.map((rule) => ({
        id: rule.id,
        enabled: rule.enabled,
        target_label: rule.targetLabel,
        action_type: rule.actionType,
        linear_x: rule.linearX,
        angular_z: rule.angularZ,
        duration_seconds: rule.durationSeconds,
        hold_seconds: rule.holdSeconds,
        min_area_percent: rule.minAreaPercent,
        max_area_percent: rule.maxAreaPercent,
      })),
    },
  };
}

function validateActionConfig(config: ActionConfig): string | null {
  for (const rule of config.rules) {
    if (!rule.targetLabel.trim()) {
      return `规则 ${rule.id} 的目标名不能为空`;
    }
    if (rule.minAreaPercent < 0 || rule.maxAreaPercent > 100 || rule.minAreaPercent > rule.maxAreaPercent) {
      return `规则 ${rule.targetLabel || rule.id} 的面积区间无效，需满足 0 <= 最小面积 <= 最大面积 <= 100`;
    }
  }
  return null;
}

function parseControlMode(raw: unknown, fallback: ControlMode = "manual"): ControlMode {
  const text = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return text === "auto" ? "auto" : fallback;
}

function parseActionModeState(raw: unknown, fallback: ActionModeState): ActionModeState {
  const record = asRecord(raw);
  if (!record) return fallback;
  return {
    activeMode: parseControlMode(record.active_mode, fallback.activeMode),
    reason: asString(record.reason, fallback.reason),
    manualCmdFresh: asBoolean(record.manual_cmd_fresh) ?? fallback.manualCmdFresh,
    autoCmdFresh: asBoolean(record.auto_cmd_fresh) ?? fallback.autoCmdFresh,
  };
}

function videoFrameToBlob(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d");
  if (!context) {
    return Promise.reject(new Error("无法创建截图画布"));
  }
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("截图编码失败"));
        return;
      }
      resolve(blob);
    }, "image/png");
  });
}

function App() {
  // ─── Modal visibility ───
  const [showManual, setShowManual] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showLightSettings, setShowLightSettings] = useState(false);
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [showImagePreviewModal, setShowImagePreviewModal] = useState(false);

  // ─── Core timing ───
  const [nowTick, setNowTick] = useState(Date.now());
  const [topicMeta, setTopicMeta] = useState<Record<TopicKey, MessageMeta>>(INITIAL_META);
  const [topicRateHistory, setTopicRateHistory] = useState<TopicRateHistory>(INITIAL_TOPIC_RATE_HISTORY);

  // ─── Sensor state ───
  const [batteryVoltage, setBatteryVoltage] = useState<number | null>(null);
  const [voltageHistory, setVoltageHistory] = useState<number[]>([]);
  const [odom, setOdom] = useState<OdomState>({ vx: 0, vy: 0, wz: 0, x: 0, y: 0, yawDeg: 0 });
  const [imu, setImu] = useState<ImuState>({ gx: 0, gy: 0, gz: 0, ax: 0, ay: 0, az: 0 });
  const [trajectory, setTrajectory] = useState<TrajectoryPoint[]>([]);

  const [system, setSystem] = useState<SystemState>({
    cpuPercent: null, memoryPercent: null, diskPercent: null,
    temperatureC: null, wifiDbm: null, wifiQualityPercent: null,
    uptimeSeconds: null, hostname: "--", ipAddress: "--",
  });

  const [perception, setPerception] = useState<PerceptionState>({
    sourceModule: "--", mode: "--", primaryLabel: "--",
    primaryScore: null, summaryText: "等待感知结果", targets: [],
  });

  const [network, setNetwork] = useState<NetworkState>({
    interfaceName: "--", targetHost: "--", reachable: null,
    rttMs: null, jitterMs: null, packetLossPercent: null,
    txKbps: null, rxKbps: null,
  });

  const [actionConfig, setActionConfig] = useState<ActionConfig>(DEFAULT_ACTION_CONFIG);
  const [actionStatus, setActionStatus] = useState<ActionStatus>({
    enabled: false,
    action: "disabled",
    label: "",
    score: null,
    stableCount: 0,
    linearX: 0,
    angularZ: 0,
    reason: "自动动作关闭",
  });
  const [actionMode, setActionMode] = useState<ActionModeState>({
    activeMode: "manual",
    reason: "等待控制模式同步",
    manualCmdFresh: false,
    autoCmdFresh: false,
  });

  // ─── Control state ───
  const [networkTargetDraft, setNetworkTargetDraft] = useState("");
  const [networkTargetFeedback, setNetworkTargetFeedback] = useState<FeedbackState>({ text: "自动识别监控机 IP", ok: true });
  const [imuFeedback, setImuFeedback] = useState<FeedbackState>({ text: "尚未执行", ok: false });
  const [lightFeedback, setLightFeedback] = useState<FeedbackState>({ text: "尚未执行", ok: false });
  const [beepFeedback, setBeepFeedback] = useState<FeedbackState>({ text: "尚未执行", ok: false });
  const [isAlarmActive, setIsAlarmActive] = useState(false);
  const [lightConfig, setLightConfig] = useState({ mode: "1", submode: "1", time: "0", color: "#00ff88" });

  // ─── Teleop state ───
  const [teleopKeys, setTeleopKeys] = useState<string[]>([]);
  const [teleopOutput, setTeleopOutput] = useState<TeleopOutput>({ vx: 0, vy: 0, wz: 0 });
  const [teleopConfig, setTeleopConfig] = useState<TeleopConfig>({
    linear: 0.25, lateral: 0.20, angular: 0.80, turbo: 2.0,
  });

  // ─── Timeline & trajectory ───
  const [timeline, setTimeline] = useState<TimelineEvent[]>([]);
  const [trajectoryZoom, setTrajectoryZoom] = useState(1.0);

  // ─── Capture state (lifted from MainView) ───
  const [captureSessionId, setCaptureSessionId] = useState(() => getInitialCaptureSessionId());
  const [captureIntervalSeconds, setCaptureIntervalSeconds] = useState(DEFAULT_CAPTURE_INTERVAL_SECONDS);
  const [captureSavedCount, setCaptureSavedCount] = useState(0);
  const [capturedImages, setCapturedImages] = useState<CapturedImage[]>([]);
  const [currentPreviewIndex, setCurrentPreviewIndex] = useState(0);
  const [isTimedCaptureActive, setIsTimedCaptureActive] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [flashPreview, setFlashPreview] = useState(false);

  // ─── Refs ───
  const teleopKeysRef = useRef<Set<string>>(new Set());
  const teleopTimerRef = useRef<number | null>(null);
  const previousBridgeHealthRef = useRef<TopicHealth>("waiting");
  const previousTopicHealthRef = useRef<Record<TopicKey, TopicHealth>>(INITIAL_TOPIC_HEALTH);
  const previousNetworkQualityRef = useRef<TopicHealth>("waiting");
  const colorStreamRef = useRef<HTMLVideoElement>(null);
  const captureTimerRef = useRef<number | null>(null);
  const captureBusyRef = useRef(false);
  const latestBatteryRef = useRef<number | null>(null);
  const trajectoryOriginRef = useRef<{ x: number; y: number } | null>(null);
  const exportFrameRef = useRef<HTMLIFrameElement>(null);
  const exportResetTimerRef = useRef<number | null>(null);
  const actionConfigFetchedRef = useRef(false);
  const actionModeFetchedRef = useRef(false);

  const isControlled = actionMode.activeMode === "manual";
  const { socket, bridgeState, publish, callService, handleServiceResponse } = useRosBridge();
  const normalizedCaptureSessionId = useMemo(
    () => normalizeSessionId(captureSessionId),
    [captureSessionId],
  );

  // ─── Timeline helper ───
  const appendEvent = useCallback((level: TimelineLevel, title: string, detail: string) => {
    setTimeline((previous) => {
      const event: TimelineEvent = {
        id: `${Date.now()}_${Math.random().toString(16).slice(2)}`,
        timestamp: Date.now(),
        level, title, detail,
      };
      return [event, ...previous].slice(0, TIMELINE_LIMIT);
    });
  }, []);

  // ─── Init events ───
  useEffect(() => {
    appendEvent("info", "控制台已启动", "毕业设计单车云控演示模式已加载");
  }, [appendEvent]);

  useEffect(() => {
    if (!networkTargetDraft && network.targetHost && network.targetHost !== "--") {
      setNetworkTargetDraft(network.targetHost);
    }
  }, [network.targetHost, networkTargetDraft]);

  const pushTopicSample = useCallback((key: TopicKey, timestamp: number) => {
    setTopicRateHistory((previous) => ({
      ...previous,
      [key]: [...previous[key], timestamp].slice(-TOPIC_RATE_SAMPLE_LIMIT),
    }));
  }, []);

  // ─── Tick timer ───
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 300);
    return () => window.clearInterval(timer);
  }, []);

  // ─── Voltage history: push every 60 seconds ───
  useEffect(() => {
    const interval = window.setInterval(() => {
      const vol = latestBatteryRef.current;
      if (vol !== null) {
        setVoltageHistory((prev) => {
          const next = [...prev, vol];
          if (next.length > VOLTAGE_HISTORY_LENGTH) {
            return next.slice(next.length - VOLTAGE_HISTORY_LENGTH);
          }
          return next;
        });
      }
    }, VOLTAGE_PUSH_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, []);

  // ─── WebSocket message handler ───
  useEffect(() => {
    if (!socket) return;

    const onMessage = (event: MessageEvent) => {
      let payload: unknown;
      try { payload = JSON.parse(String(event.data)); } catch { return; }

      const message = asRecord(payload);
      if (!message) return;

      const op = asString(message.op, "");
      if (op === "service_response") { handleServiceResponse(message); return; }
      if (op !== "publish") return;

      const topic = normalizeTopic(message.topic);
      const msg = asRecord(message.msg);
      if (!msg) return;

      const now = Date.now();

      if (topic === TOPICS.battery) {
        const vol = asNumber(msg.data);
        setBatteryVoltage(vol);
        const hadBatteryBefore = latestBatteryRef.current !== null;
        latestBatteryRef.current = vol;
        if (vol !== null && !hadBatteryBefore) {
          setVoltageHistory((prev) => (prev.length > 0 ? prev : [vol]));
        }
        setTopicMeta((prev) => ({ ...prev, battery: { receivedAt: now, stampMs: null } }));
        pushTopicSample("battery", now);
        return;
      }

      if (topic === TOPICS.odom) {
        const stampMs = stampToMs(getPath(msg, ["header", "stamp"]));
        setTopicMeta((prev) => ({ ...prev, odom: { receivedAt: now, stampMs } }));
        pushTopicSample("odom", now);

        const pose = asRecord(getPath(msg, ["pose", "pose"]));
        const twist = asRecord(getPath(msg, ["twist", "twist"]));
        const linear = asRecord(twist?.linear);
        const angular = asRecord(twist?.angular);
        const position = asRecord(pose?.position);
        const orientation = asRecord(pose?.orientation);

        const x = asNumber(position?.x) ?? 0;
        const y = asNumber(position?.y) ?? 0;

        setOdom({
          vx: asNumber(linear?.x) ?? 0, vy: asNumber(linear?.y) ?? 0,
          wz: asNumber(angular?.z) ?? 0, x, y,
          yawDeg: quaternionToYawDeg(orientation),
        });

        if (trajectoryOriginRef.current === null) {
          trajectoryOriginRef.current = { x, y };
        }

        const origin = trajectoryOriginRef.current;
        const relativePoint = {
          x: x - origin.x,
          y: y - origin.y,
        };

        setTrajectory((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];

          if (last) {
            const dx = relativePoint.x - last.x;
            const dy = relativePoint.y - last.y;
            if (Math.hypot(dx, dy) > 5.0) {
              trajectoryOriginRef.current = { x, y };
              return [{ x: 0, y: 0 }];
            }
            if (Math.hypot(dx, dy) < 0.01) {
              next[next.length - 1] = relativePoint;
            } else {
              next.push(relativePoint);
            }
          } else {
            next.push(relativePoint);
          }

          if (next.length > TRAJECTORY_DOWNSAMPLE_THRESHOLD) {
            return downsampleTrajectory(next);
          }
          return next;
        });
        return;
      }

      if (topic === TOPICS.imu) {
        const stampMs = stampToMs(getPath(msg, ["header", "stamp"]));
        setTopicMeta((prev) => ({ ...prev, imu: { receivedAt: now, stampMs } }));
        pushTopicSample("imu", now);
        const angularVelocity = asRecord(msg.angular_velocity);
        const linearAcceleration = asRecord(msg.linear_acceleration);
        setImu({
          gx: asNumber(angularVelocity?.x) ?? 0, gy: asNumber(angularVelocity?.y) ?? 0,
          gz: asNumber(angularVelocity?.z) ?? 0,
          ax: asNumber(linearAcceleration?.x) ?? 0, ay: asNumber(linearAcceleration?.y) ?? 0,
          az: asNumber(linearAcceleration?.z) ?? 0,
        });
        return;
      }

      if (topic === TOPICS.system) {
        const stampMs = stampToMs(msg.stamp);
        setTopicMeta((prev) => ({ ...prev, system: { receivedAt: now, stampMs } }));
        pushTopicSample("system", now);
        setSystem({
          cpuPercent: asNumber(msg.cpu_percent), memoryPercent: asNumber(msg.memory_percent),
          diskPercent: asNumber(msg.disk_percent), temperatureC: asNumber(msg.temperature_c),
          wifiDbm: asNumber(msg.wifi_signal_dbm), wifiQualityPercent: asNumber(msg.wifi_quality_percent),
          uptimeSeconds: asNumber(msg.uptime_seconds), hostname: asString(msg.hostname, "--"),
          ipAddress: asString(msg.ip_address, "--"),
        });
        return;
      }

      if (topic === TOPICS.perception) {
        const stampMs = stampToMs(msg.stamp);
        setTopicMeta((prev) => ({ ...prev, perception: { receivedAt: now, stampMs } }));
        pushTopicSample("perception", now);
        const rawTargets = Array.isArray(msg.targets) ? msg.targets : [];
        const targets = rawTargets
          .map((item) => asRecord(item))
          .filter((item): item is Record<string, unknown> => item !== null)
          .map((item) => ({
            label: asString(item.label, "--"), score: asNumber(item.score),
            centerX: asNumber(item.center_x), centerY: asNumber(item.center_y),
            width: asNumber(item.width), height: asNumber(item.height),
            extraInfo: asString(item.extra_info, "--"),
          }));
        setPerception({
          sourceModule: asString(msg.source_module, "--"), mode: asString(msg.mode, "--"),
          primaryLabel: asString(msg.primary_label, "--"), primaryScore: asNumber(msg.primary_score),
          summaryText: asString(msg.summary_text, "等待感知结果"), targets,
        });
        return;
      }

      if (topic === TOPICS.network) {
        const stampMs = stampToMs(msg.stamp);
        setTopicMeta((prev) => ({ ...prev, network: { receivedAt: now, stampMs } }));
        pushTopicSample("network", now);
        setNetwork({
          interfaceName: asString(msg.interface_name, "--"), targetHost: asString(msg.target_host, "--"),
          reachable: asBoolean(msg.reachable), rttMs: sanitizePositiveMetric(msg.rtt_ms),
          jitterMs: sanitizePositiveMetric(msg.jitter_ms),
          packetLossPercent: sanitizePositiveMetric(msg.packet_loss_percent),
          txKbps: sanitizePositiveMetric(msg.tx_kbps), rxKbps: sanitizePositiveMetric(msg.rx_kbps),
        });
        return;
      }

      if (topic === TOPICS.action) {
        const stampMs = stampToMs(msg.stamp);
        setTopicMeta((prev) => ({ ...prev, action: { receivedAt: now, stampMs } }));
        pushTopicSample("action", now);
        setActionStatus({
          enabled: asBoolean(msg.enabled) ?? false,
          action: asString(msg.action, "disabled"),
          label: asString(msg.label, ""),
          score: asNumber(msg.score),
          stableCount: asNumber(msg.stable_count) ?? 0,
          linearX: asNumber(msg.linear_x) ?? 0,
          angularZ: asNumber(msg.angular_z) ?? 0,
          reason: asString(msg.reason, ""),
        });
        return;
      }

      if (topic === TOPICS.mode) {
        const stampMs = stampToMs(msg.stamp);
        setTopicMeta((prev) => ({ ...prev, mode: { receivedAt: now, stampMs } }));
        pushTopicSample("mode", now);
        setActionMode((prev) => parseActionModeState(msg, prev));
        actionModeFetchedRef.current = true;
      }
    };

    socket.addEventListener("message", onMessage);
    return () => socket.removeEventListener("message", onMessage);
  }, [socket, handleServiceResponse, pushTopicSample]);

  // ─── Teleop motion loop ───
  const sendZeroVelocity = useCallback(() => {
    publish(CMD_VEL_TOPIC, { linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });
  }, [publish]);

  const stopMotionOnly = useCallback(() => {
    teleopKeysRef.current.clear();
    setTeleopKeys([]);
    setTeleopOutput({ vx: 0, vy: 0, wz: 0 });
    sendZeroVelocity();
  }, [sendZeroVelocity]);

  const syncActionConfig = useCallback(async (nextConfig: ActionConfig, title: string) => {
    const response = await callService(
      TRAFFIC_ACTION_CONFIG_SERVICE,
      toActionConfigServiceArgs(nextConfig),
    );

    if (response.ok) {
      const savedConfig = parseActionConfig(response.values?.config, nextConfig);
      setActionConfig(savedConfig);
      actionConfigFetchedRef.current = true;
    }

    appendEvent(response.ok ? "success" : "warn", title, response.message);
    return response.ok;
  }, [appendEvent, callService]);

  const fetchActionConfig = useCallback(async (title: string) => {
    const response = await callService(TRAFFIC_ACTION_GET_CONFIG_SERVICE, {});
    if (!response.ok) {
      actionConfigFetchedRef.current = false;
      appendEvent("warn", title, response.message);
      return false;
    }

    const fetched = parseActionConfig(response.values?.config, DEFAULT_ACTION_CONFIG);
    setActionConfig(fetched);
    actionConfigFetchedRef.current = true;
    return true;
  }, [appendEvent, callService]);

  const fetchActionMode = useCallback(async (title: string) => {
    const response = await callService(TRAFFIC_ACTION_GET_MODE_SERVICE, {});
    if (!response.ok) {
      actionModeFetchedRef.current = false;
      appendEvent("warn", title, response.message);
      return false;
    }

    setActionMode((previous) => ({
      ...previous,
      activeMode: parseControlMode(response.values?.active_mode, previous.activeMode),
      reason: asString(response.values?.message, response.message),
    }));
    actionModeFetchedRef.current = true;
    return true;
  }, [appendEvent, callService]);

  const syncActionMode = useCallback(async (nextMode: ControlMode, title: string) => {
    const response = await callService(TRAFFIC_ACTION_SET_MODE_SERVICE, { mode: nextMode });
    if (response.ok) {
      setActionMode((previous) => ({
        ...previous,
        activeMode: parseControlMode(response.values?.active_mode, nextMode),
        reason: asString(response.values?.message, response.message),
      }));
      actionModeFetchedRef.current = true;
    }
    appendEvent(response.ok ? "success" : "warn", title, response.message);
    return response.ok;
  }, [appendEvent, callService]);

  useEffect(() => {
    if (!isControlled) return;
    teleopTimerRef.current = window.setInterval(() => {
      const keys = teleopKeysRef.current;
      let vx = 0, vy = 0, wz = 0;
      if (keys.has("w") || keys.has("arrowup")) vx += teleopConfig.linear;
      if (keys.has("s") || keys.has("arrowdown")) vx -= teleopConfig.linear;
      if (keys.has("q")) vy += teleopConfig.lateral;
      if (keys.has("e")) vy -= teleopConfig.lateral;
      if (keys.has("a") || keys.has("arrowleft")) wz += teleopConfig.angular;
      if (keys.has("d") || keys.has("arrowright")) wz -= teleopConfig.angular;
      if (keys.has("shift")) { vx *= teleopConfig.turbo; vy *= teleopConfig.turbo; wz *= teleopConfig.turbo; }
      const output = { vx, vy, wz };
      setTeleopOutput(output);
      publish(CMD_VEL_TOPIC, { linear: { x: output.vx, y: output.vy, z: 0 }, angular: { x: 0, y: 0, z: output.wz } });
    }, 80);
    return () => { if (teleopTimerRef.current) { window.clearInterval(teleopTimerRef.current); teleopTimerRef.current = null; } };
  }, [isControlled, teleopConfig, publish]);

  // ─── Keyboard events ───
  useEffect(() => {
    if (!isControlled) { stopMotionOnly(); return; }
    const onKeyDown = (event: KeyboardEvent) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName ?? "")) return;
      const key = normalizeKey(event.key);
      if (!KEY_ALLOWLIST.has(key)) return;
      event.preventDefault();
      if (key === "space") {
        stopMotionOnly();
        void syncActionMode("manual", "空格急停");
        return;
      }
      teleopKeysRef.current.add(key);
      setTeleopKeys(Array.from(teleopKeysRef.current));
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const key = normalizeKey(event.key);
      if (!KEY_ALLOWLIST.has(key)) return;
      if (teleopKeysRef.current.delete(key)) {
        setTeleopKeys(Array.from(teleopKeysRef.current));
        if (!teleopKeysRef.current.size) stopMotionOnly();
      }
    };
    const onBlur = () => stopMotionOnly();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onBlur);
    };
  }, [isControlled, stopMotionOnly, syncActionMode]);

  useEffect(() => {
    if (bridgeState.health !== "good") {
      actionConfigFetchedRef.current = false;
      actionModeFetchedRef.current = false;
      return;
    }
    if (!actionConfigFetchedRef.current) {
      void fetchActionConfig("同步自动驾驶配置");
    }
    if (!actionModeFetchedRef.current) {
      void fetchActionMode("同步控制模式");
    }
  }, [bridgeState.health, fetchActionConfig, fetchActionMode]);

  // ─── Service calls ───
  const enterTakeover = async () => {
    if (bridgeState.health !== "good") { appendEvent("warn", "接管请求被拒绝", "rosbridge 未连接，暂不可接管"); return; }
    stopMotionOnly();
    await syncActionMode("manual", "人工接管");
  };

  const releaseTakeover = async () => {
    if (bridgeState.health !== "good") { appendEvent("warn", "自动驾驶请求被拒绝", "rosbridge 未连接，暂不可启用自动动作"); return; }
    stopMotionOnly();
    await syncActionMode("auto", "自动驾驶");
  };

  const applyNetworkTarget = async () => {
    const targetHost = networkTargetDraft.trim();
    if (!targetHost) {
      const text = "请输入目标主机 IP 或主机名";
      setNetworkTargetFeedback({ text, ok: false });
      appendEvent("warn", "链路目标主机设置失败", text);
      return;
    }
    setNetworkTargetFeedback({ text: "正在设置目标主机...", ok: true });
    const response = await callService("/system/set_network_target", { target_host: targetHost, use_auto: false });
    const text = asString(response.values?.message, response.message);
    const activeHost = asString(response.values?.active_target_host, targetHost);
    setNetworkTargetFeedback({ text, ok: response.ok });
    if (response.ok) setNetworkTargetDraft(activeHost);
    appendEvent(response.ok ? "success" : "warn", "链路目标主机设置", text);
  };

  const switchNetworkTargetAuto = async () => {
    setNetworkTargetFeedback({ text: "正在切换自动识别...", ok: true });
    const response = await callService("/system/set_network_target", { target_host: "", use_auto: true });
    const text = asString(response.values?.message, response.message);
    const activeHost = asString(response.values?.active_target_host, network.targetHost);
    setNetworkTargetFeedback({ text, ok: response.ok });
    if (response.ok && activeHost && activeHost !== "--") setNetworkTargetDraft(activeHost);
    appendEvent(response.ok ? "success" : "warn", "链路目标主机模式切换", text);
  };

  const triggerImuCalibration = async () => {
    setImuFeedback({ text: "正在发送校准请求...", ok: true });
    const response = await callService("/calibrate_imu", {});
    setImuFeedback({ text: response.message, ok: response.ok });
    appendEvent(response.ok ? "success" : "warn", "IMU 校准", response.message);
  };

  const applyLightConfig = async () => {
    const normalized = lightConfig.color.replace("#", "");
    const rgbText = normalized.length === 3
      ? normalized.split("").map((char) => char + char).join("")
      : normalized;
    const r = Number.parseInt(rgbText.slice(0, 2), 16);
    const g = Number.parseInt(rgbText.slice(2, 4), 16);
    const b = Number.parseInt(rgbText.slice(4, 6), 16);
    const response = await callService("/Light_Server", {
      rgb_m: Number.parseInt(lightConfig.mode, 10),
      rgb_s: Number.parseInt(lightConfig.submode, 10),
      rgb_t: Number.parseInt(lightConfig.time, 10),
      rgb_r: Number.isFinite(r) ? r : 0,
      rgb_g: Number.isFinite(g) ? g : 255,
      rgb_b: Number.isFinite(b) ? b : 0,
    });
    const text = asString(response.values?.result, response.message);
    setLightFeedback({ text, ok: response.ok });
    appendEvent(response.ok ? "success" : "warn", "灯光参数下发", text);
  };

  const sendBeep = (rawValue: number) => {
    const parsed = Number.parseInt(String(rawValue), 10);
    if (!Number.isInteger(parsed)) {
      setBeepFeedback({ text: "请输入整数蜂鸣值（-128 到 127）", ok: false });
      return;
    }
    const clamped = Math.max(-128, Math.min(127, parsed));
    const ok = publish(BEEP_TOPIC, { data: clamped });
    const text = ok ? `蜂鸣指令已发送：${clamped}` : "rosbridge 未连接，蜂鸣发送失败";
    setBeepFeedback({ text, ok });
    appendEvent(ok ? "info" : "warn", "蜂鸣控制", text);
  };

  const triggerAlarmTest = () => {
    const nextState = !isAlarmActive;
    sendBeep(nextState ? 1 : 0);
    setIsAlarmActive(nextState);
  };

  const updateTeleopConfig = (key: keyof TeleopConfig, value: string) => {
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed)) return;
    setTeleopConfig((prev) => ({ ...prev, [key]: parsed }));
  };

  const updateActionConfig = (
    key: Exclude<keyof ActionConfig, "rules">,
    value: string | boolean,
  ) => {
    const parsed = Number.parseFloat(String(value));
    if (!Number.isFinite(parsed)) return;
    setActionConfig((prev) => ({
      ...prev,
      [key]: key === "stableFrames" ? Math.max(1, Math.round(parsed)) : parsed,
    }));
  };

  const addActionRule = () => {
    setActionConfig((prev) => ({
      ...prev,
      rules: [
        ...prev.rules,
        {
          id: buildActionRuleId(),
          enabled: true,
          targetLabel: "",
          actionType: "forward",
          linearX: prev.defaultForwardSpeed,
          angularZ: 0,
          durationSeconds: 0,
          holdSeconds: 0,
          minAreaPercent: 0,
          maxAreaPercent: 100,
        },
      ],
    }));
  };

  const updateActionRule = (ruleId: string, key: keyof ActionRule, value: string | boolean) => {
    setActionConfig((prev) => ({
      ...prev,
      rules: prev.rules.map((rule) => {
        if (rule.id !== ruleId) return rule;
        if (key === "enabled") {
          return { ...rule, enabled: Boolean(value) };
        }
        if (key === "targetLabel") {
          return { ...rule, targetLabel: String(value) };
        }
        if (key === "actionType") {
          return { ...rule, actionType: normalizeActionType(value) };
        }
        const parsed = Number.parseFloat(String(value));
        if (!Number.isFinite(parsed)) return rule;
        return {
          ...rule,
          [key]: parsed,
        };
      }),
    }));
  };

  const deleteActionRule = (ruleId: string) => {
    setActionConfig((prev) => ({
      ...prev,
      rules: prev.rules.filter((rule) => rule.id !== ruleId),
    }));
  };

  // ─── Capture logic (lifted from MainView) ───
  const fetchSessionImages = useCallback(async (sessionId: string) => {
    try {
      const response = await fetch(`${DATASET_API_BASE}/sessions/${encodeURIComponent(sessionId)}/list`);
      const data = (await response.json()) as SessionListResponse;
      if (data.ok) {
        // 构建完整 URL (服务端返回的是相对路径)
        const baseUrl = `${window.location.protocol}//${window.location.hostname || "localhost"}:8080`;
        const images = data.images.map((img) => ({
          filename: img.filename,
          url: `${baseUrl}${img.url}`,
        }));
        setCapturedImages(images);
        setCaptureSavedCount(data.count);
        if (images.length > 0) {
          setCurrentPreviewIndex(images.length - 1);
        } else {
          setCurrentPreviewIndex(0);
        }
      } else {
        setCapturedImages([]);
        setCaptureSavedCount(0);
        setCurrentPreviewIndex(0);
      }
    } catch {
      setCapturedImages([]);
      setCaptureSavedCount(0);
      setCurrentPreviewIndex(0);
    }
  }, []);

  const uploadCapture = useCallback(async (mode: "manual" | "interval") => {
    if (captureBusyRef.current) return;

    const video = colorStreamRef.current;
    if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth <= 0 || video.videoHeight <= 0) {
      appendEvent("warn", "截图失败", "彩色视频尚未就绪，暂不可截图");
      return;
    }

    captureBusyRef.current = true;
    try {
      const blob = await videoFrameToBlob(video);
      const sessionId = normalizedCaptureSessionId;
      const timestamp = Date.now();
      const formData = new FormData();
      formData.append("image", blob, `${sessionId}_${timestamp}.png`);
      formData.append("session_id", sessionId);
      formData.append("capture_mode", mode);
      formData.append("client_timestamp", String(timestamp));
      formData.append("page_host", window.location.host || "unknown");
      formData.append("note", "");
      formData.append("perception_snapshot", JSON.stringify(perception));
      formData.append("image_width", String(video.videoWidth));
      formData.append("image_height", String(video.videoHeight));

      const response = await fetch(DATASET_CAPTURE_ENDPOINT, {
        method: "POST",
        body: formData,
      });

      const payload = (await response.json().catch(() => null)) as CaptureResponse | null;
      if (!response.ok || !payload?.ok) {
        const message = payload?.message ?? `截图保存失败（HTTP ${response.status}）`;
        throw new Error(message);
      }

      setCaptureSessionId(sessionId);

      // 闪光效果
      setFlashPreview(true);
      setTimeout(() => setFlashPreview(false), 150);

      // 重新拉取服务器端图片列表
      await fetchSessionImages(sessionId);

      if (mode === "manual") {
        appendEvent("info", "数据采集", `已手动截取 1 张训练图像至 ${sessionId}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "截图保存失败";
      appendEvent("warn", "截图保存失败", message);
    } finally {
      captureBusyRef.current = false;
    }
  }, [normalizedCaptureSessionId, perception, appendEvent, fetchSessionImages]);

  const stopTimedCapture = useCallback(() => {
    if (captureTimerRef.current !== null) {
      window.clearInterval(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    setIsTimedCaptureActive(false);
  }, []);

  const startTimedCapture = useCallback(() => {
    const safeSeconds = Math.max(1, Math.min(30, captureIntervalSeconds));
    setCaptureIntervalSeconds(safeSeconds);
    stopTimedCapture();
    setIsTimedCaptureActive(true);
    void uploadCapture("interval");
    captureTimerRef.current = window.setInterval(() => {
      void uploadCapture("interval");
    }, safeSeconds * 1000);
  }, [captureIntervalSeconds, stopTimedCapture, uploadCapture]);

  useEffect(() => () => stopTimedCapture(), [stopTimedCapture]);

  const handleExport = useCallback(() => {
    const sessionId = normalizedCaptureSessionId;
    if (captureSavedCount === 0) return;

    setIsExporting(true);
    appendEvent("info", "数据集导出", `正在打包 ${sessionId}，准备触发浏览器下载`);

    const exportUrl = `${DATASET_API_BASE}/sessions/${encodeURIComponent(sessionId)}/export?ts=${Date.now()}`;

    if (exportFrameRef.current) {
      exportFrameRef.current.src = exportUrl;
    } else {
      const a = document.createElement("a");
      a.href = exportUrl;
      a.target = "_blank";
      a.rel = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }

    if (exportResetTimerRef.current !== null) {
      window.clearTimeout(exportResetTimerRef.current);
    }
    exportResetTimerRef.current = window.setTimeout(() => {
      setIsExporting(false);
      exportResetTimerRef.current = null;
    }, 2000);

    appendEvent("success", "数据集导出", `${sessionId} 已发起下载请求，共 ${captureSavedCount} 张模型训练图像`);
  }, [normalizedCaptureSessionId, captureSavedCount, appendEvent]);

  // ─── Persist and restore capture session ───
  useEffect(() => {
    try {
      window.localStorage.setItem(CAPTURE_SESSION_STORAGE_KEY, normalizedCaptureSessionId);
    } catch {
      // ignore localStorage access errors
    }
    void fetchSessionImages(normalizedCaptureSessionId);
  }, [normalizedCaptureSessionId, fetchSessionImages]);

  useEffect(() => () => {
    if (exportResetTimerRef.current !== null) {
      window.clearTimeout(exportResetTimerRef.current);
    }
  }, []);

  // ─── Computed health ───
  const topicHealth = useMemo(() => {
    const ages = TOPIC_KEYS.reduce((acc, key) => {
      acc[key] = ageFromNow(topicMeta[key].receivedAt, nowTick);
      return acc;
    }, {} as Record<TopicKey, number | null>);
    return TOPIC_KEYS.reduce((acc, key) => {
      acc[key] = computeTopicHealth(ages[key], TOPIC_TIMEOUT_MS[key]);
      return acc;
    }, {} as Record<TopicKey, TopicHealth>);
  }, [topicMeta, nowTick]);

  const networkQuality = useMemo(() => computeNetworkQuality(network), [network]);

  // ─── Health change timeline events ───
  useEffect(() => {
    const previous = previousBridgeHealthRef.current;
    if (previous !== bridgeState.health) {
      if (bridgeState.health === "good") appendEvent("success", "桥接恢复", bridgeState.meta);
      else if (bridgeState.health === "bad") appendEvent("error", "桥接异常", bridgeState.meta);
      else if (bridgeState.health === "waiting") appendEvent("info", "桥接重连中", bridgeState.meta);
      previousBridgeHealthRef.current = bridgeState.health;
    }
  }, [appendEvent, bridgeState.health, bridgeState.meta]);

  useEffect(() => {
    const previous = previousTopicHealthRef.current;
    TOPIC_KEYS.forEach((key) => {
      const before = previous[key];
      const current = topicHealth[key];
      if (before === current) return;
      if (current === "bad") appendEvent("error", `${TOPICS[key]} 超时`, "该链路可能已中断");
      else if (current === "warn") appendEvent("warn", `${TOPICS[key]} 延迟告警`, "消息年龄接近超时阈值");
      else if (current === "good" && (before === "bad" || before === "warn")) appendEvent("success", `${TOPICS[key]} 恢复`, "链路回到正常状态");
    });
    previousTopicHealthRef.current = { ...topicHealth };
  }, [appendEvent, topicHealth]);

  useEffect(() => {
    const previous = previousNetworkQualityRef.current;
    if (previous !== networkQuality) {
      if (networkQuality === "bad") {
        appendEvent("error", "网络链路严重告警", `target=${network.targetHost}, loss=${formatPercent(network.packetLossPercent)}, rtt=${formatLatencyMs(network.rttMs)}`);
      } else if (networkQuality === "warn") {
        appendEvent("warn", "网络链路告警", `target=${network.targetHost}, loss=${formatPercent(network.packetLossPercent)}, rtt=${formatLatencyMs(network.rttMs)}`);
      } else if (networkQuality === "good" && (previous === "warn" || previous === "bad")) {
        appendEvent("success", "网络链路恢复", `target=${network.targetHost}`);
      }
      previousNetworkQualityRef.current = networkQuality;
    }
  }, [appendEvent, network.packetLossPercent, network.rttMs, network.targetHost, networkQuality]);

  const latestLog = timeline.length > 0 ? timeline[0] : null;

  // ─── Render ───
  return (
    <div className="h-screen flex flex-col bg-[#181b21] text-slate-300 overflow-hidden font-sans text-xs selection:bg-sky-500/30">
      <Header
        network={network}
        system={system}
        bridgeHealth={bridgeState.health}
        networkQuality={networkQuality}
      />

      <div className="flex-1 flex overflow-hidden">
        <LeftPanel
          batteryVoltage={batteryVoltage}
          voltageHistory={voltageHistory}
          odom={odom}
          imu={imu}
          topicHealth={topicHealth}
          topicMeta={topicMeta}
          topicRateHistory={topicRateHistory}
          nowTick={nowTick}
        />

        <MainView
          odom={odom}
          perception={perception}
          perceptionHealth={topicHealth.perception}
          hasPerceptionMessage={topicMeta.perception.receivedAt !== null}
          trajectory={trajectory}
          trajectoryZoom={trajectoryZoom}
          onTrajectoryZoom={setTrajectoryZoom}
          colorStreamRef={colorStreamRef}
        />

        <RightPanel
          modeState={actionMode}
          modeHealth={topicHealth.mode}
          isControlled={isControlled}
          odom={odom}
          teleopConfig={teleopConfig}
          actionStatus={actionStatus}
          actionHealth={topicHealth.action}
          isAlarmActive={isAlarmActive}
          onEnterTakeover={enterTakeover}
          onReleaseTakeover={releaseTakeover}
          onShowManual={() => setShowManual(true)}
          onShowSettings={() => setShowSettings(true)}
          onShowLightSettings={() => setShowLightSettings(true)}
          onTriggerImuCalibration={triggerImuCalibration}
          onTriggerAlarmTest={triggerAlarmTest}
          // 图像采集
          capturedImages={capturedImages}
          currentPreviewIndex={currentPreviewIndex}
          onSetPreviewIndex={setCurrentPreviewIndex}
          captureSavedCount={captureSavedCount}
          isCollecting={isTimedCaptureActive}
          isExporting={isExporting}
          sessionName={captureSessionId}
          captureInterval={captureIntervalSeconds}
          onSetSessionName={setCaptureSessionId}
          onSetCaptureInterval={setCaptureIntervalSeconds}
          onCapture={() => void uploadCapture("manual")}
          onStartTimedCapture={startTimedCapture}
          onStopTimedCapture={stopTimedCapture}
          onExport={handleExport}
          onShowImagePreview={() => setShowImagePreviewModal(true)}
          flashPreview={flashPreview}
        />
      </div>

      <Footer
        system={system}
        latestLog={latestLog}
        onShowLogs={() => setShowLogsModal(true)}
      />

      {/* Modals */}
      {showLogsModal && <LogsModal timeline={timeline} onClose={() => setShowLogsModal(false)} />}
      {showManual && <ManualModal onClose={() => setShowManual(false)} />}
      {showSettings && (
        <SettingsModal
          teleopConfig={teleopConfig}
          actionConfig={actionConfig}
          network={network}
          networkTargetDraft={networkTargetDraft}
          networkTargetFeedback={networkTargetFeedback}
          onUpdateTeleopConfig={updateTeleopConfig}
          onUpdateActionConfig={updateActionConfig}
          onAddActionRule={addActionRule}
          onUpdateActionRule={updateActionRule}
          onDeleteActionRule={deleteActionRule}
          onApplyActionConfig={() => {
            const error = validateActionConfig(actionConfig);
            if (error) {
              appendEvent("warn", "动作参数配置", error);
              return;
            }
            void syncActionConfig(actionConfig, "动作参数配置");
          }}
          onSetNetworkTargetDraft={setNetworkTargetDraft}
          onApplyNetworkTarget={applyNetworkTarget}
          onSwitchNetworkTargetAuto={switchNetworkTargetAuto}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showLightSettings && (
        <LightSettingsModal
          lightConfig={lightConfig}
          lightFeedback={lightFeedback}
          onSetLightConfig={setLightConfig}
          onApplyLightConfig={applyLightConfig}
          onClose={() => setShowLightSettings(false)}
        />
      )}
      {showImagePreviewModal && capturedImages.length > 0 && (
        <ImagePreviewModal
          images={capturedImages}
          currentIndex={currentPreviewIndex}
          onSetIndex={setCurrentPreviewIndex}
          onClose={() => setShowImagePreviewModal(false)}
        />
      )}

      <iframe
        ref={exportFrameRef}
        title="dataset-export-frame"
        className="hidden"
      />

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 4px; height: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #373e4b; border-radius: 0; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #4b5563; }
        .sharp-range::-webkit-slider-thumb { -webkit-appearance: none; height: 12px; width: 6px; background: #10b981; cursor: pointer; border-radius: 1px; }
        .sharp-range::-moz-range-thumb { height: 12px; width: 6px; background: #10b981; cursor: pointer; border-radius: 1px; border: none; }
        .color-picker-pro::-webkit-color-swatch-wrapper { padding: 0; }
        .color-picker-pro::-webkit-color-swatch { border: none; border-radius: 2px; }
      `}} />
    </div>
  );
}

export default App;
