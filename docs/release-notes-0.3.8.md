# BOTCF 0.3.8 测试版

本版本用于验证 DeepSeek Harness rc.7 升级、沙箱权限兼容以及 Windows 桌面端稳定性修复。

## 主要更新

- DeepSeek Harness 从 `0.1.0-rc.6` 升级到 `0.1.0-rc.7`，同步更新BOTCF云端授权与系统工具插件依赖。
- `node-pty` 升级到 `1.2.0-beta.15`，继续通过打包检查验证 macOS 与 Windows 原生终端运行时。
- 增加可重复应用的 DSH Sandbox 补丁：工具重复声明当前已经生效的沙箱模式时按幂等请求执行，不再误触发审批或阻断命令；真实升权仍沿用原审批流程。
- Windows 上传文件名会替换系统禁用字符、清理尾部点和空格，并规避 `CON`、`NUL` 等保留名称。
- 应用托管端口探测支持通配地址监听，避免服务实际启动后仍被错误判定为未就绪。

## 更新资产

- macOS arm64：DMG、自动更新 ZIP、blockmap、`latest-mac.yml`。
- Windows x64：NSIS 安装器、blockmap、`latest.yml`。
- 所有文件提供统一 SHA-256 校验清单。

## 测试签名说明

本次 macOS 构建使用固定要求的临时签名，未进行 Apple 公证；Windows 安装器未使用正式 Authenticode 证书，仅用于受控测试。
