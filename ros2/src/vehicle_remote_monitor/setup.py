from pathlib import Path

from setuptools import setup

package_name = "vehicle_remote_monitor"


def package_files(directory: str):
    root = Path(directory)
    files_by_install_dir = []
    for path in root.rglob("*"):
        if path.is_file():
            install_dir = f"share/{package_name}/{path.parent.as_posix()}"
            files_by_install_dir.append((install_dir, [str(path)]))
    return files_by_install_dir

setup(
    name=package_name,
    version="0.1.0",
    packages=[package_name],
    data_files=[
        ("share/ament_index/resource_index/packages", [f"resource/{package_name}"]),
        (f"share/{package_name}", ["package.xml"]),
        (f"share/{package_name}/launch", ["launch/vehicle_remote_monitor.launch.py"]),
    ] + package_files("www"),
    install_requires=["setuptools"],
    zip_safe=True,
    maintainer="hck",
    maintainer_email="hck@example.com",
    description="小车远程监控网页与远程查看启动包。",
    license="Apache-2.0",
    entry_points={
        "console_scripts": [
            "depth_preview_node = vehicle_remote_monitor.depth_preview_node:main",
            "static_web_server = vehicle_remote_monitor.static_web_server:main",
            "webrtc_stream_server = vehicle_remote_monitor.webrtc_stream_server:main",
        ],
    },
)
