# WIN-UNIT 主线程验收（2026-12-01）

补充 [verification.md](verification.md)。

- 基线：`b3303bbf0593c675811b8b9981bdef963d54a54b`，加本分支 `claude/windows-ci-unit-tests` 未提交的改动。
- 环境：Windows 11，Node 26.0.0。

## 范围

Windows CI（`windows-compile.yml`）原来只跑一份手写清单，现在改为和 macOS 门禁一样跑全部普通单测（`run-gates.mjs --only tests`）。另外：

- 先清掉 Windows 上可以预见的假失败。
- 补上守卫自检里只在 Windows 执行的那段。
- 产品代码没动。

这次是在和 Codex 一起核对 CI 测试范围之后做的第一步。

## 差异审查

- **夹具路径**：`credentialTransactions`、`loggingPrivacy` 的合成路径改为和产品代码一样用宿主的 `path.join` 构造，断言仍是逐字相等。
- **平台限定**：只在 macOS 或 POSIX 上成立的子用例，在 Windows 上 skip 并写明原因：
  - `icons` 的 `iconutil` 生成与解码；
  - `LocalContext` 的 `chmod 0o000`。

  同一文件里的其它断言两端照跑。
- **`licenseInventory`（AG-73）**：
  - 宿主是打包目标（darwin-arm64、win32-x64）时，不允许 skip。清单缺摘要、或者没装分发件，都会失败。
  - darwin-arm64 上仍做原来的深相等。
  - 这样改是按 Codex 第一轮 P2 修的。
- **`OutboundBoundary`**：只加诊断，8 次调用各标客户端名并逐次核对，断言没有放宽。这个用例单独连跑 3 次都通过，此前那次失败没有复现。
- **`guard.node.test.mjs`**：
  - POSIX 专属的执行检查只在非 Windows 跑。
  - Windows 改为检查 `%ComSpec%` 和 `reg` 会被拦截。
  - 原来只在 Windows 执行的那段，现在会真正执行。
- **workflow**：
  - 新增 Electron 程序安装步骤。原因是 `.npmrc` 设了 `ignore-scripts=true`，`npm ci` 不会装 Electron；不装的话，有 14 个文件在运行时下载 Electron，会被隔离守卫拦下。
  - 测试步骤拆成三条命令：守卫自检加原生模块加载、`windows-isolation`、全量单测。
  - 前一条失败不会阻止后一条运行，但只要有任何一条失败，这个步骤就判为失败。
  - 结果目录随现有上传步骤一起上传，失败时也上传。
- **文档**：同步更新了 PLAN R19、WINDOWS-DEVELOPMENT、wayfinder。

## 独立复跑

| 步骤 | 结果 |
| --- | --- |
| `guard.node.test.mjs`（`--allow-blocked`） | 14 通过，1 条 POSIX 专属用例跳过，退出 0 |
| 全量单测 `run-gates.mjs --only tests` | 149 个文件、1319 条：1302 通过、15 失败 |
| `licenseInventory`（P2 修正后） | 33 通过，3 失败（都是 symlink） |

全量单测剩下的 15 条失败分两类：

- 13 条：本机没开开发者模式，不能创建 symlink（EPERM）。涉及 `appIdentity`、`licenseInventory`、`ImagePathValidation`、`LocalContext`、`PromptSkillConsumerChain`。
- 2 条：`navigationPolicy`，由 B-02 修，本分支没动。

子代理还做了反向验证：把清单里的 win32-x64 摘要改坏或删掉，测试都会失败，不会跳过。验证完清单已恢复，`licenses/` 没有残留改动。

## Codex 审查

- **第一轮**：
  - P1：`navigationPolicy` 在本分支会失败。见下文的合并依赖。
  - P2：`licenseInventory` 在打包目标上会静默跳过。已修。
- **第二轮**：只剩上面那条 P1。

## 合并依赖

本分支要在包含 B-02 修复的基线上，Windows CI 的单测步骤才会通过。合并顺序：B-02（`claude/navigation-file-url`）→ B-03（`claude/helper-window-dev-url`）→ 本分支。导航用例不跳过，因为 R19 要求 Windows 跑全部普通单测。

## 合入 B-02、B-03 后复跑（2026-12-02）

提交本分支（`1b7247370`）后，把 B-02（`01902f752`）和 B-03（`227fe0f2b`）依次合并进来，合并提交是 `318c9058e` 和 `6861893c6`，没有冲突。然后在本机 Windows 上复跑：

| 步骤 | 结果 |
| --- | --- |
| 清空后重建 `dist-electron` | 退出 0 |
| `tsc -p electron/tsconfig.json --noEmit` | 退出 0 |
| `guard.node.test.mjs`（`--allow-blocked`） | 14 通过，1 条 POSIX 专属用例跳过 |
| 全量单测 `run-gates.mjs --only tests` | 150 个文件、1326 条：1311 通过、13 失败 |

- `navigationPolicy` 4/4，`helperWindowStartUrl` 6/6。Codex 提的 P1 在合并后的代码上不再出现。
- 剩下的 13 条失败都是本机不能创建 symlink（EPERM）：12 条直接报错，另有 1 条父用例因为子用例失败而失败。分布在 `appIdentity`、`licenseInventory`、`ImagePathValidation`、`LocalContext`、`PromptSkillConsumerChain`。
- 这些日志没有入库。

## 公开 CI（2026-12-02）

本分支临时推到公开仓库 `xbz123/margin`，按分支手动触发两套 CI。

| 提交 | Windows compile | macOS gates |
| --- | --- | --- |
| `b9008dbc3`（已合入 B-02、B-03） | failure：150 个文件、1326 条，2 条失败 | success，9 分 20 秒 |
| `0510c4787`（加 B-04 修复） | success：151 个文件、1341 条，0 失败，2 条按平台 skip，4 分 31 秒 | success，9 分 46 秒 |

- runner 能创建 symlink，本机那 13 条 EPERM 在 CI 上都通过。
- 第一次运行剩下的 2 条（AG50、AG51）暴露出产品问题 B-04：Windows 上没有 `O_NOFOLLOW`，导入时会跟随链接。B-04 已在本分支修复，见 [B-04 记录](../B-04/verification.md)。
- 用时：Windows 整次约 3–4.5 分钟，之前是 2 分 15 秒到 4 分 36 秒。测试相关部分多了约 50 秒：装 Electron 14 秒，全量单测约 56 秒，以前那一步是 17–22 秒。macOS 和以前持平。

## 未验证

- 本机没编原生模块，native-exports 没在本机跑；CI 上它和守卫自检在同一步运行并通过。
- Windows 端到端（startup、storage、outbound-renderer、regression）还没接入 Windows CI，留给后续步骤。
