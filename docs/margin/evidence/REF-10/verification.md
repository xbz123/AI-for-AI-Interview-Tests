# REF-10 删除死路径：验证记录

- 分支 `claude/ref-10-dead-paths`，HEAD `b3303bbf0`（= origin/main），改动未提交。
- 平台：Windows 11 x64，Node v26.0.0（`<HOME>\AppData\Local\margin-tools\node-v26.0.0-win-x64`），依赖 `npm ci --offline --ignore-scripts`，Electron 二进制从主检出只读复制。
- 依据：refactor-audit `audit.md` 的“疑似死代码”表与 REF-10 小节；每项删除前重新检索了符号、通道名、事件名、键名（含 tests、scripts、tests/margin 回归脚手架）和 `origin/codex/practice-mode` 的改动。
- 累计差异：48 个文件，+116 / −1036 行（3 个文件整删）。

## 批次 ①：屏幕上下文链路（16 个文件，+34 / −264）

删除：
- `electron/services/screen/ScreenContextService.ts`（`ScreenContext` 类型无生产者）。
- `IntelligenceManager/Engine.runWhatShouldISay` 的 `screenContext` 选项、引擎日志里恒为 false/0 的 `screenOcrAvailable/screenOcrTextLength`；`WhatToAnswerLLM.generateStream` 的 `screenContext` 位置参数与其 token 预算项（恒为 0）。
- `PromptAssembler`：`ScreenContext` 接口、`screenContext`/`customContext`/`developerPrompt` 参数、屏幕块与自定义块、`metadata.screenContextAvailable`；`ContextPacket` 的 `developerPrompt`、`screenContextAvailable`。
- `generate-what-to-say` 处理器里从不赋值的 `screenContext/screenContextStatus/visionFailureReason` 及返回字段；preload 与 `electron.d.ts` 的 `screenContextStatus`、`visionFailureReason`、`ocrTextLength`（同一旧 OCR 字段，从不产生）。
- 渲染层 `screenContextStatus`/`latestVisionFailureReason` 状态和视觉失败提示分支；`i18n.zh.ts` 中只被该分支使用的 9 条译文。附图/“已使用图像输入”提示保持原样。

提示词逐字节核对：用临时脚本在改动前后对 `WhatToAnswerLLM.generateStream`（4 种场景：纯转写、tiny 档含图与问题、full 档、拒绝 profile_history）捕获发往 `streamChat` 的 message/system/context/images/scopes，并对 `PromptAssembler.assemble` 两种预算捕获输出。批次 ①、②、③ 后与基线逐字节相同（`cmp` 无差异）。

## 批次 ②：细化、冷却、旧通道与旧事件（16 个文件，累计 +76 / −477）

删除：
- `detectRefinementIntent`、`IntelligenceEngine.handleTranscript`、`IntelligenceManager.addTranscript` 的 `skipRefinementCheck`（4 个调用点都传 `true`，参数随之去掉）。
- 冷却 `lastTriggerTime/triggerCooldown` 与 `skipCooldown` 选项（唯一生产调用方传 `manual: true`）。
- 从未赋值的 `activeGenerationController`、无调用方的 `getRecapLLM`、未被 `IntelligenceManager` 转发的 `mode_changed` 事件（`activeMode`/`setMode` 保留，`getActiveMode` 仍被测试使用）。
- `gemini-chat` IPC 处理器（preload 不暴露，渲染层无法调用）。
- 主进程广播 `undetectable-changed`、`overlay-mouse-passthrough-changed`、`disguise-changed`（无监听者；`window-preferences:result` 保留）。
- 桥接成员 `hideOverlay`、`getUndetectable`、`getOverlayMousePassthrough`、`getDisguise` 及只服务它们的 `hide-overlay`、`get-undetectable`、`get-overlay-mouse-passthrough`、`get-disguise` 处理器。主进程同名方法仍被窗口逻辑使用，保留。

保留：
- `LLMHelper.chatWithGemini`：删掉 `gemini-chat` 后它只剩测试调用，但 7 个测试文件约 25 处用它作为非流式（`stream=false`）进入 `_streamChatBody` 的入口，检查数据范围、协议、网关策略和日志脱敏；改走 `streamChat` 会换成流式路径并加上 dash 过滤，不是等价覆盖。归为“仅测试使用”保留，去掉了其中从不使用的 `_alternateGroqMessage` 参数（批次 ③）。
- `setProviderPreferredModel`：渲染层不用，但 `set-provider-preferred-model` 处理器是凭据事务的一部分，`credentialTransactions.test.mjs` 通过 preload 桥（`apiChannels`）和处理器多处观察失败传递；只删桥会留下孤立处理器，连处理器删又要改动该基线失败文件中的多条用例且在本机无法验证。保留。
- `testInjectTranscript`、`resetIntelligence`：按票面保留。

## 批次 ③：自定义笔记、知识模式与零散符号（32 个文件，累计 +116 / −1036）

删除：
- `DatabaseManager.getCustomNotes/saveCustomNotes/getPersona/savePersona/clearProfilePersona`；`LLMHelper.setCustomNotes`、`customNotes` 字段与任务快照里的 `customNotes`；`main.ts` 启动时的笔记恢复。表 `profile_custom_notes`、`profile_persona` 与迁移步骤保留。原恢复代码是启动时第一次 `DatabaseManager.getInstance()`，为不改变数据库打开时机，改为在同一位置只调用 `DatabaseManager.getInstance()`。
- `ignoreKnowledgeMode`：渲染层 `GlobalChatOverlay` 选项、preload/`electron.d.ts` 类型、`gemini-chat-stream` 选项与自动截图校验里的该项、`LLMHelper._streamChatBody` 第 5 个位置参数（函数体从不读取）。所有生产调用点（`WhatToAnswerLLM`、`RecapLLM` 非流式路径的参数位置、`gemini-chat-stream`、`chat`、`chatWithGemini`）与 `streamChat` 内取 signal/scopes 的下标同步前移；tsc 校验了生产调用点。`RecapLLM` 的非流式/clamp 代码本身未动（REF-05）。
- `SettingsManager.AppSettings.knowledgeMode` 类型字段（`loadSettings` 原样保存整个 JSON 对象，文件里的未知键不会丢）。
- `localStorage` 写入 `natively_undetectable`、`natively_show_profile_toaster`（及只为它计算的时长判断）。
- `electron/llm/types.ts`（无导入）、`src/components/NativelyLogoMark.tsx`、`getAnswerShapeGuidance`、`formatTemporalContextForPrompt`、`truncateTranscriptToFit`、`clampResponse`（连同只被它使用的私有辅助函数与常量）、`validateResponse`、`isProxyError`、`resolveCgEventTapAvailable`（.mjs 与 .d.mts）、`getPlatformShortcut`、`VERIFIED_ON`（日期并入注释）、`AppState.getScreenshotHelper`、`StealthKeyboardManager.setOverlayBoundsProvider`。

保留：
- `natively_last_meeting_start`：练习模式分支改写了它的写入行（`if (!practice) ...`），保留写入与结束时清除；只删去依赖它的提示键写入。
- 仅测试使用的 `generateContentStructured`、`hasMicCapture`、`RestSTT.getModel`、`meetingLifecycleQueue.getState`、`onSpeechStarted/Stopped`、`dictationCount`、`setGroqApiKey`：默认保留。
- `StealthKeyboardManager.overlayBoundsProvider` 字段与 `getOverlayBoundsForTap`：删掉 setter 后恒为 null，但它们参与原生按键截获调用，按票面只删 setter。
- `TrustLevel.UNTRUSTED_SCREEN` 枚举项仍在 `TrustLevels.ts`（信任级别排序表），未删。
- 测试夹具里给伪造 LLMHelper 设的 `customNotes: ''` 属性未改（无效果）。

## 测试改动清单

| 文件 | 改动 | 原因与替代覆盖 |
| --- | --- | --- |
| `IntelligenceEngineScreenContext.test.mjs` | 两条用例去掉 `screenContext`，改为检查 imagePaths 透传、回答流收到 5 个参数、无图时 imagePaths 为 undefined | 屏幕上下文参数已删；原有的 imagePaths 透传断言保留 |
| `IntelligenceEngineInterviewerQuestion.test.mjs` | 伪 `generateStream` 签名去掉 `_screen` | 位置参数前移，断言不变 |
| `suggestionPromptAssembly.test.mjs` | 不再传屏幕上下文，原两条屏幕文本断言改为断言消息中没有 `screen_context`；去掉 `ignoreKnowledgeMode` 解构与断言 | 删除的行为；其余意图/历史/图片断言不变 |
| `PromptAssembler.test.mjs` | 删“screen context block”用例；排序用例改用 `currentQuestion` 并无条件断言 ASSISTANT_HISTORY 在 UNTRUSTED_TRANSCRIPT 前；元数据用例断言没有 `screenContextAvailable` | 屏幕块已删；排序断言由条件式变为必检 |
| `answer-regression.test.mjs` | `screenContextStatus === 'not_available'` 改为断言结果中无该字段 | 字段已删；“无单独预分析请求”断言保留。本机未运行 |
| `ResetConversation.test.mjs` | 去掉对 `engine.handleTranscript` 的口语细化检查 | 被删方法；后半段显式 follow-up 在清空后不细化的断言保留 |
| `generationInterfaces.test.mjs` | 去掉 `mode_changed` 监听，改为在 `generation_terminal` 时读取 `getActiveMode()` 并断言已为 `idle`；一处 `streamChat` 去掉被删位置参数 | 事件已删；“终止事件前已释放模式”的顺序仍被检查 |
| `ImagePathValidation.test.mjs` | 通道列表去掉 `gemini-chat`，去掉伪 `chatWithGemini` | 处理器已删；`gemini-chat-stream` 同一用例覆盖同样的图片校验（该用例在基线中因 Windows symlink 权限失败，未变） |
| `PromptSkillConsumerChain.test.mjs` | 去掉 `gemini-chat` 的无系统提示与范围拒绝两处检查，`addTranscript` 去掉第二参数 | 同一用例里 `gemini-chat-stream` 已覆盖这两项；该用例在本机通过 |
| `SensitiveLogRedaction.test.mjs` | 删两条源码字符串断言（它们钉住的是 `gemini-chat` 处理器里的长度日志）；一处 `streamChat` 去掉位置参数 | 被断言的代码已删除；同文件的 `doesNotMatch` 片段日志检查和日志脱敏行为用例仍在（R22） |
| `WindowPreferences.test.mjs` | 无操作时的对账改为断言 `window-preferences:result`（kind=protection、value=false、success） | 旧广播无监听者；真实消费通道被检查 |
| `icons.test.mjs` | 删去 `NativelyLogoMark` 渲染比对，用例改名为资源引用检查 | 组件无使用者已删；资源引用断言保留 |
| `IntelligenceEngineRetryQuestion/Sentinel`、`ScopeLocalFallback`、`ResetConversation`、`generationInterfaces` | 删除 `skipCooldown: true` 选项 | 冷却已删，选项无效果 |
| `generateOnce`、`multiProtocolGeneration`、`ProviderGatewayPolicy`、`ScopeLocalFallback` | `streamChat` 调用去掉第 5 个位置参数；`ScopeLocalFallback` 中伪 `streamChat` 的 scopes 下标 6→5 | `ignoreKnowledgeMode` 已删；断言不变 |

没有放宽任何保留下来的断言。

## 命令与退出码

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/margin/run-gates.mjs --only clean-dist,build-electron,retired,preload-contract,ipc-channels,tests,diff-check --out docs/margin/evidence/REF-10/gates` | 1 | 除 `tests` 外全部通过；`tests` 1315 条，1273 通过，42 失败，均为基线已有失败（见下） |
| `node node_modules/typescript/bin/tsc --noEmit -p .` | 0 | `tsc-renderer.log` |
| `node node_modules/typescript/bin/tsc -p electron/tsconfig.json --noEmit` | 0 | `tsc-electron.log` |
| `node node_modules/vite/bin/vite.js build` | 0 | `vite-build.log` |
| `node scripts/margin/isolation/run-node.mjs --allow-exec Electron:osascript --test --test-timeout=180000 tests/margin/startup-smoke.test.mjs` | 0 | 1 通过，1 跳过（macOS 专用）；`startup-smoke.log` |
| `node scripts/margin/isolation/run-node.mjs --allow-exec Electron:esbuild --test --test-timeout=180000 tests/margin/outbound-renderer.test.mjs` | 0 | 15 通过，0 失败，约 372 秒；`outbound-renderer.log` |

每批中间检查（两个 tsc、build-electron、单测）均退出 0 或只有基线失败；批次 ② 一度新增 `SensitiveLogRedaction` 的源码字符串失败，已按上表处理后通过。

## 与基线对比

基线：refactor-audit `gates/test-failures.txt`，43 个 Windows 失败（1317 条）。本次 42 个失败（1315 条）。
- 新增失败：无。
- 消失：`ImagePathValidation :: AG33 real registered gemini-chat rejects ...`（用例随处理器删除；`gemini-chat-stream` 版本仍在且仍因 symlink 失败）。
- 用例数减 2：上述一条和 `PromptAssembler` 的屏幕块用例。
- 改到的基线失败文件：`ImagePathValidation` 只删了一个通道、没有新增部分；`credentialTransactions` 未改。

## 未验证

- `regression`（answer-regression，含上面改动的一条断言）与 `storage`：本机帧率与缺原生模块，按要求未运行。
- `guard-selftest` 未运行（未在要求列表中）。
- macOS 上的任何行为、真实服务、打包产物。
- 退役检查规则：规则文件在 `docs/margin/retired-rules.json`，本票不改 `docs/`（evidence 除外），未添加。可加的 symbol 条目：`ScreenContextService`、`screenContextStatus`、`visionFailureReason`、`detectRefinementIntent`、`skipRefinementCheck`、`skipCooldown`、`lastTriggerTime`、`mode_changed`、`undetectable-changed`、`overlay-mouse-passthrough-changed`、`disguise-changed`、`get-undetectable`、`get-overlay-mouse-passthrough`、`get-disguise`、`hide-overlay`、`ignoreKnowledgeMode`、`knowledgeMode`、`natively_show_profile_toaster`、`natively_undetectable`、`NativelyLogoMark`、`clampResponse`、`setOverlayBoundsProvider`。

## 与练习模式分支（`origin/codex/practice-mode` `ba3be6fc5`）

- 该分支没有使用被删的符号、通道或字段；唯一相关的是 `natively_last_meeting_start`，已保留。它的 `LLMHelper` 用 `{ ...context, ... }` 构造快照，`context` 去掉 `customNotes` 后不受影响。
- 两边都改到的文件：`electron/LLMHelper.ts`、`electron/db/DatabaseManager.ts`、`electron/ipcHandlers.ts`、`electron/main.ts`、`electron/preload.ts`、`electron/services/SettingsManager.ts`、`src/App.tsx`、`src/components/NativelyInterface.tsx`、`src/i18n.zh.ts`、`src/types/electron.d.ts`。其中 preload/`electron.d.ts` 的新增成员紧挨被删的 `hideOverlay` 行，`App.tsx` 的 `handleStartMeeting` 与本次改动相邻，合并时可能需要手工解决文本冲突。

## 隐私

日志中的本机用户目录前缀已替换为 `<HOME>`。证据不含密钥或个人信息；测试只用合成数据与隔离守卫。

## 并入最新 main 后复核（2026-12-02）

- HEAD `70b784ded`（REF-10 `2dc312b6b` + 合并 main `b4e4ff7cc`：练习模式、B-02、B-03、B-04、WIN-UNIT），工作树无改动；本节证据在 `merged/`、`merged-gates/`，用户目录前缀替换为 `<USER>`。
- 依赖未变（`b3303bbf0..main` 未改 `package.json`/`package-lock.json`），沿用已装的 `node_modules` 与 Electron 分发件。

### 死代码复核

- 合并没有改变 REF-10 本身：`git diff -U0 b3303bbf0 2dc312b6b` 与 `git diff -U0 refs/heads/main HEAD`（electron、src、tests、scripts）的增删行逐行相同。
- 对批次 ①②③ 的每个删除符号、IPC 通道、事件、桥成员、localStorage 键、i18n 原文在 electron、src、tests、scripts 全量检索：除 REF-10 自己写的说明注释和“断言不存在”的用例外无引用。仍命中的同名项都是保留的东西：主进程 `AppState.getUndetectable/getDisguise/getOverlayMousePassthrough`、`WindowHelper.hideOverlay`（窗口逻辑，批次 ② 已说明保留）、`SessionTracker/IntelligenceManager.handleTranscript`（会话入口，非被删的 `IntelligenceEngine.handleTranscript`）、测试伪 LLMHelper 上的 `customNotes: ''`。另有 `src/lib/__tests__/manualAnswerRenderer.test.mjs` 两处伪依赖 `setScreenContextStatus() {}`，被测代码已不读取，无效果，未改。
- main 新增代码（`electron/practice/*`、`main.ts` 练习接线、`ipcHandlers` 的 `get-practice-state`/`rehearsal-line-ended`、preload/`electron.d.ts` 新成员、`App.tsx`、`Launcher`、`NativelyInterface`、`PracticeStartDialog`、`rehearsalVoice`、`practice-demo.test.mjs` 等）没有调用被删的函数、通道、事件或桥成员，也不依赖被删的键或字段。`App.tsx` 保留 `if (!practice) localStorage.setItem('natively_last_meeting_start', …)`。
- 位置参数逐个人工核对（main 未新增任何调用点）：`streamChat`/`_streamChatInner` 取 `args[5]`=scopes、`args[6]`=signal，所有生产调用点（`WhatToAnswerLLM`、`RecapLLM` 非流式、`gemini-chat-stream`、`chat`、`chatWithGemini`、各 LLM 包装）和测试调用点、伪 `streamChat` 的下标都按新签名；`WhatToAnswerLLM.generateStream` 唯一生产调用点 `IntelligenceEngine` 传 5 个参数（第 5 个为 currentQuestion）；`addTranscript` 三处生产调用都只传一个段；`runWhatShouldISay` 的 options 不含 `screenContext`。练习模式的回答经 `LLMHelper.selectedGeneration` 里的 `practiceAnswers` 分支进入，不经新的位置参数。
- 结论：无需修复。

### 复跑

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/build-electron.js` | 0 | `merged/build-electron.log` |
| `node_modules/.bin/tsc.cmd -p electron/tsconfig.json --noEmit` | 0 | `merged/tsc-electron.log` |
| `node_modules/.bin/tsc.cmd --noEmit -p .` | 0 | `merged/tsc-renderer.log` |
| `node_modules/.bin/vite.cmd build` | 0 | `merged/vite-build.log` |
| `node scripts/margin/run-gates.mjs --only retired,preload-contract,ipc-channels,tests --out docs/margin/evidence/REF-10/merged-gates` | 1 | retired、preload-contract、ipc-channels 通过；tests 158 个文件 1383 条，1368 通过、13 失败、2 跳过，隔离守卫无拦截 |
| `node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 electron/services/__tests__/NetworkProxy.test.mjs`（3 次） | 0 / 0 / 0 | 每次 15/15 通过，`merged/networkproxy-rerun-*.log` |
| `node scripts/margin/isolation/run-node.mjs --allow-exec Electron:osascript --test --test-timeout=180000 tests/margin/startup-smoke.test.mjs` | 0 | 1 通过，1 跳过（macOS 专用） |
| `node scripts/margin/isolation/run-node.mjs --allow-exec Electron:esbuild --test --test-timeout=180000 tests/margin/outbound-renderer.test.mjs` | 0 | 15/15 通过（含 AG60，一次通过），约 355 秒 |
| `node scripts/margin/isolation/run-node.mjs --allow-exec Electron --test --test-timeout=240000 tests/margin/practice-demo.test.mjs`（附加） | 1 | 4 条全失败：本机 `better-sqlite3` 未编译原生模块（`Could not locate the bindings file`），第 2 条是第 1 条留下运行中的会议所致；与 `storage` 同属本机不可运行项 |

单测 13 条失败：
- 12 条是本机不能建 symlink（`EPERM: operation not permitted, symlink`）：`appIdentity` 2、`licenseInventory` 3、`ImagePathValidation` 5、`LocalContext` 1、`PromptSkillConsumerChain` 1。
- 1 条 `NetworkProxy :: OpenAI, Anthropic, Groq and Gemini SDKs reach the service through the proxy and still refuse 307`：4 路并发下一次 SDK 请求约 10 秒未到达代理（`5 !== 6`）；该文件和 `NetworkProxy`/出站代码在 REF-10 与这次合并中都没改，单独连跑 3 次全部通过，按并发时序抖动记录。

### 提示词逐字节核对

- 用 `git worktree add --detach` 在临时目录检出 `refs/heads/main`（`node_modules` 以目录联接借用），各自 `build-electron` 后在隔离守卫下运行同一脚本 `merged/prompt-capture/capture.cjs`，用完删除联接与临时工作树。
- 场景：`WhatToAnswerLLM.generateStream` 经伪 `streamChat` 4 种（纯转写 full、tiny 档含图与问题、full 档含历史与意图、拒绝 profile_history）；经真实 `LLMHelper`（`streamChat → _streamChatBody → selectedGeneration → generateOnce`）到伪 Gemini SDK 2 种（纯转写、图+问题+历史）；新增练习模式 2 种（练习源 `practiceAnswers` 收到的完整 `GenerateRequest`：what-to-say、截图题）；`PromptAssembler.assemble` 两种预算（1000、8000）。
- 结果：按各版本的参数位置取字段后，除 `PromptAssembler` 返回的 `metadata.screenContextAvailable`（REF-10 有意删除，恒为 false，不发往模型）外逐字节相同；去掉该键后两份 JSON `cmp` 无差异、SHA-256 相同（`merged/prompt-capture/sha256.txt`）。main 一侧传入 `_streamChatBody` 的被删参数 `ignoreKnowledgeMode` 恒为 `true`、函数体从不读取。

### 未验证

- `regression`、`storage`、`practice-demo`、`guard-selftest`：本机缺 `better-sqlite3` 原生模块或未在要求中；macOS、真实服务、打包产物仍未验证。
