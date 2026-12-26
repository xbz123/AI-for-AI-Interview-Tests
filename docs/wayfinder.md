# Wayfinder

**Project outcome:** 在 AGPL 基线 `a786910e` 上交付符合 [产品 Spec](product.md) 的 Margin（macOS arm64 与 Windows x64），不引入后期上游内容。执行规则与门禁见 [PLAN](margin/PLAN.md)。

**Current answer:** 只有一条主线 `main`，唯一公开仓库是 `xbz123/AI-for-AI-Interview-Tests`（私有备份见 [PLAN R15](margin/PLAN.md#测试包与发布)）。2026-12-26 已完成阶段 6、双平台核心与人工交互实测、练习模式彩排和国内代理签收（Win11 上 Zoom / 腾讯会议 / 飞书整屏共享实测通过；macOS 上 Chrome 浏览器共享实测通过，沿用原 Natively 保护说明并注明 WeMeet 实测无效与 ScreenCaptureKit 限制）。同日以继承版本 `2.7.0` 首次跑通双平台正式发布工作流后，用户决定改用 Margin 独立版本号 **`1.0.0`** 重发正式版。

**Current focus:** 分支 `agy/release-v1.0.0-prep` 将版本号改为 `1.0.0` 并同步签收记录与共享保护说明（且 `main` 已于 `5265b267` 合入 Help 页文案与 `Answer / Stop` 标签修复，CI `51914320818` 通过）。合回 `main` 并通过 `Margin gates` 与 `Windows compile` 后，按 R13 正式发布 `margin-v1.0.0-macos` 与 `margin-v1.0.0-windows`（并由用户决定是否删掉先前的 `2.7.0` Release）。test.10–test.30 见 [2026-11–12 归档](margin/archive/wayfinder-2026-12.md)。

## Waiting

- **Margin 1.0.0 正式发布** — 分支 `agy/release-v1.0.0-prep` 就绪；next：经用户授权合回 `main`、跑主线 `Margin gates` 与 `Windows compile`，再按 R13 先推 `margin-v1.0.0-macos` 后推 `margin-v1.0.0-windows`；resume：[PLAN R13](margin/PLAN.md#测试包与发布)。
- **面试回答规则跨入口一致（首发后遗留）** — `e12f4c7f`（Groq / OpenAI REST 短尾段修复）已随 test.38 实测通过（Groq 短尾等待降至 210–273ms，豆包语音与笔试纯文本回归通过）。未处理项：2026-12-25 Codex 只读离线复现确认，Groq / OpenAI REST 429 与豆包断线/重连/麦克风 Stop 收尾断线均可能静默误用 U8 重复回答上一题；next：确认方案 B 规格细节、更新 [product.md](product.md) 并开分支实现；resume：[PLAN ANSWER-CONTRACT](margin/PLAN.md#未完成的-ticket)。
- **架构审计与重构票** — REF-10 与 REF-09 第 1–3 批全部完成。现行首发后顺序：REF-08 → REF-12 → REF-13 → REF-11 → REF-05 → REF-01 → REF-07 → REF-03 → REF-02 → REF-04 → REF-06。12C 与 12 月审查其余各项见 [PLAN 未完成的 ticket](margin/PLAN.md#未完成的-ticket) 与[复审记录](margin/evidence/refactor-reaudit/audit.md#12-月审查复核)。

## Watching

- 未经真实环境验证：真实模型服务的兼容性；阿里云百炼默认模型 3.1 在通用域名和长会话下是否可用尚未实测。
- macOS 窗口保护受 ScreenCaptureKit 捕获机制限制，WeMeet 已实测无效；其余 macOS 共享软件组合未在本仓库构建上逐一做接收端验证。
- “发新消息会取消旧生成”还没有按每个真实入口核对，不能当作现成保证。
- 破折号处理的已知局限：数字范围里的短破折号（如 `1–3`）会变成 `1, 3`；`- — item` 变成 `-, item`。

## Done (rolling)

- **阶段 6、双平台实机、练习模式与国内代理签收**（2026-12-26）：用户确认完成 Mac/Windows 实机验证、练习模式彩排及国内代理实测；Windows 11（build 26200）整屏共享下 Zoom、腾讯会议、飞书实测通过；macOS 上 Chrome 浏览器共享实测通过，同时记录 WeMeet 实测无效与 ScreenCaptureKit 限制（[阶段 6 清单](margin/STAGE6-CHECKLIST.md)、[Windows 清单](margin/WINDOWS-TEST-CHECKLIST.md)）。
- **Help 页与快捷键标签对齐**（2026-12-26，合并提交 `5265b267`）：从 Help 回答模型移除 Groq，补 DeepSeek/兼容网关与阿里云/豆包转写说明，Recap 改 2 分钟，统一 `Answer / Stop`，公开 CI `Margin gates` 通过（`51914320818`）。
- **Margin 2.7.0 首次正式发布工作流验证**（2026-12-26，基于 `e12f4c7f`）：按 [PLAN R13](margin/PLAN.md#测试包与发布) 跑通先 macOS（`51891216074`，经 `Margin gates` `51817561001`）后 Windows（`51897809988`，另经 `Windows compile` `51891215508`）正式身份打包、独立目录启动冒烟与公开发布（[AG-62](margin/evidence/AG-62-RUNTIME/)、[预检证据](margin/evidence/test-release-preflight/README.md)）；随后用户决定改用独立版本号 `1.0.0`。
- 更早的完成记录（含 test.38 实测、REF-09c、网关“支持图片”默认开启等）见 [2026-11–12 归档](margin/archive/wayfinder-2026-12.md)、[更早归档](margin/archive/wayfinder-2026-11.md#done-rolling) 和[归档 PLAN](margin/archive/PLAN-2026-10.md)。
