# REF-09a · 主进程开启 `strict`

分支 `claude/ref-09a-strict`，基于 `main` 的 `c923742ab`。改动只涉及类型层面，运行行为不变。

## 结果

- 改动前：`node node_modules/typescript/bin/tsc -p electron/tsconfig.json --strict --noEmit --incremental false` 报 **16** 处诊断（与两位评审的计数一致）。
- 改动后：`electron/tsconfig.json` 加了 `"strict": true`，`node node_modules/typescript/bin/tsc -p electron/tsconfig.json --noEmit --incremental false` 报 **0** 处诊断，退出码 0。
- 同时加了 `"alwaysStrict": false`，原因见下节。

## 为什么要加 `alwaysStrict: false`

`strict` 会连带打开 `alwaysStrict`。`scripts/build-electron.js` 用 esbuild 打包时会读取 `electron/tsconfig.json`，所以 `alwaysStrict` 打开后，110 个 CommonJS 输出文件的顶层都会多出 `"use strict"`，这些文件的顶层代码会从宽松模式改成严格模式运行，这属于运行时变化（`dist-electron` 里另有 33 个文件原本就带内部的严格模式指令，不受影响）。`alwaysStrict: false` 只关掉这一项，其余严格类型检查（`strictNullChecks`、`strictFunctionTypes` 等）都保持开启。用 `tsc --showConfig` 可以核对。TypeScript 版本是 5.9.3，这个选项仍受支持。

用同一份脚本分别从基线源码和本分支**最终配置**（含 `alwaysStrict: false`）构建 `dist-electron`，再做对比（不含 `.map`），结果见 [dist-electron-diff.txt](dist-electron-diff.txt)。它比较的是基线与最终配置，不是开关打开与关闭的对照。8 个打包入口里唯一的差别都是 `let captureArea;` 变成了 `let captureArea = void 0;`，两者语义完全相同。

## 诊断与修法

| 位置（基线行号） | 错误码 | 修法 | 为什么行为不变 |
|---|---|---|---|
| `electron/main.ts:488` | TS18048 | `app.dock!.hide()`，并加一行注释 | 这一处只在 darwin 分支执行，macOS 上 Electron 一定定义了 `app.dock`。用 `!` 而不是 `?.`，是为了保持 dock 缺失时照旧抛错。 |
| `electron/main.ts:2268` | TS18048 | `app.dock!.hide()`，与下一处共用一行注释 | 同上，位于 `process.platform === 'darwin'` 分支内，抛错仍由原来的 `catch { failed = true; }` 接住。 |
| `electron/main.ts:2272` | TS18048 | `await app.dock!.show()` | 同上 |
| `electron/main.ts:2437` | TS18048 | `app.dock!.setIcon(image)`，并加一行注释 | 只在 `isMac` 分支执行，理由同上 |
| `electron/main.ts:2542` | TS18048 | `app.dock!.hide()`，并加一行注释 | 只在 darwin 分支执行，理由同上 |
| `electron/main.ts:2726` | TS18048 | `app.dock!.show()`，并加一行注释 | 只在 darwin 分支执行，理由同上 |
| `electron/main.ts:2049` | TS2322 | 声明改为 `let captureArea: Electron.Rectangle \| null \| undefined = undefined;` | `showCropper()` 本来就返回 `Rectangle \| null`。显式初始化为 `undefined` 后，控制流分析能把传给 `takeSelectiveScreenshot` 的值收窄为 `Rectangle \| undefined`。未初始化的 `let` 本来就是 `undefined`，所以输出只多了 `= void 0`。 |
| `electron/services/proxy/index.ts:315` | TS2416 | `createConnection` 的 `callback` 参数写成 Node 自己的形状 `(error, socket: net.Socket) => void`，传给 `route` 时写 `callback as Callback`，并加一行注释 | 只改类型。`route` 失败时经 `done` 以 `(error, undefined)` 调用回调，成功时以 `(null, socket)` 调用，原来就是这样，至多调用一次的保护也不变；原来的 `callback!` 换成同样会被擦除的 `as`。 |
| `electron/services/proxy/index.ts:323` | TS2416 | 同上（https 版本） | 同上 |
| `electron/services/proxy/index.ts:332` ×3 | TS2322 | 不用单独改，上面两处修好后一并消失 | 这三处都由 `createConnection` 签名不兼容引起 |
| `electron/llm/preparedInput.ts:99` | TS18048 | `entry.task!.acknowledgeVisible()`，并加一行注释 | 没有 task 时，条件只在 `requestId === undefined` 时成立，这种情况原来就会抛 TypeError。改成收窄会把抛错变成跳过，所以保留 `!`。 |
| `electron/LLMHelper.ts:455` | TS2345 | 字段类型改为 `new Set<GenerationTask<GenerationTargetSnapshot>>()` | 唯一写入这个集合的是 `beginGenerationTask` 的返回值，类型本来就是 `GenerationTask<GenerationTargetSnapshot>`。这里只是补上正确的泛型参数，构造出来的 JS 与原来相同。 |
| `electron/services/outbound.ts:22` | TS2683 | 函数表达式加上 `this: unknown` 参数注解 | 纯类型注解，输出 JS 不变。`this ?? globalThis` 的逻辑没有改。 |
| `electron/services/SettingsManager.ts:118` | TS2783 | `{ autoCaptureEnabled: false, ...(saved as Partial<WrittenExamSettings>) }`，并加一行注释 | 运行时的表达式和展开顺序都没变，旧文件里存的值仍然覆盖默认值。改动只是让类型如实反映旧设置文件可能缺这个字段。 |

用 `ts.transpileModule`（`removeComments: true`）对 6 个改动文件做单文件转译，逐行对比基线：除 `main.ts` 的 `captureArea` 初始化外，其余输出完全相同。保留注释时，`main.ts`、`preparedInput.ts`、`SettingsManager.ts`、`proxy/index.ts` 的输出会因新加的注释而不同，不影响执行。

## 命令与结果（Windows 11 本机，便携 Node v26.0.0）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `node node_modules/typescript/bin/tsc -p electron/tsconfig.json --strict --noEmit --incremental false`（基线） | 2 | 16 处错误 |
| `node node_modules/typescript/bin/tsc -p electron/tsconfig.json --noEmit --incremental false`（改动后） | 0 | 0 处错误 |
| `node node_modules/typescript/bin/tsc --noEmit -p .`（渲染进程，和门禁的 `tsc-renderer` 等价） | 0 | 0 处错误 |
| `node node_modules/vite/bin/vite.js build`（手动补跑，因为门禁里的 vite 步骤会 ENOENT） | 0 | 构建成功 |
| `node scripts/margin/run-gates.mjs --out docs/margin/evidence/REF-09a/gates` | 1 | 各步骤见下表 |

门禁各步骤（[summary.json](gates/summary.json)）：

| 步骤 | 结果 | 说明 |
|---|---|---|
| clean-dist、build-electron、retired、preload-contract、ipc-channels、diff-check | 通过 | |
| vite-build、tsc-renderer、tsc-electron | 失败（spawn ENOENT） | 本机已知的环境问题：执行器找不到 `node_modules/.bin` 下的命令。这几步的内容已用上表的直接命令补跑，均通过。 |
| guard-selftest | 失败（1 项） | `native-exports` 找不到 `natively-audio-win32-x64-msvc`：本工作树没有构建原生模块，属于基线环境问题。 |
| tests | 1397 项：通过 1383，失败 12，跳过 2 | 12 项失败都来自创建符号链接时的 EPERM（其中 `metadata acceptance…` 是子测试 `cargo: installed metadata is a file symlink` 的父项），属于基线环境问题。flaky 的 ScriptedAnswerSource 这次没有失败。 |
| regression | 0/24 | 叠加层帧率不足（`>= 30 overlay frames` 超时），基线环境问题 |
| storage | 0/4 | `better-sqlite3` 原生绑定缺失，基线环境问题 |
| practice-demo | 0/4 | 第一项读取 SQLite 时因 `better-sqlite3` 绑定缺失而失败，第二项收到 “A meeting is running”（期望 “STT is not configured”）。推断是第一项失败后没有执行 `endMeeting()`，会议状态残留；[REF-10 的记录](../REF-10/merged/practice-demo.log) 里有同样的错误。 |
| startup | 通过（1 通过，1 跳过） | |
| outbound-renderer | 300 秒超时 | 超时前记录到 9 项通过，其余用例没有结果。`refactor-audit/gates-after-vite` 的基线运行里同样超时，推断是本机较慢。 |

基线与新增的判断：已观察到的失败都与历史现象一致，判断为基线环境问题；outbound-renderer 超时后没跑完的用例和本机跑不了的端到端套件，只能由公开 CI 确认。依据有两条：一是失败原因都与改动无关（ENOENT、EPERM、原生模块、帧率、超时）；二是本分支构建出的 `dist-electron` 与基线相比只多了 `= void 0`，被测的主进程代码在运行时与基线相同。

本目录里的 `gates/` 是最终一次运行的结果。更早还有一次运行，当时没有设 `alwaysStrict: false`，构建产物带 `"use strict"`；那份结果已删除，不作为证据。

## 只有公开 CI 能确认的事项

- macOS 上的完整门禁：vite 构建、两次 tsc 检查、guard-selftest，以及带原生模块和 `better-sqlite3` 的 Electron 端到端套件（regression、storage、practice-demo、outbound-renderer）。
- Windows 编译工作流（`.github/workflows/windows-compile.yml`）里的 `tsc -p electron/tsconfig.json --noEmit`。
