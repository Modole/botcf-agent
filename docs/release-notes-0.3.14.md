# BOTCF 0.3.14 测试版

本版本扩展 SSH 桌面工具与 Agent 远程操作能力，并改善系统安全存储不可用时的云端登录体验。

## 主要更新

- SSH 终端、Agent 命令和 SFTP 统一使用主进程共享连接服务，保持一致的主机密钥校验和凭据保护。
- 支持导入 OpenSSH 配置、默认身份文件、SSH Agent、ProxyJump 跳板连接，以及桌面端文件上传和下载。
- 新增受本机会话令牌保护的 SSH Agent 桥接；远程命令和写文件操作继续要求明确理由并进入审批流程。
- 系统安全存储不可用时，自动登录凭据可临时保存在当前进程内存中，不写入磁盘，并在退出时清除。
- 增加 SSH TOFU、终端、Agent 桥接、SFTP 接口和临时凭据回退测试。

## 更新资产

- macOS arm64：DMG、自动更新 ZIP、blockmap、`latest-mac.yml`。
- Windows x64：NSIS 安装器、blockmap、`latest.yml`。
- 所有文件提供统一 SHA-256 校验清单。

## 测试签名说明

本次 macOS 构建使用固定要求的临时签名，未进行 Apple 公证；Windows 安装器未使用正式 Authenticode 证书，仅用于受控测试。
