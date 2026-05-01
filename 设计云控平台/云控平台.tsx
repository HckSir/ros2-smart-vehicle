import React, { useState, useEffect, useRef } from 'react';
import { 
  ShieldAlert, 
  Activity, 
  Settings, 
  Zap, 
  Cpu, 
  Wifi, 
  Terminal, 
  AlertTriangle,
  Clock,
  Box,
  Compass,
  Gauge,
  ActivityIcon,
  Radio,
  BookOpen,
  X,
  ArrowUpRight,
  ArrowDownRight,
  Database,
  Layers,
  MapPin,
  Sun,
  MousePointer2,
  Move,
  TrendingUp,
  TrendingDown,
  Navigation2,
  List,
  Thermometer,
  PlaySquare,
  Crosshair,
  Server,
  Github,
  Camera,
  Image as ImageIcon,
  Archive,
  ChevronLeft,
  ChevronRight,
  ZoomIn
} from 'lucide-react';

const MOCK_VERSION = "v1.0-华灿宽毕业设计版";

const App = () => {
  const [isConnected, setIsConnected] = useState(true);
  const [driveMode, setDriveMode] = useState('takeover'); // 'auto' | 'takeover'
  const [showManual, setShowManual] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showLightSettings, setShowLightSettings] = useState(false);
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [showImagePreviewModal, setShowImagePreviewModal] = useState(false); // 新增全屏图片预览状态

  // 控制参数状态
  const [config, setConfig] = useState({
    forwardSpeed: 0.25,
    lateralSpeed: 0.20,
    rotationSpeed: 0.80,
    acceleration: 2.0
  });

  // 灯光控制状态
  const [lightConfig, setLightConfig] = useState({
    mode: "静态常亮",
    color: "#10b981",
    brightness: 128
  });

  // 模型数据采集状态 (升级)
  const [isCollecting, setIsCollecting] = useState(false);
  const [sessionName, setSessionName] = useState("session_20260330_194312");
  const [captureInterval, setCaptureInterval] = useState(2);
  const [capturedImages, setCapturedImages] = useState([]); // 存储真实图像对象数组
  const [currentPreviewIndex, setCurrentPreviewIndex] = useState(0); // 当前预览的索引
  const [isExporting, setIsExporting] = useState(false);
  const [flashPreview, setFlashPreview] = useState(false);

  // 模拟电池电压历史数据 (用于绘制曲线，长度50)
  const [voltageHistory, setVoltageHistory] = useState(Array(50).fill(12.19));

  // 模拟详细遥测数据
  const [telemetry, setTelemetry] = useState({
    bat_vol: "12.19V", // 保留该字段兼容旧逻辑，但UI优先使用动态 voltageHistory
    vel_x: 0.250,
    vel_y: 0.000,
    vel_z: 0.000,
    prev_vel_x: 0.200, 
    pos_x: "9.099",
    pos_y: "-1.214",
    yaw: "-53.0°",
    imu_gz: "0.003",
    imu_ax: "0.042"
  });

  // 动态计算当前的物理运动状态 (工业严谨版)
  const getMotionStatus = () => {
    const states = [];
    const { vel_x, prev_vel_x, vel_y, vel_z } = telemetry;

    if (Math.abs(vel_x) < 0.01) {
      states.push({ label: '纵向静止', color: 'text-slate-400', border: 'border-slate-500', icon: Clock });
    } else {
      if (vel_x > prev_vel_x + 0.001) states.push({ label: '纵向加速', color: 'text-[#10b981]', border: 'border-[#10b981]', icon: TrendingUp });
      else if (vel_x < prev_vel_x - 0.001) states.push({ label: '减速制动', color: 'text-rose-500', border: 'border-rose-500', icon: TrendingDown });
      else states.push({ label: '匀速巡航', color: 'text-sky-400', border: 'border-sky-400', icon: ActivityIcon });
    }

    if (vel_z > 0.05) states.push({ label: '左转偏航', color: 'text-amber-400', border: 'border-amber-400', icon: Navigation2, rotate: -90 });
    else if (vel_z < -0.05) states.push({ label: '右转偏航', color: 'text-amber-400', border: 'border-amber-400', icon: Navigation2, rotate: 90 });

    if (Math.abs(vel_y) > 0.02) states.push({ label: '横向漂移', color: 'text-fuchsia-400', border: 'border-fuchsia-400', icon: Move });

    return states.length > 0 ? states : [{ label: '系统待机', color: 'text-slate-500', border: 'border-slate-600', icon: Clock }];
  };

  // 模拟话题数据
  const [topics, setTopics] = useState([
    { name: '/odom_combined', hz: '50Hz', lastUpdate: '<1ms', latency: '0.5ms', status: 'normal' },
    { name: '/imu/data_raw', hz: '100Hz', lastUpdate: '<1ms', latency: '0.2ms', status: 'normal' },
    { name: '/scan_lidar', hz: '10Hz', lastUpdate: '12ms', latency: '5.0ms', status: 'warning' },
    { name: '/system/diagnostics', hz: '1Hz', lastUpdate: '123ms', latency: '--', status: 'normal' },
  ]);

  // 模拟日志数据
  const [logs, setLogs] = useState([
    { id: 1, type: 'success', title: '系统状态', content: '控制权已移交至：操作员终端 [人工接管]', time: '11:20:18' },
    { id: 2, type: 'warning', title: '环境感知', content: '视觉系统捕获到交通灯信号：红灯限制', time: '11:22:05' },
    { id: 3, type: 'info', title: '网络链路', content: '主视觉 640x480 H.264 视频流已挂载完成', time: '11:45:00' },
  ]);

  const latestLog = logs[logs.length - 1];

  const lidarRef = useRef(null);

  // 模拟电池电压缓慢下降曲线
  useEffect(() => {
    const interval = setInterval(() => {
      setVoltageHistory(prev => {
        const lastVol = prev[prev.length - 1];
        const noise = (Math.random() - 0.2) * 0.005; 
        const drop = 0.002;
        let nextVol = lastVol - drop + noise;
        if (nextVol < 11.0) nextVol = 12.19; 
        return [...prev.slice(1), nextVol];
      });
    }, 1000); 
    return () => clearInterval(interval);
  }, []);

  // 生成用于预览的带编号的模拟图像 (SVG Data URI)
  const generateMockImage = (index, time) => {
    const hue = (index * 45) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="hsl(${hue}, 15%, 15%)"/><path d="M0,240 h640 M320,0 v480" stroke="hsl(${hue}, 30%, 30%)" stroke-width="2"/><text x="320" y="220" font-family="monospace" font-size="36" fill="#10b981" text-anchor="middle" dominant-baseline="middle">CAM_MAIN_CAP_${index}</text><text x="320" y="260" font-family="monospace" font-size="18" fill="#94a3b8" text-anchor="middle" dominant-baseline="middle">${time}</text><rect x="20" y="20" width="600" height="440" fill="none" stroke="#2b303b" stroke-width="6"/></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  };

  // 模型图片采集与定时器逻辑
  useEffect(() => {
    let timer;
    if (isCollecting) {
      timer = setInterval(() => {
        handleCapture(true);
      }, captureInterval * 1000);
    }
    return () => clearInterval(timer);
  }, [isCollecting, captureInterval]);

  const handleCapture = (auto = false) => {
    const time = new Date().toLocaleTimeString('en-US', { hour12: false });
    
    setCapturedImages(prev => {
      const newIdx = prev.length + 1;
      const newImg = { id: Date.now(), src: generateMockImage(newIdx, time), time: time };
      setCurrentPreviewIndex(newIdx - 1); // 自动指向最新一张
      return [...prev, newImg];
    });

    setFlashPreview(true);
    setTimeout(() => setFlashPreview(false), 150);
    
    if (!auto) {
      setLogs(prev => [...prev, { id: Date.now(), type: 'info', title: '数据采集', content: `已手动截取 1 张训练图像至 ${sessionName}`, time }]);
    }
  };

  const handleExport = () => {
    setIsExporting(true);
    setIsCollecting(false); 
    setTimeout(() => {
      setIsExporting(false);
      const time = new Date().toLocaleTimeString('en-US', { hour12: false });
      setLogs(prev => [...prev, { id: Date.now(), type: 'success', title: '数据集导出', content: `${sessionName} 共打包并下载 ${capturedImages.length} 张模型训练图像`, time }]);
      // 导出完成后清空队列
      setCapturedImages([]); 
      setCurrentPreviewIndex(0);
    }, 1500);
  };

  // 模拟雷达点云渲染
  useEffect(() => {
    const canvas = lidarRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let animationId;
    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      const centerX = w / 2;
      const centerY = h / 2;
      ctx.clearRect(0, 0, w, h);
      
      ctx.strokeStyle = '#2b303b';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.arc(centerX, centerY, (Math.min(w, h) / 9) * i, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.moveTo(centerX, 0); ctx.lineTo(centerX, h); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, centerY); ctx.lineTo(w, centerY); ctx.stroke();

      const time = Date.now() * 0.002;
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.4)';
      ctx.beginPath(); ctx.moveTo(centerX, centerY);
      ctx.lineTo(centerX + Math.cos(time) * (Math.min(w, h)/2.5), centerY + Math.sin(time) * (Math.min(w, h)/2.5));
      ctx.stroke();
      
      ctx.fillStyle = '#10b981';
      for (let i = 0; i < 25; i++) {
        const angle = (i / 25) * Math.PI * 2 + Math.sin(time * 0.1 + i);
        const dist = (Math.min(w, h) / 4) + Math.sin(i * 0.5) * 20;
        ctx.beginPath(); ctx.arc(centerX + Math.cos(angle) * dist, centerY + Math.sin(angle) * dist, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#94a3b8'; ctx.fillRect(centerX - 5, centerY - 8, 10, 16);
      animationId = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(animationId);
  }, []);

  const currentVol = voltageHistory[voltageHistory.length - 1];
  const volColor = currentVol > 11.6 ? '#10b981' : currentVol > 11.3 ? '#f59e0b' : '#f43f5e';

  return (
    <div className="h-screen flex flex-col bg-[#181b21] text-slate-300 overflow-hidden font-sans text-xs selection:bg-sky-500/30">
      
      {/* 顶部菜单栏 */}
      <header className="h-10 bg-[#1e222b] border-b border-[#2b303b] flex shrink-0 z-40">
        
        {/* 左侧区域 */}
        <div className="w-[280px] flex items-center px-3 border-r border-[#2b303b] shrink-0">
          <Server size={14} className="text-[#10b981] mr-2 shrink-0" />
          <h1 className="text-[13px] font-bold tracking-wide text-slate-200 flex items-center whitespace-nowrap">
            自动驾驶云控终端 
            <span className="text-[10px] text-slate-500 ml-1.5 font-normal border-l border-[#2b303b] pl-1.5">
              {MOCK_VERSION}
            </span>
          </h1>
        </div>

        {/* 中间区域 */}
        <div className="flex-1 flex items-center justify-end px-4 gap-5 text-[11px] font-mono text-slate-400 h-full overflow-hidden">
             <div className="flex items-center gap-1.5 whitespace-nowrap"><Radio size={12} className="text-slate-500" /> 网络延迟: <span className="text-slate-200">1.6ms</span></div>
             <div className="flex items-center gap-1.5 whitespace-nowrap"><ActivityIcon size={12} className="text-slate-500" /> 丢包率: <span className="text-slate-200">0.0%</span></div>
             <div className="flex items-center gap-3 border-l border-[#2b303b] pl-4 h-full whitespace-nowrap">
                <div className="flex items-center gap-1"><ArrowUpRight size={12} className="text-sky-500"/> <span className="text-slate-200">2.4 MB/s</span></div>
                <div className="flex items-center gap-1"><ArrowDownRight size={12} className="text-[#10b981]"/> <span className="text-slate-200">0.8 MB/s</span></div>
             </div>
        </div>

        {/* 右侧区域 */}
        <div className="w-[280px] flex items-center justify-between px-3 border-l border-[#2b303b] shrink-0 text-[11px] font-mono text-slate-400">
             <div className="flex items-center gap-1.5"><Wifi size={12} className="text-slate-500" /> 信号强度: <span className="text-slate-200">97%</span></div>
             <div className="flex items-center gap-2 bg-[#181b21] px-2.5 py-1 border border-[#2b303b] rounded-sm">
                <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-[#10b981]' : 'bg-rose-500'}`}></div>
                <span className={`font-bold ${isConnected ? 'text-[#10b981]' : 'text-rose-500'}`}>{isConnected ? '通信链路正常' : '设备已离线'}</span>
             </div>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        
        {/* 左侧面板 */}
        <aside className="w-[280px] border-r border-[#2b303b] bg-[#1e222b] flex flex-col shrink-0">
          
          {/* 面板 1: 核心遥测 */}
          <div className="flex flex-col border-b border-[#2b303b]">
            <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center px-3 text-[11px] font-bold text-slate-300">
               核心遥测数据
            </div>
            <div className="p-0 bg-[#1e222b]">
              <div className="flex flex-col px-4 py-2 border-b border-[#2b303b]/50">
                <div className="flex justify-between items-center mb-1.5">
                  <span className="text-slate-400">电池电压</span>
                  <span className="text-xs font-bold font-mono" style={{ color: volColor }}>{currentVol.toFixed(2)}V</span>
                </div>
                <div className="h-6 w-full">
                  <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="w-full h-full overflow-visible">
                    <defs>
                      <linearGradient id="volGradient" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor={volColor} stopOpacity="0.4"/>
                        <stop offset="100%" stopColor={volColor} stopOpacity="0"/>
                      </linearGradient>
                    </defs>
                    <polygon 
                      points={`0,30 ${voltageHistory.map((v, i) => {
                        const x = (i / 49) * 100;
                        const y = 30 - ((Math.max(11.0, Math.min(12.3, v)) - 11.0) / 1.3) * 30; 
                        return `${x},${y}`;
                      }).join(' ')} 100,30`} 
                      fill="url(#volGradient)" 
                    />
                    <polyline 
                      points={voltageHistory.map((v, i) => {
                        const x = (i / 49) * 100;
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
              </div>
              <div className="grid grid-cols-1 font-mono">
                <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">纵向速度 X</span><span className="text-slate-200">{telemetry.vel_x.toFixed(3)} m/s</span></div>
                <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">横向速度 Y</span><span className="text-slate-200">{telemetry.vel_y.toFixed(3)} m/s</span></div>
                <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">自旋角速 Z</span><span className="text-sky-400">{telemetry.vel_z.toFixed(3)} r/s</span></div>
                <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35] border-b border-[#2b303b]/50"><span className="text-slate-500">航向角 YAW</span><span className="text-amber-400">{telemetry.yaw}</span></div>
                <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">世界坐标 X</span><span className="text-slate-200">{telemetry.pos_x}</span></div>
                <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35] border-b border-[#2b303b]/50"><span className="text-slate-500">世界坐标 Y</span><span className="text-slate-200">{telemetry.pos_y}</span></div>
                <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">IMU 角速 Z</span><span className="text-slate-300">{telemetry.imu_gz} rad/s</span></div>
                <div className="flex justify-between px-4 py-1.5 hover:bg-[#252a35]"><span className="text-slate-500">IMU 加速 X</span><span className="text-slate-300">{telemetry.imu_ax} m/s²</span></div>
              </div>
            </div>
          </div>

          {/* 面板 2: 话题状态 */}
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
                    <div className="flex justify-between text-[10px] text-slate-500 font-mono">
                      <span>刷新: {topic.lastUpdate}</span>
                      <span>延迟: {topic.latency}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>

        {/* 中央主窗 */}
        <main className="flex-1 flex flex-row bg-[#0f1115] min-h-0">
          
          <div className="w-[35%] min-w-[320px] max-w-[480px] flex flex-col border-r border-[#2b303b] shrink-0">
            {/* 深度图 */}
            <div className="flex-1 flex flex-col border-b border-[#2b303b] bg-[#181b21]">
               <div className="h-8 bg-[#1e222b] border-b border-[#2b303b] flex items-center px-3 text-[11px] text-slate-300 shrink-0 gap-2">
                 <Zap size={12} className="text-slate-500" /> 深度感知节点 (CAM_DEPTH)
               </div>
               <div className="flex-1 p-3 flex items-center justify-center overflow-hidden">
                 <div className="aspect-[4/3] w-full max-h-full bg-[#0a0c0f] border border-[#2b303b] flex items-center justify-center relative shadow-sm">
                   <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI4IiBoZWlnaHQ9IjgiPgo8cmVjdCB3aWR0aD0iOCIgaGVpZ2h0PSI4IiBmaWxsPSIjMGEwYzBmIj48L3JlY3Q+CjxwYXRoIGQ9Ik0wIDBMOCA4Wk04IDBMMCA4WiIgc3Ryb2tlPSIjMTgxYjIxIiBzdHJva2Utd2lkdGg9IjEiPjwvcGF0aD4KPC9zdmc+')] opacity-80"></div>
                   <span className="text-slate-600 font-mono text-xs tracking-widest relative z-10">信号未接入</span>
                 </div>
               </div>
            </div>

            {/* 激光雷达 */}
            <div className="flex-1 flex flex-col bg-[#181b21]">
               <div className="h-8 bg-[#1e222b] border-b border-[#2b303b] flex items-center px-3 text-[11px] text-slate-300 shrink-0 gap-2">
                 <Compass size={12} className="text-slate-500" /> 激光雷达点云 (LIDAR_2D)
               </div>
               <div className="flex-1 p-3 flex items-center justify-center overflow-hidden">
                 <div className="aspect-[4/3] w-full max-h-full bg-[#0a0c0f] border border-[#2b303b] flex items-center justify-center relative shadow-sm">
                    <canvas ref={lidarRef} width={640} height={480} className="w-full h-full object-contain" />
                 </div>
               </div>
            </div>
          </div>

          <div className="flex-1 flex flex-col bg-[#181b21] min-w-0">
             <div className="h-8 bg-[#1e222b] border-b border-[#2b303b] flex items-center px-4 text-[11px] text-slate-300 shrink-0 justify-between">
                <div className="flex items-center gap-2"><PlaySquare size={12} className="text-slate-500" /> 主视觉 AI 融合流 (CAM_MAIN)</div>
                <div className="flex gap-4 font-mono text-[10px] text-slate-500">
                  <span>分辨率: 640x480</span>
                  <span className="text-[#10b981]">帧率: 30</span>
                </div>
             </div>
             <div className="flex-1 p-4 flex items-center justify-center overflow-hidden">
                <div className="aspect-[4/3] w-full max-h-full bg-[#0a0c0f] border border-[#2b303b] relative overflow-hidden flex items-center justify-center shadow-lg">
                   <div className="absolute inset-0 flex flex-col items-center justify-center text-[#2b303b]">
                       <Crosshair size={48} className="mb-4 stroke-1" />
                       <span className="text-xs font-mono tracking-widest text-slate-600">AI_PERCEPTION_ACTIVE</span>
                   </div>

                   <div className="absolute top-4 left-4 border border-[#10b981]/50 bg-[#0a0c0f]/80 px-2 py-1 flex items-center gap-2">
                      <div className="w-1.5 h-1.5 bg-[#10b981]"></div>
                      <span className="text-[11px] font-mono text-[#10b981]">目标检测: 交通灯 (红灯) [0.96]</span>
                   </div>
                   
                   <div className="absolute bottom-6 left-1/2 -translate-x-1/2 border border-[#2b303b] bg-[#0a0c0f]/90 px-4 py-1.5 flex gap-6 whitespace-nowrap">
                     <div className="text-[11px] font-mono text-slate-400">纵向线速: <span className="text-sky-400 font-bold">{telemetry.vel_x.toFixed(2)} m/s</span></div>
                     <div className="w-px h-3 bg-[#2b303b] self-center"></div>
                     <div className="text-[11px] font-mono text-slate-400">中心角速: <span className="text-sky-400 font-bold">{telemetry.vel_z.toFixed(2)} r/s</span></div>
                   </div>
                </div>
             </div>
          </div>
        </main>

        {/* 右侧面板：控制与配置 */}
        <aside className="w-[280px] bg-[#1e222b] border-l border-[#2b303b] flex flex-col shrink-0 overflow-y-auto custom-scrollbar">
          
          <div className="p-3 border-b border-[#2b303b] bg-[#181b21] shrink-0">
            <div className="flex border border-[#2b303b] bg-[#0f1115] rounded-sm p-0.5">
              <button 
                onClick={() => setDriveMode('auto')}
                className={`flex-1 flex items-center justify-center gap-2 py-1.5 text-[11px] font-bold transition-colors rounded-sm ${driveMode === 'auto' ? 'bg-[#2b303b] text-white shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
              >
                自动驾驶
              </button>
              <button 
                onClick={() => setDriveMode('takeover')}
                className={`flex-1 flex items-center justify-center gap-2 py-1.5 text-[11px] font-bold transition-colors rounded-sm ${driveMode === 'takeover' ? 'bg-[#10b981] text-black shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
              >
                人工接管
              </button>
            </div>
          </div>

          <div className="flex flex-col border-b border-[#2b303b] shrink-0">
             <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center px-3 text-[11px] font-bold text-slate-300">
                实时运动学状态
             </div>
             <div className="p-3 bg-[#1e222b]">
                <div className="flex flex-col gap-1.5">
                   {getMotionStatus().map((status, index) => (
                     <div key={index} className={`flex items-center gap-3 bg-[#181b21] border border-[#2b303b] px-3 py-2 rounded-sm border-l-2 ${status.border} ${status.color}`}>
                       <status.icon size={16} style={{ transform: status.rotate ? `rotate(${status.rotate}deg)` : 'none' }} className="shrink-0" />
                       <span className="text-xs font-bold tracking-wide">{status.label}</span>
                     </div>
                   ))}
                </div>
             </div>
          </div>

          <div className="flex flex-col border-b border-[#2b303b] shrink-0">
             <div className="h-8 bg-[#252a35] border-b border-[#2b303b] flex items-center px-3 text-[11px] font-bold text-slate-300">
                动力学阈值配置
             </div>
             <div className="p-0 bg-[#1e222b]">
                <div className="grid grid-cols-1 text-[11px] font-mono">
                   <div className="flex justify-between items-center px-4 py-2 border-b border-[#2b303b]/50 hover:bg-[#252a35]"><span className="text-slate-400">最大纵向速度</span><span className="text-slate-200">{config.forwardSpeed} m/s</span></div>
                   <div className="flex justify-between items-center px-4 py-2 border-b border-[#2b303b]/50 hover:bg-[#252a35]"><span className="text-slate-400">最大横向速度</span><span className="text-slate-200">{config.lateralSpeed} m/s</span></div>
                   <div className="flex justify-between items-center px-4 py-2 border-b border-[#2b303b]/50 hover:bg-[#252a35]"><span className="text-slate-400">最大旋转角速</span><span className="text-slate-200">{config.rotationSpeed} r/s</span></div>
                   <div className="flex justify-between items-center px-4 py-2 hover:bg-[#252a35]"><span className="text-slate-400">加速倍率</span><span className="text-sky-400 font-bold">x{config.acceleration}</span></div>
                </div>
             </div>
          </div>

          <div className="p-3 grid grid-cols-2 gap-2 border-b border-[#2b303b] shrink-0">
            <button onClick={() => setShowManual(true)} className="flex items-center justify-center gap-2 py-2 bg-[#252a35] hover:bg-[#2b303b] text-slate-300 border border-[#373e4b] rounded-sm text-[11px] transition-colors"><BookOpen size={12} className="text-sky-400" /> 操作手册</button>
            <button onClick={() => setShowSettings(true)} className="flex items-center justify-center gap-2 py-2 bg-[#252a35] hover:bg-[#2b303b] text-slate-300 border border-[#373e4b] rounded-sm text-[11px] transition-colors"><Settings size={12} className="text-[#10b981]" /> 系统配置</button>
          </div>

          {/* 模型训练数据采集模块 (升级带大画廊预览功能) */}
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
                  <input type="text" value={sessionName} onChange={(e) => setSessionName(e.target.value)} className="bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-300 outline-none focus:border-sky-500 transition-colors" />
               </div>
               
               <div className="flex gap-2">
                 <div className="flex flex-col gap-1 text-[10px] w-16">
                    <span className="text-slate-500">间隔 (秒)</span>
                    <input type="number" min="1" value={captureInterval} onChange={(e) => setCaptureInterval(Number(e.target.value))} className="bg-[#181b21] border border-[#2b303b] rounded-sm px-2 py-1.5 text-slate-300 outline-none focus:border-sky-500 transition-colors" />
                 </div>
                 <div className="flex-1 flex items-end gap-1.5">
                    <button onClick={() => handleCapture(false)} className="flex-1 py-1.5 bg-[#252a35] hover:bg-[#2b303b] border border-[#373e4b] rounded-sm text-[10px] text-slate-300 transition-colors whitespace-nowrap">单次截图</button>
                    {isCollecting ? (
                      <button onClick={() => setIsCollecting(false)} className="flex-1 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-sm text-[10px] text-rose-500 transition-colors whitespace-nowrap">停止定时</button>
                    ) : (
                      <button onClick={() => setIsCollecting(true)} className="flex-1 py-1.5 bg-[#10b981]/10 hover:bg-[#10b981]/20 border border-[#10b981]/30 rounded-sm text-[10px] text-[#10b981] transition-colors whitespace-nowrap">开始定时</button>
                    )}
                 </div>
               </div>

               {/* 打包与状态栏 */}
               <div className="pt-2 border-t border-[#2b303b] flex items-center justify-between">
                  <div className="flex flex-col text-[10px] leading-tight">
                    <span className="text-slate-500">已保存图像</span>
                    <div className="flex items-baseline gap-1 mt-0.5">
                       <span className="text-[#10b981] font-mono font-bold text-sm">{capturedImages.length}</span>
                       <span className="text-slate-600 scale-90">张</span>
                    </div>
                  </div>
                  <button 
                    onClick={handleExport} 
                    disabled={capturedImages.length === 0 || isExporting} 
                    className={`px-3 py-2 border rounded-sm text-[10px] font-bold flex items-center justify-center gap-1.5 transition-colors ${capturedImages.length === 0 ? 'bg-[#181b21] border-[#2b303b] text-slate-600 cursor-not-allowed' : 'bg-sky-500/10 hover:bg-sky-500/20 border-sky-500/30 text-sky-400'}`}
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
                       src={capturedImages[currentPreviewIndex].src} 
                       alt="preview" 
                       className="w-full h-full object-cover cursor-pointer hover:opacity-80 transition-opacity" 
                       onClick={() => setShowImagePreviewModal(true)} 
                     />
                     {/* 悬浮切换控件 */}
                     <div className="absolute inset-0 flex justify-between items-center px-1 pointer-events-none">
                       <button 
                         onClick={(e) => { e.stopPropagation(); setCurrentPreviewIndex(prev => Math.max(0, prev - 1))}} 
                         disabled={currentPreviewIndex === 0} 
                         className="p-1 bg-black/60 border border-white/10 rounded text-white disabled:opacity-0 pointer-events-auto hover:bg-black/80 transition-colors"
                       >
                         <ChevronLeft size={16} />
                       </button>
                       <button 
                         onClick={(e) => { e.stopPropagation(); setCurrentPreviewIndex(prev => Math.min(capturedImages.length - 1, prev + 1))}} 
                         disabled={currentPreviewIndex === capturedImages.length - 1} 
                         className="p-1 bg-black/60 border border-white/10 rounded text-white disabled:opacity-0 pointer-events-auto hover:bg-black/80 transition-colors"
                       >
                         <ChevronRight size={16} />
                       </button>
                     </div>
                     {/* 序列标签 */}
                     <div className="absolute bottom-1.5 right-1.5 bg-black/70 px-2 py-0.5 rounded text-[9px] font-mono text-slate-300 pointer-events-none border border-white/10 shadow-sm">
                       {currentPreviewIndex + 1} / {capturedImages.length}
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
             <button onClick={() => setShowLightSettings(true)} className="w-full py-2 bg-[#181b21] hover:bg-[#252a35] border border-[#2b303b] rounded-sm text-[11px] flex items-center justify-center gap-2 text-slate-300 transition-colors">
                <Sun size={12} className="text-amber-400"/> 灯光系统控制
             </button>
             <button className="w-full py-2 bg-[#181b21] hover:bg-[#252a35] border border-[#2b303b] rounded-sm text-[11px] flex items-center justify-center gap-2 text-slate-300 transition-colors">
                <ActivityIcon size={12} className="text-sky-400"/> IMU 传感器校准
             </button>
             <button className="w-full py-2 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 rounded-sm text-[11px] flex items-center justify-center gap-2 text-rose-500 transition-colors">
                <AlertTriangle size={12}/> 警报器测试
             </button>
          </div>
        </aside>
      </div>

      {/* 底部状态栏 */}
      <footer className="h-7 bg-[#1e222b] border-t border-[#2b303b] flex items-center justify-between shrink-0 z-40 text-[11px] overflow-hidden">
        <div className="flex-1 flex items-center truncate h-full">
           {latestLog && (
             <button 
               onClick={() => setShowLogsModal(true)} 
               className="flex items-center gap-2 px-3 h-full hover:bg-[#252a35] transition-colors max-w-full truncate text-left border-r border-[#2b303b]"
             >
                <List size={12} className="text-slate-500 shrink-0" />
                <span className="truncate text-slate-400">
                  <span className="text-slate-500 mr-2 font-mono">[{latestLog.time}]</span>
                  <span className="text-slate-300 mr-1">[{latestLog.title}]</span> 
                  {latestLog.content}
                </span>
             </button>
           )}
        </div>

        <div className="flex h-full items-center shrink-0 font-mono">
           {[
             { icon: MapPin, label: "IP", value: "10.0.0.132" },
             { icon: Layers, label: "内存", value: "30.3%" },
             { icon: Database, label: "磁盘", value: "10.3%" },
             { icon: Cpu, label: "CPU", value: "60.9%" },
             { icon: Thermometer, label: "温度", value: "53.8°C" },
           ].map((item, idx) => (
             <div key={idx} className="flex items-center gap-1.5 h-full px-3 border-l border-[#2b303b]">
               <item.icon size={11} className="text-slate-500" />
               <span className="text-slate-500">{item.label}:</span>
               <span className="text-slate-300">{item.value}</span>
             </div>
           ))}
           <div className="flex items-center h-full px-3 border-l border-[#2b303b] bg-[#181b21] text-slate-400 gap-3">
              <span>设备: ORIN_NANO_NODE_01</span>
              <a href="https://github.com" target="_blank" rel="noreferrer" className="flex items-center hover:text-white transition-colors" title="访问 GitHub 开源仓库">
                 <Github size={14} className="text-slate-500 hover:text-white transition-colors" />
              </a>
           </div>
        </div>
      </footer>

      {/* 模态框组 */}
      {showLogsModal && (
        <div className="absolute inset-0 z-[100] flex items-center justify-center bg-[#0a0c0f]/80 p-4">
          <div className="w-[600px] max-h-[80vh] flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl">
            <div className="h-9 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
              <span className="text-[11px] font-bold text-slate-200 flex items-center gap-2">系统日志控制台 (system_logs)</span>
              <button onClick={() => setShowLogsModal(false)} className="text-slate-500 hover:text-white transition-colors"><X size={14}/></button>
            </div>
            <div className="flex-1 overflow-y-auto custom-scrollbar p-0 bg-[#181b21]">
              {logs.slice().reverse().map(log => (
                <div key={log.id} className="p-2 border-b border-[#2b303b]/50 last:border-0 hover:bg-[#1e222b] flex gap-3 text-[11px]">
                  <span className="text-slate-500 shrink-0 font-mono">[{log.time}]</span>
                  <span className={`shrink-0 font-bold w-16 ${log.type === 'warning' ? 'text-amber-400' : log.type === 'success' ? 'text-[#10b981]' : 'text-sky-400'}`}>
                    [{log.title}]
                  </span>
                  <span className="text-slate-300">{log.content}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 新增：大屏图像全览模态框 */}
      {showImagePreviewModal && capturedImages.length > 0 && (
        <div className="absolute inset-0 z-[110] flex items-center justify-center bg-[#0a0c0f]/90 p-10 backdrop-blur-sm">
          <div className="flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl w-full max-w-4xl max-h-full">
            <div className="h-10 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
              <span className="text-[12px] font-bold text-slate-200 flex items-center gap-2">
                <ImageIcon size={14} className="text-sky-400"/> 图像详情预览 - [采集时间: {capturedImages[currentPreviewIndex].time}]
              </span>
              <button onClick={() => setShowImagePreviewModal(false)} className="text-slate-500 hover:text-white transition-colors"><X size={16}/></button>
            </div>
            <div className="flex-1 p-4 bg-[#181b21] flex items-center justify-center relative min-h-0">
               <img src={capturedImages[currentPreviewIndex].src} alt="Full Preview" className="max-w-full max-h-full object-contain border border-[#2b303b] shadow-lg" />
               
               {/* 模态框内的悬浮切换控件 */}
               <button onClick={() => setCurrentPreviewIndex(prev => Math.max(0, prev - 1))} disabled={currentPreviewIndex === 0} className="absolute left-6 top-1/2 -translate-y-1/2 p-3 bg-[#1e222b]/80 hover:bg-[#252a35] border border-[#2b303b] rounded-full text-white disabled:opacity-30 disabled:hover:bg-[#1e222b]/80 transition-colors shadow-lg"><ChevronLeft size={24} /></button>
               <button onClick={() => setCurrentPreviewIndex(prev => Math.min(capturedImages.length - 1, prev + 1))} disabled={currentPreviewIndex === capturedImages.length - 1} className="absolute right-6 top-1/2 -translate-y-1/2 p-3 bg-[#1e222b]/80 hover:bg-[#252a35] border border-[#2b303b] rounded-full text-white disabled:opacity-30 disabled:hover:bg-[#1e222b]/80 transition-colors shadow-lg"><ChevronRight size={24} /></button>
            </div>
            <div className="h-10 bg-[#1e222b] border-t border-[#2b303b] flex items-center justify-center text-[12px] font-mono text-slate-400 shrink-0">
               当前查看序列帧: <span className="text-[#10b981] font-bold ml-2 mr-1">{currentPreviewIndex + 1}</span> / {capturedImages.length}
            </div>
          </div>
        </div>
      )}

      {showManual && (
        <div className="absolute inset-0 z-[100] flex items-center justify-center bg-[#0a0c0f]/80 p-4">
          <div className="w-[480px] flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl">
            <div className="h-9 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
              <span className="text-[11px] font-bold text-slate-200 flex items-center gap-2">操作员接管手册</span>
              <button onClick={() => setShowManual(false)} className="text-slate-500 hover:text-white transition-colors"><X size={14}/></button>
            </div>
            <div className="p-6 space-y-4 text-xs text-slate-300">
               <div className="border border-[#2b303b] bg-[#181b21] p-0 rounded-sm">
                  <div className="flex justify-between border-b border-[#2b303b] px-4 py-2"><span>[W / S] 键</span><span className="text-[#10b981]">纵向移动 (前进/后退)</span></div>
                  <div className="flex justify-between border-b border-[#2b303b] px-4 py-2"><span>[A / D] 键</span><span className="text-[#10b981]">横向移动 (左平移/右平移)</span></div>
                  <div className="flex justify-between border-b border-[#2b303b] px-4 py-2"><span>[Q / E] 键</span><span className="text-[#10b981]">中心旋转 (左自旋/右自旋)</span></div>
                  <div className="flex justify-between px-4 py-2"><span>[Shift] 键长按</span><span className="text-sky-400">启用加速倍率</span></div>
               </div>
            </div>
          </div>
        </div>
      )}

      {showSettings && (
        <div className="absolute inset-0 z-[100] flex items-center justify-center bg-[#0a0c0f]/80 p-4">
          <div className="w-[400px] flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl">
            <div className="h-9 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
              <span className="text-[11px] font-bold text-slate-200 flex items-center gap-2">动力学参数配置</span>
              <button onClick={() => setShowSettings(false)} className="text-slate-500 hover:text-white transition-colors"><X size={14}/></button>
            </div>
            <div className="p-5 space-y-4 bg-[#181b21]">
               {[
                 { label: "最大纵向速度 (m/s)", key: "forwardSpeed", max: 2.0 },
                 { label: "最大横向速度 (m/s)", key: "lateralSpeed", max: 2.0 },
                 { label: "最大旋转角速 (r/s)", key: "rotationSpeed", max: 5.0 },
                 { label: "加速倍乘系数", key: "acceleration", max: 4.0 },
               ].map(item => (
                 <div key={item.key} className="flex flex-col gap-2">
                    <div className="flex justify-between text-[11px] text-slate-400">
                       <span>{item.label}</span>
                       <span className="text-[#10b981] font-mono">{config[item.key]}</span>
                    </div>
                    <input type="range" min="0.05" max={item.max} step="0.05" value={config[item.key]} onChange={(e) => setConfig({...config, [item.key]: parseFloat(e.target.value)})} className="w-full h-1 bg-[#2b303b] appearance-none cursor-pointer sharp-range rounded-sm" />
                 </div>
               ))}
               <button onClick={() => setShowSettings(false)} className="w-full mt-6 py-2 bg-[#252a35] hover:bg-[#10b981] text-slate-200 hover:text-black border border-[#373e4b] hover:border-[#10b981] rounded-sm font-bold text-[11px] transition-colors">应用并写入参数</button>
            </div>
          </div>
        </div>
      )}

      {showLightSettings && (
        <div className="absolute inset-0 z-[100] flex items-center justify-center bg-[#0a0c0f]/80 p-4">
          <div className="w-[360px] flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl">
            <div className="h-9 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
              <span className="text-[11px] font-bold text-slate-200 flex items-center gap-2">车体灯光系统控制</span>
              <button onClick={() => setShowLightSettings(false)} className="text-slate-500 hover:text-white transition-colors"><X size={14}/></button>
            </div>
            <div className="p-5 space-y-5 bg-[#181b21]">
               <div className="space-y-2">
                  <label className="text-[11px] text-slate-400">工作模式</label>
                  <select 
                    value={lightConfig.mode}
                    onChange={(e) => setLightConfig({...lightConfig, mode: e.target.value})}
                    className="w-full bg-[#1e222b] border border-[#2b303b] rounded-sm p-2 text-[11px] text-slate-200 outline-none"
                  >
                    <option>静态常亮</option>
                    <option>呼吸渐变</option>
                    <option>流水循环</option>
                    <option>警示频闪</option>
                  </select>
               </div>
               
               <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-[11px] text-slate-400">占空比亮度 (0-255)</label>
                    <input type="number" min="0" max="255" value={lightConfig.brightness} onChange={(e) => setLightConfig({...lightConfig, brightness: parseInt(e.target.value)})} className="w-full bg-[#1e222b] border border-[#2b303b] rounded-sm p-2 text-[11px] font-mono text-slate-200 outline-none" />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[11px] text-slate-400">基准色彩</label>
                    <div className="flex gap-2 items-center bg-[#1e222b] border border-[#2b303b] rounded-sm p-1 px-2">
                       <input type="color" value={lightConfig.color} onChange={(e) => setLightConfig({...lightConfig, color: e.target.value})} className="h-5 w-8 bg-transparent cursor-pointer flex-shrink-0 appearance-none border-none p-0 color-picker-pro" />
                       <span className="text-[11px] font-mono text-slate-300">{lightConfig.color.toUpperCase()}</span>
                    </div>
                  </div>
               </div>
               <button onClick={() => setShowLightSettings(false)} className="w-full mt-4 py-2 bg-[#252a35] hover:bg-sky-500 text-slate-200 hover:text-black border border-[#373e4b] hover:border-sky-500 rounded-sm font-bold text-[11px] transition-colors">同步至下位机</button>
            </div>
          </div>
        </div>
      )}

      <style dangerouslySetInnerHTML={{ __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 4px; height: 4px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #373e4b; border-radius: 0; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #4b5563; }
        .sharp-range::-webkit-slider-thumb { -webkit-appearance: none; height: 12px; width: 6px; background: #10b981; cursor: pointer; border-radius: 1px; }
        .sharp-range::-moz-range-thumb { height: 12px; width: 6px; background: #10b981; cursor: pointer; border-radius: 1px; border: none; }
        .color-picker-pro::-webkit-color-swatch-wrapper { padding: 0; }
        .color-picker-pro::-webkit-color-swatch { border: none; border-radius: 2px; }
      `}} />
    </div>
  );
};

export default App;