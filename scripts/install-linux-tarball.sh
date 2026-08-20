#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
SOURCE_APP=${BOTCF_SOURCE_APP:-"$SCRIPT_DIR/app"}
MODE=user
PREFIX=""
NO_DESKTOP=0

usage() {
  cat <<'EOF'
用法：./install.sh [选项]

默认安装到当前用户目录。选项：
  --user                 安装到 ~/.local/share/botcf-agent（默认）
  --system               安装到 /opt/botcf-agent，需要 root
  --prefix <目录>        指定安装目录；不会自动切换安装权限
  --no-desktop           不创建桌面启动项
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
    --no-desktop)
      NO_DESKTOP=1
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

[[ -d "$SOURCE_APP" ]] || { echo "找不到打包应用目录：$SOURCE_APP" >&2; exit 1; }
[[ -x "$SOURCE_APP/botcf-agent" ]] || {
  echo "打包应用缺少可执行文件：$SOURCE_APP/botcf-agent" >&2
  exit 1
}

if [[ -z "$PREFIX" ]]; then
  if [[ "$MODE" == system ]]; then
    PREFIX=/opt/botcf-agent
  else
    PREFIX=${XDG_DATA_HOME:-"$HOME/.local/share"}/botcf-agent
  fi
fi

if [[ "$MODE" == system && ${EUID:-$(id -u)} -ne 0 ]]; then
  echo "--system 安装需要 root；请使用 sudo ./install.sh --system。" >&2
  exit 1
fi

PARENT_DIR=$(dirname -- "$PREFIX")
install -d -m 755 "$PARENT_DIR"
PREFIX=$(CDPATH= cd -- "$PARENT_DIR" && pwd)/$(basename -- "$PREFIX")
[[ "$PREFIX" != "/" ]] || { echo "安装目录不能是根目录。" >&2; exit 2; }
PARENT_DIR=$(dirname -- "$PREFIX")
STAGE_DIR="$PARENT_DIR/.botcf-agent-install.$$"
BACKUP_DIR="${PREFIX}.backup.$(date +%Y%m%d%H%M%S)"

cleanup() {
  rm -rf -- "$STAGE_DIR"
}
trap cleanup EXIT

rm -rf -- "$STAGE_DIR"
install -d -m 755 "$STAGE_DIR"
cp -a "$SOURCE_APP/." "$STAGE_DIR/"
chmod 755 "$STAGE_DIR/botcf-agent"

if [[ "$MODE" == system && -f "$STAGE_DIR/chrome-sandbox" ]]; then
  chown root:root "$STAGE_DIR/chrome-sandbox"
  chmod 4755 "$STAGE_DIR/chrome-sandbox" 2>/dev/null || {
    echo "警告：无法设置 chrome-sandbox 的 setuid 权限，运行时可能受系统沙箱策略影响。" >&2
  }
fi

if [[ -e "$PREFIX" || -L "$PREFIX" ]]; then
  mv -- "$PREFIX" "$BACKUP_DIR"
  echo "旧版本已保留到：$BACKUP_DIR"
fi
mv -- "$STAGE_DIR" "$PREFIX"

if [[ "$MODE" == system ]]; then
  BIN_DIR=/usr/local/bin
  DESKTOP_FILE=/usr/share/applications/botcf-agent.desktop
else
  BIN_DIR=${XDG_BIN_HOME:-"$HOME/.local/bin"}
  DESKTOP_FILE=${XDG_DATA_HOME:-"$HOME/.local/share"}/applications/botcf-agent.desktop
fi

install -d -m 755 "$BIN_DIR"
ln -sfn "$PREFIX/botcf-agent" "$BIN_DIR/botcf-agent"

if ((NO_DESKTOP == 0)); then
  install -d -m 755 "$(dirname -- "$DESKTOP_FILE")"
  ICON_PATH="$PREFIX/resources/app.asar.unpacked/packages/laobos-system-tools/assets/botcf-logo.png"
  if [[ ! -f "$ICON_PATH" ]]; then
    ICON_PATH="$PREFIX/public/botcf-logo.png"
  fi
  cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Name=BOTCF
Comment=BOTCF Agent
Exec=$PREFIX/botcf-agent %U
Icon=$ICON_PATH
Terminal=false
Type=Application
Categories=Development;
StartupWMClass=botcf-agent
EOF
  chmod 644 "$DESKTOP_FILE"
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "$(dirname -- "$DESKTOP_FILE")" >/dev/null 2>&1 || true
  fi
fi

echo "BOTCF Linux 版本安装完成。"
echo "应用目录：$PREFIX"
echo "命令：$BIN_DIR/botcf-agent"
