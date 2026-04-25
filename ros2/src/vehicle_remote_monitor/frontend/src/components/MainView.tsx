import { useCallback, useEffect, useRef, useState } from "react";
import { Zap, Compass, PlaySquare } from "lucide-react";
import type { OdomState, PanOffset, PerceptionState, TopicHealth, TrajectoryPoint } from "../types";
import {
  COLOR_STREAM_ENDPOINT,
  DEPTH_STREAM_ENDPOINT,
} from "../constants";
import { drawTrajectory, formatNumber } from "../utils";
import { useVideoFps } from "../hooks/useVideoFps";
import { useWebRtcStream } from "../hooks/useWebRtcStream";

type MainViewProps = {
  odom: OdomState;
  perception: PerceptionState;
  perceptionHealth: TopicHealth;
  hasPerceptionMessage: boolean;
  trajectory: TrajectoryPoint[];
  trajectoryZoom: number;
  onTrajectoryZoom: (updater: (prev: number) => number) => void;
  colorStreamRef: React.RefObject<HTMLVideoElement | null>;
};

function WebRtcStream({
  endpoint,
  title,
  videoRef,
  className = "",
}: {
  endpoint: string;
  title: string;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
  className?: string;
}) {
  const internalRef = useRef<HTMLVideoElement>(null);
  const targetRef = videoRef ?? internalRef;
  const errorText = useWebRtcStream({
    endpoint,
    videoRef: targetRef,
    label: title,
  });

  return (
    <div className={`relative w-full h-full ${className}`}>
      <video
        ref={targetRef as React.RefObject<HTMLVideoElement>}
        autoPlay
        muted
        playsInline
        className={`absolute inset-0 w-full h-full object-contain transition-opacity duration-300 ${errorText ? "opacity-15" : "opacity-100"}`}
      />
      {errorText && (
        <div className="absolute inset-0 flex items-center justify-center text-slate-600 font-mono text-xs tracking-widest">
          {errorText}
        </div>
      )}
    </div>
  );
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, value));
}

function getTargetTone(label: string) {
  if (label.includes("traffic_light_red")) {
    return {
      border: "border-rose-500/80",
      text: "text-rose-300",
      bg: "bg-rose-500/10",
      glow: "shadow-[0_0_0_1px_rgba(244,63,94,0.15)]",
    };
  }
  if (label.includes("traffic_light_yellow")) {
    return {
      border: "border-amber-400/80",
      text: "text-amber-200",
      bg: "bg-amber-400/10",
      glow: "shadow-[0_0_0_1px_rgba(251,191,36,0.15)]",
    };
  }
  if (label.includes("traffic_light_green")) {
    return {
      border: "border-emerald-400/80",
      text: "text-emerald-200",
      bg: "bg-emerald-400/10",
      glow: "shadow-[0_0_0_1px_rgba(52,211,153,0.15)]",
    };
  }
  return {
    border: "border-sky-400/80",
    text: "text-sky-200",
    bg: "bg-sky-400/10",
    glow: "shadow-[0_0_0_1px_rgba(56,189,248,0.15)]",
  };
}

function makePerceptionStatus(
  perception: PerceptionState,
  perceptionHealth: TopicHealth,
  hasPerceptionMessage: boolean,
) {
  if (perception.mode === "not_ready") {
    return {
      label: "感知未就绪",
      detail: perception.summaryText,
      badgeClass: "border-amber-400/40 bg-amber-500/10 text-amber-200",
    };
  }

  if (!hasPerceptionMessage) {
    return {
      label: "模型未启动",
      detail: "等待真实感知节点上线",
      badgeClass: "border-slate-500/50 bg-slate-500/10 text-slate-300",
    };
  }

  if (perceptionHealth === "bad") {
    return {
      label: "话题超时",
      detail: "最近未收到感知消息",
      badgeClass: "border-rose-500/40 bg-rose-500/10 text-rose-200",
    };
  }

  if (perception.targets.length === 0) {
    return {
      label: "模型在线",
      detail: "当前无目标",
      badgeClass: "border-[#10b981]/40 bg-[#10b981]/10 text-[#9df7cf]",
    };
  }

  return {
    label: "检测中",
    detail: `${perception.targets.length} 个目标`,
    badgeClass: "border-sky-400/40 bg-sky-500/10 text-sky-200",
  };
}

export function MainView({
  odom,
  perception,
  perceptionHealth,
  hasPerceptionMessage,
  trajectory,
  trajectoryZoom,
  onTrajectoryZoom,
  colorStreamRef,
}: MainViewProps) {
  const trajectoryCanvasRef = useRef<HTMLCanvasElement>(null);

  const [panOffset, setPanOffset] = useState<PanOffset>({ x: 0, y: 0 });

  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const panStartRef = useRef({ x: 0, y: 0 });

  const colorStreamFpsText = useVideoFps(colorStreamRef, true);
  const perceptionStatus = makePerceptionStatus(perception, perceptionHealth, hasPerceptionMessage);

  const normalizedTargets = perception.targets.filter(
    (target) =>
      target.centerX !== null &&
      target.centerY !== null &&
      target.width !== null &&
      target.height !== null,
  );

  useEffect(() => {
    drawTrajectory(trajectoryCanvasRef.current, trajectory, trajectoryZoom, panOffset);
  }, [trajectory, trajectoryZoom, panOffset]);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    isDraggingRef.current = true;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    panStartRef.current = { ...panOffset };
    e.preventDefault();
  }, [panOffset]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPanOffset({
      x: panStartRef.current.x + dx,
      y: panStartRef.current.y + dy,
    });
  }, []);

  const handleMouseUp = useCallback(() => {
    isDraggingRef.current = false;
  }, []);

  const handleDoubleClick = useCallback(() => {
    setPanOffset({ x: 0, y: 0 });
    onTrajectoryZoom(() => 1.0);
  }, [onTrajectoryZoom]);

  const handleMouseLeave = useCallback(() => {
    isDraggingRef.current = false;
  }, []);

  return (
    <main className="flex-1 flex flex-row bg-[#0f1115] min-h-0">
      <div className="w-[35%] min-w-[320px] max-w-[480px] flex flex-col border-r border-[#2b303b] shrink-0">
        <div className="flex-1 flex flex-col border-b border-[#2b303b] bg-[#181b21]">
          <div className="h-8 bg-[#1e222b] border-b border-[#2b303b] flex items-center px-3 text-[11px] text-slate-300 shrink-0 gap-2">
            <Zap size={12} className="text-slate-500" /> 深度感知 (/camera/depth/image_raw)
          </div>
          <div className="flex-1 p-3 flex items-center justify-center overflow-hidden">
            <div className="aspect-[4/3] w-full max-h-full bg-[#0a0c0f] border border-[#2b303b] flex items-center justify-center relative shadow-sm overflow-hidden">
              <WebRtcStream endpoint={DEPTH_STREAM_ENDPOINT} title="深度" />
            </div>
          </div>
        </div>

        <div className="flex-1 flex flex-col bg-[#181b21]">
          <div className="h-8 bg-[#1e222b] border-b border-[#2b303b] flex items-center px-3 text-[11px] text-slate-300 shrink-0 gap-2">
            <Compass size={12} className="text-slate-500" /> 行驶轨迹与定位 (/odom)
          </div>
          <div
            className="flex-1 p-3 flex items-center justify-center overflow-hidden"
            onWheel={(e) => onTrajectoryZoom((z) => Math.max(0.1, Math.min(10.0, z - e.deltaY * 0.002)))}
          >
            <div
              className="aspect-[4/3] w-full max-h-full bg-[#0a0c0f] border border-[#2b303b] flex items-center justify-center relative shadow-sm"
              style={{ cursor: isDraggingRef.current ? "grabbing" : "grab" }}
              title="滚轮缩放 | 拖动平移 | 双击重置"
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseLeave}
              onDoubleClick={handleDoubleClick}
            >
              <div className="absolute inset-0 border border-[#2b303b]/50 z-0">
                <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4IiBoZWlnaHQ9IjgiPgo8cmVjdCB3aWR0aD0iOCIgaGVpZ2h0PSI4IiBmaWxsPSIjMGEwYzBmIj48L3JlY3Q+CjxwYXRoIGQ9Ik0wIDBMOCA4Wk04IDBMMCA4WiIgc3Ryb2tlPSIjMTgxYjIxIiBzdHJva2Utd2lkdGg9IjEiPjwvcGF0aD4KPC9zdmc+')] opacity-50"></div>
              </div>
              <canvas ref={trajectoryCanvasRef} width={640} height={480} className="w-full h-full object-contain relative z-10 select-none" />
            </div>
          </div>
        </div>
      </div>

      <div className="flex-1 flex flex-col bg-[#181b21] min-w-0">
        <div className="h-8 bg-[#1e222b] border-b border-[#2b303b] flex items-center px-4 text-[11px] text-slate-300 shrink-0 justify-between">
          <div className="flex items-center gap-2">
            <PlaySquare size={12} className="text-slate-500" /> 主视觉 AI 融合流 (/camera/color/image_raw)
          </div>
          <div className="flex gap-4 font-mono text-[10px] text-slate-500">
            <span className="text-[#10b981]">帧率: {colorStreamFpsText.replace(" FPS", "")}</span>
          </div>
        </div>
        <div className="flex-1 p-4 flex items-center justify-center overflow-hidden">
          <div className="aspect-[4/3] w-full max-h-full bg-[#0a0c0f] border border-[#2b303b] relative overflow-hidden flex items-center justify-center shadow-lg">
            <WebRtcStream endpoint={COLOR_STREAM_ENDPOINT} title="彩色" videoRef={colorStreamRef} />

            <div className="absolute top-4 left-4 flex flex-col gap-2 z-20">
              <div className={`border px-2 py-1 font-mono text-[11px] ${perceptionStatus.badgeClass}`}>
                <div className="font-bold tracking-wide">{perceptionStatus.label}</div>
                <div className="text-[10px] opacity-90">{perceptionStatus.detail}</div>
              </div>
              {normalizedTargets.length > 0 && (
                <div className="border border-[#10b981]/50 bg-[#0a0c0f]/80 px-2 py-1 flex items-center gap-2">
                  <div className="w-1.5 h-1.5 bg-[#10b981] animate-pulse"></div>
                  <span className="text-[11px] font-mono text-[#10b981]">
                    主目标: {perception.primaryLabel} [{formatNumber(perception.primaryScore, 2)}]
                  </span>
                </div>
              )}
            </div>

            {normalizedTargets.map((target, index) => {
              const left = clampPercent(((target.centerX ?? 0) - (target.width ?? 0) / 2) * 100);
              const top = clampPercent(((target.centerY ?? 0) - (target.height ?? 0) / 2) * 100);
              const width = clampPercent((target.width ?? 0) * 100);
              const height = clampPercent((target.height ?? 0) * 100);
              const areaPercent = ((target.width ?? 0) * (target.height ?? 0) * 100);
              const tone = getTargetTone(target.label);
              return (
                <div
                  key={`${target.label}_${index}`}
                  className="absolute z-20 pointer-events-none"
                  style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
                >
                  <div className={`relative w-full h-full border-2 ${tone.border} ${tone.glow}`}>
                    <div className={`absolute -top-6 left-0 px-1.5 py-0.5 text-[10px] font-mono whitespace-nowrap border ${tone.border} ${tone.bg} ${tone.text}`}>
                      {target.label} [{formatNumber(target.score, 2)}] | {formatNumber(areaPercent, 2)}%
                    </div>
                  </div>
                </div>
              );
            })}

            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 border border-[#2b303b] bg-[#0a0c0f]/90 px-4 py-1.5 flex gap-6 whitespace-nowrap z-20">
              <div className="text-[11px] font-mono text-slate-400">
                纵向线速: <span className="text-sky-400 font-bold">{odom.vx.toFixed(2)} m/s</span>
              </div>
              <div className="w-px h-3 bg-[#2b303b] self-center"></div>
              <div className="text-[11px] font-mono text-slate-400">
                中心角速: <span className="text-sky-400 font-bold">{odom.wz.toFixed(2)} r/s</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
