import { Radio, ActivityIcon, ArrowUpRight, ArrowDownRight, Wifi, Server } from "lucide-react";
import type { NetworkState, SystemState, TopicHealth } from "../types";
import { MOCK_VERSION } from "../constants";
import { formatLatencyMs, formatPercent, formatMbpsFromKbps } from "../utils";

type HeaderProps = {
  network: NetworkState;
  system: SystemState;
  bridgeHealth: TopicHealth;
  networkQuality: TopicHealth;
};

export function Header({ network, system, bridgeHealth, networkQuality }: HeaderProps) {
  const getLinkStatusText = () => {
    if (bridgeHealth !== "good") return "设备已离线";
    if (networkQuality === "bad") return "链路严重延迟";
    if (networkQuality === "warn") return "网络通讯较差";
    return "通信链路正常";
  };

  const getLinkStatusColor = () => {
    if (bridgeHealth !== "good") return "bg-rose-500 text-rose-500";
    if (networkQuality === "bad") return "bg-rose-500 text-rose-500";
    if (networkQuality === "warn") return "bg-amber-500 text-amber-500";
    return "bg-[#10b981] text-[#10b981]";
  };

  return (
    <header className="h-10 bg-[#1e222b] border-b border-[#2b303b] flex shrink-0 z-40">
      <div className="w-[280px] flex items-center px-3 border-r border-[#2b303b] shrink-0">
        <Server size={14} className="text-[#10b981] mr-2 shrink-0" />
        <h1 className="text-[13px] font-bold tracking-wide text-slate-200 flex items-center whitespace-nowrap">
          自动驾驶云控终端
          <span className="text-[10px] text-slate-500 ml-1.5 font-normal border-l border-[#2b303b] pl-1.5">
            {MOCK_VERSION}
          </span>
        </h1>
      </div>

      <div className="flex-1 flex items-center justify-end px-4 gap-5 text-[11px] font-mono text-slate-400 h-full overflow-hidden">
        <div className="flex items-center gap-1.5 whitespace-nowrap"><Radio size={12} className="text-slate-500" /> 网络延迟: <span className="text-slate-200">{formatLatencyMs(network.rttMs)}</span></div>
        <div className="flex items-center gap-1.5 whitespace-nowrap"><ActivityIcon size={12} className="text-slate-500" /> 丢包率: <span className="text-slate-200">{formatPercent(network.packetLossPercent)}</span></div>
        <div className="flex items-center gap-3 border-l border-[#2b303b] pl-4 h-full whitespace-nowrap">
          <div className="flex items-center gap-1"><ArrowUpRight size={12} className="text-sky-500"/> <span className="text-slate-200">{formatMbpsFromKbps(network.txKbps)}</span></div>
          <div className="flex items-center gap-1"><ArrowDownRight size={12} className="text-[#10b981]"/> <span className="text-slate-200">{formatMbpsFromKbps(network.rxKbps)}</span></div>
        </div>
      </div>

      <div className="w-[280px] flex items-center justify-between px-3 border-l border-[#2b303b] shrink-0 text-[11px] font-mono text-slate-400">
        <div className="flex items-center gap-1.5"><Wifi size={12} className="text-slate-500" /> 信号强度: <span className="text-slate-200">{formatPercent(system.wifiQualityPercent)}</span></div>
        <div className="flex items-center gap-2 bg-[#181b21] px-2.5 py-1 border border-[#2b303b] rounded-sm">
          <div className={`w-2 h-2 rounded-full ${getLinkStatusColor().split(' ')[0]}`}></div>
          <span className={`font-bold ${getLinkStatusColor().split(' ')[1]}`}>{getLinkStatusText()}</span>
        </div>
      </div>
    </header>
  );
}
