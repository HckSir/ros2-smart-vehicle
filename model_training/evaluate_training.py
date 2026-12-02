#!/usr/bin/env python3

import argparse
import json
from collections import Counter
from pathlib import Path


def parse_args():
    parser = argparse.ArgumentParser(description="基于训练产物生成自动评估与优化建议")
    parser.add_argument("--run-dir", required=True, help="训练输出目录，例如 model_training/data/runs/<run_name>")
    return parser.parse_args()


def load_summary(run_dir: Path) -> dict:
    summary_path = run_dir / "pipeline_summary.json"
    if not summary_path.exists():
        raise SystemExit(f"未找到 pipeline_summary.json: {summary_path}")
    return json.loads(summary_path.read_text(encoding="utf-8"))


def load_labels(labels_path: Path) -> list[str]:
    return [
        line.strip()
        for line in labels_path.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.lstrip().startswith("#")
    ]


def summarize_dataset(dataset_root: Path, labels: list[str]) -> dict:
    per_split = {}
    total_boxes = Counter()
    total_images = Counter()
    for split in ("train", "val", "test"):
        label_dir = dataset_root / "labels" / split
        split_boxes = Counter()
        split_images = Counter()
        backgrounds = 0
        total_images_in_split = 0
        for txt in sorted(label_dir.glob("*.txt")):
            total_images_in_split += 1
            lines = [line.strip() for line in txt.read_text(encoding="utf-8").splitlines() if line.strip()]
            if not lines:
                backgrounds += 1
                continue
            seen = set()
            for line in lines:
                class_id = int(line.split()[0])
                split_boxes[class_id] += 1
                seen.add(class_id)
            for class_id in seen:
                split_images[class_id] += 1
        per_split[split] = {
            "images": total_images_in_split,
            "backgrounds": backgrounds,
            "boxes": {labels[class_id]: split_boxes[class_id] for class_id in range(len(labels))},
            "images_per_class": {labels[class_id]: split_images[class_id] for class_id in range(len(labels))},
        }
        total_boxes.update(split_boxes)
        total_images.update(split_images)
    return {
        "splits": per_split,
        "total_boxes": {labels[class_id]: total_boxes[class_id] for class_id in range(len(labels))},
        "total_images": {labels[class_id]: total_images[class_id] for class_id in range(len(labels))},
    }


def build_recommendations(*, summary: dict, dataset_stats: dict) -> list[dict]:
    recommendations = []
    val_metrics = summary["evaluations"]["val"]
    test_metrics = summary["evaluations"]["test"]
    labels = list(dataset_stats["total_boxes"].keys())
    test_split = dataset_stats["splits"]["test"]
    val_split = dataset_stats["splits"]["val"]
    train_split = dataset_stats["splits"]["train"]
    test_class_maps = test_metrics.get("per_class_map50_95", {})

    if test_split["backgrounds"] == 0:
        recommendations.append(
            {
                "priority": "high",
                "direction": "补负样本",
                "reason": "测试集当前没有背景负样本，无法有效评估无目标场景误检率。",
            }
        )
    elif test_split["backgrounds"] < 3:
        recommendations.append(
            {
                "priority": "medium",
                "direction": "继续补负样本",
                "reason": f"测试集背景负样本仅 {test_split['backgrounds']} 张，建议提高到至少 5-10 张。",
            }
        )

    weak_classes = sorted(test_class_maps.items(), key=lambda item: item[1])
    if weak_classes:
        weakest_label, weakest_score = weak_classes[0]
        if weakest_score < 0.72:
            recommendations.append(
                {
                    "priority": "high",
                    "direction": f"重点补 {weakest_label}",
                    "reason": f"{weakest_label} 的 test mAP50-95 只有 {weakest_score:.3f}，优先补这个类别的困难样本。",
                }
            )
        elif weakest_score < 0.78:
            recommendations.append(
                {
                    "priority": "medium",
                    "direction": f"继续增强 {weakest_label}",
                    "reason": f"{weakest_label} 是当前最弱类，test mAP50-95 为 {weakest_score:.3f}。",
                }
            )

    total_box_counts = dataset_stats["total_boxes"]
    max_boxes = max(total_box_counts.values()) if total_box_counts else 0
    min_boxes = min(total_box_counts.values()) if total_box_counts else 0
    if min_boxes > 0 and max_boxes / min_boxes >= 2:
        strong_label = max(total_box_counts, key=total_box_counts.get)
        weak_label = min(total_box_counts, key=total_box_counts.get)
        recommendations.append(
            {
                "priority": "medium",
                "direction": "平衡类别分布",
                "reason": f"{strong_label} 标注框数明显多于 {weak_label}，建议优先补少样本类别而不是继续堆积强势类。",
            }
        )

    map50 = test_metrics["metrics/mAP50(B)"]
    map50_95 = test_metrics["metrics/mAP50-95(B)"]
    if map50 >= 0.99 and map50_95 < 0.80:
        recommendations.append(
            {
                "priority": "medium",
                "direction": "提升定位精度",
                "reason": f"test mAP50={map50:.3f} 很高，但 mAP50-95={map50_95:.3f} 仍有差距，建议统一标注框风格并继续补小目标/远距离样本。",
            }
        )

    if val_metrics["metrics/mAP50-95(B)"] - test_metrics["metrics/mAP50-95(B)"] > 0.03:
        recommendations.append(
            {
                "priority": "medium",
                "direction": "增加跨场景测试样本",
                "reason": f"val 与 test 的 mAP50-95 差值约 {val_metrics['metrics/mAP50-95(B)'] - test_metrics['metrics/mAP50-95(B)']:.3f}，说明仍有一定场景分布差异。",
            }
        )

    if val_split["images"] < 40 or test_split["images"] < 50:
        recommendations.append(
            {
                "priority": "low",
                "direction": "扩大验证/测试集",
                "reason": f"当前 val={val_split['images']}、test={test_split['images']}，建议继续补到每个 split 更稳定的规模。",
            }
        )

    if not recommendations:
        recommendations.append(
            {
                "priority": "low",
                "direction": "继续补跨场景数据",
                "reason": "当前指标整体稳定，下一步优先扩展跨时间、跨光照、跨距离场景样本。",
            }
        )
    return recommendations


def build_report(summary: dict, dataset_stats: dict) -> dict:
    labels_path = Path(summary["labels_path"])
    labels = load_labels(labels_path)
    recommendations = build_recommendations(summary=summary, dataset_stats=dataset_stats)
    report = {
        "run_name": summary["run_name"],
        "run_dir": summary["run_dir"],
        "labels": labels,
        "dataset": dataset_stats,
        "metrics": summary["evaluations"],
        "recommendations": recommendations,
    }
    return report


def render_markdown(report: dict) -> str:
    val_metrics = report["metrics"]["val"]
    test_metrics = report["metrics"]["test"]
    lines = [
        f"# 训练评估报告：{report['run_name']}",
        "",
        "## 指标摘要",
        "",
        f"- val mAP50-95: {val_metrics['metrics/mAP50-95(B)']:.3f}",
        f"- test mAP50-95: {test_metrics['metrics/mAP50-95(B)']:.3f}",
        f"- test precision: {test_metrics['metrics/precision(B)']:.3f}",
        f"- test recall: {test_metrics['metrics/recall(B)']:.3f}",
        "",
        "## 数据集摘要",
        "",
    ]
    for split in ("train", "val", "test"):
        info = report["dataset"]["splits"][split]
        lines.append(
            f"- {split}: images={info['images']}, backgrounds={info['backgrounds']}, boxes={sum(info['boxes'].values())}"
        )
    lines.extend(["", "## 优化建议", ""])
    for item in report["recommendations"]:
        lines.append(f"- [{item['priority']}] {item['direction']}：{item['reason']}")
    return "\n".join(lines) + "\n"


def main():
    args = parse_args()
    run_dir = Path(args.run_dir).expanduser()
    summary = load_summary(run_dir)
    dataset_root = Path(summary["dataset_root"])
    labels = load_labels(Path(summary["labels_path"]))
    dataset_stats = summarize_dataset(dataset_root, labels)
    report = build_report(summary, dataset_stats)

    json_path = run_dir / "evaluation_report.json"
    md_path = run_dir / "evaluation_report.md"
    json_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    md_path.write_text(render_markdown(report), encoding="utf-8")

    print(f"评估报告已生成: {json_path}")
    print(f"评估摘要: {md_path}")
    print("")
    print("优化建议：")
    for item in report["recommendations"]:
        print(f"- [{item['priority']}] {item['direction']}：{item['reason']}")


if __name__ == "__main__":
    main()
