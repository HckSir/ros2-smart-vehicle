from __future__ import annotations

import ctypes
import ctypes.util
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

try:
    import onnxruntime as ort
except Exception as exc:  # pragma: no cover - depends on runtime environment
    ort = None
    ONNXRUNTIME_IMPORT_ERROR = exc
else:
    ONNXRUNTIME_IMPORT_ERROR = None

try:
    import tensorrt as trt
except Exception as exc:  # pragma: no cover - depends on runtime environment
    trt = None
    TENSORRT_IMPORT_ERROR = exc
else:
    TENSORRT_IMPORT_ERROR = None


TRTEXEC_CANDIDATES = (
    "/usr/local/bin/trtexec",
    "/usr/bin/trtexec",
    "/usr/src/tensorrt/bin/trtexec",
    "/opt/tensorrt/bin/trtexec",
)
CUDA_MEMCPY_HOST_TO_DEVICE = 1
CUDA_MEMCPY_DEVICE_TO_HOST = 2


@dataclass(frozen=True)
class Detection:
    class_index: int
    score: float
    center_x: float
    center_y: float
    width: float
    height: float


class InferenceBackendError(RuntimeError):
    pass


class CudaRuntimeError(RuntimeError):
    pass


class CudaRuntime:
    def __init__(self) -> None:
        library_names = []
        found_name = ctypes.util.find_library("cudart")
        if found_name:
            library_names.append(found_name)
        library_names.extend(
            [
                "libcudart.so",
                "libcudart.so.12",
                "/usr/local/cuda/lib64/libcudart.so",
                "/usr/local/cuda/targets/aarch64-linux/lib/libcudart.so",
                "/usr/local/cuda-12.6/targets/aarch64-linux/lib/libcudart.so",
                "/usr/lib/aarch64-linux-gnu/libcudart.so",
            ]
        )

        self._library = None
        last_error: Exception | None = None
        for name in library_names:
            try:
                self._library = ctypes.CDLL(name)
                break
            except OSError as exc:
                last_error = exc

        if self._library is None:
            raise InferenceBackendError(f"未找到 CUDA Runtime（libcudart）: {last_error}")

        self._cuda_malloc = self._library.cudaMalloc
        self._cuda_malloc.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_size_t]
        self._cuda_malloc.restype = ctypes.c_int

        self._cuda_free = self._library.cudaFree
        self._cuda_free.argtypes = [ctypes.c_void_p]
        self._cuda_free.restype = ctypes.c_int

        self._cuda_memcpy_async = self._library.cudaMemcpyAsync
        self._cuda_memcpy_async.argtypes = [
            ctypes.c_void_p,
            ctypes.c_void_p,
            ctypes.c_size_t,
            ctypes.c_int,
            ctypes.c_void_p,
        ]
        self._cuda_memcpy_async.restype = ctypes.c_int

        self._cuda_stream_create = self._library.cudaStreamCreate
        self._cuda_stream_create.argtypes = [ctypes.POINTER(ctypes.c_void_p)]
        self._cuda_stream_create.restype = ctypes.c_int

        self._cuda_stream_destroy = self._library.cudaStreamDestroy
        self._cuda_stream_destroy.argtypes = [ctypes.c_void_p]
        self._cuda_stream_destroy.restype = ctypes.c_int

        self._cuda_stream_synchronize = self._library.cudaStreamSynchronize
        self._cuda_stream_synchronize.argtypes = [ctypes.c_void_p]
        self._cuda_stream_synchronize.restype = ctypes.c_int

    def malloc(self, size: int) -> int:
        pointer = ctypes.c_void_p()
        self._check(self._cuda_malloc(ctypes.byref(pointer), size), "cudaMalloc")
        return int(pointer.value)

    def free(self, pointer: int | None) -> None:
        if not pointer:
            return
        self._check(self._cuda_free(ctypes.c_void_p(pointer)), "cudaFree")

    def stream_create(self) -> int:
        stream = ctypes.c_void_p()
        self._check(self._cuda_stream_create(ctypes.byref(stream)), "cudaStreamCreate")
        return int(stream.value)

    def stream_destroy(self, stream: int | None) -> None:
        if not stream:
            return
        self._check(self._cuda_stream_destroy(ctypes.c_void_p(stream)), "cudaStreamDestroy")

    def stream_synchronize(self, stream: int) -> None:
        self._check(self._cuda_stream_synchronize(ctypes.c_void_p(stream)), "cudaStreamSynchronize")

    def memcpy_host_to_device_async(self, destination: int, source: np.ndarray, stream: int) -> None:
        array = np.ascontiguousarray(source)
        self._check(
            self._cuda_memcpy_async(
                ctypes.c_void_p(destination),
                ctypes.c_void_p(array.ctypes.data),
                array.nbytes,
                CUDA_MEMCPY_HOST_TO_DEVICE,
                ctypes.c_void_p(stream),
            ),
            "cudaMemcpyAsync(H2D)",
        )

    def memcpy_device_to_host_async(self, destination: np.ndarray, source: int, stream: int) -> None:
        array = np.ascontiguousarray(destination)
        self._check(
            self._cuda_memcpy_async(
                ctypes.c_void_p(array.ctypes.data),
                ctypes.c_void_p(source),
                array.nbytes,
                CUDA_MEMCPY_DEVICE_TO_HOST,
                ctypes.c_void_p(stream),
            ),
            "cudaMemcpyAsync(D2H)",
        )
        if array is not destination:
            np.copyto(destination, array)

    def _check(self, error_code: int, operation: str) -> None:
        if error_code != 0:
            raise CudaRuntimeError(f"{operation} 失败，错误码: {error_code}")


def find_trtexec() -> str | None:
    resolved = shutil.which("trtexec")
    if resolved:
        return resolved
    for candidate in TRTEXEC_CANDIDATES:
        if Path(candidate).is_file():
            return candidate
    return None


def run_trtexec_build(
    *,
    trtexec_path: str,
    model_path: Path,
    engine_cache_path: Path,
    extra_args: list[str] | None = None,
) -> subprocess.CompletedProcess[str]:
    command = [
        trtexec_path,
        f"--onnx={model_path}",
        f"--saveEngine={engine_cache_path}",
        "--skipInference",
        "--fp16",
    ]
    if extra_args:
        command.extend(extra_args)
    return subprocess.run(command, check=True, capture_output=True, text=True)


def ensure_engine_file(*, model_path: Path, engine_cache_path: Path) -> Path:
    if engine_cache_path.exists():
        return engine_cache_path

    if model_path.suffix.lower() == ".engine" and model_path.exists():
        return model_path

    if not model_path.exists():
        raise InferenceBackendError(f"未找到 ONNX 模型文件: {model_path}")

    trtexec_path = find_trtexec()
    if trtexec_path is None:
        raise InferenceBackendError("未找到 trtexec，无法从 ONNX 生成 TensorRT engine。")

    engine_cache_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        engine_cache_path.unlink(missing_ok=True)
        run_trtexec_build(
            trtexec_path=trtexec_path,
            model_path=model_path,
            engine_cache_path=engine_cache_path,
        )
    except subprocess.CalledProcessError as exc:  # pragma: no cover - depends on runtime environment
        default_stderr = (exc.stderr or "").strip()
        try:
            engine_cache_path.unlink(missing_ok=True)
            run_trtexec_build(
                trtexec_path=trtexec_path,
                model_path=model_path,
                engine_cache_path=engine_cache_path,
                extra_args=["--shapes=images:1x3x800x800"],
            )
        except subprocess.CalledProcessError as fallback_exc:
            fallback_stderr = (fallback_exc.stderr or "").strip()
            raise InferenceBackendError(
                "TensorRT engine 生成失败："
                f"默认模式错误={default_stderr or exc}; "
                f"shapes 回退模式错误={fallback_stderr or fallback_exc}"
            ) from fallback_exc

    if not engine_cache_path.exists():
        raise InferenceBackendError(f"engine 生成命令完成，但未发现输出文件: {engine_cache_path}")
    return engine_cache_path


def build_backend(
    *,
    backend_name: str,
    model_path: Path,
    engine_cache_path: Path,
    imgsz: int,
    conf_threshold: float,
    iou_threshold: float,
) -> "_BackendProtocol":
    if backend_name == "tensorrt":
        engine_path = ensure_engine_file(model_path=model_path, engine_cache_path=engine_cache_path)
        return TensorRTBackend(
            engine_path=engine_path,
            imgsz=imgsz,
            conf_threshold=conf_threshold,
            iou_threshold=iou_threshold,
        )

    if not model_path.exists():
        raise InferenceBackendError(f"未找到 ONNX 模型文件: {model_path}")
    return OnnxRuntimeBackend(
        model_path=model_path,
        imgsz=imgsz,
        conf_threshold=conf_threshold,
        iou_threshold=iou_threshold,
    )


class _BackendProtocol:
    def predict(self, frame: np.ndarray) -> list[Detection]:  # pragma: no cover - protocol only
        raise NotImplementedError

    def close(self) -> None:  # pragma: no cover - protocol only
        raise NotImplementedError


class TensorRTBackend(_BackendProtocol):
    def __init__(
        self,
        *,
        engine_path: Path,
        imgsz: int,
        conf_threshold: float,
        iou_threshold: float,
    ) -> None:
        if trt is None:
            raise InferenceBackendError(
                f"缺少 TensorRT Python 依赖: {TENSORRT_IMPORT_ERROR}"
            )

        self._imgsz = imgsz
        self._conf_threshold = conf_threshold
        self._iou_threshold = iou_threshold
        self._runtime = CudaRuntime()
        self._stream = self._runtime.stream_create()
        self._input_device_ptr: int | None = None
        self._output_device_ptr: int | None = None
        self._input_tensor: np.ndarray | None = None
        self._output_tensor: np.ndarray | None = None

        logger = trt.Logger(trt.Logger.ERROR)
        serialized_engine = engine_path.read_bytes()
        runtime = trt.Runtime(logger)
        self._logger = logger
        self._trt_runtime = runtime
        self._engine = runtime.deserialize_cuda_engine(serialized_engine)
        if self._engine is None:
            raise InferenceBackendError(f"TensorRT engine 反序列化失败: {engine_path}")
        self._context = self._engine.create_execution_context()
        if self._context is None:
            raise InferenceBackendError("TensorRT execution context 创建失败")

        tensor_names = [self._engine.get_tensor_name(index) for index in range(self._engine.num_io_tensors)]
        input_names = [
            name for name in tensor_names
            if self._engine.get_tensor_mode(name) == trt.TensorIOMode.INPUT
        ]
        output_names = [
            name for name in tensor_names
            if self._engine.get_tensor_mode(name) == trt.TensorIOMode.OUTPUT
        ]
        if len(input_names) != 1 or len(output_names) != 1:
            raise InferenceBackendError(
                f"当前仅支持单输入单输出 TensorRT engine，实际输入 {len(input_names)}，输出 {len(output_names)}"
            )

        self._input_name = input_names[0]
        self._output_name = output_names[0]

        input_shape = tuple(int(dim) for dim in self._engine.get_tensor_shape(self._input_name))
        if any(dim < 0 for dim in input_shape):
            if not self._context.set_input_shape(self._input_name, (1, 3, imgsz, imgsz)):
                raise InferenceBackendError("TensorRT 输入尺寸设置失败")
        self._input_shape = tuple(int(dim) for dim in self._context.get_tensor_shape(self._input_name))
        self._output_shape = tuple(int(dim) for dim in self._context.get_tensor_shape(self._output_name))
        if any(dim < 0 for dim in self._input_shape + self._output_shape):
            raise InferenceBackendError(
                f"TensorRT IO 形状仍包含动态维度，输入 {self._input_shape}，输出 {self._output_shape}"
            )
        if len(self._input_shape) == 4 and self._input_shape[2] == self._input_shape[3]:
            engine_imgsz = int(self._input_shape[2])
            if engine_imgsz != self._imgsz:
                self._imgsz = engine_imgsz

        self._input_dtype = np.dtype(trt.nptype(self._engine.get_tensor_dtype(self._input_name)))
        self._output_dtype = np.dtype(trt.nptype(self._engine.get_tensor_dtype(self._output_name)))
        self._input_tensor = np.empty(self._input_shape, dtype=self._input_dtype)
        self._output_tensor = np.empty(self._output_shape, dtype=self._output_dtype)
        self._input_device_ptr = self._runtime.malloc(self._input_tensor.nbytes)
        self._output_device_ptr = self._runtime.malloc(self._output_tensor.nbytes)

        self._context.set_tensor_address(self._input_name, self._input_device_ptr)
        self._context.set_tensor_address(self._output_name, self._output_device_ptr)

    def predict(self, frame: np.ndarray) -> list[Detection]:
        if self._input_tensor is None or self._output_tensor is None:
            return []

        model_input, meta = preprocess_frame(frame, self._imgsz, self._input_dtype)
        np.copyto(self._input_tensor, model_input)
        self._runtime.memcpy_host_to_device_async(self._input_device_ptr, self._input_tensor, self._stream)
        if not self._context.execute_async_v3(self._stream):
            raise InferenceBackendError("TensorRT 执行失败")
        self._runtime.memcpy_device_to_host_async(self._output_tensor, self._output_device_ptr, self._stream)
        self._runtime.stream_synchronize(self._stream)
        return decode_detections(
            output=self._output_tensor,
            meta=meta,
            conf_threshold=self._conf_threshold,
            iou_threshold=self._iou_threshold,
        )

    def close(self) -> None:
        try:
            self._runtime.free(self._input_device_ptr)
            self._runtime.free(self._output_device_ptr)
        finally:
            self._runtime.stream_destroy(self._stream)
        self._input_device_ptr = None
        self._output_device_ptr = None
        self._stream = None

    def __del__(self) -> None:  # pragma: no cover - best effort cleanup
        try:
            self.close()
        except Exception:
            pass


class OnnxRuntimeBackend(_BackendProtocol):
    def __init__(
        self,
        *,
        model_path: Path,
        imgsz: int,
        conf_threshold: float,
        iou_threshold: float,
    ) -> None:
        if ort is None:
            raise InferenceBackendError(
                f"缺少 onnxruntime 运行依赖: {ONNXRUNTIME_IMPORT_ERROR}"
            )

        self._imgsz = imgsz
        self._conf_threshold = conf_threshold
        self._iou_threshold = iou_threshold
        providers = []
        available = ort.get_available_providers()
        if "CUDAExecutionProvider" in available:
            providers.append("CUDAExecutionProvider")
        providers.append("CPUExecutionProvider")
        self._session = ort.InferenceSession(str(model_path), providers=providers)
        self._input_name = self._session.get_inputs()[0].name

    def predict(self, frame: np.ndarray) -> list[Detection]:
        model_input, meta = preprocess_frame(frame, self._imgsz, np.float32)
        output = self._session.run(None, {self._input_name: model_input})[0]
        return decode_detections(
            output=output,
            meta=meta,
            conf_threshold=self._conf_threshold,
            iou_threshold=self._iou_threshold,
        )

    def close(self) -> None:
        return


@dataclass(frozen=True)
class PreprocessMeta:
    original_width: int
    original_height: int
    ratio: float
    pad_left: int
    pad_top: int


def preprocess_frame(frame: np.ndarray, imgsz: int, dtype: np.dtype) -> tuple[np.ndarray, PreprocessMeta]:
    original_height, original_width = frame.shape[:2]
    ratio = min(imgsz / original_width, imgsz / original_height)
    resized_width = int(round(original_width * ratio))
    resized_height = int(round(original_height * ratio))

    resized = cv2.resize(frame, (resized_width, resized_height), interpolation=cv2.INTER_LINEAR)
    pad_width = imgsz - resized_width
    pad_height = imgsz - resized_height
    pad_left = pad_width // 2
    pad_right = pad_width - pad_left
    pad_top = pad_height // 2
    pad_bottom = pad_height - pad_top
    letterboxed = cv2.copyMakeBorder(
        resized,
        pad_top,
        pad_bottom,
        pad_left,
        pad_right,
        cv2.BORDER_CONSTANT,
        value=(114, 114, 114),
    )

    rgb = cv2.cvtColor(letterboxed, cv2.COLOR_BGR2RGB)
    chw = np.transpose(rgb, (2, 0, 1)).astype(np.float32) / 255.0
    model_input = np.expand_dims(np.ascontiguousarray(chw), axis=0).astype(dtype, copy=False)
    meta = PreprocessMeta(
        original_width=original_width,
        original_height=original_height,
        ratio=ratio,
        pad_left=pad_left,
        pad_top=pad_top,
    )
    return model_input, meta


def decode_detections(
    *,
    output: np.ndarray,
    meta: PreprocessMeta,
    conf_threshold: float,
    iou_threshold: float,
) -> list[Detection]:
    predictions = np.asarray(output)
    if predictions.ndim != 3:
        return []

    predictions = predictions[0]
    if predictions.shape[0] <= predictions.shape[1]:
        predictions = predictions.transpose(1, 0)

    if predictions.shape[1] < 5:
        return []

    boxes_xywh = predictions[:, :4].astype(np.float32, copy=False)
    class_scores = predictions[:, 4:].astype(np.float32, copy=False)
    if class_scores.size == 0:
        return []

    class_indices = np.argmax(class_scores, axis=1)
    scores = class_scores[np.arange(class_scores.shape[0]), class_indices]
    candidate_mask = scores >= conf_threshold
    if not np.any(candidate_mask):
        return []

    boxes_xywh = boxes_xywh[candidate_mask]
    class_indices = class_indices[candidate_mask]
    scores = scores[candidate_mask]
    boxes_xyxy = xywh_to_xyxy(boxes_xywh)
    boxes_xyxy = scale_boxes_to_original(boxes_xyxy, meta)

    detections: list[Detection] = []
    for class_index in np.unique(class_indices):
        class_mask = class_indices == class_index
        class_boxes = boxes_xyxy[class_mask]
        class_scores_subset = scores[class_mask]
        keep_indices = non_max_suppression(class_boxes, class_scores_subset, iou_threshold)
        class_global_indices = np.flatnonzero(class_mask)[keep_indices]
        for global_index in class_global_indices:
            x1, y1, x2, y2 = boxes_xyxy[global_index]
            width = max(0.0, x2 - x1)
            height = max(0.0, y2 - y1)
            if width <= 0.0 or height <= 0.0:
                continue
            center_x = x1 + width / 2.0
            center_y = y1 + height / 2.0
            detections.append(
                Detection(
                    class_index=int(class_indices[global_index]),
                    score=float(scores[global_index]),
                    center_x=float(center_x / meta.original_width),
                    center_y=float(center_y / meta.original_height),
                    width=float(width / meta.original_width),
                    height=float(height / meta.original_height),
                )
            )

    detections.sort(key=lambda item: item.score, reverse=True)
    return detections


def xywh_to_xyxy(boxes_xywh: np.ndarray) -> np.ndarray:
    boxes_xyxy = np.empty_like(boxes_xywh)
    boxes_xyxy[:, 0] = boxes_xywh[:, 0] - boxes_xywh[:, 2] / 2.0
    boxes_xyxy[:, 1] = boxes_xywh[:, 1] - boxes_xywh[:, 3] / 2.0
    boxes_xyxy[:, 2] = boxes_xywh[:, 0] + boxes_xywh[:, 2] / 2.0
    boxes_xyxy[:, 3] = boxes_xywh[:, 1] + boxes_xywh[:, 3] / 2.0
    return boxes_xyxy


def scale_boxes_to_original(boxes_xyxy: np.ndarray, meta: PreprocessMeta) -> np.ndarray:
    boxes = boxes_xyxy.copy()
    boxes[:, [0, 2]] -= meta.pad_left
    boxes[:, [1, 3]] -= meta.pad_top
    boxes /= meta.ratio
    boxes[:, [0, 2]] = boxes[:, [0, 2]].clip(0, meta.original_width)
    boxes[:, [1, 3]] = boxes[:, [1, 3]].clip(0, meta.original_height)
    return boxes


def non_max_suppression(boxes: np.ndarray, scores: np.ndarray, iou_threshold: float) -> np.ndarray:
    if boxes.size == 0:
        return np.empty((0,), dtype=np.int64)

    order = scores.argsort()[::-1]
    keep: list[int] = []
    while order.size > 0:
        current = int(order[0])
        keep.append(current)
        if order.size == 1:
            break

        remaining = order[1:]
        ious = compute_iou(boxes[current], boxes[remaining])
        order = remaining[ious <= iou_threshold]

    return np.asarray(keep, dtype=np.int64)


def compute_iou(box: np.ndarray, other_boxes: np.ndarray) -> np.ndarray:
    x1 = np.maximum(box[0], other_boxes[:, 0])
    y1 = np.maximum(box[1], other_boxes[:, 1])
    x2 = np.minimum(box[2], other_boxes[:, 2])
    y2 = np.minimum(box[3], other_boxes[:, 3])

    intersection = np.maximum(0.0, x2 - x1) * np.maximum(0.0, y2 - y1)
    box_area = np.maximum(0.0, box[2] - box[0]) * np.maximum(0.0, box[3] - box[1])
    other_areas = np.maximum(0.0, other_boxes[:, 2] - other_boxes[:, 0]) * np.maximum(0.0, other_boxes[:, 3] - other_boxes[:, 1])
    union = np.maximum(box_area + other_areas - intersection, 1e-6)
    return intersection / union
