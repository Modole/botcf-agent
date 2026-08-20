#!/usr/bin/env bash

set -Eeuo pipefail

MODE=user
PREFIX=""
FORCE=0

usage() {
  cat <<'EOF'
用法：./uninstall.sh [选项]

默认卸载当前用户安装的 BOTCF，但保留用户配置、登录凭据和 DSH 数据。

选项：
  --user                 卸载用户级安装（默认）
  --system               卸载 /opt/botcf-agent，需要 root
  --prefix <目录>        指定安装目录
  --force                应用仍在运行时继续卸载
  -h, --help             显示帮助
EOF
}

while (($# > 0)); do
  case "$1" in
    --user)
      MODE=user
      shift
      ;;
    --system)
      MODE=system
      shift
      ;;
    --prefix)
      [[ $# -ge 2 ]] || { echo "--prefix 需要一个目录。" >&2; exit 2; }
      PREFIX=$2
      shift 2
      ;;
    --force)
      FORCE=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数：$1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ -z "$PREFIX" ]]; then
  if [[ "$MODE" == system ]]; then
    PREFIX=/opt/botcf-agent
  else
    PREFIX=${XDG_DATA_HOME:-"$HOME/.local/share"}/botcf-agent
  fi
fi

if [[ "$MODE" == system && ${EUID:-$(id -u)} -ne 0 ]]; then
  echo "--system 卸载需要 root；请使用 sudo ./uninstall.sh --system。" >&2
  exit 1
fi

PREFIX=$(CDPATH= cd -- "$(dirname -- "$PREFIX")" && pwd)/$(basename -- "$PREFIX")
[[ "$PREFIX" != "/" && "$PREFIX" != "$HOME" ]] || {
  echo "拒绝卸载不安全的目录：$PREFIX" >&2
  exit 2
}

if ((FORCE == 0)) && command -v pgrep >/dev/null 2>&1; then
  if pgrep -f -- "${PREFIX}/botcf-agent( |$)" >/dev/null 2>&1; then
    echo "BOTCF 仍在运行，请先退出应用；如确认要继续，请加 --force。" >&2
    exit 1
  fi
fi

if [[ "$MODE" == system ]]; then
  BIN_DIR=/usr/local/bin
  DESKTOP_FILE=/usr/share/applications/botcf-agent.desktop
else
  BIN_DIR=${XDG_BIN_HOME:-"$HOME/.local/bin"}
  DESKTOP_FILE=${XDG_DATA_HOME:-"$HOME/.local/share"}/applications/botcf-agent.desktop
fi

BIN_LINK="$BIN_DIR/botcf-agent"
if [[ -L "$BIN_LINK" ]]; then
  LINK_TARGET=$(readlink -f -- "$BIN_LINK" 2>/dev/null || true)
  if [[ "$LINK_TARGET" == "$PREFIX/botcf-agent" ]]; then
    rm -f -- "$BIN_LINK"
  fi
fi

if [[ -f "$DESKTOP_FILE" ]] && grep -Fq "Exec=$PREFIX/botcf-agent" "$DESKTOP_FILE"; then
  rm -f -- "$DESKTOP_FILE"
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$(dirname -- "$DESKTOP_FILE")" >/dev/null 2>&1 || true
  fi
fi

if [[ -e "$PREFIX" || -L "$PREFIX" ]]; then
  rm -rf -- "$PREFIX"
  echo "已删除应用目录：$PREFIX"
else
  echo "应用目录不存在：$PREFIX"
fi

echo "BOTCF 已卸载。用户配置和 DSH 数据未删除。"
