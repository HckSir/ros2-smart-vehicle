import type { NetworkState, PanOffset, TimelineLevel, TopicHealth, TrajectoryPoint } from "./types";

// ─── Parsing helpers ───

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

// ─── Age & Health ───

export function ageFromNow(timestamp: number | null, now: number): number | null {
  if (!timestamp) return null;
  return Math.max(0, now - timestamp);
}

export function computeTopicHealth(ageMs: number | null, timeoutMs: number): TopicHealth {
  if (ageMs === null) return "waiting";
  if (ageMs < timeoutMs * 0.85) return "good";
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

// ─── Formatting ───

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
  if (safe < 500) return "刚刚";
  if (safe < 1000) return "<1s";
  if (safe < 60_000) return `${(safe / 1000).toFixed(1)}s`;
  return `${Math.floor(safe / 60_000)}m${Math.floor((safe % 60_000) / 1000)}s`;
}

export function formatLatencyMs(value: number | null | undefined): string {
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

// ─── CSS class helpers ───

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

// ─── Trajectory drawing (supports pan offset) ───

export function drawTrajectory(
  canvas: HTMLCanvasElement | null,
  points: TrajectoryPoint[],
  zoomScale = 1.0,
  panOffset: PanOffset = { x: 0, y: 0 },
): void {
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

  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rangeX = (maxX - minX) || 0.5;
  const rangeY = (maxY - minY) || 0.5;
  const uniformRange = Math.max(rangeX, rangeY) / 2;
  const scaledRange = (uniformRange || 1) / zoomScale;

  minX = cx - scaledRange * (plotW / Math.min(plotW, plotH));
  maxX = cx + scaledRange * (plotW / Math.min(plotW, plotH));
  minY = cy - scaledRange * (plotH / Math.min(plotW, plotH));
  maxY = cy + scaledRange * (plotH / Math.min(plotW, plotH));

  // Apply pan offset: convert pixel offset to world coordinate offset
  const worldPerPixelX = (maxX - minX) / plotW;
  const worldPerPixelY = (maxY - minY) / plotH;
  minX -= panOffset.x * worldPerPixelX;
  maxX -= panOffset.x * worldPerPixelX;
  minY += panOffset.y * worldPerPixelY;
  maxY += panOffset.y * worldPerPixelY;

  const toX = (x: number) => pad + ((x - minX) / (maxX - minX)) * plotW;
  const toY = (y: number) => height - pad - ((y - minY) / (maxY - minY)) * plotH;

  // Clip to plot area
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, plotW, plotH);
  ctx.clip();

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

  ctx.restore();

  ctx.fillStyle = "#8da5b5";
  ctx.font = "12px IBM Plex Sans";
  ctx.fillText(`X: ${minX.toFixed(2)} ~ ${maxX.toFixed(2)} m`, pad, height - 8);
}

// ─── Trajectory downsampling ───

export function downsampleTrajectory(points: TrajectoryPoint[]): TrajectoryPoint[] {
  // Keep first point, then every other point for the older half, and keep all recent points
  const half = Math.floor(points.length / 2);
  const olderPart = points.slice(0, half);
  const newerPart = points.slice(half);
  const downsampled: TrajectoryPoint[] = [];
  for (let i = 0; i < olderPart.length; i += 2) {
    downsampled.push(olderPart[i]);
  }
  return [...downsampled, ...newerPart];
}
