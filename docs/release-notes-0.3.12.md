# BOTCF 0.3.12 测试版

本版本在 0.3.11 的第三方集成页面能力上补充插件自定义 SVG 图标支持，并包含 0.3.11 的全部云端登录和模型兼容改进。

## 主要更新

- `laobos.project.integration` 页面组件可通过 `projectIntegrationIcon` 声明自己的 SVG 图标。
- 自定义图标同时用于右侧项目导航和页面面包屑；未声明图标时继续使用通用插件图标。
- 图标组件接收并透传 `size` 与 `className`，插件可以维护自己的视觉资源，无需修改宿主中的插件 ID 映射。
- 包含第三方集成页面动态注册、云端登录连续失败保护、Qwen 3.8 多模态能力修正和 `pi-ai 0.84.2` 升级。

## 更新资产

- macOS arm64：DMG、自动更新 ZIP、blockmap、`latest-mac.yml`。
- Windows x64：NSIS 安装器、blockmap、`latest.yml`。
- 所有文件提供统一 SHA-256 校验清单。

## 测试签名说明

本次 macOS 构建使用固定要求的临时签名，未进行 Apple 公证；Windows 安装器未使用正式 Authenticode 证书，仅用于受控测试。
