import { MapPin, Layers, Database, Cpu, Thermometer, BookOpen, List } from "lucide-react";
import type { SystemState, TimelineEvent } from "../types";
import { formatPercent, formatTemperature, formatTime } from "../utils";

type FooterProps = {
  system: SystemState;
  latestLog: TimelineEvent | null;
  onShowLogs: () => void;
};

export function Footer({ system, latestLog, onShowLogs }: FooterProps) {
  return (
    <footer className="h-7 bg-[#1e222b] border-t border-[#2b303b] flex items-center justify-between shrink-0 z-40 text-[11px] overflow-hidden">
      <div className="flex-1 flex items-center truncate h-full">
        {latestLog && (
          <button
            onClick={onShowLogs}
            className="flex items-center gap-2 px-3 h-full hover:bg-[#252a35] transition-colors max-w-full truncate text-left border-r border-[#2b303b]"
          >
            <List size={12} className="text-slate-500 shrink-0" />
            <span className="truncate text-slate-400">
              <span className="text-slate-500 mr-2 font-mono">[{formatTime(latestLog.timestamp)}]</span>
              <span className="text-slate-300 mr-1">[{latestLog.title}]</span>
              {latestLog.detail}
            </span>
          </button>
        )}
      </div>

      <div className="flex h-full items-center shrink-0 font-mono">
        {[
          { icon: MapPin, label: "IP", value: system.ipAddress },
          { icon: Layers, label: "内存", value: formatPercent(system.memoryPercent) },
          { icon: Database, label: "磁盘", value: formatPercent(system.diskPercent) },
          { icon: Cpu, label: "CPU", value: formatPercent(system.cpuPercent) },
          { icon: Thermometer, label: "温度", value: formatTemperature(system.temperatureC) },
        ].map((item, idx) => (
          <div key={idx} className="flex items-center gap-1.5 h-full px-3 border-l border-[#2b303b]">
            <item.icon size={11} className="text-slate-500" />
            <span className="text-slate-500">{item.label}:</span>
            <span className="text-slate-300">{item.value}</span>
          </div>
        ))}
        <div className="flex items-center h-full px-3 border-l border-[#2b303b] bg-[#181b21] text-slate-400 gap-3">
          <span>设备: {system.hostname}</span>
          <a href="https://github.com/HckSir" target="_blank" rel="noreferrer" className="flex items-center justify-center bg-[#252a35] hover:bg-sky-500/20 text-slate-400 hover:text-sky-400 border border-[#373e4b] hover:border-sky-500/50 rounded-sm px-2 py-0.5 transition-colors gap-1.5" title="访问 GitHub 开源仓库">
            <BookOpen size={11} className="text-[#10b981]" />
            <span className="font-bold text-[10px] tracking-widest text-[#10b981]">开源主页</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
