import { useEffect, useState } from "react";
import { COLOR_STREAM_FALLBACK_FPS, FPS_IDLE_RESET_MS } from "../constants";

type VideoFrameCallback = (now: number, metadata: { presentedFrames?: number }) => void;

type VideoWithFrameCallback = HTMLVideoElement & {
  requestVideoFrameCallback?: (callback: VideoFrameCallback) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

export function useVideoFps(
  videoRef: React.RefObject<HTMLVideoElement | null>,
  enabled: boolean,
): string {
  const [fpsText, setFpsText] = useState("-- FPS");

  useEffect(() => {
    if (!enabled) {
      setFpsText("-- FPS");
      return;
    }

    const video = videoRef.current as VideoWithFrameCallback | null;
    if (!video) {
      setFpsText("-- FPS");
      return;
    }

    let rafId = 0;
    let callbackId = 0;
    let frameTimes: number[] = [];
    let lastPresentedFrames = -1;
    let lastChangeAt = 0;

    const updateFps = (now: number) => {
      frameTimes = [...frameTimes, now].filter((item) => now - item <= 1000);
      setFpsText(`${Math.max(1, Math.round(frameTimes.length))} FPS`);
    };

    if (typeof video.requestVideoFrameCallback === "function") {
      const onFrame: VideoFrameCallback = (now, metadata) => {
        const presentedFrames = metadata.presentedFrames ?? lastPresentedFrames + 1;
        if (presentedFrames !== lastPresentedFrames) {
          lastPresentedFrames = presentedFrames;
          lastChangeAt = now;
          updateFps(now);
        } else if (lastChangeAt && now - lastChangeAt > FPS_IDLE_RESET_MS) {
          frameTimes = [];
          setFpsText("-- FPS");
        }
        callbackId = video.requestVideoFrameCallback?.(onFrame) ?? 0;
      };

      callbackId = video.requestVideoFrameCallback(onFrame);
      return () => {
        if (callbackId && typeof video.cancelVideoFrameCallback === "function") {
          video.cancelVideoFrameCallback(callbackId);
        }
      };
    }

    let lastDecodedFrames = -1;
    const tick = () => {
      const current = videoRef.current;
      if (current) {
        const quality = current.getVideoPlaybackQuality?.();
        const decodedFrames = quality?.totalVideoFrames ?? -1;
        const now = performance.now();
        if (decodedFrames !== -1 && decodedFrames !== lastDecodedFrames) {
          lastDecodedFrames = decodedFrames;
          lastChangeAt = now;
          updateFps(now);
        } else if (lastChangeAt && now - lastChangeAt > FPS_IDLE_RESET_MS) {
          frameTimes = [];
          setFpsText("-- FPS");
        }
      } else {
        setFpsText(`${COLOR_STREAM_FALLBACK_FPS} FPS`);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [enabled, videoRef]);

  return fpsText;
}
