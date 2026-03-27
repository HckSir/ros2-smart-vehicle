#!/usr/bin/env bash

set -euo pipefail

SCRIPT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
RULE_SOURCE="${SCRIPT_DIR}/../udev/80-tarkbot-base.rules"
RULE_TARGET="/etc/udev/rules.d/80-tarkbot-base.rules"
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    *)
      echo "未知参数：$1"
      exit 1
      ;;
  esac
done

if [[ ! -f "${RULE_SOURCE}" ]]; then
  echo "未找到底盘 udev 规则文件：${RULE_SOURCE}"
  exit 1
fi

if [[ "${DRY_RUN}" -eq 1 ]]; then
  echo "将安装底盘 udev 规则："
  echo "  源文件：${RULE_SOURCE}"
  echo "  目标文件：${RULE_TARGET}"
  exit 0
fi

sudo cp "${RULE_SOURCE}" "${RULE_TARGET}"
sudo udevadm control --reload-rules
sudo udevadm trigger

echo "底盘 udev 规则已安装到：${RULE_TARGET}"
echo "如果底盘已接入，请重新插拔设备，或确认系统中已出现 /dev/tarkbot_base"
