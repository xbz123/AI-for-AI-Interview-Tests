<div align="center">

<img src="assets/icons/png/icon_128x128.png" width="88" height="88" alt="Margin" />

# Margin

**开源免费、自带 API Key 的软件工程师桌面面试与笔试辅助工具**

无订阅 · 无托管后端 · 零遥测 · 支持 macOS (Apple Silicon) 与 Windows (x64)

[English](README.md) | **简体中文**

[下载 v1.0.0 (macOS)](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases/tag/margin-v1.0.0-macos) ·
[下载 v1.0.0 (Windows)](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases/tag/margin-v1.0.0-windows) ·
[全部版本](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases) ·
[五分钟产品总览](docs/overview.md)

</div>

---

**Margin**（发布于本仓库 `AI-for-AI-Interview-Tests`）是基于已记录的 AGPL-3.0 Natively 基线重建的桌面辅助应用，聚焦两个场景：**笔试练习**与**软件开发工程师面试实时辅助**。你直接配置自己的大模型和语音转写 API Key，数据不经本项目服务器中转；设置、系统加密凭据和会议记录均保存在本机。

> **初次体验？** 打开应用后进入 **练习 → 演示（Demo）**，无需填任何 API Key、零网络请求即可 10 秒走完完整面试体验流程。

## 核心特点

- **自带 Key（BYOK）、零订阅、零遥测** — 无账号体系、无云端托管、无自动更新；未配置的服务不会收到任何数据。
- **专为软件工程师面试打磨** — 同时转写麦克风与系统音频，回答全部由用户手动触发（**What to answer**、**Answer / Stop**、打字发送，以及 **Clarify / Recap / Follow Up / 代码提示**）。面试中的编程题默认先给出完整、可运行的 **Python 3** 代码（可在设置中自定义语言或回答风格）。
- **独立笔试模式** — 支持全屏或区域截图、可选定时自动截图解答（默认 20 秒，可设 5–300 秒），编程题输出完整可提交的 ACM / LeetCode 代码；关闭 Markdown 时自动输出无 `$` / LaTeX 乱码的纯文本公式。
- **海外与国内生态开箱可用** — 回答支持 **Gemini、OpenAI（Chat / Responses）、Anthropic、DeepSeek** 及兼容网关；语音转写支持 **豆包、阿里云百炼、Groq、OpenAI、Soniox**。内置系统/手动代理（HTTP / HTTPS / SOCKS5），同时自动让国内语音/模型服务和本机私有地址直连。
- **内置练习模式** — **演示（Demo）** 使用内置剧本离线跑通全流程；**彩排（Rehearsal）** 由 Margin 扮演面试官并使用你的真实麦克风、音频与服务配置，上真面试前先测通设备与网络。
- **坦诚透明的隐私与共享边界** — 转写、截图、历史回答均可单独开关外发范围；支持本地 Markdown/文本背景资料与纯提示词 Skills；如实公开各平台窗口保护实测结论，不夸大“100% 不可检测”。

## 三步快速开始

### 1. 下载 Margin 1.0.0

- **macOS（Apple Silicon / arm64）**：前往 [Margin 1.0.0 (macOS)](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases/tag/margin-v1.0.0-macos) 下载 `.dmg` 或 `.zip`。
- **Windows（x64）**：前往 [Margin 1.0.0 (Windows)](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases/tag/margin-v1.0.0-windows) 下载 `Margin-1.0.0-windows-x64-setup.exe`。

> 正式发布包**未签名、未公证**，首次打开时 macOS Gatekeeper 或 Windows SmartScreen 会弹出安全提示，请按下方 [未签名安装包打开方法](#未签名安装包打开方法) 操作。

### 2. 先跑 Demo 或填入自己的 API Key

- **零配置体验**：直接打开 **练习 → 演示（Demo）**，无 Key、无联网即可体验浮窗、转写和回答交互。
- **配置真实服务**：
  1. 打开 **设置 → AI 服务商**，配置主模型（可选备用模型），保存 Key 后点击测试。
  2. 打开 **设置 → 语音与音频**，选择语音转写服务商和输入设备并保存凭据。
  3. *（可选）* 在 **设置 → 上下文与技能** 中导入 UTF-8 `.md`/`.txt` 个人简历或项目资料，或添加面试/笔试场景附加指令。
  4. *（可选）* 在 **设置 → 网络与代理** 中按需调整代理（默认跟随系统代理；阿里云、豆包语音、DeepSeek 与本机地址始终直连）。

### 3. 常用全局快捷键

所有快捷键均可在 **设置 → 快捷键** 中自定义（macOS 用 `Cmd`，Windows 用 `Ctrl`）：

| 快捷键 | 功能 |
| --- | --- |
| `Cmd/Ctrl + B` | 显示 / 隐藏窗口 |
| `Cmd/Ctrl + Shift + B` | 开关鼠标穿透 |
| `Cmd/Ctrl + 1` | **What to Answer**（回答面试官最近的问题） |
| `Cmd/Ctrl + 2` / `3` / `4` | **澄清要点** / **回顾（近 2 分钟）** / **推荐追问** |
| `Cmd/Ctrl + 5` | **Answer / Stop**（开始 / 结束麦克风口述提问） |
| `Cmd/Ctrl + 6` | **代码提示** |
| `Cmd/Ctrl + H` / `Shift + H` | 全屏截图 / 区域截图 |
| `Cmd/Ctrl + Enter` / `Shift + Enter` | 发送截图提问 / 一键截屏并提问 |
| `Cmd/Ctrl + Shift + Space` | 聚焦输入框打字提问 |
| `Cmd/Ctrl + R` | 取消当前正在生成的回答 |
| `Cmd/Ctrl + ↑/↓` · `Alt + ←/→` | 纵向滚动回答 / 横向滚动代码块 |
| `Cmd/Ctrl + Shift + 方向键` | 移动窗口位置 |

## 支持的服务商与能力

| 类别 | 支持范围 | 说明 |
| --- | --- | --- |
| **回答模型** | **Gemini**、**OpenAI**（Chat / Responses）、**Anthropic**、**DeepSeek**、自定义兼容网关 | 支持主/备模型切换与单场会议推理强度调节；Groq 仅用于语音转写，不作为回答模型 |
| **语音转写（STT）** | **豆包**、**阿里云百炼**、**Groq**、**OpenAI**、**Soniox** | 支持麦克风 + 系统音频双路转写；阿里云 Workspace ID 可留空走通用北京域名；豆包支持按小时/并发资源切换 |
| **网络与代理** | 跟随系统代理（默认）、手动 HTTP / HTTPS / SOCKS5、直连 | 本机/私有 IP、阿里云、豆包语音与 DeepSeek 始终直连 |
| **上下文与技能** | UTF-8 `.md` / `.markdown` / `.txt` 本地资料；纯提示词 Skills 与场景附加指令 | 不支持导入 PDF/DOCX；Skills 仅追加提示词，不执行工具或脚本 |
| **界面与语言** | 简体中文 / 英文界面；识别与回答语言支持自动（中英）、英文、中文 | 会话中明确要求切换语言时优先遵循当前要求 |

## 平台支持与屏幕共享保护实测

### 平台支持

| 平台 | 状态 | 说明 |
| --- | --- | --- |
| **macOS（Apple Silicon / arm64）** | 已发布正式版（`v1.0.0`） | 未签名、未公证（仅 ad hoc）；不提供 Intel Mac 构建 |
| **Windows 11（x64）** | 已发布正式版（`v1.0.0`） | 在 Windows 11 Enterprise x64（build 26200）实测；未签名 NSIS 安装包 |
| **Windows 10（x64）** | 未测试 | 未验证，不承诺最低 Windows 版本 |
| **Linux** | 未打包 | 不提供正式安装包 |

### 屏幕共享保护实测

界面开关状态或系统 API 调用成功本身并不等于接收端不可见，出现黑框也不算通过。当前实机测试结果如下：

| 平台 | 共享软件 | 共享方式 | 实测结论 | 说明 |
| --- | --- | --- | --- | --- |
| **Windows 11（build 26200）** | **Zoom** | 整屏共享 | **实测通过** | 接收端不可见、无黑框 |
| **Windows 11（build 26200）** | **腾讯会议** | 整屏共享 | **实测通过** | 接收端不可见、无黑框 |
| **Windows 11（build 26200）** | **飞书** | 整屏共享 | **实测通过** | 接收端不可见、无黑框 |
| **macOS（Apple Silicon）** | **Chrome 浏览器** | 整屏共享 | **实测通过** | 接收端不可见、无黑框 |
| **macOS（Apple Silicon）** | **WeMeet** | 整屏共享 | **实测无效** | 已实测确认在 macOS 上无法隐藏窗口 |
| **macOS（Apple Silicon）** | 其他共享软件 / 新版系统 | — | **受限 / 未逐一实测** | 沿用原 Natively 的 `setContentProtection` / `NSWindowSharingNone` 实现，但受 Apple **ScreenCaptureKit** 机制限制，新版系统或基于 ScreenCaptureKit 的应用仍可能捕获窗口 |

> **应用伪装**仅改变窗口图标和外观，**不能**防止其他软件或系统进程监控检测到应用；**鼠标穿透**仅改变鼠标点击行为，不等同于防录屏或进程隐藏。

## 未签名安装包打开方法

Margin 正式包**未做 Apple Developer ID 签名、未做 Apple 公证，也未做 Windows 代码签名**，首次启动时系统会弹出拦截警告。请只对从本仓库 [Releases 页面](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases) 下载的安装包放行（该页面同时包含 `Margin` 正式版与 `temp` 测试预发布，定义见 [PLAN R13 / R14](docs/margin/PLAN.md#测试包与发布)）：

- **macOS（Apple Silicon）**：
  1. 将 `Margin.app` 拖入「应用程序（`/Applications`）」后尝试打开，Gatekeeper 会提示无法验证开发者。
  2. 关闭弹窗，打开 **系统设置 → 隐私与安全性**，滑到下方安全性区域，在 Margin 提示旁点击 **仍要打开** 并确认（可能需要输入开机密码）。新版 macOS 不再支持右键「打开」直接绕过。
  3. *终端方式*（拖入 `/Applications` 后执行）：
     ```sh
     xattr -dr com.apple.quarantine /Applications/Margin.app
     ```
- **Windows（x64）**：
  1. 双击运行 `Margin-1.0.0-windows-x64-setup.exe`，Microsoft Defender SmartScreen 会提示「Windows 已保护你的电脑」。
  2. 点击 **更多信息**，核对文件名无误后点击 **仍要运行**。

## 使用须知与能力边界

<details>
<summary><strong>面试场景范围与自定义编程语言</strong></summary>

- 面试模式仅针对**软件开发工程师面试**（基础知识、项目与行为面试、系统设计、编程和调试），不附加销售、谈判或通用会议指导。
- 面试中的编程题（打字、语音或截图里的，包括热身题）默认先给完整、可运行的 **Python 3** 代码而非伪代码。
- 如希望默认使用其他语言或只给思路（例如 Java），打开 **设置 → 上下文与技能**，在 **提示词 Skills 与附加指令** 中把 **场景** 选为 **面试**，写入偏好后点击 **保存**（附加指令追加在默认提示词之后，不替换默认规则）。

</details>

<details>
<summary><strong>手动触发规则、限时预算、重试与转写说明</strong></summary>

- **What to answer**：取面试官最近的话（含正在说的那句）作为问题并显示在回答上方。
- **Answer / Stop**：取两次按键之间你的麦克风口述作为问题（按下前已开口且空闲不超过 5 秒的句子会整句纳入）；若未开口而面试官在按下前 15 秒至 Stop 期间说过话，则直接回答面试官的话。再次按下会开启新一轮并替换正在输出的回答。
- **无自动回答**：面试中不会自动弹出答案；笔试模式的定时截图默认关闭，需手动开启。
- **时限与重试**：面试默认首字限时 10 秒、总限时 60 秒；笔试总限时 180 秒（均为可配置上限，不是速度承诺）。失败后点击 **Retry** 会保留原问题与上下文，改用当前模型配置重发。
- **首字计时依赖浮窗绘制**：面试首字超时只在浮窗实际绘出第一个回答字符时停止；提问后若立刻锁屏、息屏或完全遮挡浮窗导致系统暂停绘制，可能触发 `timeout:first-token`（已收到内容仍会保留并提供重试）。
- **本地记录**：会议结束时在本机保存转写与问答使用记录，支持复制和导出 PDF；不提供自动会议摘要、自动标题生成或异常退出后的跨重启恢复。

</details>

<details>
<summary><strong>Windows 开启窗口保护时如何退出</strong></summary>

关闭启动器窗口（点右上角 `×` 或 `Alt+F4`）只会隐藏窗口、不会退出程序。在 Windows 上开启窗口保护时没有托盘图标，隐藏后任务栏也不会显示图标。退出步骤：
1. 按默认快捷键 `Ctrl+B` 唤出窗口（或再次启动程序）。
2. 单击窗口使其获得焦点，打开 **设置 → 退出**（若在会议中，请先结束会议返回启动器）。

关闭窗口保护时，托盘菜单也提供退出项。关机或注销 Windows 前请先结束正在进行的会议，以免会议记录丢失。

</details>

- **明确不做的事情**：本地模型下载、托管 API、付费激活、遥测统计、自动更新、联网搜索、OCR、本地语音转写、面试自动抢答。完整列表见 [产品规格 Non-goals](docs/product.md#non-goals)。
- **隐私与安全边界**：添加的本地资料会在提问时全文发给所选模型，请先清理敏感内容；Markdown 不会加载远程图片；取消生成无法撤回已发给服务商的数据。详见 [PRIVACY.md](PRIVACY.md)、[OUTBOUND.md](docs/margin/OUTBOUND.md) 和 [SECURITY.md](SECURITY.md)。

## 本地开发与项目文档

开发统一在单主线 `main` 进行。本地默认构建身份为 `temp`，正式 `Margin` 身份（`io.github.xbz123.margin`）仅在 GitHub Actions 中构建，避免开发构建误碰用户正式数据目录（见 [PLAN R10 / R13 / R14](docs/margin/PLAN.md#执行规则)）。

```sh
npm ci --ignore-scripts
node scripts/build-electron.js
npx vite build
# 首次运行 Electron 回归套件前安装 Electron 二进制并编译原生模块：
npm run setup:native
node scripts/margin/isolation/run-node.mjs --allow-exec Electron \
  --test --test-timeout=180000 tests/margin/answer-regression.test.mjs
```

所有自动测试均在隔离守卫下使用临时目录、模拟凭据与合成数据运行，不访问真实服务商和个人配置。

- **产品规格**：[docs/product.md](docs/product.md)
- **五分钟产品总览**：[docs/overview.md](docs/overview.md)
- **系统架构**：[docs/architecture.md](docs/architecture.md)
- **执行计划与门禁**：[docs/margin/PLAN.md](docs/margin/PLAN.md)
- **当前进度**：[docs/wayfinder.md](docs/wayfinder.md)
- **贡献指南**：[CONTRIBUTING.md](CONTRIBUTING.md)

## 开源协议与来源声明

本应用源码采用 **AGPL-3.0-only** 协议，完整条款见 [LICENSE](LICENSE)。分发修改版本或通过网络提供修改后的交互服务须遵守 AGPL 对应的源码提供义务。

Margin 基于 [BASELINE.md](docs/margin/BASELINE.md) 与 [PROVENANCE.md](docs/margin/PROVENANCE.md) 记录的 AGPLv3 Natively 基线重建；[NOTICE](NOTICE) 记录了 Natively 来源、`free-cluely` 署名及改动范围。第三方依赖、字体与图标保留各自原有许可（见 [licenses/README.md](licenses/README.md)），Electron 与 Chromium 完整许可声明随打包写入并校验哈希。
