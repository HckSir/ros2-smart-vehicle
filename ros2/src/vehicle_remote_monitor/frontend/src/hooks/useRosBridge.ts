import { useCallback, useEffect, useRef, useState } from "react";
import type { BridgeState, PendingCall, ServiceResponse } from "../types";
import { asBoolean, asRecord, asString } from "../utils";
import { BEEP_TOPIC, BRIDGE_URL, CMD_VEL_TOPIC, TOPICS } from "../constants";

export function useRosBridge() {
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pendingCallsRef = useRef<Map<string, PendingCall>>(new Map());

  const [socket, setSocket] = useState<WebSocket | null>(null);
  const [bridgeState, setBridgeState] = useState<BridgeState>({
    text: "连接中",
    health: "waiting",
    meta: "等待 WebSocket 初始化",
  });

  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed) return;

      setBridgeState({
        text: "连接中",
        health: "waiting",
        meta: BRIDGE_URL,
      });

      const ws = new WebSocket(BRIDGE_URL);
      socketRef.current = ws;
      setSocket(ws);

      ws.addEventListener("open", () => {
        setBridgeState({
          text: "已连接",
          health: "good",
          meta: BRIDGE_URL,
        });

        ws.send(JSON.stringify({ op: "advertise", topic: CMD_VEL_TOPIC, type: "geometry_msgs/msg/Twist" }));
        ws.send(JSON.stringify({ op: "advertise", topic: BEEP_TOPIC, type: "std_msgs/msg/Int8" }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.battery, type: "std_msgs/msg/Float32", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.odom, type: "nav_msgs/msg/Odometry", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.imu, type: "sensor_msgs/msg/Imu", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.perception, type: "vehicle_perception_interfaces/msg/PerceptionSummary", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.system, type: "vehicle_system_interfaces/msg/SystemStatus", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.network, type: "vehicle_system_interfaces/msg/NetworkLinkStatus", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.action, type: "vehicle_action_interfaces/msg/TrafficActionStatus", throttle_rate: 0, queue_length: 1 }));
        ws.send(JSON.stringify({ op: "subscribe", topic: TOPICS.mode, type: "vehicle_action_interfaces/msg/TrafficActionModeStatus", throttle_rate: 0, queue_length: 1 }));
      });

      ws.addEventListener("close", () => {
        pendingCallsRef.current.forEach((pending) => {
          window.clearTimeout(pending.timerId);
          pending.resolve({ ok: false, message: "连接已断开，服务调用已取消" });
        });
        pendingCallsRef.current.clear();

        if (socketRef.current === ws) {
          socketRef.current = null;
        }
        setSocket((current) => (current === ws ? null : current));

        if (disposed) return;

        setBridgeState({
          text: "已断开",
          health: "bad",
          meta: "正在自动重连...",
        });

        reconnectTimerRef.current = window.setTimeout(connect, 2000);
      });

      ws.addEventListener("error", () => {
        setBridgeState({
          text: "连接异常",
          health: "bad",
          meta: "请检查 rosbridge_server",
        });
      });
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      setSocket(null);
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, []);

  const publish = useCallback((topic: string, msg: unknown): boolean => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    ws.send(JSON.stringify({ op: "publish", topic, msg }));
    return true;
  }, []);

  const callService = useCallback((service: string, args: Record<string, unknown>): Promise<ServiceResponse> => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.resolve({ ok: false, message: "rosbridge 未连接，无法调用服务" });
    }

    const id = `svc_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    return new Promise((resolve) => {
      const timerId = window.setTimeout(() => {
        if (!pendingCallsRef.current.has(id)) return;
        pendingCallsRef.current.delete(id);
        resolve({ ok: false, message: "服务调用超时" });
      }, 6000);

      pendingCallsRef.current.set(id, { resolve, timerId });
      ws.send(JSON.stringify({ op: "call_service", id, service, args }));
    });
  }, []);

  const handleServiceResponse = useCallback((payload: Record<string, unknown>) => {
    const id = asString(payload.id, "");
    if (!id) return;

    const pending = pendingCallsRef.current.get(id);
    if (!pending) return;

    pendingCallsRef.current.delete(id);
    window.clearTimeout(pending.timerId);

    const values = asRecord(payload.values) ?? {};
    let ok = Boolean(payload.result);

    const success = asBoolean(values.success);
    if (success !== null) ok = success;

    const message =
      asString(values.message, "") ||
      asString(values.result, "") ||
      (ok ? "服务调用成功" : "服务调用失败");

    pending.resolve({ ok, message, values });
  }, []);

  return {
    socket,
    bridgeState,
    publish,
    callService,
    handleServiceResponse,
  };
}
