# 项目架构与运维总览

## 项目定位

BOTCF是基于 DeepSeek Harness（DSH）定制的本地优先 Electron Agent 客户端。DSH 提供会话、模型、工具、审批和 Web UI；本项目通过内置 DSH 插件补充品牌、登录、项目资源、文件、终端、SSH、应用管理、Shell/WSL 和软件更新能力。

源码仓库可以保持私有，公开发布仓库只保存安装器、应用内更新文件和校验清单。

## 运行链路

```text
Electron 主进程
  ├─ 启动本地 DSH 子进程（127.0.0.1 随机端口）
  ├─ 部署内置 @laobos/dsh-* 插件
  ├─ 注册受约束的 IPC / preload API
  ├─ 管理窗口、文件、终端、SSH、凭据和更新器
  └─ 加载 DSH 官方 Web UI
          ├─ 官方会话与设置
          └─ BOTCF客户端插件扩展
```

渲染器启用 `sandbox` 和 `contextIsolation`，关闭 `nodeIntegration`。网页不能直接访问文件系统、安装器或系统凭据，只能调用 preload 暴露的最小接口。

## 主要目录

| 目录 | 职责 |
| --- | --- |
| `desktop/` | Electron 生命周期、DSH 子进程、preload、IPC 和高权限服务 |
| `packages/` | 内置 DSH Host/Web 插件和系统 preset |
| `config/` | BOTCF对 DSH 的组合配置覆盖 |
| `scripts/` | 插件构建、迁移、打包与发布验证 |
| `build/` | 安装器图标、签名要求和构建资源 |
| `public/` | Web/兼容入口的公共静态资源 |
| `tests/` | 单元、集成、打包约束和更新状态机测试 |
| `.github/workflows/` | CI 与原生桌面发布流水线 |
| `docs/` | 架构、运维、打包和故障复盘文档 |

## 内置插件

核心插件清单由 `desktop/local-plugins.mjs` 管理，主要包括：

- `laobos-context-window`：模型菜单中的 `200K / 1M` 上下文开关和持久化策略。
- Electron `desktop/domains/auth.mjs`：BOTCF NewAPI 登录、多 Token 模型授权、安全凭据和会话校验。
- `laobos-system-tools`：品牌、系统提示词、知识库、工作流、Skills、MCP 和项目导航；同时拥有 `laobos.project.integration` 列表槽，供第三方插件把完整页面注册进“集成管理”。
- `laobos-shell` / `laobos-performance`：跨平台 Shell 路由和性能 preset。
- `laobos-file-attachments` / `laobos-workspace-tools`：附件、文件工作台和 Git 服务。
- `laobos-terminal-ui` / `laobos-browserops` / `laobos-ssh` / `laobos-app-manager`：桌面工具。SSH 使用主进程共享服务统一处理终端、SFTP、OpenSSH 配置导入、跳板机和 Agent 远程命令；Agent 只能通过本机随机端口和会话令牌访问已保存配置，写操作仍进入审批流程。
- `laobos-updater`：设置页更新界面；真实下载和安装由 Electron 主进程完成。

### 插件部署模式

- macOS 开发环境：插件目录使用符号链接，便于即时开发。
- Windows 或任何打包版本：插件复制到 DSH Home，避免管理员权限和 ASAR 路径问题。
- Windows 安装包：`resources/git` 携带官方 MinGit；Git 服务优先发现明确配置、系统/用户安装路径及内置运行时，避免图形程序 `PATH` 缺失导致版本中心不可用。
- 插件运行时资源必须保存在插件自身目录中，禁止依赖仓库外部相对路径。品牌 Logo 因此位于 `packages/laobos-system-tools/assets/`；根目录 `public/` 只服务 Web/兼容入口。
- 复制内容用指纹更新。插件新增 JS、配置或资源后，下次启动会更新受管副本。
- `laobos.project.integration` 属于桌面壳的稳定扩展契约。第三方插件负责注册 `id`、`order`、`label` 和页面组件；需要自定义 SVG 时，在页面组件上声明接收 `{ size, className }` 的 `projectIntegrationIcon` 组件。插件不应修改安装包或 `laobos-system-tools` 的运行副本。

## 数据与缓存

macOS 生产数据默认位于：

```text
~/Library/Application Support/BOTCF
```

Windows 生产数据默认位于：

```text
%APPDATA%\BOTCF
```

Linux 生产数据默认位于：

```text
~/.config/botcf-dsh-agent
```

DSH Home 位于应用数据目录下的 `dsh`。软件更新缓存由 electron-updater 管理：

```text
macOS:   ~/Library/Caches/laobos-agent-studio-updater/pending
Windows: %LOCALAPPDATA%\laobos-agent-studio-updater\pending
```

用户工作区、会话、知识库、工作流、上传文件和加密凭据不是源码，不得提交到 Git。

## 安全边界

- DSH 只监听本机回环地址和随机端口。
- Electron 默认拒绝网页权限请求。
- 文件接口执行工作区边界、真实路径、符号链接和敏感文件检查。
- 密码、SSH 私钥和自动登录凭据优先由 `safeStorage` 加密；Linux 启动时按桌面环境和 D-Bus 服务动态选择 Secret Service 或 KWallet，系统安全存储暂不可用时，自动登录凭据只保留在当前进程内存中，退出应用即清除，不写入磁盘。
- 更新器使用固定 GitHub Release 仓库，渲染器不能传入任意 URL 或安装路径。
- 正式 macOS 包需要 Developer ID 与公证；正式 Windows 包需要 Authenticode；Linux tar.gz 通过 SHA-256 校验清单验证完整性。
- ad-hoc/未签名构建只用于受控测试，不代表发布者身份。

## 开发与验证

```bash
npm install
npm run dev
npm run desktop:dev
npm run lint
npm test
npm run audit:public
```

修改浏览器插件 JSX 后执行：

```bash
npm run build:desktop-plugins
```

修改打包、平台原生依赖、品牌资源或更新器后，还必须执行桌面发布手册中的平台专项检查。
