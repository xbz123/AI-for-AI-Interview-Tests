# Wayfinder

**Project outcome:** 在 AGPL 基线 `a786910e` 上交付符合 [产品 Spec](product.md) 的 Margin（macOS arm64 与 Windows x64），不引入后期上游内容。执行规则与门禁见 [PLAN](margin/PLAN.md)。

**Current answer:** 只有一条主线 `main`，唯一公开仓库是 `xbz123/AI-for-AI-Interview-Tests`（私有备份见 [PLAN R15](margin/PLAN.md#测试包与发布)）。**Margin 2.7.0 双平台未签名正式版已于 2026-12-26 基于 `e12f4c7f` 正式发布**（先 macOS `margin-v2.7.0-macos`、后 Windows `margin-v2.7.0-windows`，均含对应源码包与许可声明）。Mac 端近期改动、练习模式彩排收音、Stop 真人麦克风口述与共享接收端保护仍待实机补测和阶段 6 正式签收。

**Current focus:** 最新主线提交 `e12f4c7f`（2026-12-25，主线 `Margin gates` `51817561001` 与 `Windows compile` `51891215508` 均通过）已先后出 Windows 测试包 test.38（2026-12-25，本机已装并实测）和 **2.7.0 双平台正式版**（2026-12-26）。test.38 实测确认 Groq 短尾段等待由约 3.0 秒降到 210–273ms，豆包面试语音和笔试纯文本回归通过。最近一个 macOS 测试包是 test.36（2026-12-24，未实测）；2.7.0 正式 macOS 包也尚待 Mac 真机实测。test.10–test.30 见 [2026-11–12 归档](margin/archive/wayfinder-2026-12.md)。

## In progress

- **练习模式** — running；首发包含。演示和彩排已于 2026-12-02 合回 `main`（`a562e3259`，PR #2），合并前公开 CI（Windows 158 个单测文件全过、macOS 门禁）通过；Windows 上两场真实服务彩排（test.26、test.27）通过；resume：[PLAN PRACTICE](margin/PLAN.md#未完成的-ticket)；next：Mac 上实测彩排能否收到面试官声音。

## Waiting

- **代理国内实测** — test.24 已装在 Windows 本机并测过手动代理和中文错误提示；待外部试用者在国内用 Clash 等工具实际使用。带密码的代理、SOCKS5/HTTPS 代理和转写经代理仍未实测；resume：[记录](margin/evidence/network-proxy/README.md)。
- **STAGE6 · Mac 实测与阶段 6 用户签收** — 2026-12-02 用户报告 Mac 上 test.25 的两个核心场景（笔试截图提问、面试双路语音回答）没有问题。未测：Mac 上的 Answer / Stop 口述（test.9 起）、代理、test.28 的 B-01 修复权限和练习模式彩排；实际采集、Zoom/腾讯会议共享接收端和真实服务质量；阶段 6 签收还没正式确认。只测核心场景，不做 SHA256 核对；resume：[口述记录](margin/evidence/answer-dictation/README.md)、[阶段 6 清单](margin/STAGE6-CHECKLIST.md)、[Windows 最小清单](margin/WINDOWS-TEST-CHECKLIST.md)。
- **2026-11-28 决定的代码改动** — 已出测试包 test.25（`fef78dab9`）和 test.28（`7c9463269`），具体已测与未测项见 [PLAN](margin/PLAN.md#未完成的-ticket)。
- **面试回答规则跨入口一致** — 代码 `0fc180d8` 于 2026-12-18 经用户授权合入 `main`，历经 test.33–test.37 实测迭代（详见 [PLAN ANSWER-CONTRACT](margin/PLAN.md#未完成的-ticket) 与[提示词记录](margin/evidence/ANSWER-CONTRACT-prompt/README.md)）。2026-12-25 Groq / OpenAI REST 短尾段修复（分支 `claude/rest-short-tail`）以 `e12f4c7f` 合入 `main`（分支 CI `51814780056`、主线 CI `51817561001` 均通过），出 Windows 测试包 test.38（run `51825122241`）并安装实测（12/12 完成：豆包 6 题收尾约 1.5s、笔试 3 题 0 个 `$`/LaTeX、Groq 3 题短尾等待降至 210–273ms；生成中途取消未测）。2026-12-25 Codex 只读离线复现确认：Groq/OpenAI REST 429 与豆包断线/重连/麦克风 Stop 收尾断线均可能静默误答上一题，用户决定 2.7.0 先发布、后续按方案 B 修复；next：补测 Stop 真人麦克风口述与 Mac 实测（R7），以及按需排期转写失败防误答旧题修复；resume：[PLAN ANSWER-CONTRACT](margin/PLAN.md#未完成的-ticket)。
- **架构审计与重构票** — REF-10 与 REF-09 第 1–3 批全部完成。现行首发后顺序：REF-08 → REF-12 → REF-13 → REF-11 → REF-05 → REF-01 → REF-07 → REF-03 → REF-02 → REF-04 → REF-06。12C 与 12 月审查其余各项见 [PLAN 未完成的 ticket](margin/PLAN.md#未完成的-ticket) 与[复审记录](margin/evidence/refactor-reaudit/audit.md#12-月审查复核)。

## Watching

- 未经真实环境验证：真实模型服务的兼容性；阿里云百炼默认模型 3.1 在通用域名和长会话下是否可用尚未实测。
- 截图是否保持屏幕原生像素密度，只能在真实屏幕上确认。
- “发新消息会取消旧生成”还没有按每个真实入口核对，不能当作现成保证。
- 破折号处理的已知局限：数字范围里的短破折号（如 `1–3`）会变成 `1, 3`；`- — item` 变成 `-, item`。

## Done (rolling)

- **Margin 2.7.0 双平台正式发布**（AG-74，2026-12-26，基于 `main` 提交 `e12f4c7f`）：按 [PLAN R13](margin/PLAN.md#测试包与发布) 先发 macOS（`margin-v2.7.0-macos`，运行 `51891216074`，经主线 `Margin gates` `51817561001` 预检，7 项附件含 dmg/zip/源码包/许可包/LICENSE/NOTICE/BUILD-INFO），再发 Windows（`margin-v2.7.0-windows`，运行 `51897809988`，另经 `Windows compile` `51891215508` 预检，6 项附件含 setup.exe/源码包/许可包/LICENSE/NOTICE/BUILD-INFO）；两平台均完成正式身份（`io.github.xbz123.margin`）独立目录启动冒烟并经用户授权公开发布（未签名，R12；正式身份解禁证据见 [AG-62](margin/evidence/AG-62-RUNTIME/)）。
- **Groq / OpenAI REST 短尾段修复与 test.38 实测**（2026-12-25，合并提交 `e12f4c7f`）：点击时不足 4000 字节余音不等待（主线 CI `51817561001` 通过），Windows 测试包 test.38（运行 `51825122241`）实测 Groq 话音刚落即点等待从约 3.0 秒降到 210–273ms，豆包语音与笔试纯文本回归通过（[PLAN ANSWER-CONTRACT](margin/PLAN.md#未完成的-ticket)）。
- 正式发布加固与测试包预检（TEST-PREFLIGHT / A′，2026-12-13–14，`3fbace3fb`、`6c68ce0ca`，[预检证据](margin/evidence/test-release-preflight/README.md)）：主线预检与 `release-publish.mjs` 交付路径已在 test.34–test.38 及 2.7.0 实际出包中跑通（[PLAN R13、R14](margin/PLAN.md#测试包与发布)）。
- 更早的完成记录（含 REF-09c、网关“支持图片”默认开启等）见 [2026-11–12 归档](margin/archive/wayfinder-2026-12.md)、[更早归档](margin/archive/wayfinder-2026-11.md#done-rolling) 和[归档 PLAN](margin/archive/PLAN-2026-10.md)。
