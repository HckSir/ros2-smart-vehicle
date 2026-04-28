import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

import rclpy
from ament_index_python.packages import get_package_share_directory
from rclpy.node import Node


class StaticWebServerNode(Node):
    def __init__(self) -> None:
        super().__init__("vehicle_static_web_server")
        self.declare_parameter("host", "0.0.0.0")
        self.declare_parameter("port", 8081)

        self._host = self.get_parameter("host").get_parameter_value().string_value
        self._port = self.get_parameter("port").get_parameter_value().integer_value

        share_dir = Path(get_package_share_directory("vehicle_remote_monitor"))
        web_root = share_dir / "www"
        handler = functools.partial(SimpleHTTPRequestHandler, directory=str(web_root))

        self._http_server = ThreadingHTTPServer((self._host, self._port), handler)
        self._thread = Thread(target=self._http_server.serve_forever, daemon=True)
        self._thread.start()

        self.get_logger().info(f"网页监控服务已启动: http://0.0.0.0:{self._port}/")
        self.get_logger().info(f"网页目录: {web_root}")

    def destroy_node(self) -> bool:
        self._http_server.shutdown()
        self._http_server.server_close()
        self._thread.join(timeout=2.0)
        return super().destroy_node()


def main(args=None) -> None:
    rclpy.init(args=args)
    node = StaticWebServerNode()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()
