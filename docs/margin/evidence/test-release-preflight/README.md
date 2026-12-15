# 测试包预检（CI 与门禁优化第一批）本地验收证据

基底 `1ba50d47d890b77780d5adb4a542f7218a0e02a7`（`main` = `origin/main`），工作树 `.worktrees/claude/test-release-preflight`，分支 `claude/test-release-preflight`，改动未提交。验收口径按用户已接受的临时例外（PLAN TEST-PREFLIGHT）：两份发布相关测试通过、`git diff HEAD --check` 通过、普通单测与 [REF-09b gates-rerun-3](../REF-09b/gates-rerun-3/) 逐项比对无新增失败；最终以合入后合并提交在 `main` 上的 macOS Margin gates 成功为准（尚未运行）。

运行顺序见 [run-verify.ps1](run-verify.ps1)（任务书 3.2：定向测试 → `clean-dist,build-electron` → `--only tests` → `git diff HEAD --check`），Node 只在该进程切到便携 v26.0.0（`toolchain.txt`），系统默认是 v24.18.0。逐文件比对脚本 [compare-baseline.mjs](compare-baseline.mjs)，结果在各轮的 `baseline-compare.json`。PowerShell 5.1 写出的 `*.log` 是 UTF-16。

## run-1（作废，环境问题）

依赖按 `npm ci --ignore-scripts` 准备（[npm-ci.log](run-1/npm-ci.log)，退出 0）。定向 22/22 通过，构建通过，`diff-check` 0，普通单测退出 1：1230 项，17 失败，2 个文件超时未完成，15 个文件有守卫拦截 `socket github.com:443`。隔离日志显示拦截全部来自 `node_modules/electron/install.js`：安装脚本被跳过，没有 Electron 二进制，`require('electron')` 每次都尝试联网下载。另一项新增失败直接写明 “the win32-x64 Electron distribution is not installed”。这是依赖准备不完整，不是本批改动造成的；本轮结果不用于验收。

处理：把主检出 `node_modules/electron` 里同版本（43.1.0）的 `dist/` 和 `path.txt` 复制进本工作树自己的 `node_modules/electron`（离线，等同 `electron/install.js` 的结果，主检出只读、不改全局设置）。其他原生依赖（`better-sqlite3`、`keytar` 等）仍未构建。

另有 [cli-smoke.sh](run-1/cli-smoke.sh) / [cli-smoke.log](run-1/cli-smoke.log)：在临时目录用本地裸仓库当 `origin`（不联网）实跑 `remote-tag` 与 `check-test` 命令入口（系统 Node v24.18.0）：轻量标签通过；标签移动、附注标签、标签缺失、非法标签名均退出 1；`check-test` 成功时向 `GITHUB_OUTPUT` 写 `sha`、`platform`、`version` 并记下采用的运行 ID 7（主线那条，不是先列出的工作分支成功记录）；仅工作分支成功、输入文件缺失、缺参数均退出 1 且不写输出。

## run-2（审查前一轮）

内容为 Codex 审查前的候选，结果保留作对照；最终候选见 run-3。

`targeted=0 build=0 units=1 diff-check=0`（[exit-codes.txt](run-2/exit-codes.txt)）。

- 定向：`releasePreflight.test.mjs` 16 项、`releaseWorkflow.test.mjs` 6 项，共 22/22 通过（[targeted.log](run-2/targeted.log)）。
- 构建：`clean-dist`、`build-electron` 通过（[build/](run-2/build/)）。
- 普通单测（[units/](run-2/units/)）：166 个文件，1433 项：通过 1419，失败 12，跳过 2，取消 0；无未完成文件、无守卫拦截、无无法解释的退出。基线 1426 / 1412 / 12 / 2。
- 逐文件比对（[baseline-compare.json](run-2/baseline-compare.json)）：没有文件缺失或新增；只有两个文件计数变化，`releasePreflight.test.mjs` 12 → 16、`releaseWorkflow.test.mjs` 3 → 6，全过（本批新增用例，合计 +7）。`test-failures.txt` 12 行与基线逐行相同；`tests.tap` 中失败原因（去掉随机临时路径后）与基线相同：11 项符号链接 `EPERM`，加 `licenseInventory` 父项 “1 subtest failed”。2 个跳过相同（macOS `iconutil`、Windows 上 `chmod`）。
- 普通单测退出 1 只由上述基线失败解释，满足临时验收的本地条件。

## run-3（Codex 第一轮修补后，复核前一轮）

修补内容：预检改用从 `refs/remotes/origin/main` 取出的脚本副本（`$RUNNER_TEMP/release-preflight.mjs`）执行 `remote-tag` 和 `check-test`，取不到或缺命令就失败；`merge-base` 改用完整引用 `refs/remotes/origin/main`；gates 运行查询加 `branch=main`；两个平台上传前用 `gh release view --json isDraft,isPrerelease` 确认是已发布的预发布；工作流契约改为整行匹配并拒绝 `|| true`、`; true`、`set +e`，变异反例从 30 个增至 51 个。

`targeted=0 build=0 units=1 diff-check=0`（[exit-codes.txt](run-3/exit-codes.txt)）。定向 22/22（16 + 6）。普通单测 166 个文件，1433 项：通过 1419，失败 12，跳过 2，取消 0；无未完成文件、无守卫拦截、无无法解释的退出。逐文件比对（[baseline-compare.json](run-3/baseline-compare.json)）与 run-2 相同：只有 `releasePreflight.test.mjs` 12 → 16、`releaseWorkflow.test.mjs` 3 → 6 变化且全过；12 项失败名称与原因、2 个跳过均与基线相同。普通单测退出 1 只由基线失败解释，满足临时验收的本地条件。

## run-4（Codex 第二轮修补后，第三轮复核前）

修补内容：契约要求 Release 状态核对位于 `if ! gh release view` 块的 `fi` 之后、upload 之前且不在任何 if 块内（已存在和刚创建两条路径都要经过），并要求 preflight 检出带 `fetch-depth: 0`；吞错检查只看非注释行（`; true` 是约定限制，注释已写明），加了“注释里写 `|| true` 仍通过”的正例；gates 查询加 `status=success`（`...&branch=main&status=success&per_page=100`），本地逐条校验不变。工作流反例 51 → 55（两平台各一个“把 `fi` 挪到状态核对之后”、删掉 `fetch-depth: 0`、去掉 `status=success`）。

`targeted=0 build=0 units=1 diff-check=0`（[exit-codes.txt](run-4/exit-codes.txt)）。定向 22/22（16 + 6）。普通单测 166 个文件，1433 项：通过 1419，失败 12，跳过 2，取消 0；无未完成文件、无守卫拦截、无无法解释的退出。逐文件比对（[baseline-compare.json](run-4/baseline-compare.json)）：只有 `releasePreflight.test.mjs` 12 → 16、`releaseWorkflow.test.mjs` 3 → 6 变化且全过；12 项失败名称与原因、2 个跳过均与基线相同。满足临时验收的本地条件。

## run-5（最终候选，Codex 第三轮后改为逐字固定）

工作流 YAML 和脚本本轮未改。`releaseWorkflow.test.mjs` 不再解析 bash 控制流：preflight 的 “Take the preflight script from main”“Check the remote tag and the checkout”“Gather test release facts”“Test release preflight”，以及两个平台的 “Check the checkout is the preflighted commit”“Publish to the prerelease” 的 `run` 文本逐字固定（只统一 CRLF、去掉块首尾空行），不相等即报出任务和步骤名。删去 if/fi 深度跟踪、吞错正则和整行命令断言；保留顶层与各任务权限、needs/if、outputs、env（SHA、ON_MAIN、GH_TOKEN）、checkout 的 ref 与 fetch-depth、步骤顺序、无 always()/continue-on-error、preflight 不装依赖。读取器修正：块标量在第一条缩进更浅的非空行结束（不再把下一步上方的 YAML 注释并入 run），单行 run 保留原文中的 ` # ...`。反例 57 个（全局与 preflight 17 个，每平台 20 个，含 then 单独成行与 then 后带注释的嵌套 if、跨行 `||` 接 `true` 和 `:`）。

`targeted=0 build=0 units=1 diff-check=0`（[exit-codes.txt](run-5/exit-codes.txt)）。定向 22/22（16 + 6）。普通单测 166 个文件，1433 项：通过 1419，失败 12，跳过 2，取消 0；无未完成文件、无守卫拦截、无无法解释的退出。逐文件比对（[baseline-compare.json](run-5/baseline-compare.json)）：只有 `releasePreflight.test.mjs` 12 → 16、`releaseWorkflow.test.mjs` 3 → 6 变化且全过；12 项失败名称与原因、2 个跳过均与基线相同。满足临时验收的本地条件。

## Codex 第四轮（按现状收口）

Codex gpt-6.3-astra 第四轮复核 run-5：0 个 blocker，工作流与脚本无运行时缺陷，run-5 证据与本文一致；另有 3 条 should-fix、2 条 minor，都是 `releaseWorkflow.test.mjs` 的回归防护缺口（步骤级 `shell:` / `if:` 或任务级 `defaults.run.shell` 可绕开逐字固定的脚本；未固定的步骤可被插入或改动；手写读取器漏读多行 `if:` 续行、带引号的重名步骤和不换行空格缩进）。2026-12-13 用户决定不修，也不把整份工作流逐字锁死，不记为待还的债；后续门禁/CI 精简时统一给这份测试做减法。

## 合入与主线 CI

2026-12-13 经用户授权，分支提交 `ecbf687da` 由合并提交 `3fbace3fb` 合入 `main` 并推送。公开 CI Margin gates #310 在该提交上 `completed / success`（[`49140852641`](https://github.com/xbz123/AI-for-AI-Interview-Tests/actions/runs/49140852641)）；跳过的 8 步只是手动触发时才跑的打包步骤。这次运行验证了门禁和两份发布相关测试，没有运行测试包工作流本身。之后清理了工作树和分支。

## 未验证

- 工作流在 GitHub Actions 上的实际运行（取 `main` 脚本副本、预检任务、按 SHA 检出、发布前复核和 Release 状态核对）和真实测试标签的发包流程都没跑过；推送标签需单独授权。合入前 `main`（`1ba50d47d`）上的脚本没有 `check-test`，所以只有合入后的 `main` 才能通过预检。
- 工作流 YAML 仍来自被打标签的提交，防不了故意修改工作流的提交；需要仓库对测试标签的创建权限限制，不在本批。
- Windows 本机完整 16 步没有跑（本批不要求）。
