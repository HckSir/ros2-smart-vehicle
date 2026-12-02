#!/usr/bin/env python3

import json
import re
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path


IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp"}
PREFERRED_LABEL_ORDER = ["green", "red", "right", "stop", "speed5"]
DEFAULT_SOURCE_ROOT = Path(__file__).resolve().parent / "data" / "annotated"
CAPTURE_TIMESTAMP_PATTERN = re.compile(r"(?:^|_)(\d{8})_(\d{6})(?:_|$)")


@dataclass(frozen=True)
class AnnotationShape:
    label: str
    center_x: float
    center_y: float
    width: float
    height: float


@dataclass(frozen=True)
class AnnotationParseResult:
    shapes: list[AnnotationShape]
    invalid_entries: int


@dataclass(frozen=True)
class AnnotationFileInfo:
    image_path: Path
    annotation_path: Path | None
    annotation_kind: str | None
    group: str


def extract_capture_datetime(image_path: Path) -> datetime | None:
    match = CAPTURE_TIMESTAMP_PATTERN.search(image_path.stem)
    if match is None:
        return None
    try:
        return datetime.strptime(f"{match.group(1)}_{match.group(2)}", "%Y%m%d_%H%M%S")
    except ValueError:
        return None


def load_labels(labels_path: Path) -> list[str]:
    if not labels_path.exists():
        return []
    labels = [
        line.strip()
        for line in labels_path.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]
    if len(labels) != len(set(labels)):
        raise SystemExit(f"labels.txt 存在重复类别名: {labels_path}")
    return labels


def order_labels(discovered_labels: list[str]) -> list[str]:
    unique = []
    seen = set()
    for label in discovered_labels:
        normalized = label.strip()
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        unique.append(normalized)
    ordered = [label for label in PREFERRED_LABEL_ORDER if label in seen]
    ordered.extend(label for label in unique if label not in set(ordered))
    return ordered


def ensure_labels_for_json_source(*, labels_path: Path, source_root: Path) -> list[str]:
    frozen_labels = load_labels(labels_path)
    discovered_labels = discover_labels_from_json(source_root)
    if frozen_labels:
        unknown = [label for label in discovered_labels if label not in set(frozen_labels)]
        if unknown:
            raise SystemExit(
                "JSON 标注中发现 labels.txt 未定义的新标签，请先确认并追加到 labels.txt 末尾："
                + ", ".join(unknown)
            )
        return frozen_labels
    if not discovered_labels:
        raise SystemExit(f"未在 JSON 标注中发现任何标签，无法自动生成 labels.txt: {source_root}")
    ordered = order_labels(discovered_labels)
    labels_path.parent.mkdir(parents=True, exist_ok=True)
    labels_path.write_text("\n".join(ordered) + "\n", encoding="utf-8")
    return ordered


def discover_labels_from_json(source_root: Path) -> list[str]:
    labels = []
    seen = set()
    for json_path in sorted(source_root.glob("*.json")):
        data = json.loads(json_path.read_text(encoding="utf-8"))
        for shape in data.get("shapes", []):
            label = str(shape.get("label", "")).strip()
            if not label or label in seen:
                continue
            seen.add(label)
            labels.append(label)
    return labels


def detect_source_layout(source_root: Path) -> str:
    flat_images = [
        path for path in sorted(source_root.glob("*"))
        if path.is_file() and path.suffix.lower() in IMAGE_SUFFIXES
    ]
    if flat_images:
        return "flat"
    session_dirs = [
        path for path in sorted(source_root.iterdir())
        if path.is_dir() and (path / "images").is_dir() and (path / "labels").is_dir()
    ]
    if session_dirs:
        return "session"
    raise SystemExit(
        f"未识别到可用标注数据布局: {source_root}\n"
        "支持两种结构：\n"
        "1) 扁平目录：同一目录直接混放图片和同名 .json / .txt\n"
        "2) 旧 session 目录：<session>/images 与 <session>/labels"
    )


def iter_flat_annotation_files(source_root: Path) -> list[AnnotationFileInfo]:
    items = []
    for image_path in sorted(source_root.glob("*")):
        if not image_path.is_file() or image_path.suffix.lower() not in IMAGE_SUFFIXES:
            continue
        json_path = source_root / f"{image_path.stem}.json"
        txt_path = source_root / f"{image_path.stem}.txt"
        if json_path.exists():
            items.append(
                AnnotationFileInfo(
                    image_path=image_path,
                    annotation_path=json_path,
                    annotation_kind="json",
                    group=source_root.name,
                )
            )
        elif txt_path.exists():
            items.append(
                AnnotationFileInfo(
                    image_path=image_path,
                    annotation_path=txt_path,
                    annotation_kind="txt",
                    group=source_root.name,
                )
            )
        else:
            items.append(
                AnnotationFileInfo(
                    image_path=image_path,
                    annotation_path=None,
                    annotation_kind=None,
                    group=source_root.name,
                )
            )
    return items


def iter_session_annotation_files(source_root: Path) -> list[AnnotationFileInfo]:
    items = []
    for session_dir in sorted(source_root.iterdir()):
        if not session_dir.is_dir():
            continue
        images_dir = session_dir / "images"
        labels_dir = session_dir / "labels"
        if not images_dir.is_dir() or not labels_dir.is_dir():
            continue
        for image_path in sorted(images_dir.glob("*")):
            if not image_path.is_file() or image_path.suffix.lower() not in IMAGE_SUFFIXES:
                continue
            txt_path = labels_dir / f"{image_path.stem}.txt"
            items.append(
                AnnotationFileInfo(
                    image_path=image_path,
                    annotation_path=txt_path if txt_path.exists() else None,
                    annotation_kind="txt" if txt_path.exists() else None,
                    group=session_dir.name,
                )
            )
    return items


def parse_anylabeling_json(annotation_path: Path) -> AnnotationParseResult:
    data = json.loads(annotation_path.read_text(encoding="utf-8"))
    image_width = data.get("imageWidth")
    image_height = data.get("imageHeight")
    if not isinstance(image_width, (int, float)) or not isinstance(image_height, (int, float)):
        raise SystemExit(f"AnyLabeling JSON 缺失 imageWidth/imageHeight: {annotation_path}")
    if image_width <= 0 or image_height <= 0:
        raise SystemExit(f"AnyLabeling JSON 图像尺寸非法: {annotation_path}")

    shapes = []
    invalid_entries = 0
    for raw_shape in data.get("shapes", []):
        label = str(raw_shape.get("label", "")).strip()
        if not label:
            invalid_entries += 1
            continue
        if raw_shape.get("shape_type", "rectangle") != "rectangle":
            invalid_entries += 1
            continue
        points = raw_shape.get("points")
        if not isinstance(points, list) or len(points) < 2:
            invalid_entries += 1
            continue
        try:
            xs = [float(point[0]) for point in points]
            ys = [float(point[1]) for point in points]
        except (TypeError, ValueError, IndexError):
            invalid_entries += 1
            continue
        x1 = max(0.0, min(xs))
        y1 = max(0.0, min(ys))
        x2 = min(float(image_width), max(xs))
        y2 = min(float(image_height), max(ys))
        width = max(0.0, x2 - x1)
        height = max(0.0, y2 - y1)
        if width <= 0 or height <= 0:
            invalid_entries += 1
            continue
        center_x = ((x1 + x2) / 2.0) / float(image_width)
        center_y = ((y1 + y2) / 2.0) / float(image_height)
        shapes.append(
            AnnotationShape(
                label=label,
                center_x=center_x,
                center_y=center_y,
                width=width / float(image_width),
                height=height / float(image_height),
            )
        )
    return AnnotationParseResult(shapes=shapes, invalid_entries=invalid_entries)


def parse_yolo_txt(annotation_path: Path, labels: list[str]) -> AnnotationParseResult:
    shapes = []
    invalid_entries = 0
    for raw_line in annotation_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line:
            continue
        parts = line.split()
        if len(parts) != 5:
            invalid_entries += 1
            continue
        try:
            class_id = int(parts[0])
            center_x, center_y, width, height = (float(value) for value in parts[1:])
        except ValueError:
            invalid_entries += 1
            continue
        if class_id < 0 or class_id >= len(labels):
            invalid_entries += 1
            continue
        if min(center_x, center_y, width, height) < 0:
            invalid_entries += 1
            continue
        shapes.append(
            AnnotationShape(
                label=labels[class_id],
                center_x=center_x,
                center_y=center_y,
                width=width,
                height=height,
            )
        )
    return AnnotationParseResult(shapes=shapes, invalid_entries=invalid_entries)


def parse_annotation(annotation_info: AnnotationFileInfo, labels: list[str]) -> AnnotationParseResult:
    if annotation_info.annotation_path is None or annotation_info.annotation_kind is None:
        return AnnotationParseResult(shapes=[], invalid_entries=0)
    if annotation_info.annotation_kind == "json":
        return parse_anylabeling_json(annotation_info.annotation_path)
    if annotation_info.annotation_kind == "txt":
        return parse_yolo_txt(annotation_info.annotation_path, labels)
    raise SystemExit(f"不支持的标注类型: {annotation_info.annotation_kind}")


def build_yolo_lines(shapes: list[AnnotationShape], labels: list[str]) -> list[str]:
    label_to_id = {label: index for index, label in enumerate(labels)}
    lines = []
    for shape in shapes:
        if shape.label not in label_to_id:
            raise SystemExit(f"发现 labels.txt 未定义的标签: {shape.label}")
        class_id = label_to_id[shape.label]
        lines.append(
            f"{class_id} "
            f"{shape.center_x:.6f} {shape.center_y:.6f} {shape.width:.6f} {shape.height:.6f}"
        )
    return lines
