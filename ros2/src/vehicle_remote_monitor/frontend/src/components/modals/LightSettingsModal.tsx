import { X } from "lucide-react";
import type { FeedbackState } from "../../types";
import { LIGHT_MODE_OPTIONS } from "../../constants";

type LightConfig = {
  mode: string;
  submode: string;
  time: string;
  color: string;
};

type LightSettingsModalProps = {
  lightConfig: LightConfig;
  lightFeedback: FeedbackState;
  onSetLightConfig: (config: LightConfig) => void;
  onApplyLightConfig: () => void;
  onClose: () => void;
};

export function LightSettingsModal({
  lightConfig,
  lightFeedback,
  onSetLightConfig,
  onApplyLightConfig,
  onClose,
}: LightSettingsModalProps) {
  return (
    <div className="absolute inset-0 z-[100] flex items-center justify-center bg-[#0a0c0f]/80 p-4">
      <div className="w-[360px] flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl">
        <div className="h-9 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
          <span className="text-[11px] font-bold text-slate-200 flex items-center gap-2">车体灯光系统控制</span>
          <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors"><X size={14}/></button>
        </div>
        <div className="p-5 space-y-5 bg-[#181b21]">
          <div className="space-y-2">
            <label className="text-[11px] text-slate-400">工作模式</label>
            <select
              value={lightConfig.mode}
              onChange={(e) => onSetLightConfig({ ...lightConfig, mode: e.target.value })}
              className="w-full bg-[#1e222b] border border-[#2b303b] rounded-sm p-2 text-[11px] text-slate-200 outline-none"
            >
              {LIGHT_MODE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[11px] text-slate-400">亮度/子模式</label>
              <input type="number" min="0" max="255" value={parseInt(lightConfig.submode)} onChange={(e) => onSetLightConfig({ ...lightConfig, submode: e.target.value })} className="w-full bg-[#1e222b] border border-[#2b303b] rounded-sm p-2 text-[11px] font-mono text-slate-200 outline-none" />
            </div>
            <div className="space-y-2">
              <label className="text-[11px] text-slate-400">时间延迟</label>
              <input type="number" min="0" max="255" value={parseInt(lightConfig.time)} onChange={(e) => onSetLightConfig({ ...lightConfig, time: e.target.value })} className="w-full bg-[#1e222b] border border-[#2b303b] rounded-sm p-2 text-[11px] font-mono text-slate-200 outline-none" />
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[11px] text-slate-400">基准色彩</label>
            <div className="flex gap-2 items-center bg-[#1e222b] border border-[#2b303b] rounded-sm p-1 px-2 w-max">
              <input type="color" value={lightConfig.color} onChange={(e) => onSetLightConfig({ ...lightConfig, color: e.target.value })} className="h-5 w-8 bg-transparent cursor-pointer flex-shrink-0 appearance-none border-none p-0 color-picker-pro" />
              <span className="text-[11px] font-mono text-slate-300">{lightConfig.color.toUpperCase()}</span>
            </div>
          </div>

          <p className={`text-[10px] ${lightFeedback.ok ? 'text-[#10b981]' : 'text-rose-500'}`}>{lightFeedback.text}</p>

          <button onClick={onApplyLightConfig} className="w-full mt-4 py-2 bg-[#252a35] hover:bg-sky-500 text-slate-200 hover:text-black border border-[#373e4b] hover:border-sky-500 rounded-sm font-bold text-[11px] transition-colors">同步至下位机</button>
        </div>
      </div>
    </div>
  );
}
