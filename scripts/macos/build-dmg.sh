#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.orbstack/bin:$HOME/.local/node/bin:$HOME/.bun/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
MAC_BUILD="$REPO_ROOT/.mac-build"
APP_NAME="Blinko Workbench"
APP_BUNDLE="$MAC_BUILD/stage/${APP_NAME}.app"
DMG_STAGE="$MAC_BUILD/dmg-stage"
RELEASE_DIR="$REPO_ROOT/release"
DMG_PATH="$RELEASE_DIR/Blinko-Workbench-1.8.9-arm64.dmg"
EP_VERSION="17.12.0-beta.19"
EP_TGZ="$MAC_BUILD/cache/ep-darwin-arm64-${EP_VERSION}.tgz"

mkdir -p "$MAC_BUILD/cache" "$MAC_BUILD/pg-raw"

if [ "${SKIP_WEB_BUILD:-0}" != "1" ]; then
  echo "==> 0a. Building web assets & server bundle..."
  cd "$REPO_ROOT"
  bun install --frozen-lockfile || bun install
  bun run prisma:generate
  bunx turbo run build:web
fi

if [ ! -f "$MAC_BUILD/pg-raw/package/native/bin/postgres" ]; then
  echo "==> 0b. Downloading embedded PostgreSQL (darwin-arm64 ${EP_VERSION})..."
  if [ ! -f "$EP_TGZ" ]; then
    # Fallback to legacy filename if cached locally
    if [ -f "$MAC_BUILD/cache/ep-darwin-arm64.tgz" ]; then
      cp "$MAC_BUILD/cache/ep-darwin-arm64.tgz" "$EP_TGZ"
    else
      curl -fsSL "https://registry.npmjs.org/@embedded-postgres/darwin-arm64/-/darwin-arm64-${EP_VERSION}.tgz" -o "$EP_TGZ"
    fi
  fi
  rm -rf "$MAC_BUILD/pg-raw"
  mkdir -p "$MAC_BUILD/pg-raw"
  tar -xzf "$EP_TGZ" -C "$MAC_BUILD/pg-raw"
fi

echo "==> 0c. Preparing standalone runtime..."
bun "$SCRIPT_DIR/prepare-runtime.ts"

echo "==> 1. Building app bundle structure..."
rm -rf "$MAC_BUILD/stage" "$DMG_STAGE"
mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources"
mkdir -p "$RELEASE_DIR" "$DMG_STAGE"

cp "$SCRIPT_DIR/Info.plist" "$APP_BUNDLE/Contents/Info.plist"
cp "$REPO_ROOT/app/src-tauri/icons/icon.icns" "$APP_BUNDLE/Contents/Resources/icon.icns"
cp "$REPO_ROOT/app/src-tauri/icons/icon.icns" "$APP_BUNDLE/Contents/Resources/default-icon.icns"

echo "==> 2. Compiling native Swift shell (arm64)..."
swiftc -O -target arm64-apple-macosx13.0 \
  "$SCRIPT_DIR/AppMain.swift" \
  -o "$APP_BUNDLE/Contents/MacOS/BlinkoWorkbench" \
  -framework Cocoa -framework WebKit
chmod +x "$APP_BUNDLE/Contents/MacOS/BlinkoWorkbench"

echo "==> 3. Copying self-contained runtime..."
cp -R "$MAC_BUILD/runtime" "$APP_BUNDLE/Contents/Resources/runtime"

echo "==> 4. Ad-hoc signing embedded binaries and app bundle..."
find "$APP_BUNDLE/Contents/Resources/runtime" -type f \( -name "*.dylib" -o -name "*.node" \) -print0 | \
  xargs -0 -I{} codesign --force --sign - "{}" 2>/dev/null || true
codesign --force --sign - "$APP_BUNDLE/Contents/Resources/runtime/bin/bun"
for pbin in initdb pg_ctl postgres; do
  codesign --force --sign - "$APP_BUNDLE/Contents/Resources/runtime/postgres/bin/$pbin"
done
codesign --force --sign - "$APP_BUNDLE/Contents/MacOS/BlinkoWorkbench"
codesign --force --sign - "$APP_BUNDLE"

echo "==> 5. Staging and creating compressed DMG..."
cp -R "$APP_BUNDLE" "$DMG_STAGE/${APP_NAME}.app"
ln -s /Applications "$DMG_STAGE/Applications"
cat > "$DMG_STAGE/首次安装说明.txt" <<'TXT'
Blinko Workbench (macOS Apple Silicon 独立一体版) 安装说明
==========================================================

1. 将「Blinko Workbench.app」拖入「Applications（应用程序）」文件夹完成安装。
2. 本安装包内置了完整后端服务与本地 PostgreSQL 数据库，无需额外安装 Node、Bun 或 Docker，发给其他 M1~M4 芯片 Mac 也可直接安装运行。
3. 仅在打开应用时启动后台进程；关闭窗口 / 退出应用时会自动停止本地数据库与服务，不添加开机启动项。
4. 首次打开若 macOS 提示“无法验证开发者/来自身份不明的开发者”，请在弹窗点“完成”后打开「系统设置 → 隐私与安全性」，拉到底部点击「仍要打开」即可正常使用。
5. 数据保存目录：~/Library/Application Support/BlinkoWorkbench/
TXT

rm -f "$DMG_PATH"
hdiutil create \
  -volname "Blinko Workbench 1.8.9" \
  -srcfolder "$DMG_STAGE" \
  -ov -format UDZO \
  -imagekey zlib-level=9 \
  "$DMG_PATH"

echo "==> 6. Verifying DMG..."
hdiutil verify "$DMG_PATH"
if [ "${SKIP_APP_INSTALL:-0}" != "1" ]; then
  echo "==> 7. Installing to /Applications..."
  rm -rf "/Applications/${APP_NAME}.app"
  cp -R "$APP_BUNDLE" "/Applications/${APP_NAME}.app"
  xattr -dr com.apple.quarantine "/Applications/${APP_NAME}.app" 2>/dev/null || true
  ls -ld "/Applications/${APP_NAME}.app"
fi

ls -lh "$DMG_PATH"
