import type { OdomState, ImuState, TopicKey, TopicHealth, TopicRateHistory, MessageMeta } from "../types";
import { TOPICS, TOPIC_DESC, TOPIC_KEYS } from "../constants";
import { formatNumber, formatDuration, formatTopicRate, ageFromNow } from "../utils";

type LeftPanelProps = {
  batteryVoltage: number | null;
  voltageHistory: number[];
  odom: OdomState;
  imu: ImuState;
  topicHealth: Record<TopicKey, TopicHealth>;
  topicMeta: Record<TopicKey, MessageMeta>;
  topicRateHistory: TopicRateHistory;
  nowTick: number;
};

export function LeftPanel({ batteryVoltage, voltageHistory, odom, imu, topicHealth, topicMeta, topicRateHistory, nowTick }: LeftPanelProps) {
  const topics = TOPIC_KEYS.map(key => {
    const topicAge = ageFromNow(topicMeta[key].receivedAt, nowTick);
    return {
      name: TOPICS[key],
      desc: TOPIC_DESC[key],
      hz: formatTopicRate(topicRateHistory[key]),
      lastUpdate: formatDuration(topicAge),
      status: topicHealth[key] === "good" ? "normal" : "warning"
    };
  });

  const liveVoltage = batteryVoltage ?? (voltageHistory.length > 0 ? voltageHistory[voltageHistory.length - 1] : null);
  const chartSamples = voltageHistory.length === 1 ? [voltageHistory[0], voltageHistory[0]] : voltageHistory;
  const safeVoltage = liveVoltage ?? 0;
  const volColor = safeVoltage > 11.6 ? "#10b981" : safeVoltage > 11.3 ? "#f59e0b" : "#f43f5e";

  return (
    <aside className="w-[280px] border-r border-[#2b303b] bg-[#1e222b] flex flex-col shrink-0">
      <div className="flex flex-col border-b border-[#2b303b]">
        <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center px-3 text-[11px] font-bold text-slate-300">
          核心遥测数据
        </div>
        <div className="p-0 bg-[#1e222b]">
          {/* 电池电压 Sparkline */}
          <div className="flex flex-col px-4 py-2 border-b border-[#2b303b]/50">
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-slate-400">电池电压</span>
                <span className="text-xs font-bold font-mono" style={{ color: volColor }}>
                  {liveVoltage !== null ? `${liveVoltage.toFixed(2)}V` : "--"}
                </span>
              </div>
            {chartSamples.length > 1 && (
              <div className="h-6 w-full">
                <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-full overflow-visible">
                  <defs>
                    <linearGradient id="volGradient" x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor={volColor} stopOpacity={0.4}/>
                      <stop offset="100%" stopColor={volColor} stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <polygon
                    points={`0,30 ${chartSamples.map((v, i) => {
                      const x = (i / (chartSamples.length - 1)) * 100;
                      const y = 30 - ((Math.max(11.0, Math.min(12.3, v)) - 11.0) / 1.3) * 30;
                      return `${x},${y}`;
                    }).join(' ')} 100,30`}
                    fill="url(#volGradient)"
                  />
                  <polyline
                    points={chartSamples.map((v, i) => {
                      const x = (i / (chartSamples.length - 1)) * 100;
                      const y = 30 - ((Math.max(11.0, Math.min(12.3, v)) - 11.0) / 1.3) * 30;
                      return `${x},${y}`;
                    }).join(' ')}
                    fill="none"
                    stroke={volColor}
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 font-mono">
            <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">纵向速度 X</span><span className="text-slate-200">{formatNumber(odom.vx, 3)} m/s</span></div>
            <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">横向速度 Y</span><span className="text-slate-200">{formatNumber(odom.vy, 3)} m/s</span></div>
            <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">自旋角速 Z</span><span className="text-sky-400">{formatNumber(odom.wz, 3)} r/s</span></div>
            <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35] border-b border-[#2b303b]/50"><span className="text-slate-500">航向角 YAW</span><span className="text-amber-400">{formatNumber(odom.yawDeg, 1)}°</span></div>
            <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">世界坐标 X</span><span className="text-slate-200">{formatNumber(odom.x, 3)} m</span></div>
            <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35] border-b border-[#2b303b]/50"><span className="text-slate-500">世界坐标 Y</span><span className="text-slate-200">{formatNumber(odom.y, 3)} m</span></div>
            <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">IMU 角速 Z</span><span className="text-slate-300">{formatNumber(imu.gz, 3)} rad/s</span></div>
            <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">IMU 加速 X</span><span className="text-slate-300">{formatNumber(imu.ax, 3)} m/s²</span></div>
          </div>
        </div>
      </div>

      <div className="flex flex-col flex-1 overflow-hidden bg-[#1e222b]">
        <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center px-3 text-[11px] font-bold text-slate-300 shrink-0">
          ROS 节点话题流
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          <div className="divide-y divide-[#2b303b]">
            {topics.map(topic => (
              <div key={topic.name} className="px-3 py-2 hover:bg-[#252a35] transition-colors flex flex-col gap-1 cursor-default">
                <div className="flex justify-between items-center">
                  <span className="text-[11px] font-mono font-bold text-slate-200">{topic.name}</span>
                  <span className={`text-[9px] font-mono px-1 rounded-sm ${topic.status === 'normal' ? 'bg-[#10b981]/20 text-[#10b981]' : 'bg-amber-500/20 text-amber-500'}`}>{topic.hz}</span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">{topic.desc}</div>
                <div className="flex justify-between text-[9px] text-slate-500 font-mono mt-0.5">
                  <span>上次通讯: {topic.lastUpdate}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
