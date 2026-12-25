# Margin 执行计划

本文件只写现行的执行规则：怎么做、门禁与 CI、测试包与发布，以及还没完成的 ticket。产品行为只看 [Spec](../product.md)。进度和下一步看 [Wayfinder](../wayfinder.md)。

2026-11-28 之前的完整计划已归档到 [archive/PLAN-2026-10.md](archive/PLAN-2026-10.md)。归档保留原来的 §1–§9 编号、决定 S1–S50、各 AG 票和执行、评审记录。代码注释和旧证据里写的 “PLAN.md §8”“PLAN S35” 这类引用，指的都是这份归档。

## 目标与范围

- 在 AGPL 基线 `a786910e` 上交付符合 [Spec](../product.md) 的 Margin，平台是 macOS arm64 和 Windows x64（[U12](../product.md#u12)）。
- 范围、非目标和未决问题都以 Spec 为准，见 [Non-goals](../product.md#non-goals) 和 [Open questions](../product.md#open-questions)。本文件不再写第二份需求。

## 执行规则

- **R1 · PLAN 管执行，Spec 管产品**：产品行为只写在 Spec。用户的新决定先改 Spec，再改这里的规则或 ticket。归档里的历史决定和验收记录不改写。
- **R3 · 来源边界**：不引入 2026-06-01（IST）及以后公开的上游代码、测试、提示词或资源。旧 ai-assistant 线（见 R16，只在私有存档仓库里）不合并、不 cherry-pick。旧 Margin 代码要按 [PROVENANCE](PROVENANCE.md) 逐文件审查并登记后才能用。基线证据见 [BASELINE](BASELINE.md)。
- **R5 · 引用其他项目**：只要确认是开源协议，并记下项目名和协议，不做逐项许可分析。许可清单要和锁文件一致（`scripts/margin/collect-licenses.mjs`）。
- **R7 · 真实服务和实机逐项授权（D2）**：调用真实 API、用真实设备、做共享测试，每次都要用户明确授权，并写清服务、模型、次数和费用。D2 的整体测试组合还没定，见下面的 D2 ticket。
- **R8 · 实测时的凭据和系统权限**：实测只用用户在应用里保存的 Key，不输出、不复制密钥。不重置系统权限，不改 TCC、证书和钥匙串。
- **R9 · 需要用户同意的动作**：提交、推送、打标签和出测试包、安装或替换本机应用、正式发布、建 PR、建远程 issue、联系上游。用户可以按任务一次授权，例如“自动提交并出测试包”，范围只到这个任务。修改文档本身不算授权。
- **R10 · 正式 Margin 身份只在 CI 构建**：`Margin` / `io.github.xbz123.margin` 只在 GitHub Actions 里构建，`scripts/margin/app-identity.cjs` 会拒绝在 CI 外构建。构建出的包可以在用户电脑上运行（2026-12-04 用户决定，运行时不再限制）。代理和测试仍不在开发机上启动正式包，也不伪造 CI 环境绕过构建守卫；发现读写真实 Margin 数据就立即停下。
- **R16 · 主线与工作分支**：唯一主线是 `main`，测试包、公开 CI 和发布都只从它出。分支的命名、当天推送、保持短期和删除见 [CONTRIBUTING](../../CONTRIBUTING.md#branches)，合并步骤见 [CONTRIBUTING](../../CONTRIBUTING.md#merging-into-the-mainline)。先在工作分支上完成本地验收（R17），再经用户授权（R9）合回主线并推送，随后对确切的合并提交跑公开 CI（R18），取得 success 后才继续下一票。工作流、原生模块或工具链改动可在获授权后先在工作分支上试跑公开 CI 做预验证；分支试跑不代替合并提交的主线 CI，也不能用来打测试标签或发布（R14）。旧 ai-assistant 线与 Margin 没有共同历史，已不在 `origin` 里，只在维护者持有的私有存档中只读保留，不得推送到 `origin`（R15）。历史：2026-11-28 前主线叫 `codex/margin-unified`，该名称已停用；Mac 线和 Windows 线已于 2026-11-10 合并到这里（`1884887e9`），旧分支 `codex/margin-agpl-migration`、`codex/windows-parity` 已从远端删除；需要回退时用合并提交的两个父提交：Mac 线 `76e5ea1b`、Windows 线 `371b31e9`。
- **R21 · 精简测试**：人工和实机测试只覆盖两个核心场景：笔试截图提问、面试双路语音。不核对安装包、源码包或原生产物的 SHA256。归档里的哈希核对要求都不再执行。
- **R22 · 测试增删**：源码字符串测试，要等新代码有同类行为测试后才能删，删除时写明替代测试。优先看端到端行为，验证层次见 [U13](../product.md#u13)。
- **R23 · 技术验收不代替用户签收**：CI、门禁或子代理验收通过，都不能代替用户签收。
- **R25 · 单一写入者**：同一工作树同一时间只有一个写入者。并行开发要用不同的工作树或分支，由主线程合并。

## 门禁与 CI

- **R6 · 隔离**：Node 自动测试和 Electron 启动冒烟都经 `scripts/margin/isolation/run-node.mjs` 在隔离守卫下运行。不读写真实用户数据和密钥，不调用付费服务。Margin gates 的原生 Rust 单元测试经 `scripts/margin/isolation/run-native-tests.mjs` 运行，复用临时 HOME 和环境变量白名单，使用独立的 Cargo 主目录与共享依赖缓存，依赖预先准备后以 `--frozen` 执行，并拒绝非预期的祖先 Cargo 配置。原生进程不受 Node 守卫的网络、设备和文件访问拦截，新增 Rust 测试须经评审确认不访问真实设备、网络、密钥和用户数据。
- **R17 · 本地门禁**：每票提交前跑完整 gates：

  ```
  node scripts/margin/run-gates.mjs --out docs/margin/evidence/<票号>
  ```

  共 16 步，顺序和 id 与 `scripts/margin/run-gates.mjs` 一致：

  | # | id | 内容 |
  | --- | --- | --- |
  | 1 | `clean-dist` | 清空 `dist-electron`，避免旧产物残留 |
  | 2 | `build-electron` | `scripts/build-electron.js` |
  | 3 | `vite-build` | 渲染层构建 |
  | 4 | `tsc-renderer` | 渲染层类型检查 |
  | 5 | `tsc-electron` | 主进程类型检查（`electron/tsconfig.json`） |
  | 6 | `retired` | 退役检查 `scripts/margin/retired-check.mjs`，规则在 [retired-rules.json](retired-rules.json) |
  | 7 | `preload-contract` | `scripts/margin/preload-contract-check.mjs` |
  | 8 | `ipc-channels` | `scripts/margin/ipc-channel-check.mjs` |
  | 9 | `guard-selftest` | 隔离守卫自检 |
  | 10 | `tests` | 单元测试，每个文件一个隔离进程 |
  | 11 | `regression` | 回答回归 `tests/margin/answer-regression.test.mjs` |
  | 12 | `storage` | 会议存储 `tests/margin/meeting-storage.test.mjs` |
  | 13 | `practice-demo` | 练习模式 `tests/margin/practice-demo.test.mjs`，含一整场演示零出站、不截屏的断言 |
  | 14 | `startup` | 启动冒烟 `tests/margin/startup-smoke.test.mjs` |
  | 15 | `outbound-renderer` | `tests/margin/outbound-renderer.test.mjs` |
  | 16 | `diff-check` | `git diff HEAD --check` |

  - 每步只看自己的结果，不和以前的运行比较（`--ref` 已删除）。
  - 证据目录：不传 `--out` 时写到 `.margin-cache/gates/<UTC 时间戳>-<pid>/`，试跑和局部运行都用它；只有每票最终验收写 `docs/margin/evidence/<票号>`，此时不得带 `--only` / `--skip`，目录也必须尚不存在（不覆盖历史证据），否则在运行任何步骤前以退出码 2 拒绝。CI 的 `--out ci-evidence` 和 `windows-compile.yml` 的 `--out "$RUNNER_TEMP/..."` 不受影响。
  - 构建失败阻断下游：本轮选中的 `clean-dist` 未通过时 `build-electron` 不运行；`build-electron` 未通过时 `tests` 和 5 套 Electron 套件不运行；`vite-build` 未通过时 5 套 Electron 套件不运行。被阻断的步骤记为 `blocked: true`、`passed: false` 并写明 `reason`，整轮失败（退出码 1）；类型检查、`retired`、`preload-contract`、`ipc-channels`、`guard-selftest`、`diff-check` 照常运行。规则在 `scripts/margin/gate-runtime.mjs` 的 `BLOCKED_BY`。
  - 选中 `tests` 或任一 Electron 套件时，先核对 Electron 二进制（`node_modules/electron/path.txt`）存在，缺失则以退出码 2 停止并提示安装；`guard-selftest` 缺当前平台原生模块、Windows 上不能建符号链接（未开开发者模式）时只打印一行诊断，不改变结果。
  - `tests` 在守卫拦下任何调用、找不到测试文件或退出码无法由失败用例解释时也算失败。
  - `regression`、`storage`、`practice-demo`、`startup`、`outbound-renderer` 的最少用例数登记在 `scripts/margin/gate-evidence.mjs` 的 `PINNED_NODE_TEST_STEPS`（`minTests`）。
  - 来源检查不是门禁，已暂停（R4）。
  - 删改依赖时同步更新 `package-lock.json`，CI 里的 `npm ci` 要能成功。
- **R18 · 每票公开 CI**：每票本地验收、提交并推送到 `origin` 后，在本仓库手动触发 gates（公开 CI）：

  ```
  gh workflow run margin-gates.yml -R xbz123/AI-for-AI-Interview-Tests --ref main
  gh run list -R xbz123/AI-for-AI-Interview-Tests -w margin-gates.yml -L 3 --json databaseId,headSha,event,status,conclusion
  ```

  - 推送本身不会跑 gates：只有提交信息含 `[gates]` 才会，平时都靠手动触发。
  - 运行的 `headSha` 必须等于刚推送的提交，取得 success 终态后再做下一票。CI 失败先修这一票，不用下一票掩盖。
  - CI 在门禁后还会检查 S42 必需证据（`gate-evidence.mjs required`）和身份契约。
  - 纯文档提交不重跑 CI。但要给它打测试标签时，先在它上面跑出它自己的主线成功记录：父提交或相同文件树的成功记录不算（R14）。
  - 已知偶发失败：`outbound-renderer` 的 AG34 “native launcher ... cancel delayed file reads”、`startup` 的 “macOS native termination exits after asynchronous cleanup”。遇到先重跑一次，再排查。
  - 工作流的 `no_cache`、`package_apps` 输入不属于每票流程。测试包走下一节的标签流程。
- **R19 · Windows 编译检查只手动**：`windows-compile.yml` 只有手动触发，只在本仓库 `xbz123/AI-for-AI-Interview-Tests` 的公开 CI 中运行（工作流按仓库名限定），不算每票门禁。除了类型检查、构建和 MSVC 原生模块，它还在隔离守卫下跑守卫自检和原生模块加载（同 `guard-selftest`，`--allow-blocked`）、`windows-isolation.node.test.mjs`，以及和 macOS 门禁相同的全部普通单测（`run-gates.mjs --only tests`，即 `TEST_GLOBS`），结果目录 `gates/` 随 `margin-windows-compile-<sha>` artifact 上传。只能在 macOS 上运行的子用例（如 `iconutil`）在 Windows 上显示为 skip 并写明原因。

## 测试包与发布

- **R15 · 唯一仓库**：`xbz123/AI-for-AI-Interview-Tests`（远端 `origin`）是唯一仓库，公开可见：`main`、工作分支、CI、测试预发布和正式 Release 都在这里（2026-12-04/05 用户决定，推翻 S25）。推送到 `origin` 的一切都是公开的。
  - 本仓库就是原公开仓库 `xbz123/margin`（S25 起跑公开 CI），2026-12-11 改名而来（用户决定）：GitHub Support 拒绝删除原私有仓库已关闭的 PR 1，它的 `refs/pull/1/head` 会一直指向旧线提交，所以原私有仓库不能转公开。改名后旧的 `xbz123/margin` 链接和 CI 运行会自动跳转到这里；不要再新建名为 `margin` 的仓库，否则跳转失效。
  - 原私有仓库改名后保持私有，作为维护者持有的只读备份（本机远端 `private`）：保留 S25 之前的 CI 运行、测试标签 test.1–test.31、预发布 test.25–test.31 和 PR 1、PR 2。不再向它推送；它的标签不推送到 `origin`（推标签会触发测试发布）。
  - 旧 ai-assistant 线只在维护者持有的私有存档和上面的私有备份里，永远不推送到 `origin`（R3、R16）。
  - 公开仓库的 workflow artifact 谁都能下载，所以正式身份的应用从不作为 workflow artifact 上传，只上传它的报告、启动结果和 BUILD-INFO。只有手动开启 `package_apps` 时，才把 `temp` 包 zip 作为保留 14 天的 workflow artifact 上传；对应源码包作为 workflow artifact 保留 30 天。
  - 推送要用户同意（R9）。
- **R14 · 测试包**：在 `origin` 推送轻量标签 `margin-v<ver>-test.<n>-windows` 和 `margin-v<ver>-test.<n>-macos`（如 `margin-v2.7.0-test.29-macos`），由 `.github/workflows/margin-test-release.yml` 构建未签名的 `temp` 身份包（`io.github.xbz123.temp`），发成该标签的预发布。预发布公开可见，任何人都能下载，仍是未签名的 `temp` 身份：
  - Windows：x64 NSIS 安装包。
  - macOS：arm64 的 zip 和 dmg。
  - `<n>` 每次加 1，接着私有备份里的编号往下排：那里最新是 test.31（`eeb1d8aa7`），本仓库的第一个测试包是 test.32。
  - 这个工作流只响应带 `-test.<n>` 的标签；不带它的发布标签归 R13 的正式发布工作流。
  - 这个工作流不重跑门禁。测试标签只打在 `main` 上、公开 CI 已通过的提交上（R18），由工作流执行：只读的 `preflight` 任务（`contents: read`、`actions: read`，不装依赖、不构建）用从 `refs/remotes/origin/main` 取出的那份 `scripts/margin/release-preflight.mjs`（不是被打标签提交里的）核对标签格式、标签版本等于该提交的 `package.json` 版本、提交在 `main` 上，且有一次 `head_branch` 为 `main` 的 Margin gates 运行在这个提交上 `completed / success`（查询本身已限定 `branch=main`、`status=success`，本地仍逐条核对分支、提交、状态和工作流路径）（工作分支的成功、缺分支信息的记录都不算；不要求 Windows compile）。远端对这个标签名只能返回一条记录，且必须是指向该提交的轻量标签（同一提交上可以同时有 `-windows`、`-macos` 两个标签），附注标签（`git ls-remote` 出现 `^{}` 行）、标签缺失或移动一律拒绝。同一标签的运行按 `concurrency` 串行，预检输出 `sha`、`version`、`platform`、`gates_run_id`。通过后只启动对应平台的任务，它按预检输出的提交检出、核对 `git rev-parse HEAD`，在装工具链和 `npm ci` 前先跑 `scripts/margin/release-publish.mjs assert-target`（远端标签仍指向该提交；该标签没有 Release，或只有已发布的预发布，草稿和正式 Release 一律拒绝）。发布统一走 `release-publish.mjs publish`：附件须恰好是约定的非空文件；首次先建不带附件的已发布预发布，复核标签和状态后再 `gh release upload --clobber`；上传后读回核对远端标签、预发布状态和全部附件名与字节数。GitHub 的发布列表可能比写入晚几秒更新，所以创建后的复核和两种发布最后的读回都会重查，最多等 60 秒，仍不符才失败。只有这两个平台任务有 `contents: write`。只有带这版工作流的提交才有这些检查，历史标签不补发包。边界：工作流 YAML 本身仍来自被打标签的提交，所以预检防的是把测试标签误打在不合格的提交上，防不了故意修改工作流的提交；彻底防护要靠仓库限制谁能创建测试标签，不在本批范围。
  - `temp` 测试包不代替正式身份，也不算发布。
- **R12 · 签名（D6）**：2026-12-04 用户接受首发不签名：不做 Developer ID 签名、Apple 公证和 Windows 代码签名，允许 ad hoc。`scripts/build-local.cjs` 会拒绝 `CSC_`、`APPLE_` 等签名变量。README 的 Unsigned packages 一节说明 Gatekeeper / SmartScreen 警告和打开方法，不得冒充已签名。以后的签名凭据只放 GitHub Secrets，只在打发布标签时使用。
- **R13 · 正式发布**：先 Mac 后 Windows（[U12](../product.md#u12)），每次发布都要当次授权。发布要附对应的源码包和许可声明，版本与标签不一致就不发。正式 Release 发在本仓库 `xbz123/AI-for-AI-Interview-Tests`（R15，2026-12-04/05 用户决定）。由 `.github/workflows/margin-release.yml`（AG-74）把发布标签做成草稿 Release，发布这一下由用户手动点：
  1. 确认要发布的 `main` 提交的公开 CI 已通过：Margin gates；发 Windows 还要 Windows compile（不需要 `package_apps`）。
  2. 推送轻量标签 `margin-v<ver>-macos`（`<ver>` 等于 `package.json` 的 `version`，不带后缀）。只读的 `preflight` 任务（不装依赖、不构建）用从 `refs/remotes/origin/main` 取出的单文件 `scripts/margin/release-preflight.mjs` 核对：远端对该标签只有一条指向推送提交的轻量标签、标签格式和版本等于 `package.json`、提交在 `main` 上、主线 Margin gates 在这个提交上成功（Windows 另需主线 Windows compile 成功，且同版本 macOS 正式 Release 为 `draft === false && prerelease === false`）、该标签没有已发布的 Release；任何一条不满足就不构建。平台任务按预检 SHA 检出，在装工具链和 `npm ci` 前先用写权限跑 `scripts/margin/release-publish.mjs assert-target`（能看到草稿）。2026-12-14 用户决定取消草稿复用：同一标签只要已有草稿或已发布 Release 一律拒绝，残留草稿由用户在 GitHub Releases 手动删除后重跑。CI 下 `scripts/build-local.cjs` 要求 `HEAD` 等于 `GITHUB_SHA`。通过后构建正式身份包并启动检查，由 `release-publish.mjs publish` 用单条 `gh release create --draft --verify-tag` 一次建好草稿并附全部附件：zip 和 dmg（Windows 是 NSIS 安装包）、`BUILD-INFO`、本平台的对应源码包 `Margin-<ver>-<platform>-source.tar.gz`、`LICENSE`、`NOTICE` 和包内许可清单与文本 `Margin-<ver>-<platform>-licenses.tar.gz`；随后读回核对远端标签、草稿状态和全部附件名与字节数。
  3. 检查草稿后由用户发布。
  4. 再对 `margin-v<ver>-windows` 重复 1–3；预检要求同版本的 macOS Release 已发布。
- **R4 · 来源检查已暂停**：`node scripts/margin/provenance-check.mjs` 的结果取决于运行时拉取的上游 refs，不只取决于本分支，所以早已移出门禁（`b34bce209`）。2026-12-05 抓取上游全部分支后跑了最后一次：224 处命中都是通用写法、从基线改写的行或迁移编号巧合，已逐行登记在 `provenance-config.json` 的 `allowLines`，复跑 0 命中。同日用户决定：之后不再抓取上游、不再运行对比，正式发布前后都不需要；脚本和配置保留。R3 来源边界不变。

## 未完成的 ticket

只列还没完成的票。已完成和已取消的票见 [Wayfinder](../wayfinder.md) 和[归档](archive/PLAN-2026-10.md)；2026-11-28 整理时删去了 10 月各票的逐项实测，面试精简提示的回答质量确认完成。

- **2026-11-28 决定的代码改动**（待实测）
  - 删除 Codex 登录回答来源，取代原来的 AG-34-REAL 真实登录验证。
  - Reset/Cancel（Ctrl+R，Mac 上 Cmd+R）只取消正在生成的回答；没有回答在生成时什么都不做（[U2](../product.md#u2)）。
  - 去掉设置文件读不出时的特殊处理，原来的 fail-secure 条款不再保留。
  - DeepSeek（`api.deepseek.com`）和阿里云、豆包语音一样始终直连（[网络与代理](../product.md#network-proxy)）。
  - 另外删除了快速回答模式。
  - 现状：代码已推送到 `501da0359`，[OUTBOUND](OUTBOUND.md) 已同步，公开 CI gates 通过（run 46150067737）。test.25（`fef78dab9`）两个平台已构建并发布为预发布版，2026-12-02 用户报告 Mac 上 test.25 两个核心场景没有问题。2026-12-02 已出 test.28（`7c9463269`，含 B-01–B-04、WIN-UNIT、练习模式、REF-10），两个平台发布为预发布版，Windows 上已自动复测。其余已测与未测项见下面的 STAGE6 与 WIN-DEVICE。
- **PROXY-CN · 代理国内实测**（等外部试用者试用）
  - 已完成：test.24 在 Windows 上测过手动 HTTP 代理和中文错误提示。
  - 还没测：在国内用 Clash 等工具实际使用、带密码的代理、SOCKS5 和 HTTPS 代理、转写经代理、英文界面、macOS。
  - 详情：[network-proxy 记录](evidence/network-proxy/README.md#未验证)。
- **STAGE6 · Mac 实测与阶段 6 用户签收**（合并了原 MAC-TEST）
  - 已完成：技术验收（`ed51b806`，CI `38492031013`）。
  - 2026-12-02 用户报告：Mac 上 test.25 的两个核心场景（R21）没有问题。
  - 还没做：Mac 上 test.9 起的口述、代理，以及 test.28 的 B-01 修复权限和练习模式彩排；用户正式签收（R23）。
  - 详情清单：[STAGE6-CHECKLIST](STAGE6-CHECKLIST.md)。
  - 详情：[归档的阶段 6 记录](archive/PLAN-2026-10.md#阶段-6-验收标准与当前结果)、[口述记录](evidence/answer-dictation/README.md)。
- **WIN-DEVICE · Windows 实机验收**
  - 已完成：软件、双平台 CI 和 `temp` 安装包；真机测过口述（test.8）和代理（test.24）。
  - 2026-12-02 用户授权后由 Claude 在本机自动复测 test.28：安装、卸载重装、冷启动、转写和回答、Answer/Stop、取消、全屏和笔试截图、会议中退出、重启后数据都通过；发现麦克风一路转写失败后会议中不能自己恢复、取消后多出错误卡片两个问题（[记录](evidence/windows-retest/test28/README.md)）。
  - 还没做：区域截图、快捷键实际按下、鼠标穿透、中文输入法（要操作鼠标键盘）、真人说话时两路分得对不对、共享接收端。共享软件组合、音频“通信”角色还没定。
  - Windows 范围已定（2026-12-04）：只在一台 Win11 上测过，Win10 未测，不承诺最低 build，README 如实说明。
  - 详情：[Windows 最小清单](WINDOWS-TEST-CHECKLIST.md)、[test.28 复测记录](evidence/windows-retest/test28/README.md)。
- **S42-06 · 图标与共享保护交付**
  - 已完成：伪装、穿透等软件部分（[AG-61](evidence/AG-61/README.md)）。
  - 图标：现有图标即最终图标（2026-12-04 用户决定）。
  - 还没做：Zoom / 腾讯会议共享接收端没有实测（STAGE6-CHECKLIST 的 B5）。
  - 详情：[归档的 S42 增量票](archive/PLAN-2026-10.md#tickets-20261013)。
- **D2 · 真实服务验收**
  - 测试组合、样本数、费用和 P50/P95 达标线都没定，等用户决定。
  - 目前只有按任务单独授权的零散真机测试（R7）。
  - 详情：[Spec 未决项](../product.md#open-questions)、[归档的待定决策](archive/PLAN-2026-10.md#3-待定决策)。
- **AG-74 · 正式发布**（合并了 AG-75 / D6）
  - 发布工作流已完成（`.github/workflows/margin-release.yml`，预检 `scripts/margin/release-preflight.mjs`，交付 `scripts/margin/release-publish.mjs`，流程见 R13），还没有真正跑过。2026-12-14 的正式发布加固（主线预检脚本、统一主线 CI 筛选、Mac 正式版须非预发布、取消草稿复用、构建前 `assert-target`、一次建草稿并读回核对）已于 2026-12-14 由合并提交 `6c68ce0ca` 合入 `main`（分支提交 `77563b7cb`），公开 CI Margin gates #315 在该提交上成功（`49232056663`）；分支与工作树已清理。发布仓库已定为本仓库；来源检查 2026-12-05 已做完并暂停（R4）。
  - 还没做：第一次真实发布运行（先 macOS），检查草稿和附件，用户签收并发布（R23）。
  - 签名不再阻塞：首发不签名（R12）。正式身份已可在用户电脑上运行（AG-62 已于 2026-12-04 关闭，运行时守卫已删除，[证据](evidence/AG-62-RUNTIME/)）。
  - 依赖 PRACTICE（首发包含练习模式）。
  - 详情：[归档的阶段 7](archive/PLAN-2026-10.md#阶段-7windows-与双平台发布概要s30)、[待定决策 D6](archive/PLAN-2026-10.md#3-待定决策)。
- **TEST-PREFLIGHT · 测试包预检**（CI 与门禁优化第一批，状态：已合入，主线 CI 通过；只剩真实测试标签出包验证）
  - 测试标签只有在版本、平台、主线归属、同一提交的主线 Margin gates 成功都满足时，才进入对应平台的构建；构建前和发布前都核对目标提交和远端轻量标签（规则见 R14、R16、R18）。实现：`.github/workflows/margin-test-release.yml`、`scripts/margin/release-preflight.mjs`（`check-test`、`remote-tag`），测试在 `electron/margin/__tests__/releasePreflight.test.mjs`、`releaseWorkflow.test.mjs`。2026-12-13 第一批时正式发布 `check` 的行为不变；之后已随 `6c68ce0ca` 一并加固正式发布 `check`（见 R13、AG-74）。
  - 验收口径：用户已接受临时验收，只适用于本批和 REF-09b：本地只要求两份发布相关测试通过、`git diff HEAD --check` 通过，普通单测与 REF-09b `gates-rerun-3` 逐项比对没有新增失败（Windows 本机完整 16 步不是前提），最终以合入后确切合并提交在 `main` 上的 macOS Margin gates `completed / success` 为准。R17 的通用要求不变，例外不延续到 REF-09c、12C 或应用行为改动。REF-09c（`331e3e2a2`）与 A′ 正式发布加固（`6c68ce0ca`）由用户于 2026-12-14 另行授权同口径 Windows 例外（本地前 9 步与全量普通单测全绿，加确切合并提交的 macOS Margin gates 全绿），不自动延续到后续票。
  - 2026-12-13 由合并提交 `3fbace3fb` 合入 `main`（分支提交 `ecbf687da`），公开 CI Margin gates #310 在该提交上成功（`49140852641`）。Codex 第四轮提的测试覆盖缺口按用户决定不修，也不记为待办，之后精简门禁时统一给 `releaseWorkflow.test.mjs` 做减法；这次减法（删去 `PINNED_RUNS` 与 57 条文本变异，改为 6 组契约加 3 条反例）已随 `6c68ce0ca` 合入 `main`（公开 CI Margin gates #315 `49232056663`）。还没做：真实测试标签的出包流程，要等下一次单独授权出包时才验证。证据见 [evidence/test-release-preflight](evidence/test-release-preflight/)。
- **SETTINGS-SLIM · 设置简化范围**
  - 用户提出“减少永久需要输入的内容”，具体字段还没给。
  - 在此之前不据此删配置项。
  - 详情：[Spec 未决项](../product.md#open-questions)。
- **PRACTICE · 练习模式**（2026-11-28 用户确认设计，并决定首发包含）
  - 首发包含练习模式，所以它在首发的关键路径上（[U12](../product.md#u12)）。
  - 产品行为见 [Spec 练习模式](../product.md#practice)，结构与四步路线见[架构](../architecture.md#练习模式的接入)。
  - 2026-11-28 用户授权实现；剧本、记录去留和彩排声音的决定见 [Spec 剧本与声音](../product.md#practice)。实现在分支 `codex/practice-mode`：路线第 1–3 步（面试演示、笔试演示、彩排）已实现，本机门禁证据在 [evidence/PRACTICE](evidence/PRACTICE/)；第 4 步不做。
  - 2026-12-02 合回主线（`a562e3259`，PR #2）。合并前把最新 `main` 并入分支（`2a061a989`），公开 CI 的 Windows compile（全部单测）和 macOS 门禁都通过。
  - 还没做：Mac 上用真实服务走一场彩排（R7），确认能收到面试官声音；同事实测演示。
  - 执行时按架构路线逐步交付，每步单独跑门禁和公开 CI（R17、R18）；彩排一步调用真实服务，按 R7 逐次授权。
- **ANSWER-CONTRACT · 面试回答规则跨入口一致**（2026-12-16 用户同意登记并授权修复，状态：2026-12-18 用户授权合入 `main`，修复随 `ea6b0f1b` 出 test.34；第二次修复随 `26e36b23` 出 test.35，实测该项通过；新发现的换语言漏认已于 2026-12-22 合入 `37e83f41`，两处答错题已于 2026-12-23 合入 `b6cb3630`，面试提示词于 2026-12-24 合入 `87b3a9c7`，都随 test.36 出包；豆包面试官一路的等待和笔试纯文本公式于 2026-12-24 合入 `15d770a7`，随 test.37 出包并实测有效；Groq 一类分段上传多等 3 秒已改，未合入）
  - 现状：四处改动在 `0fc180d8`。Windows 本机的构建、类型检查、静态检查和普通单测通过，但本机跑不全 Electron 套件，所以没有本地完整门禁证据（R17）；用户同意本票改用该提交的公开 CI 代替（运行 `49862845794`，macOS 完整 16 步全部通过），不延续到后续票。合入后仍按 R18 对合并提交跑公开 CI。下面的行号指修复前的 `a5c9c781`。
  - 2026-12-18 test.33 用 gemini-3.1-flash-lite 实测。通过：明确要求英文和换回中文、三入口附加指令、只有截图的 Stop、关闭“截图”范围时的提示、连续提问完整回答。未通过：(1) 回答语言固定英语，中文提问仍答中文；(2) 自动时先中文问答再用英文提问，仍答中文；(3) 面试官说过换英文后，打字问中文仍答中文（面试官的话没有随请求发出）；(4) 自我介绍被答成介绍 Margin。另有 (5) 连续提问时把答过的题又答一遍，出现一次。
  - 针对上述 5 项的修复：语言规则把直接命令放到第一句，三个手动入口在请求末尾附一句语言提示；面试打字提问附上最近面试官原话；面试提示加自我介绍规则；What to answer 只答最新的完整问题。状态：代码在分支 `claude/answer-language-intro`，2026-12-19 用户授权推送并出测试包；Windows 本机 10 步检查通过（普通单测 1470 项，0 失败），本机跑不了的 Electron 套件以该分支提交的公开 CI 完整 16 步为准，合入后再按 R18 对合并提交跑一次。合入提交 `ea6b0f1b`，分支和主线公开 CI 都是完整 16 步通过（`50465162900`、`50466244776`）。
  - 2026-12-19 test.34（Windows）用 gemini-3.1-flash-lite 重测。通过：固定英语下的中文提问（语音、打字）、自动语言下中文后问英文（含短问题）、自我介绍（中文语音、英文打字）、“你是谁？”。未通过：面试官要求换英文后打字问中文，3 次都答中文。未独立覆盖：Stop 口述（播放的声音进了面试官一路，走的是 What to answer）。重答旧题未再出现，次数太少，不认定修好。待定位：一次首字约 37 秒，同一请求、只发送一次，时间花在等模型；要先核对当时生效的首字时限。
  - 未通过的原因：豆包把最后一句留作临时稿，等下一句开始才定稿，而打字入口只读定稿。手工带上这句话直接发模型，3 次里 1 次仍答中文，样本太小，不估计成功率。
  - 第二次修复（方案经 Codex 审查，2026-12-19 用户同意动手）：面试打字入口改读含临时稿的上下文；别的句子的定稿不再清掉当前临时稿，去重按句子标识，时间范围按最近更新时间算，先后按开始时间排；请求里提到语言名称时附上语言判断顺序。状态：在分支 `claude/typed-interim-speech`，2026-12-20 用户授权合入 `main`（`26e36b23`），分支和主线公开 CI 都是完整 16 步通过（`50606637975`、`50608490591`），并出 test.35（Windows、macOS）。
  - 2026-12-19 用 test.34 发送按新代码格式拼好的请求（gemini-3.1-flash-lite，10 次，不经转写）：语言判断顺序这段提示不合格。面试官换英文后打字问中文，4 次都答中文；用户上一轮已改回中文，却答了英文；改短英文回答变成中文。当前问题要求中文、用户口头改回中文、只提到语言名称（2 次）都答对。上次不附提示、只带上原话时是 3 次 2 次英文，提示末尾的“否则用中文回答”可能把模型带偏，未证实。这段提示不能照现状提交；当时打算对比不附提示和改写后的提示，后改为下一条。
  - 同日改试由程序定语言、末尾只写一句直接命令（“An explicit language request applies to this answer. Answer in X.”），同样手工拼请求 10 次：有命令的 8 次全部答对，包括换英文超过 100 秒、用户改回中文后问英文题；没有命令的“再短一点”2 次都把英文回答改成中文，其中一次用的是 test.34 现有提示，说明 test.34 本来就有这个问题。2026-12-19 用户授权修改并做 100 次真实调用（每分钟不超过 15 次）。实现：`electron/config/answerLanguage.ts` 只认固定说法；自动语言的面试场景里，先看当前问题，改写沿用上一条回答的语言（其后又有人要求换语言时除外），再看整场会议里最近一次持续性要求；认不出就不强行指定。三个手动入口共用，长提示已删除。独立审查确认 22 条发现，主要是把谈论界面、习惯或单题的话当成整场要求，以及漏认时反而按旧要求下相反的命令；规则已收紧：只有明显面向整场的说法才持续有效，拿不准就交给模型。第二轮复审再确认 12 条，修了 8 条：同一段话里换语言后再跟单题说法会丢掉整场要求、常见改口说法漏认后仍按旧要求下相反命令、话题句和预告句被当成整场要求、改写时忽略回答之后的新要求等；认不准的改口现在让旧要求失效。未修：用户自己最后一句还没定稿就改用打字；关闭 Profile history 后单题要求会让整场命令失效；同一题重复按 What to answer；少数说法（如“我们还是说中文比较好”）仍漏认；要求接在一句还没定稿的长句后面时，按整句开始时间比较先后（时序少见）。
  - 2026-12-19 真实模型 100 次（gemini-3.1-flash-lite，每分钟不超过 12 次，每次只发送一次）：请求由新代码的三个入口用模拟转写生成，再经已装的 test.34 发出（88 份逐字一致，12 份开头多一个空的上下文标记）。这些请求在第二轮复审修改后重新生成，逐字未变。100 次语言全部正确：换英文后打字、What to answer、Stop 问中文 49 次，改回中文 11 次，本题要求优先 8 次，改写 17 次，由模型判断的 9 次，没人要求换语言 6 次。首字中位数 0.6 秒，最长 23 秒。没有覆盖：真实语音转写、新版界面、其他模型。
  - 2026-12-20 判断问题语言时，先去掉句首句尾的中文客套话：“你好，Explain deadlock”“Explain deadlock 好吧”判为英文，不再判为中文；去掉后只剩专名（“你好，Redis”）或什么都不剩时判为不确定，交给模型。
  - 2026-12-20 test.35（Windows）真实语音实测，gemini-3.1-flash-lite，自动语言，11 次回答，语言 10 次正确。通过：面试官换英文后马上打字问中文（test.34 未通过的那一项）、What to answer、Stop、改回中文、“你好，Explain deadlock”。未通过：换英文约 2 分半后打字问中文，答了中文。另有两次语言对但答错题：“再短一点”改写了更早的死锁回答；Stop 问哈希表，答了之前答过的事务隔离级别。未覆盖：Stop 的麦克风口述（两次都没录到，改用了面试官原话）、macOS、其他模型。
  - 换语言漏认的原因：豆包把“let's switch to English for this part of the interview”和“请问什么是内存泄漏？”连成一句，中间没有标点，程序要求整个分句都是固定说法，所以没认出；约 100 秒后原话不再随请求发送，要求就丢了。修复（2026-12-20 用户同意先只修这一处）：在下一个问题的开头处断开再认；断不准的让更早的相反要求失效。独立审查两轮，确认并修好的主要是把单题要求（“接下来用英文回答第二个问题”）或谈论变量名、界面的话当成整场要求。状态：在分支 `claude/merged-language-request`，2026-12-22 用户授权提交并推送，公开 CI Margin gates 通过（`50983718411`）后以 `37e83f41` 合入 `main`；没有用真实语音重测。
  - 两处答错题（当时未修，修复见下）：已答过的旧问题因转写定稿晚，仍列在 What to answer / Stop 的当前问题里（离线复现了请求内容）；“再短一点”改错对象的原因只是推测（面试官原话排在聊天记录之后），动手前先抓实际请求。
  - 2026-12-22 用户同意分两步改，方案先经 Codex（gpt-6.3-astra，只读）审查。第一步修两处答错题：What to answer 去掉之前成功回答时已经听到的话，只去掉确定相同的部分（按长度判断会漏掉新题，未采用）；背景在前、当前问题在最后且只出现一次，超长时先删最旧的背景；去掉单独附上的旧回答和“不要重复”的要求；“再短一点”引用要改的那条回答原文；打字时面试官原话移到聊天记录之前。第二步单独精简面试提示词，与笔试共用的语言规则不动。独立审查（2 路找错、1 路反驳）确认 11 条，修了 10 条，只剩单题超过 8192 字才会触发的一条不修；本机门禁 10 步通过。状态：第一步 `f349976f` 于 2026-12-23 经用户授权合入 `main`（`b6cb3630`），分支和主线公开 CI 都是完整 16 步通过（`51320987197`、`51416578936`）；第二步见下。
  - 2026-12-22 用户授权 70 次新旧对比（gemini-3.1-flash-lite，每分钟不超过 11 次，每次只发送一次）：请求由新旧代码用模拟对话生成，经已装的 test.35 发出；改写的 40 条末尾多一句重复的语言要求，各组相同。55 次完成，15 次因服务不可用或首字超时失败，不计入。“再短一点”：旧版 6 次全部改错对象，只调顺序 7 次、只附原文 9 次、两项都做 7 次全部改对，原因得到证实。答旧题：旧版 7 次、只调顺序 10 次、新版 9 次全部答对，旧版没有重现那次错误，所以只能说没有变差，不能认定修好。语言全部正确。没有覆盖：真实语音、新版界面、其他模型。
  - 2026-12-22 用户授权再做一轮，新旧版各 100 次（每个问题各 50 次，每问题 7 个场景；模型、发送方式同上，每次只发送一次）。这轮按实测的豆包顺序生成请求：新问题先接在没定稿的上一句后面，下一句开始时才拆成两段，拆出的旧题记新的时间；重放 test.35 第 9、10 步时，当前问题与当时界面显示逐行一致。上一轮模拟时每句都按时定稿，所以没有重现。187 次完成，13 次因首字超时或服务不可用失败，不计入。答旧题：旧版 46 次对 39 次，错的 7 次都是第 10 步重放（7 次全部又答成事务隔离级别），其余 6 个场景没有答错；新版 46 次全对，第 10 步重放 6 次全对。“再短一点”等改写：旧版 48 次全错，新版 47 次全对。语言全部正确，没有标签泄漏；对错由 3 个不知道版本的独立代理判断，与关键词判断一致。没有覆盖：真实语音、新版界面、其他模型。
  - 这轮发现的遗留：上一段话首次出现已超过 180 秒、不在背景窗口里时，新版认不出从它拆出来的旧题，仍会列进当前问题（重放第 9 步）；该场景新版 8 次都答对。
  - 2026-12-23 用户同意先补这个漏洞再提交。重现时发现同一原因的另一个问题：新问题接在 180 秒前开始、还没定稿的那句话后面时，这句话整个不在窗口里，新问题会丢（合入 `main` 的版本也是这样按开始时间算）。修复：点击时冻结的对话按每句最近一次更新的时间算范围，不按开始时间；判断哪些话已经听到时查整场会议里面试官的原话。独立审查（2 路找错、1 路反驳）确认 1 条并修好：上一句中间没有句末标点就被拆开时，旧题又列进当前问题；现在只有下一段确实接着剩下的话才算已听到，改短的更正照旧保留。另 2 条实际很难碰到，不修：点击和开始收集之间的几毫秒里正好拆句；面试官超过 180 秒完全没出声，又在新问题的第一个字出现之前就点击。只用本机测试验证，没有再发真实请求。
  - 第二步，改写面试提示词 `SOFTWARE_INTERVIEW_PROMPT`：先试过精简，对比后没有改善，未采用；2026-12-24 用户同意改用 AGY 重写的版本，补好弱点后定稿。与旧版真实对比，两个模型上都更好：把没提供的经历说成事实的次数大幅减少（gemini-3.1-flash-lite 上 19 次降到 0 次，另一轮 32 次复测里有 1 次），简单题只用一段话，其余题目整体没有变差；gemini-3.1-flash-lite 上只要提示时仍几乎讲完解法。[U8](../product.md#u8) 的要求、笔试提示词和共用的语言规则不变。Windows 本机 10 步检查通过。没有覆盖截图、真实语音、附带简历或 Skill。状态：2026-12-24 用户授权合入 `main`（`87b3a9c7`），主线公开 CI 通过（`51563364674`），随 test.36 出包。数据见[记录](evidence/ANSWER-CONTRACT-prompt/README.md)。
  - 2026-12-24 test.36（Windows）界面实测，用 CPA 网关上的另一个模型，豆包语音 8 次、笔试 4 次，都一次完成，没有答错或编造经历，语言全部正确。未覆盖：Stop 的麦克风口述（播放的声音没有进麦克风一路）、macOS。发现两处：豆包的面试官一路没有“说完了”的信号，语音题每次都等满 3 秒；笔试纯文本回答露出 `$O(n)$` 这样的公式符号。
  - 2026-12-24 用户同意两处都改。豆包的面试官一路改按文字是否停止变化提前结束，规则和取舍见 [U4](../product.md#u4)；笔试选纯文本时，提示词要求数学和复杂度用普通文字。状态：在分支 `claude/quiet-tail-plain-math`，2026-12-24 用户授权合入 `main`（`15d770a7`），分支和主线公开 CI 都通过（`51650764786`、`51654593681`），随 test.37（Windows）出包；四轮独立审查查出并修好几处会丢问题的情况：收集开始得晚、点击前网络已卡住、第一次确认之后网络才卡住、收集期间进程卡顿、恰好在结束那一毫秒拆句；约半秒以内的短暂卡顿察觉不到，作为取舍写进 U4。
  - 2026-12-24 test.37（Windows）界面实测，语音 8 次、笔试 3 次，都一次完成：话说完再点的 5 题等待从约 3.0 秒降到约 1.5 秒，问题都完整；说到一半就点的两题仍等约 3 秒，后半句没收到；笔试三题没有 `$` 和 LaTeX，代码和 SQL 实际运行正确。到豆包的往返约 0.25 秒，超过 0.3 秒会退回等 3 秒；2026-12-25 用户决定先保持现状，不改成按网络自动调整。未覆盖：真人麦克风口述、macOS。
  - 2026-12-25 同一版本改用 Groq 转写实测 4 题后停止：账号每分钟 10 次的限额不够用（两路每次停顿各算一次），第 4 题转写被拒，回答了上一题。话音刚落就点的一题等满 3 秒：点击时剩下不足 4000 字节的声音不会单独上传，却按“状态未知”等到上限。用户同意修这一处：OpenAI 的 REST 模式同样有这个问题，一起改为不等待，规则见 [U4](../product.md#u4)。状态：在分支 `claude/rest-short-tail`，2026-12-25 用户授权提交并跑公开 CI，未合入；本机 10 步检查通过，独立审查用 7174 次随机点击对比新旧版，收到的文字完全一致；没有用真实服务重测。未处理：某一路转写失败时仍会用旧问题作答。
  - 随修复一并处理：正式面试提示并入“有歧义时不默认追问”和“缺少个人背景时给 1–3 个候选”两条（[U8](../product.md#u8)）；只有截图、没有口述的 Stop 改发一句固定的英文看图答题指令，不计入转写。
  - 独立审查（Opus 5.5，2026-12-16）后用户同意追加：回答语言补上持续有效的语言要求和没有明确问题时的判断；只有截图的 Stop 保存显示用的问题，避免导出漏掉回答；固定身份回复只用于打字提问并补中文和标点；清理已无生产调用的转写读取方法和旧口述提示过滤；转写清洗按字数而不是空格判断中文发言，用户的中文整句不再被丢掉。改回答语言后重试时 Claude 收到新旧两段语言规则，用户决定不处理。What to answer 没有内容时曾改为本地提示、不调用模型，第二次独立审查后用户决定撤回，接受多一次模型调用。用户另外决定：关闭“截图”数据范围时，只有截图的提问直接提示、不发送。
  - 来源：外部审阅（GPT，基于 `a5c9c781`），四处均已对照代码核实，第 2、3 项另用离线探针复现；没有用真实模型验证对回答质量的影响。合为 1 批。
  - 1 · 口述 Stop 没用正式面试提示：`src/components/NativelyInterface.tsx:2430–2456` 自拼提示并传 `skipSystemPrompt: true`，`electron/ipcHandlers.ts:617` 因此把系统提示置空，场景附加指令、Skill 和回答语言都不生效。改为界面只交问题、附件和 `speechActionId`，由主进程统一组装；随后删除界面拼接和 `skipSystemPrompt`。删除前逐条比对 `src/types/answerGuidance.ts` 与正式面试提示，仍需要的规则并入后者。
  - 2 · 意图分类压短 What to answer：`electron/llm/IntentClassifier.ts` 的 `answerShape` 把已有两次回答后、没命中英文关键词且带标签不足 50 字符的问题当成追问，要求 1–2 句（如“请设计一个短链接系统”）；“Can you explain how …” 首次提问也要求 1–2 句；编程题要求先讲思路，违反[面试编程题先给代码](../product.md#u8)。请求中不再发送 `answerShape`；分类结果没有其他用途时一并删除分类器。
  - 3 · 自我介绍被当成身份询问：`electron/ipcHandlers.ts:457` 的正则匹配 `introduce yourself`，打字和口述都会直接返回助手身份。只删这一项，“你是谁”“谁开发了你”的固定回复不变。
  - 4 · 回答语言规则冲突：`electron/LLMHelper.ts:778–799` 选英语时不发送任何语言要求，选中文时要求每个词都用中文并覆盖其他指令。统一为：本次明确要求优先，其次是保存的回答语言，最后自动检测；只约束自然语言解释，代码、标识符、API 名和专名保持原样。
  - 边界：三种手动入口的取题方式不变（[U2](../product.md#u2)），打字提问的场景仍跟随当前模式；笔试提示正文、`complete-code` 是否改为默认、全局聊天去留、Code Hint 和 REF 票的范围都不在本票。
  - 验收：隔离测试从真实入口断言最终请求。面试场景下同一道题经 What to answer、口述 Stop、打字三处进入，面试规则、附加指令、Skill 和语言要求一致；上述误判例句不再带 1–2 句要求；`introduce yourself` 进入正常回答；自动、英语、中文三种设置都有明确且不冲突的语言要求。`SpeechActions`、`manualAnswerRenderer`、`PromptSkillConsumerChain` 中把空系统提示当作预期的断言同步改写。真实模型抽查按 R7 另行授权。
- **NAV-HARDEN · 窗口导航与桥接加固**（2026-12-01 登记，暂不做）
  - 来源：B-02 修复后的架构审查（Codex）和成本收益评估。B-02 和 B-03 已经修好，下面三项当前没有能走通的触发路径，所以只登记。
  - `will-redirect` 检查：B-03 之后，打包版 5 个窗口都只加载本地文件，不会遇到 HTTP 重定向。CSP 加 `frame-src 'none'`：下次改 CSP 时顺手做，只改 `index.html` 一行。
  - IPC 发送方校验：主进程核对每个请求是否来自已登记窗口的主框架和应用文档，覆盖 `safeHandle` / `safeOn` 和直接注册的监听器（如裁剪窗口的两个）。改动面大，误拒会打断正常使用。
  - session 下载与网页权限统一策略：会议 PDF 导出本身就是一次下载，全局拦截可能把它弄坏；网页权限要和原生麦克风、录屏授权分开评估。
  - 重新评估的条件：产品第一次在窗口里加载远程文档或第三方嵌入内容，或者出现了具体的非预期下载或权限请求。
- **REF-01 · 回答与笔试编排移出 IPC 层**（状态：待确认）
  - 聊天流与笔试接线从 `ipcHandlers.ts` 提出，IPC 层只做校验、归属和调用。分数 125，4 批。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-01-回答与笔试编排移出-ipc-层)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定部分成立需调整范围，练习已合入，按演示与真实入口一起验证抢占和笔试帧消费。
- **REF-02 · 浮窗回答会话状态收拢**（状态：待确认）
  - 把浮窗的流式回答状态和六个动作处理器收成可单测的会话状态。分数 100，4 批；`isProcessing` 部分受架构现行约定限制。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-02-浮窗回答会话状态收拢)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定仍成立，修改回答入口时再收拢 isProcessing，录音、朗读和笔试调度分开。
- **REF-03 · 拆分 `AppState`**（状态：待确认）
  - 语音工厂、采集健康监测、窗口偏好、截图会话从 `main.ts` 提出，去掉对 `main` 的回指。分数 100，4 批。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-03-拆分-appstate)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定部分成立需调整范围，辅助窗口的打包判断已修，优先去掉两处运行时回指，保留双路采集差异。
- **REF-04 · 回答目标、上下文与数据范围归位**（状态：待确认）
  - 模型默认值与官方地址单一定义，回答上下文改为结构化输入并显式声明数据范围。分数 60，3 批。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-04-回答目标上下文与数据范围归位)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定部分成立需调整范围，复用已有默认值，纳入 12 月第 08 项的 Groq 回答清理，保留语音及旧配置兼容。
- **REF-05 · 快捷动作执行器与模式封装收拢**（状态：待确认）
  - 快捷动作共用一个生成执行器，六个浅模式类收成提示词表。分数 60，2 批。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-05-快捷动作执行器与模式封装收拢)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定部分成立需调整范围，先锁定六种动作的终态与记录差异，再收拢共用流程，单查非流式后备和回顾截断。
- **REF-06 · 配置项与偏好单一定义**（状态：待确认）
  - 语音服务商、界面偏好和设置原子写各只定义一次，不迁移已存数据。分数 48，3 批。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-06-配置项与偏好单一定义)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定仍成立，统一写入机制时保留各自的失败语义和练习期间的内存覆盖，不迁移凭据。
- **REF-07 · REST 语音分段上传合一**（状态：待确认）
  - Groq 与 OpenAI 的 REST 分段上传和尾段规则合为一处，保留两家差异。分数 24，2 批。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-07-rest-语音分段上传合一)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定仍成立，先共享编码再收拢尾段记账，保留 WebSocket 降级、术语及地址差异。
- **REF-08 · IPC 契约单一来源**（状态：待确认）
  - `ElectronAPI` 只保留一份并由类型和门禁双向检查。分数 20，3 批。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-08-ipc-契约单一来源)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定部分成立需调整范围，按既定决定并入 12 月第 11 项的启动种类与队列契约，补动态通道与载荷验证。
- **REF-11 · 会议使用记录的类型与旧格式解码**（状态：待确认）
  - 在数据库边界统一使用记录的编解码，详情页和 PDF 共用读出类型，兼容三种旧 `metadata_json` 形状，不改表。分数 24，2 批。来自独立审计交叉核对。
  - 详情：[架构审计](evidence/refactor-audit/audit.md#ref-11-会议使用记录的类型与旧格式解码)。
  - [2026-12-12 复审](evidence/refactor-reaudit/audit.md#原票复审)判定仍成立，练习标记已落表，使用记录仍须兼容三种旧形状，展示规则保持共用。
- **REF-12 · 会中模型选择只显示主进程确认的结果**（状态：2026-12-12 用户确认，首发后，排在 REF-08 之后）
  - 切换被拒或调用失败时，保留已确认模型的勾选和缓存，使用主进程结果同步两窗。1 批。见[复审详情](evidence/refactor-reaudit/audit.md#ref-12)。
  - 待决事项按复审建议：拒绝时的提示放在选择窗，不改候选列表。
- **REF-13 · 把彩排朗读回执绑定到具体会话**（状态：2026-12-12 用户确认，首发后，排在 REF-12 之后）
  - 使前一场彩排的迟到回执无法推进新一场的同一句，保留场内重播校验。1 批。见[复审详情](evidence/refactor-reaudit/audit.md#ref-13)。
  - 待决事项按复审建议：主进程给每场彩排分配会话标识，不用全局播放 ID；不改彩排节奏。
- **12 月审查剩余项**（状态：首发后排期，按复审建议的顺序，见[首发后执行顺序](evidence/refactor-reaudit/audit.md#首发后执行顺序)）
  - 来源：2026-12-12 架构审查第 04–12 项；第 08 项（Groq 回答残留）已并入 REF-04，第 11 项（会议启动种类与队列契约）已并入 REF-08。其余各项不单开 REF 票，逐项结论见[复审的 12 月审查复核](evidence/refactor-reaudit/audit.md#12-月审查复核)。
  - 12A：显式声明直接使用但根清单未列的 dompurify、esbuild、@electron/asar、playwright，不借机升级。
  - 12B：发布工作流先 build-native 再 setup:native，原生模块重复构建；先在测试发布验证只构建一次，再改正式流程。
  - 12C：门禁用例数下限与运行集重复维护。未随 REF-09c 处理，`scripts/margin/gate-evidence.mjs` 与 `electron/margin/__tests__/gateEvidence.test.mjs` 仍各自维护用例数。
  - 04：Rust 未接入模块树的 `vad.rs`、`resampler.rs` 及只被它用到的 `rubato`。
  - 05：`native-module/Cargo.toml` 中未见直接使用的依赖，按平台逐项核对后再删。
  - 06：无消费者的 React Query 与两个未启用的 vite-plugin-electron 包。
  - 07：`ChannelCard.tsx`、`AIProvidersSettings.tsx` 中只写不读的状态。
  - 09：提示词上下文中无读者的元数据字段和检测器，删后模拟请求须逐字节一致。
  - 10：Electron 主进程每个文件单独打包；先量干净构建的包内容，再分离测试与发行入口。
