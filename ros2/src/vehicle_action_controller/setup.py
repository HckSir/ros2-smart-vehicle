from setuptools import setup

package_name = "vehicle_action_controller"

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
    description="Traffic sign action response controller.",
    license="Apache-2.0",
    entry_points={
        "console_scripts": [
            "traffic_action_controller = vehicle_action_controller.traffic_action_controller:main",
            "cmd_vel_mux_controller = vehicle_action_controller.cmd_vel_mux_controller:main",
        ],
    },
)
