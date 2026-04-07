from setuptools import setup

package_name = "vehicle_perception_demo"

setup(
    name=package_name,
    version="0.1.0",
    packages=[package_name],
    data_files=[
        ("share/ament_index/resource_index/packages", [f"resource/{package_name}"]),
        (f"share/{package_name}", ["package.xml"]),
    ],
    install_requires=["setuptools"],
    zip_safe=True,
    maintainer="hck",
    maintainer_email="hck@example.com",
    description="小车感知结果演示节点。",
    license="Apache-2.0",
    entry_points={
        "console_scripts": [
            "mock_perception_node = vehicle_perception_demo.mock_perception_node:main",
        ],
    },
)
