import { ChevronLeft, ChevronRight, Image as ImageIcon, X } from "lucide-react";

type CapturedImage = {
  filename: string;
  url: string;
};

type ImagePreviewModalProps = {
  images: CapturedImage[];
  currentIndex: number;
  onSetIndex: (index: number) => void;
  onClose: () => void;
};

export function ImagePreviewModal({ images, currentIndex, onSetIndex, onClose }: ImagePreviewModalProps) {
  if (images.length === 0) return null;

  const safeIndex = Math.max(0, Math.min(currentIndex, images.length - 1));
  const current = images[safeIndex];

  return (
    <div className="absolute inset-0 z-[110] flex items-center justify-center bg-[#0a0c0f]/90 p-10 backdrop-blur-sm">
      <div className="flex flex-col bg-[#1e222b] border border-[#2b303b] rounded-sm shadow-2xl w-full max-w-4xl max-h-full">
        <div className="h-10 bg-[#252a35] border-b border-[#2b303b] flex justify-between items-center px-4 shrink-0 cursor-default">
          <span className="text-[12px] font-bold text-slate-200 flex items-center gap-2">
            <ImageIcon size={14} className="text-sky-400"/> 图像详情预览 - [{current.filename}]
          </span>
          <button onClick={onClose} className="text-slate-500 hover:text-white transition-colors"><X size={16}/></button>
        </div>
        <div className="flex-1 p-4 bg-[#181b21] flex items-center justify-center relative min-h-0" style={{ minHeight: "400px" }}>
          <img src={current.url} alt="Full Preview" className="max-w-full max-h-full object-contain border border-[#2b303b] shadow-lg" />

          <button
            onClick={() => onSetIndex(Math.max(0, safeIndex - 1))}
            disabled={safeIndex === 0}
            className="absolute left-6 top-1/2 -translate-y-1/2 p-3 bg-[#1e222b]/80 hover:bg-[#252a35] border border-[#2b303b] rounded-full text-white disabled:opacity-30 disabled:hover:bg-[#1e222b]/80 transition-colors shadow-lg"
          >
            <ChevronLeft size={24} />
          </button>
          <button
            onClick={() => onSetIndex(Math.min(images.length - 1, safeIndex + 1))}
            disabled={safeIndex === images.length - 1}
            className="absolute right-6 top-1/2 -translate-y-1/2 p-3 bg-[#1e222b]/80 hover:bg-[#252a35] border border-[#2b303b] rounded-full text-white disabled:opacity-30 disabled:hover:bg-[#1e222b]/80 transition-colors shadow-lg"
          >
            <ChevronRight size={24} />
          </button>
        </div>
        <div className="h-10 bg-[#1e222b] border-t border-[#2b303b] flex items-center justify-center text-[12px] font-mono text-slate-400 shrink-0">
          当前查看序列帧: <span className="text-[#10b981] font-bold ml-2 mr-1">{safeIndex + 1}</span> / {images.length}
        </div>
      </div>
    </div>
  );
}
