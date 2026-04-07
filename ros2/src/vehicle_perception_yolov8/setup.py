from pathlib import Path

from setuptools import setup

package_name = "vehicle_perception_yolov8"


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
    ] + package_files("models"),
    install_requires=["setuptools"],
    zip_safe=True,
    maintainer="hck",
    maintainer_email="hck@example.com",
    description="YOLOv8 统一交通标志与红绿灯感知运行节点。",
    license="Apache-2.0",
    entry_points={
        "console_scripts": [
            "unified_perception_node = vehicle_perception_yolov8.unified_perception_node:main",
        ],
    },
)
