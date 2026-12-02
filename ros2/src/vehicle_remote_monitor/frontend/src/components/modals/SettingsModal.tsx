import { Plus, Trash2, X } from "lucide-react";
import type { ActionConfig, ActionRule, TeleopConfig, NetworkState, FeedbackState } from "../../types";
import { ACTION_TYPE_LABELS } from "../../constants";

type SettingsModalProps = {
  teleopConfig: TeleopConfig;
  actionConfig: ActionConfig;
  network: NetworkState;
  networkTargetDraft: string;
  networkTargetFeedback: FeedbackState;
  onUpdateTeleopConfig: (key: keyof TeleopConfig, value: string) => void;
  onUpdateActionConfig: (
    key: Exclude<keyof ActionConfig, "rules">,
    value: string | boolean,
  ) => void;
  onAddActionRule: () => void;
  onUpdateActionRule: (ruleId: string, key: keyof ActionRule, value: string | boolean) => void;
  onDeleteActionRule: (ruleId: string) => void;
  onApplyActionConfig: () => void;
  onSetNetworkTargetDraft: (value: string) => void;
  onApplyNetworkTarget: () => void;
  onSwitchNetworkTargetAuto: () => void;
  onClose: () => void;
};

const GLOBAL_ACTION_FIELDS: Array<{
  key: Exclude<keyof ActionConfig, "rules">;
  label: string;
  step: string;
  min: string;
}> = [
  { key: "confidenceThreshold", label: "置信度阈值", step: "0.05", min: "0.01" },
  { key: "stableFrames", label: "连续稳定帧数", step: "1", min: "1" },
  { key: "perceptionTimeoutSeconds", label: "感知超时 (秒)", step: "0.1", min: "0.2" },
  { key: "defaultForwardSpeed", label: "未命中规则默认前进速度 (m/s)", step: "0.01", min: "0" },
  { key: "targetLossGraceSeconds", label: "目标丢失宽限期 (秒)", step: "0.1", min: "0" },
];

const RULE_NUMERIC_FIELDS: Array<{
  key: keyof Pick<ActionRule, "linearX" | "angularZ" | "durationSeconds" | "holdSeconds">;
  label: string;
  step: string;
}> = [
  { key: "linearX", label: "线速度 linear.x", step: "0.01" },
  { key: "angularZ", label: "角速度 angular.z", step: "0.05" },
  { key: "durationSeconds", label: "持续时间 duration (秒)", step: "0.1" },
  { key: "holdSeconds", label: "保持时间 hold (秒)", step: "0.1" },
];

const RULE_AREA_FIELDS: Array<{
  key: keyof Pick<ActionRule, "minAreaPercent" | "maxAreaPercent">;
  label: string;
  step: string;
  min: string;
  max: string;
}> = [
  { key: "minAreaPercent", label: "最小面积 (%)", step: "0.01", min: "0", max: "100" },
  { key: "maxAreaPercent", label: "最大面积 (%)", step: "0.01", min: "0", max: "100" },
];

function explainRuleTiming(rule: ActionRule): string {
  if (rule.actionType === "turn_left" || rule.actionType === "turn_right") {
    return "只有当检测框面积落在当前区间内时才会触发；面积越大通常表示目标越近。duration 表示转向持续时间；hold 对转向动作不生效。";
  }
  if (rule.actionType === "stop") {
    return "只有当检测框面积落在当前区间内时才会触发；面积越大通常表示目标越近。hold 表示停车保持时间；duration 对停车动作不生效。";
  }
  return "只有当检测框面积落在当前区间内时才会触发；面积越大通常表示目标越近。forward / speed_up / slow_down 是连续动作，duration 和 hold 当前都不会生效。";
}

export function SettingsModal({
  teleopConfig,
  actionConfig,
  network,
  networkTargetDraft,
  networkTargetFeedback,
  onUpdateTeleopConfig,
  onUpdateActionConfig,
  onAddActionRule,
  onUpdateActionRule,
  onDeleteActionRule,
  onApplyActionConfig,
  onSetNetworkTargetDraft,
  onApplyNetworkTarget,
  onSwitchNetworkTargetAuto,
  onClose,
}: SettingsModalProps) {
  return (
    <div className="absolute inset-0 z-[100] flex items-center justify-center bg-[#0a0c0f]/80 p-4">
      <div className="w-[760px] max-w-[96vw] flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl">
        <div className="h-9 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
          <span className="text-[11px] font-bold text-slate-200 flex items-center gap-2">系统参数配置</span>
          <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors"><X size={14}/></button>
        </div>
        <div className="p-5 space-y-5 bg-[#181b21] max-h-[82vh] overflow-y-auto custom-scrollbar">
          <div className="space-y-4">
            <div className="text-[11px] font-bold text-slate-300">人工接管动力学</div>
            {[
              { label: "最大纵向速度 (m/s)", key: "linear" as const, max: 2.0 },
              { label: "最大横向速度 (m/s)", key: "lateral" as const, max: 2.0 },
              { label: "最大旋转角速 (r/s)", key: "angular" as const, max: 5.0 },
              { label: "加速倍乘系数", key: "turbo" as const, max: 4.0 },
            ].map((item) => (
              <div key={item.key} className="flex flex-col gap-2">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span>{item.label}</span>
                  <span className="text-[#10b981] font-mono">{teleopConfig[item.key].toFixed(2)}</span>
                </div>
                <input type="range" min="0.05" max={item.max} step="0.05" value={teleopConfig[item.key]} onChange={(e) => onUpdateTeleopConfig(item.key, e.target.value)} className="w-full h-1 bg-[#2b303b] appearance-none cursor-pointer sharp-range rounded-sm" />
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-[#2b303b] space-y-4">
            <div className="flex items-center justify-between">
              <div className="text-[11px] font-bold text-slate-300">交通标志动作响应</div>
              <div className="text-[10px] text-slate-500">启停由右侧自动驾驶/人工接管控制</div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {GLOBAL_ACTION_FIELDS.map((item) => (
                <label key={item.key} className="flex flex-col gap-1 text-[11px] text-slate-400">
                  <span>{item.label}</span>
                  <input
                    type={item.key === "stableFrames" ? "number" : "number"}
                    step={item.step}
                    min={item.min}
                    value={actionConfig[item.key]}
                    onChange={(event) => onUpdateActionConfig(item.key, event.target.value)}
                    className="bg-[#1e222b] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-200 outline-none focus:border-[#10b981]/50"
                  />
                </label>
              ))}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#2b303b]">
              <div className="text-[11px] font-bold text-slate-300">规则表</div>
              <button
                onClick={onAddActionRule}
                className="px-2.5 py-1.5 bg-[#252a35] hover:bg-[#10b981]/20 text-[#10b981] border border-[#373e4b] hover:border-[#10b981]/50 rounded-sm text-[11px] font-bold transition-colors flex items-center gap-1.5"
              >
                <Plus size={12} />
                新增规则
              </button>
            </div>

            <div className="text-[10px] text-slate-500 bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5">
              规则会先匹配目标名，再检查检测框面积是否落在最小/最大面积区间内。面积单位是占整幅画面的百分比，前端叠框会显示同一数值，便于现场调参。
            </div>

            <div className="space-y-3">
              {actionConfig.rules.map((rule, index) => (
                <div key={rule.id} className="border border-[#2b303b] rounded-sm bg-[#1e222b] p-3 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-slate-500">#{index + 1}</span>
                      <label className="flex items-center gap-2 text-[10px] text-slate-400">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(event) => onUpdateActionRule(rule.id, "enabled", event.target.checked)}
                          className="accent-[#10b981]"
                        />
                        启用
                      </label>
                    </div>
                    <button
                      onClick={() => onDeleteActionRule(rule.id)}
                      className="px-2 py-1 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-sm text-[10px] text-rose-400 transition-colors flex items-center gap-1"
                    >
                      <Trash2 size={11} />
                      删除
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1 text-[11px] text-slate-400">
                      <span>目标名 target_label</span>
                      <input
                        type="text"
                        value={rule.targetLabel}
                        onChange={(event) => onUpdateActionRule(rule.id, "targetLabel", event.target.value)}
                        className="bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-200 outline-none focus:border-sky-500"
                        placeholder="例如 red / green / custom_left"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] text-slate-400">
                      <span>动作类型 action_type</span>
                      <select
                        value={rule.actionType}
                        onChange={(event) => onUpdateActionRule(rule.id, "actionType", event.target.value)}
                        className="bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-200 outline-none focus:border-sky-500"
                      >
                        {Object.entries(ACTION_TYPE_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {RULE_NUMERIC_FIELDS.map((field) => (
                      <label key={field.key} className="flex flex-col gap-1 text-[11px] text-slate-400">
                        <span>{field.label}</span>
                        <input
                          type="number"
                          step={field.step}
                          value={rule[field.key]}
                          onChange={(event) => onUpdateActionRule(rule.id, field.key, event.target.value)}
                          className="bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-200 outline-none focus:border-sky-500"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    {RULE_AREA_FIELDS.map((field) => (
                      <label key={field.key} className="flex flex-col gap-1 text-[11px] text-slate-400">
                        <span>{field.label}</span>
                        <input
                          type="number"
                          step={field.step}
                          min={field.min}
                          max={field.max}
                          value={rule[field.key]}
                          onChange={(event) => onUpdateActionRule(rule.id, field.key, event.target.value)}
                          className="bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-200 outline-none focus:border-sky-500"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="text-[10px] text-slate-500 bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5">
                    {explainRuleTiming(rule)}
                  </div>
                </div>
              ))}
            </div>

            <button onClick={onApplyActionConfig} className="w-full py-1.5 bg-[#252a35] hover:bg-[#10b981]/20 text-[#10b981] border border-[#373e4b] hover:border-[#10b981]/50 rounded-sm font-bold text-[11px] transition-colors">保存并立即生效</button>
          </div>

          <div className="mt-6 pt-4 border-t border-[#2b303b] space-y-3">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>当前链路目标主机</span>
              <span className="text-sky-400 font-mono">{network.targetHost}</span>
            </div>
            <input type="text" placeholder="输入 IP，例如 192.168.1.100" value={networkTargetDraft} onChange={(e) => onSetNetworkTargetDraft(e.target.value)} className="w-full bg-[#1e222b] border border-[#2b303b] rounded-sm p-2 outline-none text-[11px] text-slate-200" />
            <div className="flex gap-2">
              <button onClick={onApplyNetworkTarget} className="flex-1 py-1.5 bg-[#252a35] hover:bg-sky-500/20 text-sky-400 border border-[#373e4b] hover:border-sky-500/50 rounded-sm font-bold text-[11px] transition-colors">应用目标</button>
              <button onClick={onSwitchNetworkTargetAuto} className="flex-1 py-1.5 bg-[#252a35] hover:bg-[#2b303b] text-slate-300 border border-[#373e4b] rounded-sm font-bold text-[11px] transition-colors">自动识别</button>
            </div>
            <p className={`text-[10px] ${networkTargetFeedback.ok ? "text-[#10b981]" : "text-rose-500"}`}>{networkTargetFeedback.text}</p>
          </div>

          <button onClick={onClose} className="w-full mt-4 py-2 bg-[#252a35] hover:bg-[#10b981] text-slate-200 hover:text-black border border-[#373e4b] hover:border-[#10b981] rounded-sm font-bold text-[11px] transition-colors">关闭</button>
        </div>
      </div>
    </div>
  );
}
