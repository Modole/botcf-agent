# BOTCF 0.3.11 测试版

本版本用于验证第三方桌面集成页面、云端登录稳定性，以及 Qwen 模型与新版 `pi-ai` 的兼容性。

## 主要更新

- 新增 `laobos.project.integration` 列表槽，第三方插件可以把完整工作台页面注册到右侧“集成管理”，无需修改宿主插件或安装包内容。
- 集成页面支持稳定排序、动态注册与移除、定向渲染、默认插件图标和面包屑显示。
- 云端登录状态的自动校验间隔调整为 3 分钟；连续三次校验失败后才退出登录，单次网络波动不再直接清除授权。
- 修正 `qwen3.8-max` 模型别名，并为 `qwen3.8-27b` 及其命名空间形式补充文本和图片输入能力。
- 将 `@earendil-works/pi-ai` 升级到 `0.84.2`，并通过 override 保持 DSH 适配器使用相同版本。

## 更新资产

- macOS arm64：DMG、自动更新 ZIP、blockmap、`latest-mac.yml`。
- Windows x64：NSIS 安装器、blockmap、`latest.yml`。
- 所有文件提供统一 SHA-256 校验清单。

## 测试签名说明

本次 macOS 构建使用固定要求的临时签名，未进行 Apple 公证；Windows 安装器未使用正式 Authenticode 证书，仅用于受控测试。
