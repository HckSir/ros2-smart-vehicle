import { X } from "lucide-react";
import type { TimelineEvent } from "../../types";
import { formatTime } from "../../utils";

type LogsModalProps = {
  timeline: TimelineEvent[];
  onClose: () => void;
};

export function LogsModal({ timeline, onClose }: LogsModalProps) {
  return (
    <div className="absolute inset-0 z-[100] flex items-center justify-center bg-[#0a0c0f]/80 p-4">
      <div className="w-[600px] max-h-[80vh] flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl">
        <div className="h-9 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
          <span className="text-[11px] font-bold text-slate-200 flex items-center gap-2">系统日志控制台 (system_logs)</span>
          <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors"><X size={14}/></button>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar p-0 bg-[#181b21]">
          {timeline.slice().map(log => (
            <div key={log.id} className="p-2 border-b border-[#2b303b]/50 last:border-0 hover:bg-[#1e222b] flex items-start gap-3 text-[11px]">
              <span className="text-slate-500 shrink-0 font-mono pt-0.5">[{formatTime(log.timestamp)}]</span>
              <span className={`shrink-0 font-bold whitespace-nowrap pt-0.5 ${log.level === 'warn' ? 'text-amber-400' : log.level === 'success' ? 'text-[#10b981]' : log.level === 'error' ? 'text-rose-500' : 'text-sky-400'}`}>
                [{log.title}]
              </span>
              <span className="text-slate-300 leading-relaxed">{log.detail}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
