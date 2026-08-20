# BOTCF 0.3.7 测试版

本版本用于验证 Windows 版本中心、完整会话导出和应用内更新链路。

## 主要修复

- Windows 安装包内置经过 SHA-256 固定校验的官方 MinGit，版本中心不再依赖系统 `PATH` 或用户预先安装 Git。
- 兼容 Git for Windows 的系统级、当前用户、Scoop 与 Chocolatey 安装路径；找不到外部 Git 时自动使用内置运行时。
- Git 确实不可用时显示中文处理建议，不再直接暴露 `spawn git ENOENT`。
- 会话导出升级为独立 HTML，支持展开折叠内容、内嵌图片及离线交互查看。
- 云端登录插件统一接管网络搜索，支持平台搜索令牌，并按 SearXNG、Brave Search、Bing RSS 形成可用的回退链路。
- OpenAI 兼容模型可以把文本 `<think>` 流转换为独立推理块；GPT 系列切换到 Responses 流并保持稳定的提示缓存亲和标识。
- 会话界面隐藏内部 context 流程节点，导出结果与正常阅读界面保持一致。

## 更新资产

- macOS arm64：DMG、自动更新 ZIP、blockmap、`latest-mac.yml`。
- Windows x64：NSIS 安装器、blockmap、`latest.yml`。
- 所有文件提供统一 SHA-256 校验清单。

## 测试签名说明

本次 macOS 构建使用固定要求的临时签名，未进行 Apple 公证；Windows 安装器未使用正式 Authenticode 证书，仅用于受控测试。
