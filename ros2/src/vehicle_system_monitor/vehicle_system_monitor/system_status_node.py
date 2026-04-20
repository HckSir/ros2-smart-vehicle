import os
import re
import socket
import subprocess
import time
from collections import deque
from pathlib import Path

import psutil
import rclpy
from rclpy.node import Node

from vehicle_system_interfaces.msg import NetworkLinkStatus, SystemStatus
from vehicle_system_interfaces.srv import SetNetworkTarget


class SystemStatusNode(Node):
    def __init__(self) -> None:
        super().__init__("vehicle_system_status")
        self.declare_parameter("topic_name", "/system/status")
        self.declare_parameter("publish_interval", 1.0)
        self.declare_parameter("disk_path", "/")
        self.declare_parameter("wifi_interface", "auto")

        self.declare_parameter("network_topic_name", "/system/network_link")
        self.declare_parameter("network_target_host", "auto")
        self.declare_parameter("network_publish_interval", 1.0)
        self.declare_parameter("rosbridge_port", 9090)

        self._topic_name = str(self.get_parameter("topic_name").value)
        self._publish_interval = float(self.get_parameter("publish_interval").value)
        self._disk_path = str(self.get_parameter("disk_path").value)
        self._wifi_interface = str(self.get_parameter("wifi_interface").value)

        self._network_topic_name = str(self.get_parameter("network_topic_name").value)
        configured_target = str(self.get_parameter("network_target_host").value).strip()
        self._network_publish_interval = float(self.get_parameter("network_publish_interval").value)
        self._rosbridge_port = self._read_int_parameter("rosbridge_port", 9090)

        self._auto_target_mode = configured_target == "" or configured_target.lower() == "auto"
        self._manual_target_host = "" if self._auto_target_mode else configured_target
        self._last_auto_target_host: str | None = None

        self._active_wifi_interface = self._resolve_wifi_interface(self._wifi_interface)

        self._publisher = self.create_publisher(SystemStatus, self._topic_name, 10)
        self._timer = self.create_timer(self._publish_interval, self._publish_status)

        self._network_publisher = self.create_publisher(NetworkLinkStatus, self._network_topic_name, 10)
        self._network_timer = self.create_timer(
            self._network_publish_interval,
            self._publish_network_status,
        )

        self._set_target_service = self.create_service(
            SetNetworkTarget,
            "/system/set_network_target",
            self._handle_set_network_target,
        )

        self._rtt_history: deque[float] = deque(maxlen=20)
        self._packet_history: deque[bool] = deque(maxlen=20)
        self._last_net_bytes: tuple[int, int] | None = None
        self._last_net_time: float | None = None

        self.get_logger().info(f"系统状态话题: {self._topic_name}")
        self.get_logger().info(
            "网络链路话题: %s, target_mode=%s, rosbridge_port=%d"
            % (
                self._network_topic_name,
                "auto" if self._auto_target_mode else self._manual_target_host,
                self._rosbridge_port,
            )
        )

    def _read_int_parameter(self, name: str, default: int) -> int:
        value = self.get_parameter(name).value
        try:
            return int(value)
        except (TypeError, ValueError):
            return default

    def _publish_status(self) -> None:
        try:
            message = SystemStatus()
            message.stamp = self.get_clock().now().to_msg()
            message.cpu_percent = float(psutil.cpu_percent(interval=None))
            message.memory_percent = float(psutil.virtual_memory().percent)
            message.disk_percent = float(psutil.disk_usage(self._disk_path).percent)
            message.temperature_c = self._read_temperature()

            active_interface, wifi_dbm, wifi_quality = self._read_wifi_signal(self._wifi_interface)
            if active_interface:
                self._active_wifi_interface = active_interface

            message.wifi_signal_dbm = float(wifi_dbm)
            message.wifi_quality_percent = float(wifi_quality)
            message.uptime_seconds = int(max(0.0, time.time() - psutil.boot_time()))
            message.hostname = socket.gethostname()
            message.ip_address = self._get_ip_address()
            self._publisher.publish(message)
        except Exception as error:
            self.get_logger().warning(f"系统状态发布失败，本次跳过: {error}")

    def _publish_network_status(self) -> None:
        try:
            target_host = self._resolve_network_target_host()
            interface_name = self._resolve_route_interface(target_host)

            message = NetworkLinkStatus()
            message.stamp = self.get_clock().now().to_msg()
            message.interface_name = interface_name or "--"
            message.target_host = target_host or "--"

            reachable, rtt_ms = self._probe_target(target_host)
            self._packet_history.append(reachable)
            if reachable and rtt_ms is not None:
                self._rtt_history.append(rtt_ms)

            message.reachable = bool(reachable)
            message.rtt_ms = float(rtt_ms if rtt_ms is not None else -1.0)
            message.jitter_ms = float(self._compute_jitter_ms())
            message.packet_loss_percent = float(self._compute_packet_loss_percent())

            tx_kbps, rx_kbps = self._read_network_throughput(interface_name)
            message.tx_kbps = float(tx_kbps)
            message.rx_kbps = float(rx_kbps)

            self._network_publisher.publish(message)
        except Exception as error:
            self.get_logger().warning(f"网络链路状态发布失败，本次跳过: {error}")

    def _resolve_network_target_host(self) -> str:
        if not self._auto_target_mode:
            return self._manual_target_host

        detected = self._detect_monitor_host_from_rosbridge(self._rosbridge_port)
        if detected:
            self._last_auto_target_host = detected
            return detected

        if self._last_auto_target_host:
            return self._last_auto_target_host

        return "127.0.0.1"

    def _detect_monitor_host_from_rosbridge(self, port: int) -> str | None:
        local_ips = self._collect_local_ipv4_addresses()

        try:
            connections = psutil.net_connections(kind="tcp")
        except Exception:
            connections = []

        for connection in connections:
            if connection.status != psutil.CONN_ESTABLISHED:
                continue
            if not connection.laddr or not connection.raddr:
                continue

            local_port = connection.laddr.port if hasattr(connection.laddr, "port") else connection.laddr[1]
            if local_port != port:
                continue

            remote_ip = connection.raddr.ip if hasattr(connection.raddr, "ip") else connection.raddr[0]
            if remote_ip in {"127.0.0.1", "::1"}:
                continue
            if remote_ip in local_ips:
                continue
            return remote_ip

        return None

    @staticmethod
    def _collect_local_ipv4_addresses() -> set[str]:
        local_ips: set[str] = set()
        for addresses in psutil.net_if_addrs().values():
            for address in addresses:
                if address.family == socket.AF_INET:
                    local_ips.add(address.address)
        return local_ips

    def _handle_set_network_target(
        self,
        request: SetNetworkTarget.Request,
        response: SetNetworkTarget.Response,
    ) -> SetNetworkTarget.Response:
        requested = request.target_host.strip()
        use_auto = bool(request.use_auto) or requested == "" or requested.lower() == "auto"

        if use_auto:
            self._auto_target_mode = True
            self._manual_target_host = ""
            active_target = self._resolve_network_target_host()
            response.success = True
            response.message = f"已切换为自动识别目标主机（当前: {active_target}）"
            response.active_target_host = active_target
            response.auto_mode = True
            return response

        if not self._is_valid_target_host(requested):
            response.success = False
            response.message = "目标主机格式无效，请输入 IP 或主机名"
            response.active_target_host = self._resolve_network_target_host()
            response.auto_mode = self._auto_target_mode
            return response

        self._auto_target_mode = False
        self._manual_target_host = requested

        response.success = True
        response.message = f"已设置目标主机: {requested}"
        response.active_target_host = requested
        response.auto_mode = False
        return response

    @staticmethod
    def _is_valid_target_host(host: str) -> bool:
        if not host or len(host) > 255:
            return False
        return re.fullmatch(r"[A-Za-z0-9._:-]+", host) is not None

    def _resolve_wifi_interface(self, configured_interface: str) -> str | None:
        candidates: list[str] = []
        configured = configured_interface.strip()

        if configured and configured.lower() != "auto":
            candidates.append(configured)

        candidates.extend(self._list_wireless_interfaces())

        for name in psutil.net_if_addrs().keys():
            if name.startswith("wl"):
                candidates.append(name)

        deduped: list[str] = []
        seen: set[str] = set()
        for candidate in candidates:
            if candidate and candidate not in seen:
                deduped.append(candidate)
                seen.add(candidate)

        interface_stats = psutil.net_if_stats()
        for candidate in deduped:
            stats = interface_stats.get(candidate)
            if stats and stats.isup:
                return candidate

        for candidate in deduped:
            if candidate in psutil.net_if_addrs():
                return candidate

        return None

    @staticmethod
    def _list_wireless_interfaces() -> list[str]:
        wireless_path = Path("/proc/net/wireless")
        if not wireless_path.exists():
            return []

        interfaces: list[str] = []
        try:
            lines = wireless_path.read_text(encoding="utf-8", errors="ignore").splitlines()
        except OSError:
            return []

        for line in lines[2:]:
            if ":" not in line:
                continue
            interface = line.split(":", maxsplit=1)[0].strip()
            if interface:
                interfaces.append(interface)
        return interfaces

    def _read_wifi_signal(self, configured_interface: str) -> tuple[str | None, float, float]:
        interface_name = self._resolve_wifi_interface(configured_interface)
        if not interface_name:
            fallback_name = configured_interface.strip() or "--"
            return fallback_name, 0.0, 0.0

        iw_result = self._read_wifi_signal_with_iwconfig(interface_name)
        if iw_result is not None:
            return interface_name, iw_result[0], iw_result[1]

        proc_result = self._read_wifi_signal_from_proc(interface_name)
        if proc_result is not None:
            return interface_name, proc_result[0], proc_result[1]

        return interface_name, 0.0, 0.0

    def _read_wifi_signal_with_iwconfig(self, interface_name: str) -> tuple[float, float] | None:
        env = os.environ.copy()
        env["LC_ALL"] = "C"

        try:
            output = subprocess.check_output(
                ["iwconfig", interface_name],
                stderr=subprocess.STDOUT,
                text=True,
                env=env,
            )
        except (subprocess.CalledProcessError, FileNotFoundError):
            return None

        if "no wireless extensions" in output.lower():
            return None

        dbm_match = re.search(r"Signal level\s*[=:-]\s*(-?\d+)", output)
        quality_ratio = re.search(r"Link Quality\s*[=:-]\s*([0-9.]+)/([0-9.]+)", output)
        quality_value = re.search(r"Link Quality\s*[=:-]\s*([0-9.]+)", output)

        if not dbm_match and not quality_ratio and not quality_value:
            return None

        signal_dbm = float(dbm_match.group(1)) if dbm_match else 0.0

        quality_percent = 0.0
        if quality_ratio:
            numerator = float(quality_ratio.group(1))
            denominator = float(quality_ratio.group(2))
            quality_percent = (numerator / denominator) * 100.0 if denominator > 0.0 else 0.0
        elif quality_value:
            raw = float(quality_value.group(1))
            if raw <= 70.0:
                quality_percent = (raw / 70.0) * 100.0
            else:
                quality_percent = raw

        quality_percent = max(0.0, min(quality_percent, 100.0))
        return signal_dbm, quality_percent

    def _read_wifi_signal_from_proc(self, interface_name: str) -> tuple[float, float] | None:
        wireless_path = Path("/proc/net/wireless")
        if not wireless_path.exists():
            return None

        try:
            lines = wireless_path.read_text(encoding="utf-8", errors="ignore").splitlines()
        except OSError:
            return None

        for line in lines[2:]:
            stripped = line.strip()
            if not stripped.startswith(f"{interface_name}:"):
                continue

            parts = stripped.replace(":", " ").split()
            if len(parts) < 5:
                return None

            try:
                link_value = float(parts[2].rstrip("."))
                level_value = float(parts[3].rstrip("."))
            except ValueError:
                return None

            if level_value > 0.0:
                level_value -= 256.0

            if link_value <= 70.0:
                quality_percent = (link_value / 70.0) * 100.0
            else:
                quality_percent = link_value

            quality_percent = max(0.0, min(quality_percent, 100.0))
            return level_value, quality_percent

        return None

    def _resolve_route_interface(self, target_host: str) -> str | None:
        if target_host in {"", "--"}:
            return self._active_wifi_interface

        env = os.environ.copy()
        env["LC_ALL"] = "C"

        try:
            output = subprocess.check_output(
                ["ip", "route", "get", target_host],
                stderr=subprocess.STDOUT,
                text=True,
                env=env,
            )
            match = re.search(r"\bdev\s+(\S+)", output)
            if match:
                interface_name = match.group(1)
                if interface_name in psutil.net_if_addrs():
                    return interface_name
        except (subprocess.CalledProcessError, FileNotFoundError):
            pass

        if self._active_wifi_interface:
            return self._active_wifi_interface

        return self._resolve_wifi_interface(self._wifi_interface)

    def _probe_target(self, host: str) -> tuple[bool, float | None]:
        if host in {"", "--"}:
            return False, None

        command = ["ping", "-n", "-c", "1", "-W", "1", host]
        env = os.environ.copy()
        env["LC_ALL"] = "C"

        try:
            output = subprocess.check_output(
                command,
                stderr=subprocess.STDOUT,
                text=True,
                env=env,
            )
        except FileNotFoundError:
            return False, None
        except subprocess.CalledProcessError as exc:
            output = exc.output or ""

        packet_loss = self._parse_packet_loss(output)
        rtt_ms = self._parse_rtt_ms(output)

        if packet_loss is not None:
            reachable = packet_loss < 100.0
        else:
            reachable = rtt_ms is not None

        return reachable, rtt_ms

    @staticmethod
    def _parse_rtt_ms(output: str) -> float | None:
        match = re.search(r"time[=<]\s*([0-9.]+)\s*ms", output)
        if not match:
            return None
        try:
            return float(match.group(1))
        except ValueError:
            return None

    @staticmethod
    def _parse_packet_loss(output: str) -> float | None:
        match = re.search(r"([0-9]+(?:\.[0-9]+)?)%\s*packet loss", output)
        if not match:
            return None
        try:
            return float(match.group(1))
        except ValueError:
            return None

    def _read_network_throughput(self, interface_name: str | None) -> tuple[float, float]:
        if not interface_name:
            return -1.0, -1.0

        counters = psutil.net_io_counters(pernic=True)
        interface_stats = counters.get(interface_name)
        if interface_stats is None:
            return -1.0, -1.0

        now = time.time()
        current_bytes = (int(interface_stats.bytes_sent), int(interface_stats.bytes_recv))

        if self._last_net_bytes is None or self._last_net_time is None:
            self._last_net_bytes = current_bytes
            self._last_net_time = now
            return 0.0, 0.0

        duration = now - self._last_net_time
        if duration <= 0:
            return 0.0, 0.0

        tx_delta = max(0, current_bytes[0] - self._last_net_bytes[0])
        rx_delta = max(0, current_bytes[1] - self._last_net_bytes[1])

        self._last_net_bytes = current_bytes
        self._last_net_time = now

        tx_kbps = tx_delta * 8.0 / 1000.0 / duration
        rx_kbps = rx_delta * 8.0 / 1000.0 / duration
        return tx_kbps, rx_kbps

    def _compute_jitter_ms(self) -> float:
        if len(self._rtt_history) < 2:
            return 0.0

        values = list(self._rtt_history)
        diffs = [abs(values[index] - values[index - 1]) for index in range(1, len(values))]
        return sum(diffs) / len(diffs) if diffs else 0.0

    def _compute_packet_loss_percent(self) -> float:
        if not self._packet_history:
            return 0.0
        failures = sum(1 for item in self._packet_history if not item)
        return failures * 100.0 / len(self._packet_history)

    def _read_temperature(self) -> float:
        thermal_root = Path("/sys/class/thermal")
        candidates = sorted(thermal_root.glob("thermal_zone*/temp"))
        temperatures = []
        for path in candidates:
            try:
                raw_bytes = path.read_bytes()
                if raw_bytes is None:
                    continue
                raw = raw_bytes.decode("ascii", errors="ignore").strip()
                if not raw:
                    continue
                value = float(raw)
                if value > 1000.0:
                    value /= 1000.0
                if -20.0 < value < 150.0:
                    temperatures.append(value)
            except (OSError, ValueError, TypeError):
                continue
        return max(temperatures) if temperatures else 0.0

    def _get_ip_address(self) -> str:
        for addresses in psutil.net_if_addrs().values():
            for address in addresses:
                if address.family == socket.AF_INET and address.address != "127.0.0.1":
                    return address.address
        return "0.0.0.0"


def main(args=None) -> None:
    rclpy.init(args=args)
    node = SystemStatusNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
