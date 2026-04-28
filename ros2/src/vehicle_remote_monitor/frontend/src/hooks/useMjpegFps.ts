import { useEffect, useState } from "react";
import { COLOR_STREAM_FALLBACK_FPS, FPS_IDLE_RESET_MS } from "../constants";

export function useMjpegFps(
  imageRef: React.RefObject<HTMLImageElement>,
  enabled: boolean,
): string {
  const [fpsText, setFpsText] = useState("-- FPS");

  useEffect(() => {
    if (!enabled) {
      setFpsText("-- FPS");
      return;
    }

    const image = imageRef.current;
    if (!image) {
      setFpsText("-- FPS");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = 8;
    canvas.height = 8;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      setFpsText(`${COLOR_STREAM_FALLBACK_FPS} FPS`);
      return;
    }

    let frameId = 0;
    let lastHash = "";
    let lastChangeAt = 0;
    let frameTimes: number[] = [];

    const tick = () => {
      const current = imageRef.current;
      if (!current || !current.complete || !current.naturalWidth || !current.naturalHeight) {
        frameId = window.requestAnimationFrame(tick);
        return;
      }

      try {
        context.drawImage(current, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let hash = 2166136261;
        for (let idx = 0; idx < pixels.length; idx += 16) {
          hash ^= pixels[idx];
          hash = Math.imul(hash, 16777619);
          hash ^= pixels[idx + 1];
          hash = Math.imul(hash, 16777619);
          hash ^= pixels[idx + 2];
          hash = Math.imul(hash, 16777619);
        }
        const nextHash = String(hash >>> 0);
        const now = performance.now();

        if (nextHash !== lastHash) {
          lastHash = nextHash;
          lastChangeAt = now;
          frameTimes = [...frameTimes, now].filter((item) => now - item <= 1000);
          setFpsText(`${Math.max(1, Math.round(frameTimes.length))} FPS`);
        } else if (lastChangeAt && now - lastChangeAt > FPS_IDLE_RESET_MS) {
          frameTimes = [];
          setFpsText("-- FPS");
        }
      } catch {
        setFpsText(`${COLOR_STREAM_FALLBACK_FPS} FPS`);
      }

      frameId = window.requestAnimationFrame(tick);
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [enabled, imageRef]);

  return fpsText;
}
