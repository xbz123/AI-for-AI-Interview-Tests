# Wayfinder

**Project outcome:** 在 AGPL 基线 `a786910e` 上交付符合 [产品 Spec](product.md) 的 Margin（macOS arm64 与 Windows x64），不引入后期上游内容。执行规则与门禁见 [PLAN](margin/PLAN.md)。

**Current answer:** 只有一条主线 `main`，改动都在主线上合入并用测试包交付。唯一公开仓库是 `xbz123/AI-for-AI-Interview-Tests`，私有备份见 [PLAN R15](margin/PLAN.md#测试包与发布)。正式 Margin 身份已启用、首发不签名，正式发布工作流已加固，但还没真正运行过。

**Current focus:** 最新测试包 test.37（`15d770a7`，2026-12-24，只出了 Windows，预发布公开可下载）缩短豆包语音题的等待并去掉笔试纯文本里的公式符号，已用真实语音和模型实测，见下方“面试回答规则跨入口一致”。最近一个 macOS 包是 test.36（2026-12-24），没有实测。test.32（`9673a8c9d`，2026-12-11）也没有实测。本机已装的是 test.37。在 test.31（`eeb1d8aa7`，2026-12-06，只出了 Windows）上实测了网关“支持图片”开关（[记录](margin/evidence/GATEWAY-IMAGES-DEFAULT/README.md)），网关模型下拉修复还没在安装版上手动点过。test.10–test.30 见 [2026-11–12 归档](margin/archive/wayfinder-2026-12.md)。

## In progress

- **练习模式** — running；首发包含。演示和彩排已于 2026-12-02 合回 `main`（`a562e3259`，PR #2），合并前公开 CI（Windows 158 个单测文件全过、macOS 门禁）通过；Windows 上两场真实服务彩排（test.26、test.27）通过；resume：[PLAN PRACTICE](margin/PLAN.md#未完成的-ticket)；next：Mac 上实测彩排能否收到面试官声音。

## Waiting

- **代理国内实测** — test.24 已装在 Windows 本机并测过手动代理和中文错误提示；待外部试用者在国内用 Clash 等工具实际使用。带密码的代理、SOCKS5/HTTPS 代理和转写经代理仍未实测；resume：[记录](margin/evidence/network-proxy/README.md)。
- **STAGE6 · Mac 实测与阶段 6 用户签收** — 2026-12-02 用户报告 Mac 上 test.25 的两个核心场景（笔试截图提问、面试双路语音回答）没有问题。未测：Mac 上的 Answer / Stop 口述（test.9 起）、代理、test.28 的 B-01 修复权限和练习模式彩排；实际采集、Zoom/腾讯会议共享接收端和真实服务质量；阶段 6 签收还没正式确认。只测核心场景，不做 SHA256 核对；resume：[口述记录](margin/evidence/answer-dictation/README.md)、[阶段 6 清单](margin/STAGE6-CHECKLIST.md)、[Windows 最小清单](margin/WINDOWS-TEST-CHECKLIST.md)。
- **2026-11-28 决定的代码改动** — 已出测试包 test.25（`fef78dab9`）和 test.28（`7c9463269`），具体已测与未测项见 [PLAN](margin/PLAN.md#未完成的-ticket)。
- **正式发布** — 已定：正式 Margin 身份可在用户电脑上运行、首发不签名、只用单一公开仓库。发布加固与测试精简已由 `6c68ce0ca` 合入 `main`，公开 CI Margin gates #315 成功（`49232056663`）。next：第一次真正运行发布工作流，先 macOS，每次须用户授权；resume：[PLAN R13、AG-74](margin/PLAN.md#测试包与发布)。
- **面试回答规则跨入口一致** — 代码 `0fc180d8` 于 2026-12-18 经用户授权合入 `main`，合入前公开 CI 完整 16 步通过（`49862845794`）；2026-12-18 test.33 真实模型实测有 4 项未通过（固定英语、自动切换、打字时面试官的语言要求、自我介绍），另有重复回答出现一次，修复以 `ea6b0f1b` 合入并出 test.34；2026-12-19 重测只剩“面试官要求换语言后打字提问”未通过，改由程序识别要求、末尾写一句直接命令，以 `26e36b23` 合入并出 test.35；2026-12-20 实测该项通过，11 次里 10 次语言正确，新发现换语言和下一个问题连成一句时漏认（2026-12-22 以 `37e83f41` 合入），以及两处答错题（2026-12-23 以 `b6cb3630` 合入，分支和主线公开 CI 都通过）；2026-12-22 真实模型对比（新旧版各 100 次）：重放实测那次答旧题，旧版 7 次全错、新版 6 次全对；“再短一点”等改写旧版 48 次全错、新版 47 次全对；2026-12-23 补上超过 180 秒时旧题认不出、新问题丢失的漏洞，本机测试验证；2026-12-24 面试提示词改用 AGY 重写并补好弱点的版本，两个模型上都比旧版好，编造经历大幅减少（[记录](margin/evidence/ANSWER-CONTRACT-prompt/README.md)），以 `87b3a9c7` 合入并出 test.36，界面实测 12 次全部答对；2026-12-24 缩短豆包面试官一路的等待、去掉笔试纯文本里的公式符号，以 `15d770a7` 合入并出 test.37，实测话说完再点的等待从约 3.0 秒降到约 1.5 秒，笔试不再出现公式符号；2026-12-25 改用 Groq 转写实测，账号每分钟 10 次的限额不够用，并发现分段上传多等 3 秒，已在分支 `claude/rest-short-tail` 修好，未合入；next：公开 CI、合入，并补测 Stop 麦克风口述，均须用户授权（R7、R9）；resume：[PLAN ANSWER-CONTRACT](margin/PLAN.md#未完成的-ticket)。
- **架构审计与重构票** — REF-10 与 REF-09 第 1–3 批全部完成。现行首发后顺序：REF-08 → REF-12 → REF-13 → REF-11 → REF-05 → REF-01 → REF-07 → REF-03 → REF-02 → REF-04 → REF-06。12C 与 12 月审查其余各项见 [PLAN 未完成的 ticket](margin/PLAN.md#未完成的-ticket) 与[复审记录](margin/evidence/refactor-reaudit/audit.md#12-月审查复核)。

## Watching

- 未经真实环境验证：真实模型服务的兼容性；阿里云百炼默认模型 3.1 在通用域名和长会话下是否可用尚未实测。
- 截图是否保持屏幕原生像素密度，只能在真实屏幕上确认。
- “发新消息会取消旧生成”还没有按每个真实入口核对，不能当作现成保证。
- 破折号处理的已知局限：数字范围里的短破折号（如 `1–3`）会变成 `1, 3`；`- — item` 变成 `-, item`。

## Done (rolling)

- 正式发布加固与测试精简（A′，2026-12-14 合并提交 `6c68ce0ca`）：正式发布与测试发布共用主线预检和 `release-publish.mjs` 交付，取消草稿复用，`releaseWorkflow.test.mjs` 精简为契约加反例（[PLAN R13、R14](margin/PLAN.md#测试包与发布)）。按用户授权的 Windows 例外验收，公开 CI Margin gates #315 成功（`49232056663`）；真实标签出包流程尚未实测。
- 测试包预检（2026-12-13 合并提交 `3fbace3fb`）：测试标签须是远端指向主线提交的轻量标签、版本一致且同提交主线 Margin gates 成功才构建（[PLAN R14](margin/PLAN.md#测试包与发布)）。公开 CI Margin gates #310 成功（`49140852641`，[证据](margin/evidence/test-release-preflight/README.md)）；真实测试标签出包还没跑过，下次经授权出包时验证。
- REF-09c（Windows 门禁脚本，2026-12-14 合并提交 `331e3e2a2`）：`run-gates.mjs` 直接用 Node 运行 vite/tsc，进程树清理统一到 `gate-runtime.mjs`，构建失败阻断下游（记 `blocked`），默认输出到 `.margin-cache/gates/`（[PLAN R17](margin/PLAN.md#门禁与-ci)）。公开 CI Margin gates #313 成功（`49228596952`）；Windows 本机 5 套 Electron 套件与 `guard-selftest` 未验证。
- 网关“支持图片”默认开启（2026-12-06 合入 `69761201e`，test.31 起包含）：改为记录用户对哪个网关 + 协议 + 模型关闭了图片，默认发送图片，关闭后发送前拒绝并保留附件（[product.md](product.md#s44)）。公开 CI 通过（`47652984784`），安装版 test.31 上实测开关通过（[记录](margin/evidence/GATEWAY-IMAGES-DEFAULT/README.md)）；开启状态下真实发图和备用网关开关未测。
- 更早的完成记录见 [2026-11–12 归档](margin/archive/wayfinder-2026-12.md)、[更早归档](margin/archive/wayfinder-2026-11.md#done-rolling) 和[归档 PLAN](margin/archive/PLAN-2026-10.md)。
