# WIN-UNIT：Windows CI 跑全部普通单测

分支 `claude/windows-ci-unit-tests`，从 `origin/main`（`b3303bbf0`）开出。改动未提交，未在 GitHub 上运行。本机：Windows 11 x64，Node 26.0.0。日志里本机用户目录已替换成 `<USER>`。

## 改了什么，为什么

产品代码没动，只改测试、CI 和文档。

| 文件 | 改动 | 原因 |
| --- | --- | --- |
| `electron/margin/__tests__/credentialTransactions.test.mjs` | 合成存储的 Map 键和两处备份路径改用 `path.join('/synthetic', …)`，与 `CredentialsManager.ts` 用宿主 `path.join` 构造的路径一致 | 原来写死 `/synthetic/credentials.enc`，Windows 上产品得到 `\synthetic\credentials.enc`，23/76 失败 |
| `electron/margin/__tests__/loggingPrivacy.test.mjs` | 期望的日志文件名由 `path.join('/synthetic/temp', 'debug.log')` 构造，仍是精确相等 | `logging.ts`、`ipcHandlers.ts` 用宿主 `path.join`，原来写死 POSIX 路径，2/13 失败 |
| `electron/margin/__tests__/icons.test.mjs` | “generation is repeatable … iconutil decodes the ICNS” 加 `skip: process.platform !== 'darwin' && '<原因>'` | `scripts/icons/generate.mjs` 本身和解码检查都调用 macOS `iconutil`，所以整条用例限 darwin |
| `electron/services/__tests__/LocalContext.test.mjs` | 原用例拆成两条：三种损坏内容在所有平台照跑；`chmod(0o000)` 那条在 win32 上 skip 并写原因 | Windows 上 `chmod(0o000)` 只去掉写位，文件仍可读。symlink 那条没动 |
| `electron/margin/__tests__/licenseInventory.test.mjs` | AG-73 拆成两条，见下 | 原来不管宿主是什么，都把已安装的 Electron 当成 `darwin-arm64` 来比 |
| `electron/services/__tests__/OutboundBoundary.test.mjs` | 只增强诊断：8 次调用各有客户端名，每次断言首站请求数恰好加 1；失败信息写明客户端、结果（error name / code / cause code / message）和到达的路径；最后仍断言总数 8、重定向目标 0 次 | 全量并发时偶发“期望 8，实际 7”，单独跑复现不了 |
| `scripts/margin/isolation/__tests__/guard.node.test.mjs` | 见“隔离守卫自检” | 原来无条件执行 `/bin/echo`、可执行 `.sh` 和 `/bin/sh`、`defaults` |
| `.github/workflows/windows-compile.yml` | 新增“安装 Electron 二进制”一步，即 setup:native 的第 1 步；测试步骤改成三条命令：守卫自检加原生导出（`--allow-blocked`，同 `guard-selftest`）、`windows-isolation.node.test.mjs`、`run-gates.mjs --only tests --out "$RUNNER_TEMP/windows-compile/gates"`。任一条失败，后面的照跑，步骤最后仍失败 | 用 TEST_GLOBS 代替原来手写的测试清单。`gates/` 在 `windows-compile/` 下面，已有的上传步骤带 `if: always()`，失败时也会上传 |
| `docs/margin/PLAN.md` R19、`docs/margin/WINDOWS-DEVELOPMENT.md`、`docs/wayfinder.md` | 写明 Windows CI 现在跑哪些测试；wayfinder 的 Waiting 加了一条 | 文档同步 |

### licenseInventory AG-73 的取舍

`scripts/margin/collect-licenses.mjs` 的 `electronTargetNotices['43.1.0']` 固定了 `win32-x64` 的 digest，`licenses/manifest.json` 的 `deferred[*].targets` 里也有 `win32-x64`。所以选了“按实际宿主目标核对”，没有简单地只在 darwin 上跑：

- 宿主是 `darwin-arm64`（清单就在这个平台上收集）：照旧断言 `electronNotices(ROOT, version, 'darwin-arm64')` 与 `manifest.deferred` 深相等。不会 skip；缺分发件时照样失败。
- 其它宿主：调用 `electronNotices(ROOT, version, HOST)`。安装的文件和固定 digest 不一致时它会抛错。另外逐项断言 `sha256 === manifest.targets[HOST]`。什么情况下 skip，以文末“审查修正（P2）”一节为准。
- 不需要真实分发件的部分拆成了独立用例，所有平台都跑：两个目标的 digest 不同、合成夹具、不匹配的 `win32-x64` 失败。
- 本机核对结果：Windows 上安装的 `LICENSES.chromium.html` 是 `b911161e…`，等于固定的 `win32-x64` digest。新用例通过，没有 skip。

## 偏离任务说明的地方

1. **CI 新增 Electron 二进制安装步骤。** `.npmrc` 设了 `ignore-scripts=true`，所以 `npm ci` 不装 Electron。有 14 个单测文件 `require('electron')` 时会懒下载 Electron（`node_modules/electron/install.js` 连 `github.com:443`），被守卫拦下。见 `before-no-electron/`：14 个文件被拦，SpeechActions 未完成。macOS 门禁靠 `npm run setup:native` 装 Electron，所以这里只加 setup:native 的第 1 步，`node node_modules/electron/install.js`，不重编原生依赖。本机用同一个命令装上了（`<USER>\AppData\Local\electron\Cache` 已有缓存）。
2. **守卫自检里 Windows 另外两处平台专属断言。** “child processes are blocked unless allowed” 里的 `/bin/sh -c` 和 macOS `defaults` 在 Windows 上找不到命令。守卫对找不到的命令放行，让它自己报 ENOENT，所以这两条断言在 Windows 上会失败。改成在 Windows 上检查 `%ComSpec% /d /s /c curl …` 和 `reg query`，两者都确认被拦；POSIX 上原样不变。
3. **测试步骤失败后继续跑。** 三条命令中任一失败，后面的照样执行（`|| status=1`，最后 `exit "$status"`），这样一次运行就能拿到全部报告。

## 验证

所有测试都经 `scripts/margin/isolation/run-node.mjs` 运行，没有调用任何真实服务。

| # | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 0 | `npm ci` | 0 | `.npmrc` 本来就 ignore-scripts，不需要 `--ignore-scripts` |
| 0 | `node scripts/build-electron.js`（修改前） | 0 | |
| 1a | `node scripts/margin/run-gates.mjs --only tests --out docs/margin/evidence/WIN-UNIT/before-no-electron` | 1 | 没装 Electron 时的基线：149 个文件，14 个文件被守卫拦在 `github.com:443`，另有夹具类失败。只用来说明偏离 1 |
| 1b | `node node_modules/electron/install.js`，然后 `node scripts/margin/run-gates.mjs --only tests --out docs/margin/evidence/WIN-UNIT/before` | 0 / 1 | 修改前：1317 个用例，43 个失败，9 个文件，见下表 |
| 2 | `node scripts/margin/run-gates.mjs --only tests --out docs/margin/evidence/WIN-UNIT/after` | 1 | 修改后：1319 个用例，1302 通过，15 失败，2 skip，6 个文件；没有守卫拦截，没有无法解释的退出，没有未完成的文件 |
| 3 | `node scripts/margin/isolation/run-node.mjs --allow-blocked --test --test-reporter=spec scripts/margin/isolation/__tests__/guard.node.test.mjs` | 0 | 15 个用例，14 通过，1 skip（POSIX 工具那条）。第 92 行 “Windows: a quoted shell line …” 显示 ✔，耗时约 392 ms，确实执行了，没有 skip。日志：`guard-selftest.log` |
| 3b | 同上，再加 `native-exports.node.test.mjs`（即 run-gates 的 `guard-selftest` 原样命令） | 1 | 守卫部分全部通过；native-exports 失败，原因是 `Cannot find module './index.win32-x64-msvc.node'`。本机没编原生模块，CI 前面有 MSVC 构建步骤。日志：`guard-selftest-with-native-exports.log` |
| 3c | `node scripts/margin/isolation/run-node.mjs --test scripts/margin/isolation/__tests__/windows-isolation.node.test.mjs` | 0 | 4/4 通过 |
| — | `OutboundBoundary.test.mjs` 修改后单独连跑 3 次 | 0, 0, 0 | `outbound-boundary.run{1,2,3}.log`。修改前和修改后的全量运行里它也都通过，偶发的 8→7 这次没复现 |
| 6 | 用 `js-yaml` 解析 `windows-compile.yml`；对两个新 `run:` 块做 `bash -n` | 0 / 0 / 0 | 解析出 20 个步骤。人工核对：两块都以 `set -o pipefail` 开头；`cmd \| tee … \|\| status=1` 在 Actions 默认的 `bash -eo pipefail` 下不会提前退出 |
| 7 | `node scripts/build-electron.js`；`node_modules/.bin/tsc -p electron/tsconfig.json --noEmit` | 0 / 0 | `build-electron.log`、`tsc-electron.log`（空）。`git diff --stat` 里只有测试、workflow 和文档 |
| — | `git diff --check` | 0 | |

### 修改前后逐文件对比（第 1b 步对第 2 步）

| 文件 | 修改前失败数 / 用例数 | 修改后失败数 / 用例数 | 说明 |
| --- | --- | --- | --- |
| credentialTransactions | 23/76 | 0/76 | 夹具修复有效（验证项 4） |
| loggingPrivacy | 2/13 | 0/13 | 夹具修复有效（验证项 4） |
| icons | 1/4 | 0/4，1 skip | skip 原因：`needs macOS iconutil …; runs on darwin only` |
| LocalContext | 2/8 | 1/9，1 skip | chmod 那条 skip 并写了原因；三种损坏内容那条通过；剩下的失败是 symlink EPERM |
| licenseInventory | 4/35 | 3/36 | AG-73 两条都通过；剩下的失败都是 symlink EPERM（其中一条是父用例，因 symlink 子用例失败而失败） |
| appIdentity | 2/7 | 2/7 | symlink EPERM，按说明不改 |
| ImagePathValidation | 6/9 | 6/9 | symlink EPERM，按说明不改 |
| PromptSkillConsumerChain | 1/6 | 1/6 | symlink EPERM，按说明不改 |
| navigationPolicy | 2/3 | 2/3 | `ERR_INVALID_FILE_URL_PATH`，B-02 分支修，这里不动 |

修改前有 9 个文件失败，不是 10 个：`OutboundBoundary` 在这次运行里通过了。全量是 149 个文件，不是 150 个。

### 剩余失败（第 2 步），按类别

- **本机不能建 symlink（EPERM，没开开发者模式）**，共 13 条：
  - appIdentity ×2
  - licenseInventory ×3（`notice symlinks …`、`cargo: installed metadata is a file symlink`，以及它的父用例 `metadata acceptance …`）
  - ImagePathValidation ×6
  - LocalContext ×1（`AG50 rejects … symlinks …`）
  - PromptSkillConsumerChain ×1
- **B-02 分支负责**，2 条：navigationPolicy ×2。

### 被限定平台的子用例在 darwin 上仍会执行（第 5 项，按代码论证）

- `icons`：`skip: process.platform !== 'darwin' && '…'`，darwin 上取值为 `false`，照常执行。
- `LocalContext` chmod：`skip: process.platform === 'win32' && '…'`，darwin 和 Linux 上为 `false`。
- `guard` POSIX 工具：`skip: process.platform === 'win32' && '…'`，同上。“child processes …” 在非 win32 上走原来的 `/bin/sh`、`defaults` 分支。
- `licenseInventory` AG-73：宿主是 `darwin-arm64` 时 `installedElectronSkip` 固定为 `false`，执行和原来一样的深相等。

## 未验证

- GitHub `windows-2025` runner 能否创建 symlink。如果不能，上面 13 条 EPERM 在 CI 上也会失败，到时候再按需处理。
- 改动在 macOS 上的回归：本机没有 macOS，只有上面的代码论证。
- CI 实跑：workflow 没有触发过，包括 runner 上 `node_modules/electron/install.js` 的下载、`--out` 用 `$RUNNER_TEMP` 绝对路径，以及 artifact 里的 `gates/` 目录。
- 原生模块：本机没编 `index.win32-x64-msvc.node`，所以 native-exports 没在本机通过。
- `OutboundBoundary` 偶发的 8→7 这次没复现；增强后的诊断信息要等下次复现时才能看到。

## 审查修正（P2）：licenseInventory AG-73 在受支持目标上不再 skip

Codex 审查指出：旧写法在 win32-x64 上，只要清单缺某个 Windows 摘要，或者没装 Electron 分发件，就会整条 skip。这样 Windows CI 可能根本没校验声明文件就“通过”了。旁边那条 `notEqual` 也挡不住：摘要是 `undefined` 时，它照样和 macOS 的值不相等。

改动只在 `electron/margin/__tests__/licenseInventory.test.mjs`：

- 新增受支持目标列表 `PACKAGED_TARGETS = ['darwin-arm64', 'win32-x64']`，取自 `scripts/margin/package-check.cjs` 的 `packageTarget()`。`collect-licenses.mjs` 和 CONTRIBUTING 里都没有现成可复用的导出列表，所以在测试里单独写了一份。
- 宿主在受支持列表里：不 skip。
  - 清单里某个文件缺该目标的摘要，就失败，信息是 `licenses/manifest.json: <file> has no <target> digest`。
  - 没装分发件也失败，信息提示运行 `node node_modules/electron/install.js`。
  - `darwin-arm64` 上仍做原来的深相等。
- 宿主不在受支持列表里（例如 linux、darwin-x64）：skip，并写明原因。
- `notEqual` 那条用例新增断言：每个 `deferred` 条目在每个受支持目标上都有摘要，且是非空字符串。

本机 Windows 验证。都在隔离守卫下运行：`node scripts/margin/isolation/run-node.mjs --test --test-reporter=spec electron/margin/__tests__/licenseInventory.test.mjs`。

| 情形 | 日志 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 清单原样 | `licenseInventory.p2.normal.log` | 1 | 36 条：33 通过，3 失败，0 skip。两条 AG-73 都通过；3 条失败全是 symlink EPERM |
| `LICENSES.chromium.html` 的 win32-x64 摘要改成 64 个 0 | `licenseInventory.p2.corrupt-win32-digest.log` | 1 | AG-73 主用例失败：`electron/LICENSES.chromium.html: installed win32-x64 digest`；不是 skip |
| 删掉该 win32-x64 摘要 | `licenseInventory.p2.delete-win32-digest.log` | 1 | 两条 AG-73 都失败：`licenses/manifest.json: electron/LICENSES.chromium.html has no win32-x64 digest`；不是 skip |

- 清单是用 scratchpad 里的临时脚本改的，原文件先备份到 scratchpad，验证完从备份复制回来。
- `git diff --stat licenses/` 输出为空，`git status --short licenses` 也为空，没有残留。

没验证：

- 本机没测“分发件未安装 → 失败”这条路径。
- 非受支持宿主上的 skip 也没测，本机就是受支持目标。

## 合并顺序

本分支的 `navigationPolicy` 两条失败（Codex P1）不在这里修，由 B-02 修掉。合并顺序是 B-02 → B-03 → 本分支（`claude/windows-ci-unit-tests`）。按这个顺序，本分支合入时 Windows CI 不会再因 navigationPolicy 失败。