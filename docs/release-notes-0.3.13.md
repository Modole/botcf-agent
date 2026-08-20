# BOTCF 0.3.13 测试版

本版本修复安装版 Grep/Glob 无法启动内置 ripgrep 的问题，并补齐原生可执行组件的打包后启动校验。

## 主要更新

- ripgrep 在 Electron ASAR 环境中改为返回 `app.asar.unpacked` 真实路径，macOS 与 Windows 安装版均可正常使用 Grep 和 Glob。
- 同步修复 Windows SSH Pageant 辅助程序和未来 Linux Landlock 启动器的同类路径隐患。
- 新增跨平台打包冒烟测试：使用打包后的 Electron 加载应用依赖并实际执行 `rg --version`。
- Windows 校验继续覆盖 MinGit、Koffi、Sharp、SWC、node-pty 等原生运行时文件。

## 更新资产

- macOS arm64：DMG、自动更新 ZIP、blockmap、`latest-mac.yml`。
- Windows x64：NSIS 安装器、blockmap、`latest.yml`。
- 所有文件提供统一 SHA-256 校验清单。

## 测试签名说明

本次 macOS 构建使用固定要求的临时签名，未进行 Apple 公证；Windows 安装器未使用正式 Authenticode 证书，仅用于受控测试。
