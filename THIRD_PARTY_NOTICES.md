# Third-Party Notices

The root [LICENSE](LICENSE) (AGPL-3.0) covers the original code of this
project. The components below are third-party software and retain their own
licenses and copyrights.

## ros2_astra_camera

- Path: `ros2/src/ros2_astra_camera`
- Upstream: <https://github.com/orbbec/ros2_astra_camera>
- `astra_camera`: Apache-2.0, as stated in the upstream README. A copy of the
  Apache-2.0 text is kept at `ros2/src/ros2_astra_camera/astra_camera/LICENSE`.
- `astra_camera_msgs`: the upstream `package.xml` states
  `all copyrights reserved`; no additional license is granted by this project.
- `astra_camera/openni2_redist`: prebuilt OpenNI2 / Orbbec binaries from the
  upstream driver, subject to Orbbec and OpenNI2 terms.

If you redistribute this repository, review the upstream terms for these
components first.

## Tarkbot chassis

- Path: `ros2/src/tarkbot_robot`
- Implements the serial protocol used by the Tarkbot chassis. Tarkbot and
  related product names belong to their respective vendor. This project does
  not claim ownership of the protocol or trademarks.

## Ultralytics YOLOv8

- Training scripts under `model_training/` use Ultralytics YOLOv8, which is
  licensed under AGPL-3.0.
- `ros2/src/vehicle_perception_yolov8/models/unified_perception.onnx` was
  trained with YOLOv8 and is distributed under AGPL-3.0 as part of this
  repository.

## Frontend dependencies

- React, Vite, Tailwind CSS and other npm packages retain their own licenses.
  See `ros2/src/vehicle_remote_monitor/frontend/package-lock.json` for the
  dependency list.

## Icons and images

- README figures are from the author's own thesis/project materials.
- UI icons come from the frontend icon library declared in `package.json`.
