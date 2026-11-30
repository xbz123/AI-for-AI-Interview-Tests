# 架构审计验证基线（Windows 本机）

只记录实际跑过的命令。日志里本机用户目录前缀已统一替换为 `<HOME>`（含反斜杠、双反斜杠、正斜杠、`/c/Users/...`、`file:///C:/Users/...` 各写法）；扫描未发现密钥或个人信息（唯一邮箱命中是 npm 弃用提示里的公开包作者地址）。没有单个文件超过 2 MB（整个目录约 0.8 MB）。

## 环境

- HEAD：`b3303bbf0593c675811b8b9981bdef963d54a54b`（分支 `claude/refactor-audit`，等于 origin/main；开始时工作树干净）
- Windows 11 Enterprise 10.0.26200，未开开发者模式
- Node v26.0.0、npm 11.12.1（`$LOCALAPPDATA/margin-tools/node-v26.0.0-win-x64`，只加在命令进程的 PATH 前面）、git 2.55.0.windows.2
- 未设置 `MARGIN_APP_VARIANT`、`CI`、`GITHUB_ACTIONS`，身份默认解析为 `temp`（`scripts/margin/app-identity.cjs:11`）；运行后真实 `%APPDATA%\Margin`、`%APPDATA%\temp` 的修改时间均早于本次运行。

## 依赖

| 命令 | 退出码 | 日志 |
| --- | --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund` | 0（789 个包，5 分钟） | `supplement/npm-ci.log` |

- `package.json`、`package-lock.json` 前后 SHA-256 一致。
- 没有运行任何安装脚本；原生模块没有构建：`better-sqlite3/build`、`keytar/build`、`native-module/*.node` 都不存在。
- Electron 43.1.0：`--ignore-scripts` 不下载二进制。从主工作区 `margin-mac/node_modules/electron`（同为 43.1.0，与 lockfile 一致）只读复制了 `dist/` 和 `path.txt` 到本 worktree（纯本地复制，见 `supplement/electron-copy.log`）。

## 命令与退出码

| 命令 | 退出码 | 日志 |
| --- | --- | --- |
| `node scripts/margin/run-gates.mjs --out docs/margin/evidence/refactor-audit/gates --note ...` | 1 | `gates/`、`supplement/run-gates-console.txt` |
| `node node_modules/vite/bin/vite.js build` | 0（20 s） | `supplement/vite-build.log` |
| `node node_modules/typescript/bin/tsc --noEmit -p .` | 0（11 s） | `supplement/tsc-renderer.log` |
| `node node_modules/typescript/bin/tsc -p electron/tsconfig.json --noEmit` | 0（6 s） | `supplement/tsc-electron.log` |
| `node scripts/margin/run-gates.mjs --only regression,storage,startup,outbound-renderer --out .../gates-after-vite` | 1 | `gates-after-vite/`、`supplement/run-gates-after-vite-console.txt` |
| 单文件重跑（经 `run-node.mjs`）：credentialTransactions、navigationPolicy、loggingPrivacy、LocalContext | 均为 1，失败数与门禁一致 | `supplement/rerun/*.log` |
| `node scripts/margin/isolation/run-node.mjs --allow-exec Electron:esbuild --test --test-timeout=180000 tests/margin/outbound-renderer.test.mjs`（不受 300 s 步骤限时） | 0（431 s，15/15） | `supplement/rerun/outbound-renderer-direct.log` |

`--only` 重跑没有跑 clean-dist/build-electron：使用的是第一次完整运行第 2 步在同一 HEAD 上生成的 `dist-electron`，再加补跑生成的 `dist/`。

## 15 步结果

| # | 步骤 | 结果 | 用例 | 耗时 | 原因归类 |
| --- | --- | --- | --- | --- | --- |
| 1 | clean-dist | PASS | – | 0.2 s | |
| 2 | build-electron | PASS | – | 9 s | |
| 3 | vite-build | FAIL（exit null） | – | 0 s | 脚本可移植性：spawn `node_modules/.bin/vite` ENOENT；直接命令补跑 exit 0 |
| 4 | tsc-renderer | FAIL（exit null） | – | 0 s | 同上（`.bin/tsc`）；补跑 exit 0 |
| 5 | tsc-electron | FAIL（exit null） | – | 0 s | 同上；补跑 exit 0 |
| 6 | retired | PASS | – | 7 s | |
| 7 | preload-contract | PASS | – | 0.2 s | |
| 8 | ipc-channels | PASS | – | 0.4 s | |
| 9 | guard-selftest | FAIL | 15：12 通过 / 3 失败 | 2 s | 2 个平台（测试用 POSIX 路径）+ 1 个缺依赖（原生模块） |
| 10 | tests | FAIL | 149 个文件，1317：1274 通过 / 43 失败；无守卫拦截、无无法解释的退出 | 139 s | 全部归为平台（symlink EPERM、POSIX 路径、macOS 工具、chmod），见下 |
| 11 | regression | FAIL | 24：0 / 24 | 25 s | 第 1 次：缺 `dist/`（步骤 3 未跑成）→ launcher 窗口没出现；vite 后重跑仍 0/24：隐藏 overlay 每秒 1 帧，等不到 30 帧（平台，推断） |
| 12 | storage | FAIL（600 s 超时） | 无完整计数 | 600 s | 第 1 次：缺 `dist/` 后挂住；vite 后重跑 26 s、0/4：`better_sqlite3.node` 找不到（缺依赖） |
| 13 | startup | FAIL（300 s 超时） | 无完整计数 | 300 s | 缺 `dist/`；vite 后重跑 PASS（2：1 通过 / 1 跳过——macOS 专用用例） |
| 14 | outbound-renderer | FAIL（300 s 超时） | 无完整计数 | 300 s | 缺 `dist/`（窗口为 `chrome-error://chromewebdata/`）；vite 后重跑 11 个通过后撞 300 s 步骤限时；不限时直接重跑 15/15 通过、431 s（平台/速度） |
| 15 | diff-check | PASS | – | 0.2 s | |

## 失败用例清单与归类

guard-selftest（`scripts/margin/isolation/__tests__/`）
- `child processes are blocked unless allowed`：`spawnSync('/bin/sh', ...)` 在 Windows 上返回 ENOENT 而不抛出（guard.node.test.mjs:65）→ 平台
- `node, simple utilities and sandbox-local test doubles may run`：`spawnSync /bin/echo ENOENT`（guard.node.test.mjs:103）→ 平台
- `native module exports audio and window helpers but no license functions`：`Cannot find module './index.win32-x64-msvc.node'` → 缺依赖

tests 步骤（43 个）
- symlink `EPERM: operation not permitted`（无开发者模式）→ 平台：appIdentity ×2、licenseInventory `notice symlinks...` 与 `cargo: installed metadata is a file symlink`（及其父用例 `metadata acceptance...`）、ImagePathValidation ×6、LocalContext `rejects unsupported files... symlinks`、PromptSkillConsumerChain `AG51 rejects non-text/link imports...`
- credentialTransactions ×23：测试的假 fs 用 `/synthetic/credentials.enc`（test:56），被测代码用真实 `path.join` 得到 `\synthetic\credentials.enc`（CredentialsManager.ts:23），读不到旧密文 → 平台（测试夹具只适配 POSIX）
- loggingPrivacy ×2：期望 `/synthetic/temp/debug.log`，实际 `\synthetic\temp\debug.log` → 平台（测试夹具）
- navigationPolicy ×2：`ERR_INVALID_FILE_URL_PATH: File URL path must be absolute`，`fileURLToPath('file:///etc/hosts')` 在 win32 抛错 → 平台；但同时暴露一个可能的代码问题，见下
- icons `system iconutil decodes the ICNS`：`spawnSync iconutil ENOENT`（macOS 工具）→ 平台
- licenseInventory `Electron notices record a digest for each packaged target (AG-73)`：测试按 darwin-arm64 安装的 Electron 比对，本机是 win32 的 `dist/` → 平台
- LocalContext `clear replaces unreadable storage ... unreadable file mode`：`chmod 0o000` 在 Windows 不让文件变得不可读（test:56）→ 平台

Electron 套件：regression 24 个（vite 后为“overlay 帧数”超时，平台，推断）、storage 4 个（缺 better-sqlite3 绑定，缺依赖）。PLAN R18 的已知偶发用例：startup 的 macOS 用例在 Windows 跳过；outbound-renderer 的 AG34 本次没有单独出现失败。

## 已有失败

本 worktree 相对 origin/main 无改动，以上全部失败都是基线（`b3303bb`）在这台 Windows 机器上已有的。没有发现可判定为“代码真实失败”的测试失败；navigationPolicy 的失败可能对应 Windows 上的真实缺陷（推断，未验证）。

## 其他观察

- 第 1 次运行中 storage、startup、outbound-renderer 失败后，Playwright 结束进程用的 `taskkill /pid N /T /F`（shell:true）被守卫拦下（日志里 `[isolation] blocked exec: spawnSync with shell:true taskkill ...`），run-gates 在 Windows 上超时只杀直接子进程，留下了沙箱里的 Electron 进程（第 1 次运行后至少 6 组根进程仍在，均来自本 worktree 的 `node_modules\electron\dist\electron.exe`；结束它们的操作被本机权限拒绝，未处理）。
- 门禁结束后 `git status` 只有本目录下新增的未跟踪文件；没有被跟踪文件被改动。
