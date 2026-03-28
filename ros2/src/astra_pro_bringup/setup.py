from setuptools import setup

package_name = "astra_pro_bringup"

setup(
    name=package_name,
    version="0.1.0",
    packages=[package_name],
    data_files=[
        ("share/ament_index/resource_index/packages", [f"resource/{package_name}"]),
        (f"share/{package_name}", ["package.xml"]),
        (
            f"share/{package_name}/launch",
            [
                "launch/astra_pro_preview.launch.py",
                "launch/astra_pro_driver.launch.py",
            ],
        ),
    ],
    install_requires=["setuptools"],
    zip_safe=True,
    maintainer="hck",
    maintainer_email="hck@example.com",
    description="Bringup and preview package for Orbbec Astra Pro on ROS 2 Humble.",
    license="Apache-2.0",
    entry_points={
        "console_scripts": [
            "preview_node = astra_pro_bringup.preview_node:main",
        ],
    },
)
