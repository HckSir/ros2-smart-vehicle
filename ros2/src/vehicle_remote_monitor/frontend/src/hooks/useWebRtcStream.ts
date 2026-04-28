import { useEffect, useRef, useState } from "react";

type UseWebRtcStreamOptions = {
  endpoint: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  label: string;
};

export function useWebRtcStream({ endpoint, videoRef, label }: UseWebRtcStreamOptions) {
  const [error, setError] = useState<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let disposed = false;
    let pc: RTCPeerConnection | null = null;
    let stream: MediaStream | null = null;

    const clearReconnectTimer = () => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimerRef.current) {
        return;
      }
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        void connect();
      }, 2000);
    };

    const cleanup = async () => {
      clearReconnectTimer();
      if (pc) {
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.oniceconnectionstatechange = null;
        await pc.close();
        pc = null;
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const connect = async () => {
      await cleanup();
      if (disposed) {
        return;
      }

      const PeerConnectionCtor = getPeerConnectionConstructor();
      if (!PeerConnectionCtor) {
        setError(`${label} 视频不支持当前浏览器`);
        return;
      }

      const nextPc = new PeerConnectionCtor({
        bundlePolicy: "max-bundle",
        iceServers: [],
      });
      pc = nextPc;

      try {
        nextPc.addTransceiver("video", { direction: "recvonly" });
        nextPc.ontrack = (event) => {
          const [remoteStream] = event.streams;
          stream = remoteStream ?? new MediaStream([event.track]);
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            void videoRef.current.play().catch(() => undefined);
          }
          setError(null);
        };

        nextPc.onconnectionstatechange = () => {
          const state = nextPc.connectionState;
          if (state === "failed" || state === "disconnected" || state === "closed") {
            setError(`${label} 视频重连中`);
            scheduleReconnect();
          }
        };

        nextPc.oniceconnectionstatechange = () => {
          const state = nextPc.iceConnectionState;
          if (state === "failed" || state === "disconnected" || state === "closed") {
            setError(`${label} 视频重连中`);
            scheduleReconnect();
          }
        };

        const offer = await nextPc.createOffer();
        await nextPc.setLocalDescription(offer);
        await waitForIceGatheringComplete(nextPc);

        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sdp: offer.sdp,
            type: offer.type,
          }),
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const answer = await response.json();
        await nextPc.setRemoteDescription(answer);
        setError(null);
      } catch {
        setError(`${label} 视频不可用`);
        scheduleReconnect();
      }
    };

    void connect();

    return () => {
      disposed = true;
      void cleanup();
    };
  }, [endpoint, label, videoRef]);

  return error;
}

async function waitForIceGatheringComplete(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") {
    return;
  }

  await new Promise<void>((resolve) => {
    const handleStateChange = () => {
      if (pc.iceGatheringState === "complete") {
        pc.removeEventListener("icegatheringstatechange", handleStateChange);
        resolve();
      }
    };

    pc.addEventListener("icegatheringstatechange", handleStateChange);
  });
}

type PeerConnectionConstructor = new (
  configuration?: RTCConfiguration,
) => RTCPeerConnection;

function getPeerConnectionConstructor(): PeerConnectionConstructor | null {
  const browserWindow = window as Window & {
    RTCPeerConnection?: PeerConnectionConstructor;
    webkitRTCPeerConnection?: PeerConnectionConstructor;
    mozRTCPeerConnection?: PeerConnectionConstructor;
  };

  return (
    browserWindow.RTCPeerConnection ??
    browserWindow.webkitRTCPeerConnection ??
    browserWindow.mozRTCPeerConnection ??
    null
  );
}
