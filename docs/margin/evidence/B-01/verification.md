# B-01 验证记录：TCC 修复按钮使用本应用标识

- 分支：`claude/tcc-bundle-id`
- HEAD：`b3303bbf0593c675811b8b9981bdef963d54a54b`（改动未提交）
- 日期：2026-12-01，Windows 11，Node v26.0.0（`%LOCALAPPDATA%\margin-tools\node-v26.0.0-win-x64` 仅加到命令进程 PATH 前）
- 日志中的本机用户目录前缀已替换为 `<HOME>`；已检索日志，未发现密钥或个人信息。

## 改动

- `electron/ipcHandlers.ts`（`repair-tcc-permissions`）：打包版的 bundle id 由写死的旧上游标识 `com.electron.meeting-notes` 改为 `APP_IDENTITY.appId`；未打包仍为 `com.github.Electron`。去掉只会落回旧标识的 try/catch 兜底，注释改为指向 `scripts/margin/app-identity.cjs`（`electron-builder.config.cjs` 用同一身份的 `appId` 写 CFBundleIdentifier）。返回结构、服务名、超时、execFile 用法、界面文案不变。
- `scripts/patch-electron-plist.js` 只补 `NS*UsageDescription` 键和麦克风说明文字，不改 `CFBundleIdentifier`，所以开发版保持 `com.github.Electron`。
- 新增 `electron/services/__tests__/TccRepairBundleId.test.mjs`：用 TypeScript 转译 `ipcHandlers.ts`，在 vm 中调用 `initializeIpcHandlers` 注册的真实处理器；`process.platform` 桩为 `darwin`，`node:child_process` 换成只记录参数的桩（`execFile` 带 `util.promisify.custom`，`exec`/`spawn` 调用即抛错），不会运行 tccutil 或其他系统命令；`./margin/appIdentity` 桩为合成身份。覆盖两个场景：打包版用当前身份 `appId`、开发版用 `com.github.Electron`，均断言返回的 `bundleId` 和两次 `/usr/bin/tccutil reset Microphone|ScreenCapture <id>` 调用。

## 命令与退出码

| 命令 | 退出码 | 日志 |
| --- | --- | --- |
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | 0 | 未保存 |
| `node scripts/build-electron.js`（修复前，为 dist-electron） | 0 | 未保存 |
| `node scripts/margin/isolation/run-node.mjs --test electron/services/__tests__/TccRepairBundleId.test.mjs`（修复前） | 1 | `new-test-before-fix.log` |
| 同上（修复后） | 0 | `new-test-after-fix.log` |
| `node scripts/margin/isolation/run-node.mjs --test electron/services/__tests__/TccRepairButtonAndIpc.test.mjs`（修复后） | 0（10/10） | `tcc-string-test.log` |
| `node node_modules/typescript/bin/tsc -p electron/tsconfig.json --noEmit` | 0 | `tsc-electron.log`（空） |
| `node scripts/margin/run-gates.mjs --only clean-dist,build-electron,retired,preload-contract,ipc-channels,tests,diff-check --out docs/margin/evidence/B-01/gates` | 1 | `gates/` |
| `node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 electron/services/__tests__/SpeechActions.test.mjs`（排查） | 1 | 未保存 |

门禁各步：clean-dist、build-electron、retired、preload-contract、ipc-channels、diff-check 通过；tests 失败（见下）。

## 新测试修复前后

- 修复前：1 通过 1 失败。`B-01 packaged build resets the current identity appId` 失败，实际 `'com.electron.meeting-notes'`，期望 `'io.example.synthetic-test'`；开发版场景通过。（首次运行开发版场景也报错，原因是 vm 内数组跨 realm 无法 deepStrictEqual，改为 JSON 副本比较后重跑，此处记录的是重跑结果。）
- 修复后：2/2 通过；门禁 tests 步骤中同样 2/2 通过。

## 与基线失败清单对比

基线：`../claude-refactor-audit/docs/margin/evidence/refactor-audit/gates/test-failures.txt`（43 条）。本次：`gates/test-failures.txt`（47 条）。基线 43 条全部仍在，没有消失项；新增 4 条：

- `IntelligenceEngineRetryQuestion.test.mjs`、`ResetConversation.test.mjs`、`RetryHistoryPersistence.test.mjs`：文件级失败。
- `SpeechActions.test.mjs :: <did not finish>`：180 秒被终止。

原因是环境，不是本改动：按要求用 `--ignore-scripts` 安装，本工作树没有 `node_modules/electron/dist`（基线工作树有）。这些测试加载真实 `electron` 包时触发其 `install.js` 下载 Electron，隔离守卫拦下 `github.com:443`，随后 `Electron failed to install correctly`。单独重跑 ResetConversation 与 SpeechActions 复现同一现象。基线 tests.log 中没有任何 `github.com` 拦截记录。这四个文件不调用 `repair-tcc-permissions`。

## 未验证

- macOS 实机未验证：没有在打包版或开发版上实际点击“修复权限”、运行 tccutil 或确认 TCC 记录被重置。
- 上述四个文件在有 Electron 二进制的环境下未重跑；未跑 vite-build、tsc-renderer、guard-selftest、regression、storage、startup、outbound-renderer。
