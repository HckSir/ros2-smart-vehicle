import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Box,
  Clock,
  Compass,
  Database,
  Gauge,
  History,
  Layers,
  MapPin,
  Navigation,
  Palette,
  Radio,
  Settings,
  Sun,
  Terminal,
  Wifi,
  X,
  Zap,
} from "lucide-react";

export type TopicHealth = "waiting" | "good" | "warn" | "bad";
export type TopicKey = "battery" | "odom" | "imu" | "system" | "perception" | "network";
export type TakeoverState = "monitoring" | "controlled";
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

export const BRIDGE_URL = `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.hostname || "localhost"}:9090`;
export const STREAM_BASE = `${window.location.protocol}//${window.location.hostname || "localhost"}:8080/stream?topic=`;

export const TOPICS = {
  battery: "/bat_vol",
  odom: "/odom",
  imu: "/imu",
  system: "/system/status",
  perception: "/perception/summary",
  network: "/system/network_link",
} as const;

export const CMD_VEL_TOPIC = "/cmd_vel";
export const BEEP_TOPIC = "/beep";

export const TOPIC_TIMEOUT_MS: Record<TopicKey, number> = {
  battery: 3000,
  odom: 1500,
  imu: 1500,
  system: 3000,
  perception: 5000,
  network: 3000,
};

export const TOPIC_KEYS: TopicKey[] = ["battery", "odom", "imu", "system", "perception", "network"];

export const INITIAL_META: Record<TopicKey, MessageMeta> = {
  battery: { receivedAt: null, stampMs: null },
  odom: { receivedAt: null, stampMs: null },
  imu: { receivedAt: null, stampMs: null },
  system: { receivedAt: null, stampMs: null },
  perception: { receivedAt: null, stampMs: null },
  network: { receivedAt: null, stampMs: null },
};

export const INITIAL_TOPIC_HEALTH: Record<TopicKey, TopicHealth> = {
  battery: "waiting",
  odom: "waiting",
  imu: "waiting",
  system: "waiting",
  perception: "waiting",
  network: "waiting",
};

export const MAX_TRAJECTORY_POINTS = 600;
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

export const COLOR_STREAM_URL = `${STREAM_BASE}/camera/color/image_raw&type=mjpeg&quality=88&width=640&height=480`;
export const DEPTH_STREAM_URL = `${STREAM_BASE}/camera/depth/image_web_preview&type=mjpeg&quality=90&width=960&height=720`;
export const COLOR_STREAM_FALLBACK_FPS = 30;
export const FPS_IDLE_RESET_MS = 3000;
export const TOPIC_RATE_SAMPLE_LIMIT = 10;
export const VIDEO_RATIO_FALLBACK = 4 / 3;

export const LIGHT_MODE_OPTIONS = [
  { value: "1", label: "模式 1 (常亮)" },
  { value: "2", label: "模式 2 (呼吸灯)" },
  { value: "3", label: "模式 3 (流水灯)" },
  { value: "4", label: "模式 4 (闪烁警告)" },
  { value: "5", label: "模式 5" },
  { value: "6", label: "模式 6" },
];

export const MOTION_FIELDS: Array<{
  key: keyof TeleopConfig;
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

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === "object" && value !== null) {
    return value as Record<string, unknown>;
  }
  return null;
}

export function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

export function asBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    if (value === "true") return true;
    if (value === "false") return false;
  }
  return null;
}

export function asString(value: unknown, fallback = "--"): string {
  if (typeof value === "string" && value.trim() !== "") {
    return value;
  }
  return fallback;
}

export function getPath(value: unknown, path: string[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    const record = asRecord(current);
    if (!record) {
      return undefined;
    }
    current = record[key];
  }
  return current;
}

export function normalizeTopic(topic: unknown): string {
  const text = typeof topic === "string" ? topic.trim() : "";
  if (!text) return "";
  return text.startsWith("/") ? text : `/${text}`;
}

export function normalizeKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower === " ") return "space";
  return lower;
}

export function stampToMs(value: unknown): number | null {
  const root = asRecord(value);
  if (!root) return null;

  const directSec = asNumber(root.sec);
  const directNsec = asNumber(root.nanosec);
  if (directSec !== null || directNsec !== null) {
    return (directSec ?? 0) * 1000 + (directNsec ?? 0) / 1e6;
  }

  const nested = asRecord(root.stamp);
  if (!nested) return null;
  const sec = asNumber(nested.sec) ?? 0;
  const nanosec = asNumber(nested.nanosec) ?? 0;
  return sec * 1000 + nanosec / 1e6;
}

export function quaternionToYawDeg(quaternion: Record<string, unknown> | null): number {
  if (!quaternion) return 0;
  const x = asNumber(quaternion.x) ?? 0;
  const y = asNumber(quaternion.y) ?? 0;
  const z = asNumber(quaternion.z) ?? 0;
  const w = asNumber(quaternion.w) ?? 1;
  const siny = 2.0 * (w * z + x * y);
  const cosy = 1.0 - 2.0 * (y * y + z * z);
  return Math.atan2(siny, cosy) * 180.0 / Math.PI;
}

export function ageFromNow(timestamp: number | null, now: number): number | null {
  if (!timestamp) return null;
  return Math.max(0, now - timestamp);
}

export function computeTopicHealth(ageMs: number | null, timeoutMs: number): TopicHealth {
  if (ageMs === null) return "waiting";
  if (ageMs < timeoutMs * 0.5) return "good";
  if (ageMs < timeoutMs) return "warn";
  return "bad";
}

export function computeNetworkQuality(network: NetworkState): TopicHealth {
  if (network.reachable === null) {
    return "waiting";
  }
  if (!network.reachable) {
    return "bad";
  }

  const packetLoss = network.packetLossPercent ?? 0;
  const rtt = network.rttMs ?? 0;

  if (packetLoss >= 30 || rtt >= 180) return "bad";
  if (packetLoss >= 10 || rtt >= 100) return "warn";
  return "good";
}

export function healthText(health: TopicHealth): string {
  if (health === "good") return "正常";
  if (health === "warn") return "告警";
  if (health === "bad") return "超时";
  return "等待";
}

export function timelineLevelText(level: TimelineLevel): string {
  if (level === "success") return "恢复";
  if (level === "warn") return "告警";
  if (level === "error") return "严重";
  return "信息";
}

export function sanitizePositiveMetric(value: unknown): number | null {
  const parsed = asNumber(value);
  if (parsed === null) return null;
  if (parsed < 0) return null;
  return parsed;
}

export function formatNumber(value: number | null | undefined, digits = 3): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "--";
  return value.toFixed(digits);
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "--";
  return `${value.toFixed(1)}%`;
}

export function formatDbm(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "--";
  return `${Math.round(value)} dBm`;
}

export function formatTemperature(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "--";
  return `${value.toFixed(1)}°C`;
}

export function formatDuration(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "--";
  const safe = Math.max(0, value);
  if (safe < 1) return "<1 ms";
  if (safe < 10) return `${safe.toFixed(1)} ms`;
  return `${Math.round(safe)} ms`;
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return "--";
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h}h ${m}m ${s}s`;
}

export function formatTime(timestamp: number | null | undefined): string {
  if (!timestamp) return "--";
  return new Date(timestamp).toLocaleTimeString("zh-CN", { hour12: false });
}

export function drawTrajectory(canvas: HTMLCanvasElement | null, points: TrajectoryPoint[]): void {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);

  ctx.fillStyle = "#061017";
  ctx.fillRect(0, 0, width, height);

  const pad = 22;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;

  ctx.strokeStyle = "rgba(108, 143, 166, 0.28)";
  ctx.strokeRect(pad, pad, plotW, plotH);

  ctx.strokeStyle = "rgba(108, 143, 166, 0.18)";
  ctx.beginPath();
  for (let i = 1; i < 4; i += 1) {
    const x = pad + (plotW * i) / 4;
    const y = pad + (plotH * i) / 4;
    ctx.moveTo(x, pad);
    ctx.lineTo(x, pad + plotH);
    ctx.moveTo(pad, y);
    ctx.lineTo(pad + plotW, y);
  }
  ctx.stroke();

  if (points.length < 2) {
    ctx.fillStyle = "#8da5b5";
    ctx.font = "14px IBM Plex Sans";
    ctx.fillText("等待 /odom 轨迹数据", pad + 8, pad + 24);
    return;
  }

  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);

  let minX = Math.min(...xs);
  let maxX = Math.max(...xs);
  let minY = Math.min(...ys);
  let maxY = Math.max(...ys);

  if (minX === maxX) {
    minX -= 0.5;
    maxX += 0.5;
  }
  if (minY === maxY) {
    minY -= 0.5;
    maxY += 0.5;
  }

  const toX = (x: number) => pad + ((x - minX) / (maxX - minX)) * plotW;
  const toY = (y: number) => height - pad - ((y - minY) / (maxY - minY)) * plotH;

  ctx.strokeStyle = "#29f0d1";
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  points.forEach((point, idx) => {
    const px = toX(point.x);
    const py = toY(point.y);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();

  const start = points[0];
  const end = points[points.length - 1];

  ctx.fillStyle = "#ffb55a";
  ctx.beginPath();
  ctx.arc(toX(start.x), toY(start.y), 4.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#48a9ff";
  ctx.beginPath();
  ctx.arc(toX(end.x), toY(end.y), 5.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#8da5b5";
  ctx.font = "12px IBM Plex Sans";
  ctx.fillText(`X: ${minX.toFixed(2)} ~ ${maxX.toFixed(2)} m`, pad, height - 8);
}

export function healthClasses(health: TopicHealth): string {
  if (health === "good") {
    return "border-emerald-500/25 bg-emerald-500/10 text-emerald-300";
  }
  if (health === "warn") {
    return "border-amber-500/25 bg-amber-500/10 text-amber-300";
  }
  if (health === "bad") {
    return "border-rose-500/25 bg-rose-500/10 text-rose-300";
  }
  return "border-slate-700/80 bg-slate-800/70 text-slate-400";
}

export function healthDotClasses(health: TopicHealth): string {
  if (health === "good") return "bg-emerald-400";
  if (health === "warn") return "bg-amber-400";
  if (health === "bad") return "bg-rose-400";
  return "bg-slate-500";
}

export function feedbackClasses(ok: boolean): string {
  return ok ? "text-emerald-300" : "text-rose-300";
}

export function timelineClasses(level: TimelineLevel): string {
  if (level === "success") {
    return "border-emerald-500/35 bg-emerald-500/[0.08]";
  }
  if (level === "warn") {
    return "border-amber-500/35 bg-amber-500/[0.08]";
  }
  if (level === "error") {
    return "border-rose-500/35 bg-rose-500/[0.08]";
  }
  return "border-sky-500/25 bg-sky-500/[0.08]";
}

export function formatMbpsFromKbps(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "--";
  return `${(value / 8000).toFixed(1)} MB/s`;
}

export function formatTopicRate(samples: number[]): string {
  if (samples.length < 2) return "--Hz";
  const diffs: number[] = [];
  for (let idx = 1; idx < samples.length; idx += 1) {
    const delta = samples[idx] - samples[idx - 1];
    if (delta > 0) {
      diffs.push(delta);
    }
  }
  if (!diffs.length) return "--Hz";
  const avgDelta = diffs.reduce((sum, item) => sum + item, 0) / diffs.length;
  if (avgDelta <= 0) return "--Hz";
  const hz = 1000 / avgDelta;
  if (!Number.isFinite(hz)) return "--Hz";
  if (hz >= 100) return `${Math.round(hz)}Hz`;
  if (hz >= 10) return `${hz.toFixed(1)}Hz`;
  return `${hz.toFixed(2)}Hz`;
}

export function useRosBridge() {
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pendingCallsRef = useRef<Map<string, PendingCall>>(new Map());

  const [socket, setSocket] = useState<WebSocket | null>(null);
  const [bridgeState, setBridgeState] = useState<BridgeState>({
    text: "连接中",
    health: "waiting",
    meta: "等待 WebSocket 初始化",
  });

  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed) return;

      setBridgeState({
        text: "连接中",
        health: "waiting",
        meta: BRIDGE_URL,
      });

      const ws = new WebSocket(BRIDGE_URL);
      socketRef.current = ws;
      setSocket(ws);

      ws.addEventListener("open", () => {
        setBridgeState({
          text: "已连接",
          health: "good",
          meta: BRIDGE_URL,
        });

        ws.send(JSON.stringify({ op: "advertise", topic: CMD_VEL_TOPIC, type: "geometry_msgs/msg/Twist" }));
        ws.send(JSON.stringify({ op: "advertise", topic: BEEP_TOPIC, type: "std_msgs/msg/Int8" }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.battery, type: "std_msgs/msg/Float32", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.odom, type: "nav_msgs/msg/Odometry", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.imu, type: "sensor_msgs/msg/Imu", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.perception, type: "vehicle_perception_interfaces/msg/PerceptionSummary", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.system, type: "vehicle_system_interfaces/msg/SystemStatus", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.network, type: "vehicle_system_interfaces/msg/NetworkLinkStatus", throttle_rate: 0, queue_length: 1 }));
      });

      ws.addEventListener("close", () => {
        pendingCallsRef.current.forEach((pending) => {
          window.clearTimeout(pending.timerId);
          pending.resolve({ ok: false, message: "连接已断开，服务调用已取消" });
        });
        pendingCallsRef.current.clear();

        if (socketRef.current === ws) {
          socketRef.current = null;
        }
        setSocket((current) => (current === ws ? null : current));

        if (disposed) return;

        setBridgeState({
          text: "已断开",
          health: "bad",
          meta: "正在自动重连...",
        });

        reconnectTimerRef.current = window.setTimeout(connect, 2000);
      });

      ws.addEventListener("error", () => {
        setBridgeState({
          text: "连接异常",
          health: "bad",
          meta: "请检查 rosbridge_server",
        });
      });
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      setSocket(null);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, []);

  const publish = useCallback((topic: string, msg: unknown): boolean => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    ws.send(JSON.stringify({ op: "publish", topic, msg }));
    return true;
  }, []);

  const callService = useCallback((service: string, args: Record<string, unknown>): Promise<ServiceResponse> => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ ok: false, message: "rosbridge 未连接，无法调用服务" });
    }

    const id = `svc_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    return new Promise((resolve) => {
      const timerId = window.setTimeout(() => {
        if (!pendingCallsRef.current.has(id)) return;
        pendingCallsRef.current.delete(id);
        resolve({ ok: false, message: "服务调用超时" });
      }, 6000);

      pendingCallsRef.current.set(id, { resolve, timerId });
      ws.send(JSON.stringify({ op: "call_service", id, service, args }));
    });
  }, []);

  const handleServiceResponse = useCallback((payload: Record<string, unknown>) => {
    const id = asString(payload.id, "");
    if (!id) return;

    const pending = pendingCallsRef.current.get(id);
    if (!pending) return;

    pendingCallsRef.current.delete(id);
    window.clearTimeout(pending.timerId);

    const values = asRecord(payload.values) ?? {};
    let ok = Boolean(payload.result);

    const success = asBoolean(values.success);
    if (success !== null) ok = success;

    const message =
      asString(values.message, "") ||
      asString(values.result, "") ||
      (ok ? "服务调用成功" : "服务调用失败");

    pending.resolve({ ok, message, values });
  }, []);

  return {
    socket,
    bridgeState,
    publish,
    callService,
    handleServiceResponse,
  };
}

export function useMjpegFps(
  imageRef: React.RefObject<HTMLImageElement>,
  enabled: boolean,
): string {
  const [fpsText, setFpsText] = useState("-- FPS");

  useEffect(() => {
    if (!enabled) {
      setFpsText("-- FPS");
      return;
    }

    const image = imageRef.current;
    if (!image) {
      setFpsText("-- FPS");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = 8;
    canvas.height = 8;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      setFpsText(`${COLOR_STREAM_FALLBACK_FPS} FPS`);
      return;
    }

    let frameId = 0;
    let lastHash = "";
    let lastChangeAt = 0;
    let frameTimes: number[] = [];

    const tick = () => {
      const current = imageRef.current;
      if (!current || !current.complete || !current.naturalWidth || !current.naturalHeight) {
        frameId = window.requestAnimationFrame(tick);
        return;
      }

      try {
        context.drawImage(current, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        for (let idx = 0; idx < pixels.length; idx += 16) {
          hash ^= pixels[idx];
          hash = Math.imul(hash, 16777619);
          hash ^= pixels[idx + 1];
          hash = Math.imul(hash, 16777619);
          hash ^= pixels[idx + 2];
          hash = Math.imul(hash, 16777619);
        }
        const nextHash = String(hash >>> 0);
        const now = performance.now();

        if (nextHash !== lastHash) {
          lastHash = nextHash;
          lastChangeAt = now;
          frameTimes = [...frameTimes, now].filter((item) => now - item <= 1000);
          setFpsText(`${Math.max(1, Math.round(frameTimes.length))} FPS`);
        } else if (lastChangeAt && now - lastChangeAt > FPS_IDLE_RESET_MS) {
          frameTimes = [];
          setFpsText("-- FPS");
        }
      } catch {
        setFpsText(`${COLOR_STREAM_FALLBACK_FPS} FPS`);
      }

      frameId = window.requestAnimationFrame(tick);
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [enabled, imageRef]);

  return fpsText;
}
