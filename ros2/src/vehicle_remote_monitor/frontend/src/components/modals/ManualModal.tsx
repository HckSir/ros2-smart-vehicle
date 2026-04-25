import { X } from "lucide-react";

type ManualModalProps = {
  onClose: () => void;
};

export function ManualModal({ onClose }: ManualModalProps) {
  return (
    <div className="absolute inset-0 z-[100] flex items-center justify-center bg-[#0a0c0f]/80 p-4">
      <div className="w-[480px] flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl">
        <div className="h-9 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
          <span className="text-[11px] font-bold text-slate-200 flex items-center gap-2">操作员接管手册</span>
          <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors"><X size={14}/></button>
        </div>
        <div className="p-6 space-y-4 text-xs text-slate-300">
          <div className="border border-[#2b303b] bg-[#181b21] p-0 rounded-sm">
            <div className="flex justify-between border-b border-[#2b303b] px-4 py-2"><span>[W / S] 或 [上 / 下]</span><span className="text-[#10b981]">纵向移动 (前进/后退)</span></div>
            <div className="flex justify-between border-b border-[#2b303b] px-4 py-2"><span>[Q / E]</span><span className="text-[#10b981]">横向移动 (左平移/右平移)</span></div>
            <div className="flex justify-between border-b border-[#2b303b] px-4 py-2"><span>[A / D] 或 [左 / 右]</span><span className="text-[#10b981]">中心旋转 (左自旋/右自旋)</span></div>
            <div className="flex justify-between border-b border-[#2b303b] px-4 py-2"><span>[Space] 空格键</span><span className="text-rose-500">紧急制动急停</span></div>
            <div className="flex justify-between px-4 py-2"><span>[Shift] 键长按</span><span className="text-sky-400">启用加速倍率</span></div>
          </div>
          <div className="bg-[#181b21] border border-[#2b303b] p-3 text-slate-400 leading-relaxed rounded-sm">
            <p>1. 仅在人工接管模式下键盘控制生效。</p>
            <p>2. 释放控制或页面失焦时，会自动下发零速度指令保障安全。</p>
          </div>
        </div>
      </div>
    </div>
  );
}
