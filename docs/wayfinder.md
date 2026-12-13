# Wayfinder

**Project outcome:** 在 AGPL 基线 `a786910e` 上交付符合 [产品 Spec](product.md) 的 Margin（macOS arm64 与 Windows x64），不引入后期上游内容。执行规则与门禁见 [PLAN](margin/PLAN.md)。

**Current answer:** Mac 线与 Windows 线已于 2026-11-10 合并到 `codex/margin-unified`，两条旧分支已从远端删除，回退点见 [PLAN R16](margin/PLAN.md#执行规则)。2026-11-28 主线改名为 `main`。之后的改动都在主线上，用测试包交付。2026-12-04 正式 Margin 身份已启用、首发定为不签名；2026-12-04/05 定为只用一个公开仓库 `xbz123/AI-for-AI-Interview-Tests`，正式 Release 也发在这里；2026-12-11 改为由公开仓库 `xbz123/margin` 改名而来，原私有仓库改名为 `xbz123/AI-for-AI-Interview-Tests-private` 作为备份；单一公开仓库的规则和正式发布工作流已于 2026-12-11 合入 `main`（`36e5f19fe`，公开 CI `48787008727` 通过），发布工作流还没跑过。

**Current focus:** 最新测试包 test.32（`36e5f19fe`，2026-12-11，Windows 和 macOS 都出了），是公开仓库的第一个测试包，预发布公开可下载；比 test.31 只多了 REF-09a（主进程 strict，不改运行行为）和发布流程、文档改动，也是 test.28 之后第一次出 Mac 包；还没装到本机，也还没实测。上一个测试包 test.31（`976cc28ca`，2026-12-06，只出了 Windows，在私有备份仓库里），在 test.30 基础上加了网关“支持图片”默认开启，已装在本机 `F:\margin\temp`（替换 test.30，配置保留），安装包和启动快捷方式在 `F:\margin\installers\test.31\`；AGY 在它上面实测了图片开关（[记录](margin/evidence/GATEWAY-IMAGES-DEFAULT/README.md)），网关模型下拉修复还没在安装版上手动点过。上一个测试包 test.30（`427bcef00`，2026-12-06，只出了 Windows）加了网关模型下拉修复。上一个测试包 test.29（`a1b45adfa`，2026-12-06，只出了 Windows），包含面试代码题默认 Python 和暗色文字修复，面试代码题的真实模型实测在它上面通过（2026-12-06）。上一个测试包 test.28（`efa18f29d`，2026-12-02），公开 CI gates 和 Windows 单元测试都通过，包含 B-01–B-04、WIN-UNIT、练习模式和 REF-10。2026-12-02 在 Windows 本机自动复测了清单里不需要操作鼠标键盘的项，大多通过，发现两个问题（[记录](margin/evidence/windows-retest/test28/README.md)）；Mac 上还没测。test.25（`7bbf55493`，2026-11-28）包含 2026-11-28 决定的代码改动。test.10–test.24 主要是清理退役代码、修复历史/重试/PDF 导出/转写收尾、破折号处理、模型列表更新，以及新增网络代理。代理功能在 Windows 安装版上实测通过，见[记录](margin/evidence/network-proxy/README.md)。下一步是用户的朋友在国内实际使用代理。

## In progress

- **练习模式** — running；首发包含。演示和彩排已于 2026-12-02 合回 `main`（`f7496178a`，PR #2），合并前在并入最新 main 的分支上跑公开 CI（Windows 158 个单测文件全过、macOS 门禁）都通过；Windows 上两场真实服务彩排（test.26、test.27）通过；resume：[PLAN PRACTICE](margin/PLAN.md#未完成的-ticket)；next：Mac 上实测彩排能否收到面试官声音。

## Waiting

- **代理国内实测** — test.24 已装在 Windows 本机并测过手动代理和中文错误提示；待用户的朋友在国内用 Clash 等工具实际使用。带密码的代理、SOCKS5/HTTPS 代理和转写经代理仍未实测；resume：[记录](margin/evidence/network-proxy/README.md)。
- **Mac 实测** — 2026-12-02 用户报告：Mac 上 test.25 的两个核心场景（笔试截图提问、面试双路语音回答）没有问题。Answer / Stop 口述（test.9 起）、代理，以及 test.28 的 B-01 修复权限和练习模式彩排还没在 Mac 上测；阶段 6 签收还没正式确认；resume：[口述记录](margin/evidence/answer-dictation/README.md)。
- **阶段 6 用户签收** — 实际采集、Zoom/腾讯会议共享接收端和真实服务质量仍待实测；只测核心场景，不做 SHA256 核对；resume：[阶段 6 清单](margin/STAGE6-CHECKLIST.md)、[Windows 最小清单](margin/WINDOWS-TEST-CHECKLIST.md)。
- **2026-11-28 决定的代码改动** — 删除 Codex 登录来源；Reset 只在生成中取消回答；去掉设置文件损坏的特殊处理；DeepSeek 始终直连；另删除快速回答模式。已出测试包 test.25（`7bbf55493`，两个平台构建成功），还没实测。
- **正式发布** — 2026-12-04 已定：正式 Margin 身份可在用户电脑上运行（AG-62 关闭）、首发不签名、现有图标即最终图标、Windows 只说明 Win11 实测。2026-12-04/05 定发布仓库为本仓库 `xbz123/AI-for-AI-Interview-Tests`（[PLAN R13、R15](margin/PLAN.md#测试包与发布)）。2026-12-05 AG-74 发布工作流 `margin-release.yml` 写好（`f93e0296`），2026-12-11 合入 `main`（`36e5f19fe`）。来源检查 2026-12-05 已做完（224 处命中都已登记，复跑 0 命中），之后暂停，不再抓取上游。2026-12-12 修正了上传附件的步骤（离开 checkout 后没指定仓库，第一次正式发布会留下空草稿），合入 `main`（`6ab9e8ca7`），公开 CI 通过（`48947720087`）。还剩：第一次真正运行工作流；resume：[PLAN R13、AG-74](margin/PLAN.md#测试包与发布)。
- **单一公开仓库** — 2026-12-04/05 用户决定只用一个公开仓库 `xbz123/AI-for-AI-Interview-Tests`。旧 ai-assistant 线（标签和旧 Release）已备份到私有存档仓库 `xbz123/ai-assistant-archive` 并从私有仓库删除。2026-12-11 GitHub Support 拒绝删除私有仓库已关闭的 PR 1，私有仓库不能转公开；按用户决定，原私有仓库改名为 `xbz123/AI-for-AI-Interview-Tests-private`（私有备份，留有测试标签 test.1–test.31 和预发布 test.25–test.31），公开仓库 `xbz123/margin` 改名为 `xbz123/AI-for-AI-Interview-Tests`，并打开 Issues（[PLAN R15](margin/PLAN.md#测试包与发布)）。2026-12-11 规则文档（`eea160eca`）和正式发布工作流（`36e5f19fe`）合入 `main`，公开 CI 在 `36e5f19fe` 上 Margin gates 通过（`48787008727`），`windows-compile.yml` 改按新仓库名运行。已完成；之后只剩正式发布（见上一条）。
- **架构审计与重构票** — 2026-11-30 完成只读架构审计，2026-12-02 合入 `main`。登记 REF-01–REF-11；REF-10 已完成，审计提出的缺陷候选 B-01、B-02 已修复。2026-12-10 Codex 与 gemini-4-neon 评审执行方案后定为：首发前只做 REF-09 第 1 批（主进程 `strict`），2026-12-11 合入 `main`（`eeb95f362`），公开 CI 在该提交上 Margin gates 通过（`48724251765`）；REF-09 其余两批和 REF-01–REF-08、REF-11 推到首发后，每票一个分支，顺序 REF-09 其余 → REF-08 → REF-11 → REF-05 → REF-01 → REF-07 → REF-03 → REF-02 → REF-04 → REF-06；2026-12-12 Codex `gpt-6.3-astra`（high）再做一次只读架构审查，新提 12 条（[记录](margin/evidence/PRERELEASE-FIXES/architecture-review-2026-12-12.md)），首发前的 3 条已随 `6ab9e8ca7` 合入；其余 9 条（Rust 未编译的 `vad.rs`/`resampler.rs` 与 `rubato`、无人使用的 React Query、Groq 回答客户端残留、会议启动种类与队列契约、Electron 每个文件单独打包等）首发后排期，会议启动契约并入 REF-08；resume：[审计记录](margin/evidence/refactor-audit/audit.md)、[PLAN](margin/PLAN.md#未完成的-ticket)。2026-12-12 在 `396e73dba` [复审并建议首发后顺序](margin/evidence/refactor-reaudit/audit.md#首发后执行顺序)，10 张未完票中 5 张仍成立、5 张需调范围，另提 REF-12（会中模型选择失败）和 REF-13（跨场彩排回执）；2026-12-12 用户确认这两张，排在 REF-08 之后（REF-08 → REF-12 → REF-13 → REF-11 …），其余票的顺序不变。

## Watching

- 未经真实环境验证：真实模型服务的兼容性；阿里云百炼默认模型 3.1 在通用域名和长会话下是否可用尚未实测。
- 截图是否保持屏幕原生像素密度，只能在真实屏幕上确认。
- “发新消息会取消旧生成”还没有按每个真实入口核对，不能当作现成保证。
- 破折号处理的已知局限：数字范围里的短破折号（如 `1–3`）会变成 `1, 3`；`- — item` 变成 `-, item`。

## Done (rolling)

- 网关“支持图片”默认开启（2026-12-06 合入 `main` 的 `2886a9163`）：按用户决定，网关不再记录“已确认支持图片”，改为记录“用户对哪个网关 + 协议 + 模型关闭了图片”；新建网关、更换地址/协议/模型之后、以及以前保存的网关都默认发送图片，用户关闭后发送前拒绝并保留附件；备用网关同理，官方模型仍按能力表（[product.md](product.md#s44)）。旧配置里的确认字段读取时丢弃。公开 CI 在 `2886a9163` 上 Margin gates 通过（`47652984784`，回归 24 个用例全过）；本机回归因浮窗帧率不足无法运行，与 `main` 基线相同。test.31 起包含；AGY 在安装版 test.31 上实测默认勾选、改模型后恢复勾选、关闭后发截图在发送前被拒并保留附件、重新开启，全部通过，没有真实调用（[记录](margin/evidence/GATEWAY-IMAGES-DEFAULT/README.md)）。开启状态下真实发图和备用网关开关没在安装版上测。
- 网关模型下拉显示全部已拉取的模型（2026-12-06 合入 `main` 的 `15a964fad`）：用户在 test.29 上发现字段里有当前模型名时，原生 datalist 只显示匹配项。改为自己的下拉：拉取后总是列出全部模型、当前模型打勾，仍可手填，网关仍只保存一个模型（[Spec 回答模型配置](product.md#s44)）。新用例进门禁 `outbound-renderer` 步骤（用例数 pin 随之改为 16；第一次合入时漏改，公开 CI `47619954206` 的 tests 步失败，已修），本机该文件 16/16 通过，公开 CI 在 `15a964fad` 上 Margin gates 通过（`47621118374`）；暗色、浅色截图见[证据](margin/evidence/GATEWAY-MODEL-LIST/README.md)。完整本地门禁和 macOS 没跑。
- 面试代码题默认 Python 与暗色文字修复（2026-12-06 合入 `main` 的 `9acea9e0f`）：面试提示词的编程题（含简单题）直接给完整可运行代码、默认 Python 3、不用伪代码代替（[U8](product.md#u8)，README 说明在附加指令里改语言或形式）；暗色主题下没写文字颜色的元素改为跟随 `--text-primary`，并按主题设 `color-scheme`，DOM 检查暗色近黑文字 8 → 0（[证据](margin/evidence/INTERVIEW-PY-DARK/README.md)）。本地门禁 9 步失败都属本机已知基线；公开 CI 在 `9acea9e0f` 上 Margin gates 通过（`47608413595`）。新 e2e 测试 `tests/margin/dark-text.test.mjs` 不在门禁步骤里。2026-12-06 在 test.29 上用 CPA 网关的 `vertex-hydrogen` 真实模型实测 5 个用例（截图简单题、打字热身题、截图 Java 模板、明确要伪代码、语音面试代码题）全部通过，共 5 次调用，Python 代码断言通过（[实测记录](margin/evidence/INTERVIEW-PY-DARK/README.md#真实模型实测2026-12-06)）；Margin 网关保存的模型已改为 `vertex-hydrogen`。
- 启用正式 Margin 身份（AG-62，2026-12-04 合入 `main` 的 `9ffec4b13`）：删除正式包只能在 GitHub Actions 里运行的守卫，构建仍只在 CI；同时按用户决定写明首发不签名（README 说明打开方法）、现有图标即最终图标、Windows 只在一台 Win11 上测过。公开 CI 在 `9ffec4b13` 上 macOS 门禁（`47345761189`）和 Windows 编译与单测（`47345768120`）都通过；开启打包的重跑（`47347605005`、`47347610827`）在两个平台都打出正式包并在临时目录启动成功。CI 里的启动带 CI 环境变量，“CI 外能启动”由单元测试覆盖；正式包在真实 Mac 和 Windows 上安装启动没测；[记录](margin/evidence/AG-62-RUNTIME/summary.json)。
- 本地上下文上限与缓存（2026-12-03 合入 `main` 的 `26b1b2e16`）：按 2026-12-02 用户决定，上限改为最多 8 个文件、单个 64 KiB、合计 128 KiB；本地上下文前缀做了提示缓存（Claude 缓存断点、OpenAI `prompt_cache_key`、OpenAI 和 DeepSeek 流式请求带 `stream_options`），每次回答记录一行缓存用量日志。公开 CI 在 `26b1b2e16` 上 macOS 门禁（`47171008020`）和 Windows 编译与单测（`47171014518`）都通过。真实服务上的缓存命中和 DeepSeek 是否接受 `stream_options` 没验证，Gemini 显式缓存因隐私考虑暂不做；记录：[LC-LIMITS](margin/evidence/LC-LIMITS/summary.json)、[LC-CACHE](margin/evidence/LC-CACHE/summary.json)。
- 删除死代码路径（REF-10，2026-12-02 合入 `main`）：按架构审计分三批删除屏幕上下文链路、追问细化与冷却、无人调用的通道、事件和桥接成员、自定义笔记等，数据库结构保留；发往模型的提示词删前删后逐字节一致，并入练习模式后重新核对仍无人使用。公开 CI 在 `6d931c3ca` 上 Windows 和完整 macOS 门禁（含 regression、storage、practice-demo）都通过；[记录](margin/evidence/REF-10/acceptance.md)。
- macOS“修复权限”按钮的应用标识（B-01，2026-12-02 合入 `main`）：打包版改为重置当前应用身份的 `appId`，不再是旧上游标识；公开 CI 在 `902753f2c` 上 Windows 和 macOS 门禁都通过。Mac 实机点击“修复权限”未测；[记录](margin/evidence/B-01/acceptance.md)。
- 导航与导入加固、Windows CI 全量单测（2026-12-01 至 12-02，合入 `main` 的 `9bd1b2270`）：B-02 导航检查抛异常时也拒绝导航；B-03 设置、模型选择、裁剪窗口在打包版一律加载包内页面；B-04 Windows 上导入本地资料和 SKILL.md 拒绝 symlink（原来依赖 Windows 没有的 `O_NOFOLLOW`）；WIN-UNIT Windows CI 改跑全部普通单测和守卫自检。公开 CI 在 `0510c4787` 上 Windows（151 个单测文件全过）和 macOS 门禁都通过，`main` 上 macOS 门禁再次通过。打包版实机未测，Windows 端到端用例还没接入 Windows CI；记录：[B-02](margin/evidence/B-02/acceptance.md)、[B-03](margin/evidence/B-03/acceptance.md)、[B-04](margin/evidence/B-04/verification.md)、[WIN-UNIT](margin/evidence/WIN-UNIT/acceptance.md)；其余导航加固见 [NAV-HARDEN](margin/PLAN.md#未完成的-ticket)。
- 主线改名为 `main`（2026-11-28）：私有和公开仓库都只剩 `main`，公开仓库的默认分支和分支保护已移到 `main`，旧线存为标签；见 [PLAN R15、R16](margin/PLAN.md#执行规则)。
- 文档精简（2026-11-28）：spec 按现行代码和用户决定改写；PLAN 只留现行执行规则和未完成 ticket，原文归档到 [archive](margin/archive/PLAN-2026-10.md)。面试精简提示的回答质量由用户确认完成。

- 网络代理与代理错误显示（2026-11-24 至 11-26）：test.23、test.24 两个平台构建成功，公开 CI 通过；Windows 安装版实测手动代理、打字提问、What to answer 和笔试截图的中文错误提示；[记录](margin/evidence/network-proxy/README.md)。macOS 未实测。
- Answer / Stop 口述与 What to answer 问题来源（2026-11-10 至 11-12）：test.6–test.9 两个平台构建成功，公开 CI 通过；test.8 Windows 真机（真实豆包）9 个场景 8 个通过，剩一项已知边界；[记录](margin/evidence/answer-dictation/README.md)。
- Mac 线与 Windows 线合并为 `codex/margin-unified`（2026-11-10）。
- 更早的完成记录（阶段 1–5 签收、各 AG/S 票）见[归档的 Wayfinder](margin/archive/wayfinder-2026-11.md#done-rolling) 和[归档的 PLAN](margin/archive/PLAN-2026-10.md)。
