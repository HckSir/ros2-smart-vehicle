import {
  Settings, BookOpen, Sun, ActivityIcon, AlertTriangle,
  Clock, TrendingUp, TrendingDown, Navigation2, Move,
  Camera, Image as ImageIcon, Archive, ChevronLeft, ChevronRight, ZoomIn,
} from "lucide-react";
import type { ActionModeState, ActionStatus, OdomState, TeleopConfig, TopicHealth } from "../types";

type CapturedImage = {
  filename: string;
  url: string;
};

type RightPanelProps = {
  modeState: ActionModeState;
  modeHealth: TopicHealth;
  isControlled: boolean;
  odom: OdomState;
  teleopConfig: TeleopConfig;
  actionStatus: ActionStatus;
  actionHealth: TopicHealth;
  isAlarmActive: boolean;
  onEnterTakeover: () => void;
  onReleaseTakeover: () => void;
  onShowManual: () => void;
  onShowSettings: () => void;
  onShowLightSettings: () => void;
  onTriggerImuCalibration: () => void;
  onTriggerAlarmTest: () => void;
  // 图像采集相关
  capturedImages: CapturedImage[];
  currentPreviewIndex: number;
  onSetPreviewIndex: (index: number) => void;
  captureSavedCount: number;
  isCollecting: boolean;
  isExporting: boolean;
  sessionName: string;
  captureInterval: number;
  onSetSessionName: (name: string) => void;
  onSetCaptureInterval: (interval: number) => void;
  onCapture: () => void;
  onStartTimedCapture: () => void;
  onStopTimedCapture: () => void;
  onExport: () => void;
  onShowImagePreview: () => void;
  flashPreview: boolean;
};

export function RightPanel({
  modeState,
  modeHealth,
  isControlled,
  odom,
  teleopConfig,
  actionStatus,
  actionHealth,
  isAlarmActive,
  onEnterTakeover,
  onReleaseTakeover,
  onShowManual,
  onShowSettings,
  onShowLightSettings,
  onTriggerImuCalibration,
  onTriggerAlarmTest,
  // 图像采集
  capturedImages,
  currentPreviewIndex,
  onSetPreviewIndex,
  captureSavedCount,
  isCollecting,
  isExporting,
  sessionName,
  captureInterval,
  onSetSessionName,
  onSetCaptureInterval,
  onCapture,
  onStartTimedCapture,
  onStopTimedCapture,
  onExport,
  onShowImagePreview,
  flashPreview,
}: RightPanelProps) {
  const getMotionStatus = () => {
    const { vx, vy, wz } = odom;
    const activeLabels: string[] = [];

    if (vx > 0.01) activeLabels.push("纵向加速");
    else if (vx < -0.01) activeLabels.push("减速制动");

    if (wz > 0.05) activeLabels.push("左转偏航");
    else if (wz < -0.05) activeLabels.push("右转偏航");

    if (Math.abs(vy) > 0.02) activeLabels.push("横向漂移");

    if (activeLabels.length === 0) {
      return {
        label: "系统待机",
        detail: "当前底盘无显著运动",
        color: "text-slate-400",
        border: "border-slate-500",
        icon: Clock,
      };
    }

    if (wz > 0.05) {
      return {
        label: "左转偏航",
        detail: activeLabels.join(" / "),
        color: "text-amber-400",
        border: "border-amber-400",
        icon: Navigation2,
        rotate: -90,
      };
    }
    if (wz < -0.05) {
      return {
        label: "右转偏航",
        detail: activeLabels.join(" / "),
        color: "text-amber-400",
        border: "border-amber-400",
        icon: Navigation2,
        rotate: 90,
      };
    }
    if (Math.abs(vy) > 0.02) {
      return {
        label: "横向漂移",
        detail: activeLabels.join(" / "),
        color: "text-fuchsia-400",
        border: "border-fuchsia-400",
        icon: Move,
      };
    }
    if (vx > 0.01) {
      return {
        label: "纵向加速",
        detail: activeLabels.join(" / "),
        color: "text-[#10b981]",
        border: "border-[#10b981]",
        icon: TrendingUp,
      };
    }
    return {
      label: "减速制动",
      detail: activeLabels.join(" / "),
      color: "text-rose-500",
      border: "border-rose-500",
      icon: TrendingDown,
    };
  };

  const motionState = getMotionStatus();
  const getModeStatus = () => {
    if (modeHealth === "waiting") {
      return {
        label: "控制模式等待",
        detail: "等待 /traffic_action/mode_status",
        color: "text-slate-400",
        border: "border-slate-500",
      };
    }
    if (modeHealth === "bad") {
      return {
        label: "控制模式超时",
        detail: "请检查 cmd_vel_mux_controller",
        color: "text-rose-500",
        border: "border-rose-500",
      };
    }
    if (modeState.activeMode === "manual") {
      return {
        label: "人工接管中",
        detail: modeState.reason || "人工控制优先",
        color: "text-slate-300",
        border: "border-slate-500",
      };
    }
    return {
      label: "自动驾驶中",
      detail: modeState.reason || "自动动作接管 /cmd_vel",
      color: "text-[#10b981]",
      border: "border-[#10b981]",
    };
  };

  const getActionStatus = () => {
    if (actionHealth === "waiting") {
      return {
        label: "动作节点等待",
        detail: "等待 /traffic_action/status",
        color: "text-slate-400",
        border: "border-slate-500",
      };
    }
    if (actionHealth === "bad") {
      return {
        label: "动作状态超时",
        detail: "请检查 traffic_action_controller",
        color: "text-rose-500",
        border: "border-rose-500",
      };
    }
    const actionLabels: Record<string, string> = {
      forward: "低速前进",
      speed_up: "加速前进",
      slow_down: "减速前进",
      stop_hold: "停止保持",
      stop_latched: "停车锁存",
      turn_left: "低速左转",
      turn_right: "低速右转",
      turn_latched: "转向锁存",
      default_forward: "默认前进",
      waiting_stable: "等待稳定识别",
      timeout: "感知超时",
      not_ready: "感知未就绪",
      low_confidence: "目标低于阈值",
      no_target: "无有效目标",
      turn_done: "转向完成",
    };
    return {
      label: actionLabels[actionStatus.action] ?? "自动动作在线",
      detail: actionStatus.reason || `${actionStatus.label} ${actionStatus.score?.toFixed(2) ?? "--"}`,
      color: actionStatus.action === "timeout" || actionStatus.action === "not_ready" ? "text-rose-500" : "text-[#10b981]",
      border: actionStatus.action === "timeout" || actionStatus.action === "not_ready" ? "border-rose-500" : "border-[#10b981]",
    };
  };
  const modeStatus = getModeStatus();
  const trafficActionState = getActionStatus();

  return (
    <aside className="w-[280px] bg-[#1e222b] border-l border-[#2b303b] flex flex-col shrink-0 overflow-y-auto custom-scrollbar">
      <div className="p-3 border-b border-[#2b303b] bg-[#181b21] shrink-0">
        <div className="flex border border-[#2b303b] bg-[#0f1115] rounded-sm p-0.5">
          <button
            onClick={onReleaseTakeover}
            className={`flex-1 flex items-center justify-center gap-2 py-1.5 text-[11px] font-bold transition-colors rounded-sm ${!isControlled ? 'bg-[#2b303b] text-white shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
          >
            自动驾驶
          </button>
          <button
            onClick={onEnterTakeover}
            className={`flex-1 flex items-center justify-center gap-2 py-1.5 text-[11px] font-bold transition-colors rounded-sm ${isControlled ? 'bg-[#10b981] text-black shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
          >
            人工接管
          </button>
        </div>
      </div>

      <div className="flex flex-col border-b border-[#2b303b] shrink-0">
        <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center px-3 text-[11px] font-bold text-slate-300">
          交通标志动作响应
        </div>
        <div className="p-3 bg-[#1e222b]">
          <div className={`bg-[#181b21] border border-[#2b303b] border-l-2 ${trafficActionState.border} px-3 py-2 rounded-sm`}>
            <div className="text-[10px] text-slate-500">控制模式</div>
            <div className={`text-xs font-bold ${modeStatus.color}`}>{modeStatus.label}</div>
            <div className="text-[10px] text-slate-400 mt-1 line-clamp-2">{modeStatus.detail}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] font-mono">
              <div className="flex justify-between gap-2"><span className="text-slate-500">人工输入</span><span className="text-slate-200">{modeState.manualCmdFresh ? "在线" : "空闲"}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500">自动输入</span><span className="text-slate-200">{modeState.autoCmdFresh ? "在线" : "空闲"}</span></div>
            </div>
            <div className="mt-3 pt-2 border-t border-[#2b303b]">
              <div className="text-[10px] text-slate-500">自动动作诊断</div>
            <div className={`text-xs font-bold ${trafficActionState.color}`}>{trafficActionState.label}</div>
            <div className="text-[10px] text-slate-400 mt-1 line-clamp-2">{trafficActionState.detail}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] font-mono">
              <div className="flex justify-between gap-2"><span className="text-slate-500">标签</span><span className="text-slate-200 truncate">{actionStatus.label || "--"}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500">置信度</span><span className="text-slate-200">{actionStatus.score?.toFixed(2) ?? "--"}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500">vx</span><span className="text-sky-400">{actionStatus.linearX.toFixed(2)}</span></div>
              <div className="flex justify-between gap-2"><span className="text-slate-500">wz</span><span className="text-sky-400">{actionStatus.angularZ.toFixed(2)}</span></div>
            </div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col border-b border-[#2b303b] shrink-0">
        <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center px-3 text-[11px] font-bold text-slate-300">
          实时运动学状态
        </div>
        <div className="p-3 bg-[#1e222b] min-h-[90px]">
          <div className={`flex h-[60px] items-start gap-3 bg-[#181b21] border border-[#2b303b] px-3 py-2 rounded-sm border-l-2 ${motionState.border} ${motionState.color}`}>
            <motionState.icon size={16} style={{ transform: motionState.rotate ? `rotate(${motionState.rotate}deg)` : 'none' }} className="shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-bold tracking-wide">{motionState.label}</div>
              <div className="text-[10px] text-slate-400 mt-1 truncate">{motionState.detail}</div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col border-b border-[#2b303b] shrink-0">
        <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center px-3 text-[11px] font-bold text-slate-300">
          动力学阈值配置
        </div>
        <div className="p-0 bg-[#1e222b]">
          <div className="grid grid-cols-1 text-[11px] font-mono">
            <div className="flex justify-between items-center px-4 py-2 border-b border-[#2b303b]/50 hover:bg-[#252a35]"><span className="text-slate-400">最大纵向速度</span><span className="text-slate-200">{teleopConfig.linear.toFixed(2)} m/s</span></div>
            <div className="flex justify-between items-center px-4 py-2 border-b border-[#2b303b]/50 hover:bg-[#252a35]"><span className="text-slate-400">最大横向速度</span><span className="text-slate-200">{teleopConfig.lateral.toFixed(2)} m/s</span></div>
            <div className="flex justify-between items-center px-4 py-2 border-b border-[#2b303b]/50 hover:bg-[#252a35]"><span className="text-slate-400">最大旋转角速</span><span className="text-slate-200">{teleopConfig.angular.toFixed(2)} r/s</span></div>
            <div className="flex justify-between items-center px-4 py-2 hover:bg-[#252a35]"><span className="text-slate-400">加速倍率</span><span className="text-sky-400 font-bold">x{teleopConfig.turbo.toFixed(1)}</span></div>
          </div>
        </div>
      </div>

      <div className="p-3 grid grid-cols-2 gap-2 border-b border-[#2b303b] shrink-0">
        <button onClick={onShowManual} className="flex items-center justify-center gap-2 py-2 bg-[#252a35] hover:bg-[#2b303b] text-slate-300 border border-[#373e4b] rounded-sm text-[11px] transition-colors"><BookOpen size={12} className="text-sky-400" /> 操作手册</button>
        <button onClick={onShowSettings} className="flex items-center justify-center gap-2 py-2 bg-[#252a35] hover:bg-[#2b303b] text-slate-300 border border-[#373e4b] rounded-sm text-[11px] transition-colors"><Settings size={12} className="text-[#10b981]" /> 系统配置</button>
      </div>

      {/* ═══ 图像采集 (模型训练) 模块 ═══ */}
      <div className="flex flex-col border-b border-[#2b303b] shrink-0">
        <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center justify-between px-3 text-[11px] font-bold text-slate-300">
          <div className="flex items-center gap-1.5"><Camera size={12} className="text-sky-400" /> 图像采集 (模型训练)</div>
          <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded-sm ${isCollecting ? 'bg-rose-500/20 text-rose-500 animate-pulse' : 'bg-[#181b21] border border-[#2b303b] text-slate-500'}`}>
            {isCollecting ? '自动采集中' : '待机'}
          </span>
        </div>
        <div className="p-3 bg-[#1e222b] flex flex-col gap-3">
          <div className="flex flex-col gap-1 text-[10px]">
            <span className="text-slate-500">采集会话名</span>
            <input type="text" value={sessionName} onChange={(e) => onSetSessionName(e.target.value)} className="bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-300 outline-none focus:border-sky-500 transition-colors" />
          </div>

          <div className="flex gap-2">
            <div className="flex flex-col gap-1 text-[10px] w-16">
              <span className="text-slate-500">间隔 (秒)</span>
              <input type="number" min="1" value={captureInterval} onChange={(e) => onSetCaptureInterval(Number(e.target.value))} className="bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-300 outline-none focus:border-sky-500 transition-colors" />
            </div>
            <div className="flex-1 flex items-end gap-1.5">
              <button onClick={onCapture} className="flex-1 py-1.5 bg-[#252a35] hover:bg-[#2b303b] border border-[#373e4b] rounded-sm text-[10px] text-slate-300 transition-colors whitespace-nowrap">单次截图</button>
              {isCollecting ? (
                <button onClick={onStopTimedCapture} className="flex-1 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-sm text-[10px] text-rose-500 transition-colors whitespace-nowrap">停止定时</button>
              ) : (
                <button onClick={onStartTimedCapture} className="flex-1 py-1.5 bg-[#10b981]/10 hover:bg-[#10b981]/20 border border-[#10b981]/30 rounded-sm text-[10px] text-[#10b981] transition-colors whitespace-nowrap">开始定时</button>
              )}
            </div>
          </div>

          {/* 打包与状态栏 */}
          <div className="pt-2 border-t border-[#2b303b] flex items-center justify-between">
            <div className="flex flex-col text-[10px] leading-tight">
              <span className="text-slate-500">已保存图像</span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="text-[#10b981] font-mono font-bold text-sm">{captureSavedCount}</span>
                <span className="text-slate-600 scale-90">张</span>
              </div>
            </div>
            <button
              onClick={onExport}
              disabled={captureSavedCount === 0 || isExporting}
              className={`px-3 py-2 border rounded-sm text-[10px] font-bold flex items-center justify-center gap-1.5 transition-colors ${captureSavedCount === 0 ? 'bg-[#181b21] border-[#2b303b] text-slate-600 cursor-not-allowed' : 'bg-sky-500/10 hover:bg-sky-500/20 border-sky-500/30 text-sky-400'}`}
            >
              {isExporting ? <ActivityIcon size={12} className="animate-spin" /> : <Archive size={12} />}
              {isExporting ? '打包中...' : '打包导出'}
            </button>
          </div>

          {/* 大尺寸图库预览区 */}
          <div className={`aspect-[4/3] bg-[#0a0c0f] border border-[#2b303b] rounded-sm relative overflow-hidden group transition-colors ${flashPreview ? 'bg-white' : ''}`}>
            {capturedImages.length > 0 ? (
              <>
                <img
                  src={capturedImages[Math.min(currentPreviewIndex, capturedImages.length - 1)].url}
                  alt="preview"
                  className="w-full h-full object-cover cursor-pointer hover:opacity-80 transition-opacity"
                  onClick={onShowImagePreview}
                />
                {/* 悬浮切换控件 */}
                <div className="absolute inset-0 flex justify-between items-center px-1 pointer-events-none">
                  <button
                    onClick={(e) => { e.stopPropagation(); onSetPreviewIndex(Math.max(0, currentPreviewIndex - 1)); }}
                    disabled={currentPreviewIndex === 0}
                    className="p-1 bg-black/60 border border-white/10 rounded text-white disabled:opacity-0 pointer-events-auto hover:bg-black/80 transition-colors"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); onSetPreviewIndex(Math.min(capturedImages.length - 1, currentPreviewIndex + 1)); }}
                    disabled={currentPreviewIndex === capturedImages.length - 1}
                    className="p-1 bg-black/60 border border-white/10 rounded text-white disabled:opacity-0 pointer-events-auto hover:bg-black/80 transition-colors"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
                {/* 序列标签 */}
                <div className="absolute bottom-1.5 right-1.5 bg-black/70 px-2 py-0.5 rounded text-[9px] font-mono text-slate-300 pointer-events-none border border-white/10 shadow-sm">
                  {Math.min(currentPreviewIndex, capturedImages.length - 1) + 1} / {capturedImages.length}
                </div>
                {/* 放大镜遮罩 */}
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center pointer-events-none transition-opacity">
                  <ZoomIn size={24} className="text-white/80 drop-shadow-lg" />
                </div>
              </>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-[#2b303b]">
                <ImageIcon size={28} className="mb-2" />
                <span className="text-[10px] font-bold text-slate-600 tracking-widest">采集队列为空</span>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="p-3 mt-auto space-y-2 shrink-0">
        <button onClick={onShowLightSettings} className="w-full py-2 bg-[#181b21] hover:bg-[#252a35] border border-[#2b303b] rounded-sm text-[11px] flex items-center justify-center gap-2 text-slate-300 transition-colors">
          <Sun size={12} className="text-amber-400"/> 灯光系统控制
        </button>
        <button onClick={onTriggerImuCalibration} className="w-full py-2 bg-[#181b21] hover:bg-[#252a35] border border-[#2b303b] rounded-sm text-[11px] flex items-center justify-center gap-2 text-slate-300 transition-colors">
          <ActivityIcon size={12} className="text-sky-400"/> IMU 传感器校准
        </button>
        <button onClick={onTriggerAlarmTest} className={`w-full py-2 ${isAlarmActive ? 'bg-rose-500 hover:bg-rose-600 text-white border-rose-600' : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border-rose-500/30'} border rounded-sm text-[11px] flex items-center justify-center gap-2 transition-colors`}>
          <AlertTriangle size={12}/> {isAlarmActive ? "关闭警报器" : "警报器测试"}
        </button>
      </div>
    </aside>
  );
}
