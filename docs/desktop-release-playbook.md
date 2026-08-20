# 桌面打包与应用内更新手册

本文档记录BOTCF `0.3.4 → 0.3.5` 测试更新链的实现、故障和修复，作为后续桌面发布的标准操作手册。

## 1. 发布模型

BOTCF 的源码、安装包与自动更新元数据统一发布在公开仓库 `Modole/botcf-agent`。源码提交进入 `main`，与 `package.json` 版本一致的 Tag 触发 Desktop Release 工作流；Release 同时保存安装包、更新元数据、blockmap、发布说明和校验清单。

| 平台 | 首次安装 | 应用内更新 | 元数据 |
| --- | --- | --- | --- |
| macOS ARM64 | DMG | ZIP + blockmap | `latest-mac.yml` |
| Windows x64 | NSIS Setup EXE | EXE + blockmap | `latest.yml` |
| Linux x64/arm64 | tar.gz + `install.sh` | 重新安装 tar.gz | 无，校验 SHA-256 |

Release 公开前必须保证元数据引用的文件已经完整上传。

## 2. 标准构建命令

```bash
# macOS 正式构建；需要 Developer ID 和公证环境变量
npm run desktop:installer -- --mac dmg zip --arm64

# macOS ad-hoc 受控更新测试
npm run desktop:installer:test-update -- --mac dmg zip --arm64

# Windows x64
npm run desktop:installer -- --win nsis --x64

# Linux，必须分别在目标架构的原生 Linux 环境执行
npm run desktop:linux:tarball -- --x64
npm run desktop:linux:tarball -- --arm64
```

正式发布优先使用 GitHub Actions 的 `macos-15` 与 `windows-latest` 原生 Runner。跨平台构建只能用于受控测试，而且必须显式准备目标平台的 optional dependencies。

## 3. Release 必需资产

```text
botcf-agent-X.Y.Z-macos-arm64.dmg
botcf-agent-X.Y.Z-macos-arm64.dmg.blockmap
botcf-agent-X.Y.Z-macos-arm64.zip
botcf-agent-X.Y.Z-macos-arm64.zip.blockmap
latest-mac.yml

botcf-agent-X.Y.Z-windows-x64-setup.exe
botcf-agent-X.Y.Z-windows-x64-setup.exe.blockmap
latest.yml

botcf-agent-X.Y.Z-linux-x64.tar.gz
botcf-agent-X.Y.Z-linux-arm64.tar.gz

SHA256SUMS
```

验证命令：

```bash
node scripts/verify-update-release.mjs out/installers X.Y.Z
node scripts/verify-packaged-runtime.mjs out/installers/win-unpacked/resources/app.asar
node scripts/verify-desktop-resources.mjs out/installers/win-unpacked/resources
node scripts/verify-windows-packaged-runtime.mjs out/installers/win-unpacked/resources
node scripts/verify-packaged-executables.mjs \
  out/installers/win-unpacked/botcf-agent.exe \
  out/installers/win-unpacked/resources/app.asar
shasum -a 256 out/installers/*
```

Windows 专项验证当前检查 10 个 PE x64 文件，覆盖内置 MinGit、Koffi、Sharp/libvips、Next SWC、ripgrep、Node 内建加载器，以及 node-pty 的 ConPTY 模块、进程列表模块和兼容 DLL。只统计 npm 包数量不能证明原生运行时完整。

原生文件“存在”也不等于“可启动”。`verify-packaged-executables.mjs` 使用打包后的 Electron 作为 Node 运行时，从 `app.asar` 加载应用依赖，取得其实际返回的二进制路径并执行 `rg --version`；Linux 还校验 Landlock 启动器的物理路径。macOS、Windows 与 Linux 的正式工作流都必须运行该校验。

## 4. macOS 更新记录

### 4.1 ShipIt 签名校验失败

症状：

```text
Code signature ... did not pass validation:
代码不含资源，但签名指示这些资源必须存在
```

原因：基线应用和更新应用没有形成有效且一致的完整 Bundle 签名；仅签外层应用或用不同 designated requirement 会被 ShipIt 拒绝。

测试链修复：

1. electron-builder 先对嵌套组件执行标准 ad-hoc 签名。
2. `afterSign` 只重新签外层 `.app`。
3. 0.3.4 与 0.3.5 使用相同的固定测试 requirement：`identifier "com.botcf.dsh.agent"`。
4. 两版都执行 `codesign --verify --deep --strict` 并比对 designated requirement。

正式发布不能使用该测试 requirement；必须使用同一 Developer ID、hardened runtime、公证和 stapling。

### 4.2 下载后退出卡住、重启缓存消失

原因：界面状态不是持久状态，安装前 DSH 子进程也需要有序停止。

修复：

- 下载完成后把待安装版本写入桌面设置。
- 使用 electron-updater 的持久 `pending` 缓存。
- 重启后重新获取 Release 元数据并校验 SHA-512，再恢复缓存状态。
- `before-quit-for-update` 与普通 `before-quit` 共用 DSH 关闭流程。
- 安装失败保留缓存和错误，成功进入目标版本后清理记录。

## 5. Windows 打包记录

### 5.1 版本中心找不到 Git

症状：安装版进入“版本中心”显示 `spawn git ENOENT`。Electron 图形程序的 `PATH` 不一定继承终端环境；干净 Windows 也可能根本没有安装 Git。

处理：Windows 构建前由 `scripts/stage-windows-git.mjs` 下载固定版本的官方 MinGit，验证 SHA-256 后安全解压，并通过 `win.extraResources` 写入 `resources/git`。运行时依次检查 `LAOBOS_GIT_EXECUTABLE`、Git for Windows 的系统/当前用户目录、Scoop、Chocolatey、内置 MinGit，最后才回退到 `PATH`。正式构建必须保持以下校验：

- MinGit 下载地址与 SHA-256 必须固定，升级时两者一同评审。
- ZIP 条目必须拒绝绝对路径、`..`、反斜杠和符号链接。
- `verify-windows-packaged-runtime.mjs` 必须验证 `resources/git/cmd/git.exe` 是 Windows PE 文件。
- 若网络受限，可预下载归档并通过 `LAOBOS_MINGIT_ARCHIVE` 指向本地文件；仍会执行相同 SHA-256 校验。

### 5.2 Koffi 缺失

### 5.1 `Cannot find the native Koffi module`

症状：`@deepseek-ai/dsh-sandbox-local` 初始化失败。

原因：在 macOS 上执行 npm 安装时只得到 `@koromix/koffi-darwin-arm64`；Windows 打包排除 Darwin 包后，没有 `@koromix/koffi-win32-x64/win32_x64/koffi.node`。

### 5.2 `Could not load the sharp module using the win32-x64 runtime`

症状：Koffi 修好后，`@deepseek-ai/dsh-attachment-local` 初始化失败。

原因相同：Sharp 是平台可选依赖，跨平台安装没有准备 `@img/sharp-win32-x64` 及其 libvips DLL。

### 5.3 一次性修复原则

不要按错误提示逐个补包。应审计锁文件中所有生产期 Windows x64 optional dependencies，并在目标平台原生安装。当前需要关注：

```text
@koromix/koffi-win32-x64@3.1.5
@img/sharp-win32-x64@0.35.3
@next/swc-win32-x64-msvc@16.2.11
@vscode/ripgrep-win32-x64@1.18.0
node-addon-require-builtin-win32-x64-msvc@0.1.4
node-pty 的 win32-x64 `conpty.node`、`conpty_console_list.node`、`conpty/conpty.dll` 与 OpenConsole
```

Sharp 0.35.3 的 Windows 包自身携带 `libvips-42.dll` 和 `libvips-cpp-8.18.3.dll`。

生产解决方案是在 `windows-latest` 上执行干净的 `npm ci` 后构建。本地跨平台应急构建必须确认这些包实际存在，且构建后位于 `resources/app.asar.unpacked`；仅存在于构建机 `node_modules` 不算通过。

### 5.4 Grep/Glob 无法启动 ripgrep

症状：Grep 或 Glob 显示 `ripgrep launch failed`，底层错误在 macOS 通常为 `ENOTDIR`，Windows 通常为 `ENOENT`。

原因：Electron 对 `fs` 能透明读取 `app.asar`，所以 `existsSync` 可能返回成功；但 `child_process.spawn` 不能直接执行 ASAR 虚拟路径。`@vscode/ripgrep` 原本返回：

```text
resources/app.asar/node_modules/@vscode/ripgrep-<platform>/bin/rg[.exe]
```

真实可执行文件位于：

```text
resources/app.asar.unpacked/node_modules/@vscode/ripgrep-<platform>/bin/rg[.exe]
```

处理：通过 `patch-package` 在 ripgrep 解析后转换 ASAR 路径。同类修复也覆盖 `ssh2` 的 Windows Pageant 辅助程序和未来 Linux 构建的 Landlock 启动器。发布工作流必须实际执行打包后的 ripgrep，不能只检查文件存在或 PE/Mach-O 文件头。

## 6. 打包版 Logo 丢失记录

症状：源码启动时左上角显示 Logo，安装版只显示“BOTCF”文字。

原因：开发版插件使用符号链接，`packages/laobos-system-tools/lib/index.js` 可以通过 `../../../public` 读取仓库 Logo；打包版把插件复制到 DSH Home，该跨仓库相对路径不再存在。

修复：

- Logo 放入 `packages/laobos-system-tools/assets/botcf-logo.png`。
- Host 插件使用 `new URL("../assets/botcf-logo.png", import.meta.url)`。
- 插件复制指纹包含 assets，安装版会部署该图片。
- 测试同时验证包内图片、复制后的 assets 和品牌 HTTP 接口。

规则：插件运行时使用的图片、模板、脚本和配置必须 package-local，不能依赖项目根目录的相对路径。

## 7. 受控更新测试

1. 手动安装本地旧版本，例如 0.3.4。
2. 确认应用能够启动、Logo 正常、核心功能正常。
3. 在“设置 → 软件更新”检查云端 0.3.5。
4. 下载完成后退出并重新启动，确认缓存恢复且不重复完整下载。
5. 点击“重启并安装”，确认应用退出、安装器替换文件并重新启动。
6. 确认版本号、用户数据、Logo、对话、附件和 Shell 功能。

同一版本的 Release 资产被替换后，测试前必须删除旧下载文件和 updater 缓存，否则可能继续运行历史二进制。更推荐发布新的补丁版本，避免 CDN、浏览器或客户端缓存歧义。

## 8. 发布前检查表

- [ ] `package.json`、lockfile、Tag 和元数据版本一致。
- [ ] `npm run lint`、`npm test`、`npm run audit:public` 通过。
- [ ] 浏览器插件已重新构建，生成文件与源码一致。
- [ ] 所有插件运行时资源位于插件自身目录。
- [ ] macOS Bundle 深度签名、requirement、公证和 Gatekeeper 验证通过。
- [ ] Windows 原生运行时专项验证通过。
- [ ] 安装器在真实目标系统完成首次启动冒烟测试。
- [ ] 旧版到新版的下载、缓存恢复、重启安装和数据保留测试通过。
- [ ] Draft Release 资产齐全且大小正确后再上传 `latest*.yml`。
- [ ] 从公网重新下载元数据和完整安装器并校验 SHA256。

## 9. 故障快速定位

| 现象 | 优先检查 |
| --- | --- |
| macOS ShipIt signature validation | 两版完整 codesign、designated requirement、公证 |
| 下载完成后重启又下载 | pending 缓存、桌面 pendingUpdate、远端 SHA-512 |
| Windows `Cannot find native ... module` | 对应 win32-x64 optional package及 `.node/.dll/.exe` 是否在 asar.unpacked |
| 安装版 Logo/模板缺失 | 插件是否引用仓库外部相对路径、复制指纹是否包含 assets |
| 本地正确、安装版失败 | ASAR、插件 copy 模式、平台原生依赖、安装目录实际文件 |
| Grep/Glob 显示 `ripgrep launch failed` | `rgPath` 是否指向 `app.asar.unpacked`、打包后 `rg --version` 是否可执行 |
| 更新仍使用旧包 | 清理 updater 缓存、核对 SHA256、确认 Release asset 更新时间 |

## 10. 本次验证记录

- 测试链：本地 0.3.4 → GitHub Release 0.3.5。
- macOS：ad-hoc 同 requirement 测试链验证通过。
- Windows：补齐全部已识别生产原生组件后，0.3.4 首次启动功能验证通过。
- Windows 0.3.5 更新资产已生成并通过元数据、blockmap、SHA 和公网回读验证。
- 正式生产发布仍需 Apple Developer ID/公证与 Windows Authenticode。
