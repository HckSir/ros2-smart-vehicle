import asyncio
import fractions
import io
import json
import re
import secrets
import shutil
import threading
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np
import rclpy
from aiohttp import web
from aiortc import RTCPeerConnection, RTCSessionDescription, VideoStreamTrack
from av import VideoFrame
from cv_bridge import CvBridge, CvBridgeError
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image


class LatestFrameTrack(VideoStreamTrack):
    def __init__(self, server: "WebRtcStreamServerNode", stream_name: str) -> None:
        super().__init__()
        self._server = server
        self._stream_name = stream_name
        self._time_base = fractions.Fraction(1, 90000)

    async def recv(self) -> VideoFrame:
        pts, time_base = await self.next_timestamp()
        frame = self._server.get_latest_frame(self._stream_name)
        image = frame if frame is not None else self._server.get_placeholder_frame(self._stream_name)

        video_frame = VideoFrame.from_ndarray(image, format="bgr24")
        video_frame.pts = pts
        video_frame.time_base = time_base
        return video_frame


class WebRtcStreamServerNode(Node):
    def __init__(self) -> None:
        super().__init__("vehicle_webrtc_stream_server")
        self.declare_parameter("host", "0.0.0.0")
        self.declare_parameter("port", 8080)
        self.declare_parameter("color_topic", "/camera/color/image_raw")
        self.declare_parameter("depth_topic", "/camera/depth/image_web_preview")
        self.declare_parameter("frame_width", 640)
        self.declare_parameter("frame_height", 480)
        self.declare_parameter("dataset_root", "~/nvidia_hck_data/perception_v1")

        self._host = self.get_parameter("host").get_parameter_value().string_value
        self._port = self.get_parameter("port").get_parameter_value().integer_value
        self._frame_width = self.get_parameter("frame_width").get_parameter_value().integer_value
        self._frame_height = self.get_parameter("frame_height").get_parameter_value().integer_value
        self._dataset_root = Path(
            self.get_parameter("dataset_root").get_parameter_value().string_value
        ).expanduser()

        self._bridge = CvBridge()
        self._frames = {"color": None, "depth": None}
        self._frame_lock = threading.Lock()
        self._dataset_lock = threading.Lock()
        self._pcs: set[RTCPeerConnection] = set()

        color_topic = self.get_parameter("color_topic").get_parameter_value().string_value
        depth_topic = self.get_parameter("depth_topic").get_parameter_value().string_value

        self.create_subscription(Image, color_topic, self._on_color_image, qos_profile_sensor_data)
        self.create_subscription(Image, depth_topic, self._on_depth_image, qos_profile_sensor_data)

        self._loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._run_server_loop, daemon=True)
        self._thread.start()

        self.get_logger().info(f"WebRTC 视频服务已启动: http://{self._host}:{self._port}/webrtc")
        self.get_logger().info(f"彩色图输入话题: {color_topic}")
        self.get_logger().info(f"深度图输入话题: {depth_topic}")
        self.get_logger().info(f"数据采集根目录: {self._dataset_root}")

        self._cleanup_old_captures()

    def _on_color_image(self, msg: Image) -> None:
        self._update_frame("color", msg, "bgr8")

    def _on_depth_image(self, msg: Image) -> None:
        self._update_frame("depth", msg, "bgr8")

    def _update_frame(self, stream_name: str, msg: Image, desired_encoding: str) -> None:
        try:
            frame = self._bridge.imgmsg_to_cv2(msg, desired_encoding=desired_encoding)
            if frame.ndim == 2:
                frame = cv2.cvtColor(frame, cv2.COLOR_GRAY2BGR)
            if frame.shape[1] != self._frame_width or frame.shape[0] != self._frame_height:
                frame = cv2.resize(
                    frame,
                    (self._frame_width, self._frame_height),
                    interpolation=cv2.INTER_LINEAR,
                )
            with self._frame_lock:
                self._frames[stream_name] = frame.copy()
        except CvBridgeError as exc:
            self.get_logger().error(f"{stream_name} 图像转换失败: {exc}")

    def get_latest_frame(self, stream_name: str):
        with self._frame_lock:
            frame = self._frames.get(stream_name)
            return None if frame is None else frame.copy()

    def get_placeholder_frame(self, stream_name: str):
        frame = np.zeros((self._frame_height, self._frame_width, 3), dtype=np.uint8)
        label = "COLOR WAITING" if stream_name == "color" else "DEPTH WAITING"
        cv2.putText(
            frame,
            label,
            (40, self._frame_height // 2),
            cv2.FONT_HERSHEY_SIMPLEX,
            1.0,
            (90, 120, 140),
            2,
        )
        return frame

    def _run_server_loop(self) -> None:
        asyncio.set_event_loop(self._loop)
        self._loop.run_until_complete(self._start_http_server())
        self._loop.run_forever()

    async def _start_http_server(self) -> None:
        app = web.Application(middlewares=[self._cors_middleware])
        app.router.add_post("/webrtc/offer/{stream_name}", self._handle_offer)
        app.router.add_route("OPTIONS", "/webrtc/offer/{stream_name}", self._handle_options)
        app.router.add_get("/webrtc/health", self._handle_health)
        app.router.add_route("OPTIONS", "/webrtc/health", self._handle_options)
        app.router.add_post("/dataset/capture/frame", self._handle_capture_frame)
        app.router.add_route("OPTIONS", "/dataset/capture/frame", self._handle_options)
        app.router.add_get("/dataset/sessions/{session_id}/list", self._handle_session_list)
        app.router.add_route("OPTIONS", "/dataset/sessions/{session_id}/list", self._handle_options)
        app.router.add_get("/dataset/sessions/{session_id}/images/{filename}", self._handle_serve_image)
        app.router.add_route("OPTIONS", "/dataset/sessions/{session_id}/images/{filename}", self._handle_options)
        app.router.add_get("/dataset/sessions/{session_id}/export", self._handle_export_session)
        app.router.add_route("OPTIONS", "/dataset/sessions/{session_id}/export", self._handle_options)
        app.on_shutdown.append(self._on_shutdown)

        self._runner = web.AppRunner(app)
        await self._runner.setup()
        self._site = web.TCPSite(self._runner, self._host, self._port)
        await self._site.start()

    @web.middleware
    async def _cors_middleware(self, request: web.Request, handler):
        response = await handler(request)
        response.headers["Access-Control-Allow-Origin"] = "*"
        response.headers["Access-Control-Allow-Headers"] = "Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS"
        return response

    async def _handle_options(self, request: web.Request) -> web.Response:
        return web.Response(status=204)

    async def _handle_health(self, request: web.Request) -> web.Response:
        return web.json_response({"ok": True, "service": "vehicle_webrtc_stream_server"})

    async def _handle_offer(self, request: web.Request) -> web.Response:
        stream_name = request.match_info["stream_name"]
        if stream_name not in ("color", "depth"):
            return web.json_response({"error": "unsupported stream"}, status=404)

        params = await request.json()
        offer = RTCSessionDescription(sdp=params["sdp"], type=params["type"])

        pc = RTCPeerConnection()
        self._pcs.add(pc)

        @pc.on("connectionstatechange")
        async def on_connectionstatechange() -> None:
            if pc.connectionState in ("failed", "closed", "disconnected"):
                await pc.close()
                self._pcs.discard(pc)

        pc.addTrack(LatestFrameTrack(self, stream_name))
        await pc.setRemoteDescription(offer)
        answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)

        return web.json_response(
            {
                "sdp": pc.localDescription.sdp,
                "type": pc.localDescription.type,
            }
        )

    async def _handle_capture_frame(self, request: web.Request) -> web.Response:
        try:
            form = await request.post()
        except ValueError:
            return web.json_response({"ok": False, "message": "请求必须为 multipart/form-data"}, status=400)

        image_field = form.get("image")
        if image_field is None or not hasattr(image_field, "file"):
            return web.json_response({"ok": False, "message": "缺少 image 文件字段"}, status=400)

        image_bytes = image_field.file.read()
        if not image_bytes:
            return web.json_response({"ok": False, "message": "截图文件为空"}, status=400)

        session_id = self._sanitize_session_id(str(form.get("session_id", "")))
        capture_mode = str(form.get("capture_mode", "manual")).strip() or "manual"
        client_timestamp = str(form.get("client_timestamp", "")).strip()
        page_host = str(form.get("page_host", "")).strip() or "unknown"
        note = str(form.get("note", "")).strip()
        image_width = self._safe_int(form.get("image_width"))
        image_height = self._safe_int(form.get("image_height"))

        perception_snapshot_raw = str(form.get("perception_snapshot", "")).strip()
        try:
            perception_snapshot = (
                json.loads(perception_snapshot_raw) if perception_snapshot_raw else {}
            )
        except json.JSONDecodeError:
            perception_snapshot = {"raw": perception_snapshot_raw}

        suffix = Path(getattr(image_field, "filename", "") or "").suffix.lower()
        if suffix not in {".png", ".jpg", ".jpeg", ".webp"}:
            suffix = ".png"

        file_name, session_count = await asyncio.to_thread(
            self._persist_capture,
            session_id=session_id,
            suffix=suffix,
            image_bytes=image_bytes,
            metadata={
                "file_name": "",
                "saved_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
                "client_timestamp": client_timestamp,
                "session_id": session_id,
                "capture_mode": capture_mode,
                "page_host": page_host,
                "note": note,
                "image_width": image_width,
                "image_height": image_height,
                "perception_snapshot": perception_snapshot,
            },
        )

        self.get_logger().info(
            f"已保存网页截图: session={session_id}, file={file_name}, count={session_count}"
        )
        return web.json_response(
            {
                "ok": True,
                "file_name": file_name,
                "session_count": session_count,
                "message": "截图已保存",
            }
        )

    def _sanitize_session_id(self, raw_value: str) -> str:
        normalized = re.sub(r"[^a-zA-Z0-9_-]+", "_", raw_value.strip())
        if normalized:
            return normalized
        timestamp = datetime.now(timezone.utc).astimezone().strftime("%Y%m%d_%H%M%S")
        return f"session_{timestamp}"

    def _safe_int(self, value) -> int:
        try:
            return int(str(value))
        except (TypeError, ValueError):
            return 0

    def _persist_capture(self, *, session_id: str, suffix: str, image_bytes: bytes, metadata: dict) -> tuple[str, int]:
        session_root = self._dataset_root / "sessions" / session_id
        images_dir = session_root / "images"
        images_dir.mkdir(parents=True, exist_ok=True)
        captures_index = session_root / "captures.jsonl"

        file_name = f"{datetime.now(timezone.utc).astimezone().strftime('%Y%m%d_%H%M%S')}_{secrets.token_hex(4)}{suffix}"
        image_path = images_dir / file_name
        metadata["file_name"] = file_name

        with self._dataset_lock:
            image_path.write_bytes(image_bytes)
            with captures_index.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(metadata, ensure_ascii=False) + "\n")
            session_count = len(list(images_dir.glob("*")))

        return file_name, session_count

    def _cleanup_old_captures(self) -> None:
        """启动时扫描并删除 dataset_root/sessions/ 下的所有旧数据。"""
        sessions_dir = self._dataset_root / "sessions"
        if not sessions_dir.exists():
            self.get_logger().info("采集目录不存在，跳过清理")
            return
        count = 0
        for child in sessions_dir.iterdir():
            try:
                if child.is_dir():
                    shutil.rmtree(child, ignore_errors=True)
                    count += 1
                elif child.is_file():
                    child.unlink(missing_ok=True)
                    count += 1
            except Exception as exc:
                self.get_logger().warning(f"清理旧采集数据失败: {child} -> {exc}")
        self.get_logger().info(f"已清理旧采集数据: 共删除 {count} 个会话目录/文件")

    async def _handle_session_list(self, request: web.Request) -> web.Response:
        """列出指定 session 下所有已保存的图片。"""
        session_id = self._sanitize_session_id(request.match_info["session_id"])
        images_dir = self._dataset_root / "sessions" / session_id / "images"
        if not images_dir.exists():
            return web.json_response({"ok": True, "session_id": session_id, "images": [], "count": 0})

        image_files = sorted(
            f.name for f in images_dir.iterdir()
            if f.is_file() and f.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
        )
        base_url = f"/dataset/sessions/{session_id}/images"
        images = [
            {"filename": name, "url": f"{base_url}/{name}"}
            for name in image_files
        ]
        return web.json_response({"ok": True, "session_id": session_id, "images": images, "count": len(images)})

    async def _handle_serve_image(self, request: web.Request) -> web.Response:
        """提供单张图片文件。"""
        session_id = self._sanitize_session_id(request.match_info["session_id"])
        filename = request.match_info["filename"]
        # 安全：禁止路径遍历
        if "/" in filename or "\\" in filename or ".." in filename:
            return web.json_response({"ok": False, "message": "非法文件名"}, status=400)
        image_path = self._dataset_root / "sessions" / session_id / "images" / filename
        if not image_path.is_file():
            return web.json_response({"ok": False, "message": "文件不存在"}, status=404)

        suffix = image_path.suffix.lower()
        content_types = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}
        content_type = content_types.get(suffix, "application/octet-stream")
        return web.FileResponse(image_path, headers={"Content-Type": content_type})

    async def _handle_export_session(self, request: web.Request) -> web.Response:
        """将指定 session 打包为 zip 文件并提供下载。"""
        session_id = self._sanitize_session_id(request.match_info["session_id"])
        session_root = self._dataset_root / "sessions" / session_id
        if not session_root.exists():
            return web.json_response({"ok": False, "message": "会话不存在"}, status=404)

        zip_buffer = await asyncio.to_thread(self._build_session_zip, session_root, session_id)

        return web.Response(
            body=zip_buffer.getvalue(),
            content_type="application/zip",
            headers={
                "Content-Disposition": f'attachment; filename="{session_id}.zip"',
            },
        )

    def _build_session_zip(self, session_root: Path, session_id: str) -> io.BytesIO:
        """在线程中构建 zip 文件。"""
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for file_path in sorted(session_root.rglob("*")):
                if file_path.is_file():
                    arcname = f"{session_id}/{file_path.relative_to(session_root)}"
                    zf.write(file_path, arcname)
        buf.seek(0)
        self.get_logger().info(f"已打包会话 {session_id}, 大小 {buf.getbuffer().nbytes} 字节")
        return buf

    async def _on_shutdown(self, app: web.Application) -> None:
        await asyncio.gather(*(pc.close() for pc in list(self._pcs)), return_exceptions=True)
        self._pcs.clear()

    def destroy_node(self) -> bool:
        async def shutdown() -> None:
            if hasattr(self, "_runner"):
                await self._runner.cleanup()

        future = asyncio.run_coroutine_threadsafe(shutdown(), self._loop)
        try:
            future.result(timeout=5.0)
        except Exception:
            pass
        self._loop.call_soon_threadsafe(self._loop.stop)
        self._thread.join(timeout=2.0)
        return super().destroy_node()


def main(args=None) -> None:
    rclpy.init(args=args)
    node = WebRtcStreamServerNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
