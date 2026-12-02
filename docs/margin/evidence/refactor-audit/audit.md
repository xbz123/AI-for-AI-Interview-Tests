# 架构审计与重构票（2026-11-30）

基线：`origin/main` `b3303bbf0593c675811b8b9981bdef963d54a54b`。分支 `claude/refactor-audit`（只在本地）。
本次只读源码，只写文档、日志和扫描脚本，没有改任何源码，没有开始重构。同级 `margin-windows` 未作依据。

读法：路径相对仓库根；行号对应基线。标“（推断）”的结论没有运行验证，或只靠文本检索得出。

证据文件（本目录）：

- [verification.md](verification.md)：门禁与测试基线。
- [scans/hotspots.txt](scans/hotspots.txt)：改动频率、修复提交、函数复杂度（脚本 [scans/hotspots.cjs](scans/hotspots.cjs)）。
- [scans/deps.txt](scans/deps.txt)：依赖、循环、扇入扇出（脚本 [scans/deps.py](scans/deps.py)）。
- [scans/ipc.txt](scans/ipc.txt)：IPC 通道与 preload 扫描（脚本 [scans/ipc.py](scans/ipc.py)）。成员名解析会把多行参数名当成成员，差异清单以本文核对过的为准。
- [scans/dead-refs.txt](scans/dead-refs.txt)：死代码候选的引用计数（脚本 [scans/dead-refs.py](scans/dead-refs.py)）。
- [scans/tsc-strict.txt](scans/tsc-strict.txt)：主进程开启严格检查时的报错。

## 结论

1. 复杂度集中在三个文件：`NativelyInterface.tsx`（单个组件 4207 行）、`ipcHandlers.ts`（单个函数 2118 行）、`main.ts`（`AppState`）。三者也是改动和修复提交最多的地方。
2. 回答请求的业务编排分散在渲染层、IPC 层、`IntelligenceEngine` 和 `LLMHelper` 四处，超出 [架构](../../../architecture.md) 给 IPC 层划的“参数校验 · 归属”。
3. 对外契约靠手工同步：`ElectronAPI` 写了两份且已经不一致，`as ElectronAPI` 掩盖差异，门禁只做单向检查。
4. 有成片的死路径（屏幕上下文、追问细化、冷却、旧聊天通道、自定义笔记），读代码的人要先辨认哪些还活着。
5. 护栏有缺口：主进程没有开启严格类型检查（开启后只有十几个报错）；热点文件被大量“读源码字符串”的测试锁住；17 个 Rust 单元测试没有任何工作流运行。
6. 本机（Windows）门禁基线 15 步中 8 步失败，原因归为平台、缺原生模块和门禁脚本不兼容 Windows；回归与存储套件没有得到行为结果，重构验收要依赖 macOS CI。
7. 发现 2 个缺陷候选（不是重构）：macOS“修复权限”按钮重置了错误的应用标识；导航拦截在特殊 file URL 上可能放行（推断）。见 [缺陷候选](#缺陷候选不属于重构)。

## 与仓库规则的冲突

仓库规则优先。本次按下表处理：

| 提示词要求或默认做法 | 仓库规则 | 本次处理 |
| --- | --- | --- |
| 主会话完成全部审计与验证 | R24 / R25：实现和测试交给 Claude Opus 5.5（medium）子代理，同一工作树单一写入者 | 依赖安装与门禁由子代理执行；它运行期间主会话只读 |
| 不推送、不合并 | CONTRIBUTING：工作分支当天推送，验收后合回主线；R9：推送需用户同意 | 不推送。分支只在本机，换机器看不到 |
| 在 `audit.md` 写票详情 | CONTRIBUTING：证据写一次后不改写，不在旁边新增计划类文件 | 详情放在本证据文件；PLAN 只登记简述和链接。以后票的状态变化记在 PLAN / wayfinder，不回改本文件 |
| 为 `isProcessing` 等问题立票 | 架构“已知结构债”：下次修改回答入口时收拢，不单独提前重构（`docs/architecture.md:84`） | REF-02 把这部分列为待决策，默认遵守原约定 |

## 架构地图

### 模块与规模

非测试代码行数：`electron/` 105 个文件约 26800 行；`src/` 101 个约 19200 行；`native-module/src/` 15 个约 4500 行；`scripts/` 约 3900 行；`tests/` 约 4500 行。

| 区域 | 内容 | 主要入口 |
| --- | --- | --- |
| 主进程编排 | 应用状态、窗口、采集生命周期、会议生命周期 | `electron/main.ts`、`electron/*WindowHelper.ts`、`electron/ScreenshotHelper.ts` |
| IPC | 通道注册、参数校验、部分业务编排 | `electron/ipcHandlers.ts`、`electron/ipc/*`、`electron/preload.ts` |
| 回答生成 | 目标解析、提示词、预算、重试、协议适配 | `electron/LLMHelper.ts`、`electron/llm/*`、`electron/IntelligenceEngine.ts` |
| 语音 | 双路采集、五家转写适配器、收尾 | `electron/audio/*`、`electron/ipc/speechActions.ts` |
| 会话与持久化 | 运行中转写、会后落盘 | `SessionTracker`、`MeetingPersistence`、`db/DatabaseManager` |
| 配置与出站 | 设置、凭据、代理 | `electron/services/*`、`services/proxy/*`、`services/outbound.ts` |
| 渲染层 | 启动器、浮窗、设置、引导 | `src/components/*`、`src/types/*`、`src/lib/*` |
| 原生 | 音频采集、键盘监听、窗口属性 | `native-module/src/*`，经 `electron/audio/nativeModuleLoader.ts` 加载 |

### 依赖方向

```mermaid
flowchart LR
  R["src/ 渲染层"] -- "window.electronAPI" --> P["preload.ts"]
  P -- "IPC" --> H["ipcHandlers.ts"]
  M["main.ts (AppState)"] --> H
  H -- "回调赋值到 AppState" --> M
  M --> W["窗口辅助类"]
  W -. "懒加载 require('../main')" .-> M
  M --> D["语音 / 回答 / 配置"]
  H --> D
  D -- "值导入" --> T["src/types, src/i18n.zh"]
  R --> T
  R -- "值导入" --> U["electron/utils"]
```

- **没有独立的共享层。** 主进程从 `src/types/*` 导入运行时逻辑（`llmTarget`、`modelCapabilities`、`modelImageSupport`、`generationPolicy`、`writtenExam`、`answerGuidance` 等），从 `src/i18n.zh.ts` 取主进程文案；`preload.ts` 导入 `src/lib/directAssistAnswerState`；反向地，`NativelyInterface.tsx` 导入 `electron/utils/rollingTranscriptState`，`src/logging.ts` 导入 `electron/utils` 两个模块。清单见 `scans/deps.txt`。
- **循环依赖。** 按导入语句统计有 1 个静态强连通分量（`main` ↔ `ipcHandlers`、`WindowHelper`、`SettingsWindowHelper`、`ProcessingHelper`，5 个文件）；计入懒加载 `require` 后扩大为 9 个文件。逐处查看后，回指边 `ipcHandlers.ts:15`、`ProcessingHelper.ts:3`、`WindowHelper.ts:3`、`SettingsWindowHelper.ts:3` 只用于类型标注，编译时会被擦除（推断：未反汇编产物确认）。真正的运行期回指是 `services/KeybindManager.ts:462` 与 `services/StealthKeyboardManager.ts:228` 的 `require('../main')`。
- **隐藏依赖。** 主进程生产代码有 72 处对本地模块的 `require()`（`ipcHandlers.ts` 39 处、`main.ts` 13 处），依赖关系不体现在文件头。
- **扇出最高：** `main.ts` 42、`ipcHandlers.ts` 33、`NativelyInterface.tsx` 32、`LLMHelper.ts` 26。
- **`AppState` 宽接口：** `ipcHandlers.ts` 使用约 49 个不同成员；回答配置经 `appState.processingHelper.getLLMHelper()` 链式访问（`getLLMHelper` 调用 49 处）。

### 状态归属

架构文档的归属表与代码大体一致。偏差：

| 状态 | 文档归属 | 实际 |
| --- | --- | --- |
| 回答是否正在生成 | `GenerationTask` | 渲染层另有 `isProcessing`（`setIsProcessing` 31 处）；已登记为结构债 |
| 聊天流编排、笔试会话接线 | 各业务模块 | 在 `initializeIpcHandlers` 闭包里（`ipcHandlers.ts` 约 445–757 行），并把回调写回 `AppState`（`ipcHandlers.ts:108-110, 470-471`；声明 `main.ts:290-297`） |
| 请求与流的归属过滤 | 主进程 | `preload.ts` 另持有聊天流 id、智能请求过滤、口述 id 等状态；`SPEECH_RECEIPT_WINDOW_MS = 750`（`preload.ts:493`）与 `RECEIPT_WINDOW_MS = 750`（`MeetingSttSession.ts:164`）两处定义 |
| 语音适配器构造 | 单一工厂 | 国内两家在 `ipc/sttHandlers.ts`（被 `main.ts` 导入），其余在 `AppState.createSTTProvider`（`main.ts:725` 起） |
| 界面偏好 | — | `localStorage` 键和默认值在 `App.tsx`、`SettingsOverlay.tsx`、`NativelyInterface.tsx`、`SettingsPopup.tsx` 间重复 |

### 对外契约

**IPC / preload**

- 主进程处理 151 个通道：`ipcHandlers.ts` 130、`main.ts` 6（`stealth-tap:*`，按平台写了两套注册，`main.ts:396-434`）、`ipc/localContextHandlers` 4、`KeybindManager` 4、`ipc/sttHandlers` 3、`ipc/networkProxyHandlers` 2、`CropperWindowHelper` 2。
- preload 调用的通道都有处理器。反向：`gemini-chat` 有处理器但 preload 不调用，只有测试使用。
- `interface ElectronAPI` 两份：`preload.ts:57` 起与 `src/types/electron.d.ts:13` 起。已核对 `deleteMeeting`、`checkPermissions`、`setDisguise`、`openExternal`、`setUndetectable`、`toggleWindow` 在后者有、前者没有（扫描共列出二十余个）；`testInjectTranscript`、`updateContentDimensionsCentered` 反之。`preload.ts:1206` 的 `as ElectronAPI` 让类型检查看不到缺口。
- 门禁 `preload-contract-check` 只查声明了但桥接缺失，`ipc-channel-check` 只查调用了但无处理器。

**持久化格式**（均在用户数据目录）

| 文件 | 写入者 | 备注 |
| --- | --- | --- |
| `natively.db` | `DatabaseManager` | `user_version = 17`。在用：`meetings`、`transcripts`、`ai_interactions`。`user_profile`、`resume_nodes`、`app_state` 只有建表语句；`profile_custom_notes` 读出后不进提示词；`profile_persona` 的方法无调用方。`summary_json` 恒写 `{}` |
| `settings.json` | `SettingsManager` | 键见 `AppSettings`；`knowledgeMode` 无读取方 |
| `credentials.enc` | `CredentialsManager` | 除密钥外还存 `sttProvider`、`sttLanguage`、`aiResponseLanguage`、`defaultModel`、`generationPolicy`、`providerConfigurations`、`gateways`、`networkProxy` 等非密钥配置 |
| `theme-config.json` | `ThemeManager` | |
| `keybinds.json` | `KeybindManager` | |
| `local-context.json` | `LocalContextStore` | 在 `LLMHelper.ts:96`、`ipc/localContextHandlers.ts:8` 反复构造 |
| `prompt-settings.json` | `PromptSettingsStore` | 在 `LLMHelper.ts:97, 214, 980`、`SkillsManager.ts:14` 反复构造 |
| `screenshots/` | `ScreenshotHelper` | |
| 渲染层 `localStorage` | 各组件 | 见上 |

`ai_interactions.metadata_json` 有三种历史形状（`null`、字符串数组、对象），读写分支都在 `DatabaseManager.ts`，重构时必须保持兼容读取。

**环境变量与开发覆盖：** `MARGIN_DEV_OPENAI_BASE_URL`、`MARGIN_DEV_SCREENSHOT_FIXTURE`（`margin/devOverrides.ts`，仅未打包版本）；`NATIVELY_DEV_BYPASS_SCREEN_TCC`、`CROPPER_MIN_SELECTION_SIZE`、`CROPPER_OPACITY_DELAY`、`MEASURE_LATENCY`、`NODE_ENV`。构建期注入 `__MARGIN_APP_IDENTITY__`。

**原生模块：** `native-module/index.d.ts`（自动生成）与 `nativeModuleLoader.ts` 手写的 `NativeModule` 接口并存；`MicrophoneCapture.ts:7`、`SystemAudioCapture.ts:6` 以 `any` 使用。

## 问题清单

### 同一语义多套实现、重复定义

| 编号 | 问题与证据 | 票 |
| --- | --- | --- |
| D-01 | REST 分段上传两套：`RestSTT.ts`（`flushAndUpload` 312 行起）与 `OpenAIStreamingSTT.ts`（`_restFlushAndUpload` 1070 行起）的缓冲、尾段登记、上传、重采样、静音判断、WAV 头、`padWithSilence`、4000 字节与阈值 50 基本一致。会议尾段缺陷在两边分别修（`0885ead35` 与 `9159ac8fc`；`341f36945`、`29fbcd439` 同时改两文件） | REF-07 |
| D-02 | WAV 头第三份、Soniox 连接配置、multipart 上传在 `test-stt-connection`（`ipcHandlers.ts:1384` 附近）里重写；国内两家的测试复用适配器（好例子） | REF-07 |
| D-03 | 语音服务商联合类型与密钥映射散落：`main.ts:244`、`ipcHandlers.ts:90, 1290, 1384`、`CredentialsManager.ts:41, 197`、`preload.ts:135, 666`、`electron.d.ts:106, 114`、`SettingsOverlay.tsx:808, 894`。`'whisper-large-v3-turbo'` 在 `RestSTT.ts:37`、`ipcHandlers.ts:1178, 1206`、`CredentialsManager.ts:208` | REF-06 |
| D-04 | 默认模型和别名多处：`LLMHelper.ts:67-75` 与 `603-609`、`llm/llmTarget.ts:133-138`、`IntelligenceManager.ts:22`、`types/llmTarget.ts:55-59`、`NativelyInterface.tsx:4506-4511`、`HelpSettings.tsx:978-1008` | REF-04 |
| D-05 | 官方地址两份：`types/modelCapabilities.ts:11` 与 `llm/llmTarget.ts:7` | REF-04 |
| D-06 | 回答上下文多种拼法：`SessionTracker.formatTranscriptItems`、`llm/transcriptCleaner`、`utils/preparedTranscriptContext`、渲染层 `NativelyInterface.tsx:1208-1222`（`Interviewer/User/Assistant:`）。数据范围靠正则从文本猜（`LLMHelper.ts:320-326`）；内部提示靠前缀过滤（`SessionTracker.ts:66`），前缀由渲染层生成。未发现由此造成的外泄：现有设置文案把当前会话内回答归入转写范围 | REF-04 |
| D-07 | 六个模式执行器骨架重复（`IntelligenceEngine.ts:387-900`），取消用两套机制（`currentGenerationId` 与任务信号）；非回答占位判断两份（`answerGeneration.ts:5`、`IntelligenceEngine.ts:289`） | REF-05 |
| D-08 | 渲染层六个几乎相同的动作处理器（`NativelyInterface.tsx:1911-2121`）；`generalHandlersRef` 对象写两遍（3133、3173）；`GlobalChatOverlay.tsx` 另有一套流式实现 | REF-02 |
| D-09 | 系统声与麦克风两套卡死看门狗和分块间隔记录（`main.ts:907-1120`）；麦克风多一段零填充检测，系统声多一段同设备判断，这两处语义不同 | REF-03 |
| D-10 | 四个窗口辅助类各自定义 `isDev` / `startUrl`（开发地址另在 `navigationPolicy.ts:14`），且判断条件不一致：只有 `WindowHelper.ts:16` 要求 `!app.isPackaged`，其余三个只看 `NODE_ENV`。设置与模型选择窗口的内容保护和 Windows 透明度处理逐行重复 | REF-03（批次 4） |
| D-11 | `SettingsManager` 四段复制的原子写加一个吞错误的 `saveSettings`（`SettingsManager.ts:71-172`）；另有 5 处独立实现（失败语义不同，不要求合一）；`isUiLanguage` 两份（`SettingsManager.ts:9`、`types/uiLanguage.ts:4`） | REF-06 |
| D-12 | `ElectronAPI` 两份（见对外契约）；原生接口两份 | REF-08 |

**看过、不建议合并：** `types/modelCapabilities.ts`（按精确模型 ID 的官方能力表）与 `electron/llm/modelCapabilities.ts`（按前缀推断的预算和档位）语义不同；两个同名 `ScreenContext` 随死代码删除即可；各持久化文件的写入失败语义不同。

### 浅封装与转发层

判断方法：删掉这一层后，复杂度消失还是扩散到调用方。

| 层 | 删除后 | 结论 |
| --- | --- | --- |
| 七个模式类（`llm/AnswerLLM`、`ClarifyLLM`、`CodeHintLLM`、`FollowUpLLM`、`FollowUpQuestionsLLM`、`RecapLLM`、`WhatToAnswerLLM`） | 前六个只是“选精简或完整提示词、裁剪上下文、调用 `streamChat`”，可收成一张表加一个函数，复杂度消失。产品只走 `generateStream`。`WhatToAnswerLLM` 有真实的组装逻辑 | 收拢前六个（REF-05） |
| `IntelligenceManager` | 约 30 个纯转发会让调用方直接摸 `session` / `engine` / `persistence`；事件转发和 `reset` / `resetConversation` 的组合顺序会扩散 | 保留；只删死方法，不做拆除 |
| `ProcessingHelper`（89 行） | 应用已保存配置到回答引擎的逻辑会扩散；但 `getLLMHelper()` 只是取值通道 | 保留配置应用；调用方改为直接拿 `LLMHelper`（REF-03） |
| `ipc/*Handlers` 注册函数、`DomesticStreamingSTT` 基类 | 复杂度扩散 | 好的接缝，作为拆分样板 |
| preload 中的通道包装 | 过滤状态必须挪到某处 | 不是多余层，但状态应有单一归属（REF-08） |

### 疑似死代码

引用计数见 `scans/dead-refs.txt`。删除前逐项再核对；文本检索看不到动态访问（推断）。

| 项 | 证据 | 置信度 |
| --- | --- | --- |
| `electron/llm/types.ts` | 无任何导入 | 高 |
| 屏幕上下文链路：`services/screen/ScreenContextService.ts` 类型、`screenContext` / `visionFailureReason`、渲染层失败提示 | `ipcHandlers.ts:1943-1972` 声明后从不赋值，状态恒为 `not_available` | 高 |
| `PromptAssembler` / `ContextPacket` 的 `customContext`、`developerPrompt` | 没有调用方传入 | 高 |
| 追问细化：`detectRefinementIntent`、`IntelligenceEngine.handleTranscript` 分支 | 四处 `addTranscript` 全传 `true`（`ipcHandlers.ts:400, 596, 651, 2097`）；`main.ts:721` 走会话直写 | 高 |
| 冷却 `lastTriggerTime`、`activeGenerationController`（从未赋值）、`getRecapLLM`、未转发的 `mode_changed` | 定义外无有效使用 | 高；冷却一项依赖唯一调用方恒传 `manual` |
| `RecapLLM.generate*`、`clampRecapResponse` | 仅测试走到；产品流式回顾不做 5 条限制 | 高（见决策项） |
| `gemini-chat` 处理器与 `LLMHelper.chatWithGemini` | 仅测试 | 高 |
| 主进程发 `undetectable-changed` / `overlay-mouse-passthrough-changed` / `disguise-changed`（`main.ts:2143, 2189, 2249`） | preload 只听 `window-preferences:result` | 高 |
| 桥接成员 `hideOverlay`、`getUndetectable`、`getOverlayMousePassthrough`、`getDisguise`、`setProviderPreferredModel` | 渲染层无引用 | 中（测试引用） |
| `testInjectTranscript`、`resetIntelligence` | 回归脚手架在用 | 不删 |
| 自定义笔记链路与 persona 方法 | `saveCustomNotes`、`getPersona`、`savePersona`、`clearProfilePersona` 无调用方；`customNotes` 只进快照（`LLMHelper.ts:167`），不进提示词。数据库表和迁移步骤保留 | 高 |
| `ignoreKnowledgeMode`（四层透传）、`knowledgeMode` 设置、`_alternateGroqMessage` | 函数体不使用 | 高 |
| `localStorage` 的 `natively_undetectable`、`natively_show_profile_toaster` | 只写不读 | 高 |
| `NativelyLogoMark.tsx`、`getAnswerShapeGuidance`、`formatTemporalContextForPrompt`、`truncateTranscriptToFit`、`clampResponse`、`validateResponse`、`isProxyError`、`resolveCgEventTapAvailable`、`getPlatformShortcut`、`VERIFIED_ON`、`getScreenshotHelper`、`setOverlayBoundsProvider` | 无生产引用 | 中高 |
| 仅测试使用：`generateContentStructured`、`hasMicCapture`、`RestSTT.getModel`、`meetingLifecycleQueue.getState`、`onSpeechStarted/Stopped`、`dictationCount`、`setGroqApiKey` | 同时删测试前按 R22 判断 | 中 |
| `RestSTT` 的 `openai` 配置与 `region` | 唯一构造点 `main.ts:771` 只传 Groq（推断） | 中 |

### 缺陷候选（不属于重构）

**B-01 macOS“修复权限”重置了错误的应用标识。** `ipcHandlers.ts:1829` 写死 `app.isPackaged ? 'com.electron.meeting-notes' : 'com.github.Electron'`，而打包身份是 `io.github.xbz123.margin` / `io.github.xbz123.temp` / `local.natively.desktop`（`scripts/margin/app-identity.cjs:5-7`）。界面按钮在 `NativelyInterface.tsx:4012`。推断后果：打包版点按钮后本应用的权限记录不变；本机若装有使用旧标识的应用，它的权限会被重置。现有测试 `TccRepairButtonAndIpc.test.mjs` 不断言标识值。未在 Mac 上实测。建议单独按缺陷处理（改用 `APP_IDENTITY.appId`，加行为测试）。

**B-02 导航拦截在特殊 file URL 上可能放行（推断，未验证）。** `services/navigationPolicy.ts:20` 的 `isAppPage` 调 `fileURLToPath` 没有 `try`。Windows 上无盘符的 file URL（如 `file:///etc/hosts`）会抛异常；`will-navigate` 处理器先调 `isAppPage` 再 `preventDefault`，异常发生时阻止语句执行不到。单测里两个 `navigationPolicy` 失败就是这个异常。是否真的导致导航放行需要在 Windows 版里验证。触发前提是页面发起这样的跳转。

### 观察（未立票）

- `NativelyInterface.tsx`、`ipcHandlers.ts`、`preload.ts` 分别有约 51、44、41 处 `any`。
- `generate-clarify` 等处理器有无效果的 `try { } catch (e) { throw e }`。
- `src/lib` 用 `.mjs` + `.d.mts` 成对维护类型；`streamingTokenQueue.mjs` 的 `simulate*` 进了产品包。
- `HelpSettings.tsx` 行数大但决策点少，是内容文件。

## 复杂度热点

范围 `a786910e..b3303bbf` 的非合并提交，触及源码目录的共 183 个，其中标题匹配修复关键词的 57 个。决策点 = AST 中的分支与逻辑运算节点。完整数据与长函数清单见 `scans/hotspots.txt`。

| 文件 | 提交 | 修复 | 行数 | 决策点 | 最长函数 |
| --- | --- | --- | --- | --- | --- |
| `src/components/NativelyInterface.tsx` | 47 | 10 | 4611 | 648 | 组件 4207 行 |
| `electron/ipcHandlers.ts` | 67 | 21 | 2168 | 408 | `initializeIpcHandlers` 2118 行 |
| `electron/main.ts` | 50 | 9 | 2770 | 460 | `initializeApp` 327 行 |
| `electron/LLMHelper.ts` | 47 | 8 | 1029 | 304 | |
| `src/components/SettingsOverlay.tsx` | 31 | 6 | 2165 | 308 | 组件 1798 行 |
| `electron/services/CredentialsManager.ts` | 25 | 4 | 680 | 188 | |
| `electron/IntelligenceEngine.ts` | 25 | 11 | 959 | 177 | `runWhatShouldISayInner` 177 行 |
| `electron/preload.ts` | 56 | 13 | 1206 | 52 | |
| `electron/audio/MeetingSttSession.ts` | 13 | 6 | 642 | 182 | `collect` 184 行 |
| `electron/audio/OpenAIStreamingSTT.ts` | 8 | 3 | 1264 | 206 | |

`MeetingSttSession` 修复占比高，但它是架构指定的收尾规则唯一归属，且行为测试多，本次不建议拆。

## 验证基线

完整记录见 [verification.md](verification.md)，原始日志在 `gates/`、`gates-after-vite/`、`supplement/`。

- HEAD `b3303bbf0593c675811b8b9981bdef963d54a54b`，Windows 11（未开开发者模式），Node 26.0.0。依赖用 `npm ci --ignore-scripts` 安装（退出 0）；没有运行安装脚本，原生模块（`better-sqlite3`、`keytar`、`native-module`）没有构建；Electron 43.1.0 二进制从主工作区只读复制。
- 门禁：`node scripts/margin/run-gates.mjs --out docs/margin/evidence/refactor-audit/gates`，经隔离守卫，退出 1。脚本没有自动修复或快照更新步骤。
- **本机结果不能作为行为基线**：回归与存储套件没有通过。

| 步骤 | 首次完整运行 | 补充运行 | 原因 |
| --- | --- | --- | --- |
| clean-dist、build-electron、retired、preload-contract、ipc-channels、diff-check | 通过 | | |
| vite-build、tsc-renderer、tsc-electron | 失败（未启动，ENOENT） | 直接用 `node` 运行，均退出 0 | `run-gates.mjs` 在 Windows 上无法启动 `node_modules/.bin/*` |
| guard-selftest | 12 通过 / 3 失败 | | 2 个用 POSIX 路径，1 个缺原生模块 |
| tests | 1317：1274 通过 / 43 失败；守卫无拦截 | 4 个文件单独重跑，结果一致 | 全部归为平台，见下 |
| regression | 0/24 | 0/24 | 先缺 `dist/`；补建后隐藏浮窗每秒 1 帧，等不到 30 帧（平台，推断） |
| storage | 600 秒超时 | 0/4 | 缺 `better-sqlite3` 绑定 |
| startup | 300 秒超时 | 通过（1 通过，1 个 macOS 专用跳过） | 首次缺 `dist/` |
| outbound-renderer | 300 秒超时 | 门禁内仍超 300 秒；经守卫直接运行 15/15 通过（431 秒） | 本机速度超过步骤限时 |

43 个单元测试失败的归类（已按 TAP 错误类型复核）：符号链接 `EPERM` 及其父用例 13；`credentialTransactions` 23 和 `loggingPrivacy` 2，测试夹具写死 `/synthetic/...`，Windows 上 `path.join` 产生反斜杠；`navigationPolicy` 2（无盘符的 file URL，见 B-02）；macOS 专用工具或产物 2（`iconutil`、darwin Electron 摘要）；`chmod` 语义 1。

参照：PLAN 记录 `1182c0d76` 的 macOS 公开 CI gates 通过（run 46150067737）；它到本基线之间 `electron/`、`src/`、`scripts/`、`tests/`、`package.json` 只有 `scripts/margin/download-ci-artifact.mjs` 一行差异（`git diff --stat` 核对）。本次没有重新核对或触发 CI。

因平台或依赖没有完成的项目：macOS 门禁（本机是 Windows）；原生模块构建与 `cargo test`（未授权运行安装脚本，也未构建）；storage 与 regression 的行为验证；打包与实机检查（R10、R7，不在本次范围）。

遗留：首次运行超时的 Electron 套件在本机留下了来自本工作树的 `electron.exe` 进程；结束它们的操作被本机权限拒绝，写本文时仍在运行。原因是 `run-gates.mjs` 在 Windows 上只结束直接子进程，Playwright 的 `taskkill` 被守卫拦下。

## 缺少测试的关键功能

| 缺口 | 证据 |
| --- | --- |
| 渲染层几乎没有组件级行为测试；浮窗的流式、取消、动作处理靠 Electron 端到端和读源码字符串的测试 | 字面引用 `NativelyInterface.tsx` 的测试 14 个 |
| 渲染层快捷键（`useShortcuts.ts`，215 行 hook）、语音错误提示映射（`sttErrorMapper.ts`） | 文件名在测试和脚本中没有出现（推断：可能经端到端间接覆盖） |
| 网关设置面板 `GatewayPanel.tsx`、转写滚动组件 `RollingTranscript.tsx`（状态模块有测试，组件没有）、`TopSearchPill.tsx` | 同上（推断） |
| 提示词输入处理 `preparedInput.ts`、`transcriptCleaner.ts`、`TemporalContextBuilder.ts` | 同上（推断） |
| 数据库从旧 `user_version` 升级并保留数据 | `meeting-storage` 只断言最终版本和表；未见预置旧版本库的用例（推断） |
| macOS 权限修复使用的应用标识 | `TccRepairButtonAndIpc.test.mjs` 不断言标识，B-01 因此漏过 |
| Rust：`microphone` 5、`silence_suppression` 4、`core_audio` 4、`sck` 4 个单元测试从不运行 | 工作流里没有 `cargo test`；手动的 `windows-compile` 只编译运行 `loopback` 与 `capture_tail` 共 14 个 |
| Windows 上的单元门禁 | 见验证基线；`windows-compile` 只手动运行测试子集 |
| 真实服务、真实音频设备、共享保护接收端 | 按 R7 不进自动测试，靠实机清单 |

`meeting-storage` 与 `outbound-renderer` 覆盖了会议保存失败横幅，不在缺口内。数据库读写在 Windows 上可以不依赖原生模块测试（`RetryHistoryPersistence.test.mjs` 用 `node:sqlite` 适配器），可作为后续行为测试的样板。

## 重构票

### 排序方法

分数 = 改动频率 × 复杂度 × 出错风险，各 1–5。
频率按票内改动最多的主文件提交数：≥40 记 5，20–39 记 4，12–19 记 3，6–11 记 2，其余 1。
复杂度按票内最复杂主文件的决策点：≥400 记 5，250–399 记 4，150–249 记 3，60–149 记 2，其余 1。
风险是判断值，理由见各票。同分按修复提交数排。编号即排名，**不是执行顺序**（见 [执行顺序](#建议执行顺序与总体决策)）。

| 票 | 标题 | 频率 | 复杂度 | 风险 | 分数 | 预估批次 |
| --- | --- | --- | --- | --- | --- | --- |
| REF-01 | 回答与笔试编排移出 IPC 层 | 5 | 5 | 5 | 125 | 4 |
| REF-02 | 浮窗回答会话状态收拢 | 5 | 5 | 4 | 100 | 4 |
| REF-03 | 拆分 `AppState` | 5 | 5 | 4 | 100 | 4 |
| REF-04 | 回答目标、上下文与数据范围归位 | 5 | 4 | 3 | 60 | 3 |
| REF-05 | 快捷动作执行器与模式封装收拢 | 4 | 3 | 5 | 60 | 2 |
| REF-06 | 配置项与偏好单一定义 | 4 | 4 | 3 | 48 | 3 |
| REF-07 | REST 语音分段上传合一 | 2 | 3 | 4 | 24 | 2 |
| REF-08 | IPC 契约单一来源 | 5 | 1 | 4 | 20 | 3 |
| REF-09 | 重构护栏 | 5 | 1 | 4 | 20 | 3 |
| REF-10 | 删除死路径 | 4 | 2 | 2 | 16 | 3 |
| REF-11 | 会议使用记录的类型与旧格式解码 | 3 | 2 | 4 | 24 | 2 |

REF-11 来自[独立审计交叉核对](#与独立审计的交叉核对)，审计后补入，编号不代表排名；按分数应排在 REF-07 之后。

一个“批次”指一次可单独验收、单独跑门禁与 CI（R17、R18）的交付。所有票都要求行为不变；行为变化另行决定。

### REF-01 回答与笔试编排移出 IPC 层

- **问题与证据：** `initializeIpcHandlers` 是一个 2118 行的函数，闭包持有语音动作、可见归属、聊天流序号、笔试会话与画面等状态。聊天流处理器单个匿名函数 243 行、圈复杂度 92（`ipcHandlers.ts:515` 起），内含笔试画面消费、语音动作、抢占、身份问题短路、转写与用量记录。笔试接线在约 445–515 行；另有五个回调写回 `AppState`（108–110、470–471 行）。67 次提交、21 次修复。
- **方案：**
  - A（推荐）：先提取业务模块（聊天回答流程、笔试接线），IPC 层只做参数校验、窗口与请求归属、调用；再按领域把注册拆到 `electron/ipc/`，沿用 `registerXxxHandlers(handle, …)` 样板。`AppState` 回调改为向模块注入窄接口。
  - B：只按领域切文件。改动小，但编排仍在 IPC 层，闭包状态变成跨文件共享，理解成本几乎不降。
  - C：引入通用 IPC 框架或装饰器注册。收益不抵改动面，不推荐。
- **涉及文件：** `electron/ipcHandlers.ts`、`electron/ipc/*`、`electron/main.ts`（回调声明）、`electron/WrittenExamSession` 相关模块、读 `ipcHandlers.ts` 源码的 24 个测试文件。
- **预期收益：** 聊天与笔试流程可以不启动 Electron 直接测试；修改回答入口不必读两千行；与架构归属表一致。
- **风险：** 取消、抢占和转写记录的先后顺序隐含在闭包里；源码字符串测试会大面积失败。
- **验证方法：** 每批先补对应流程的行为测试（通过现有 `gemini-chat-stream` 处理器入口），再移动；`regression`、`outbound-renderer`、笔试相关测试通过；IPC 通道清单移动前后一致。
- **预估批次：** 4（笔试接线；聊天流；语音与快捷动作注册；设置类处理器）。
- **需要决策：** 是否接受 A；`PRACTICE` 要在同一区域加入口，先后顺序如何定。

### REF-02 浮窗回答会话状态收拢

- **问题与证据：** 单个组件 4207 行，36 个 `useState`、47 个 `useRef`、43 个 `useEffect`、`window.electronAPI` 出现 109 次。六个动作处理器近乎相同（1911–2121）；`handleAnswerNow` 在渲染层拼提示词（2286 起）；流式行状态分散在多个 ref 并有多段重复复位；快捷键处理器表写两遍。47 次提交、10 次修复。
- **方案：**
  - A（推荐）：提取“回答会话”状态（纯 reducer 加订阅 hook）：消息行、流式行、请求归属；动作处理器改为一张动作表。视图组件只消费状态。
  - B：只按视图区域拆子组件。文件变小，状态仍互相穿透。
  - C：引入状态管理库。新依赖，问题不在工具。
- **涉及文件：** `src/components/NativelyInterface.tsx`、`src/lib/*`、`GlobalChatOverlay.tsx`（只在语义确认一致时复用）、读该源码的 14 个测试文件。
- **预期收益：** 流式、取消、重试规则可单测；新增动作只加一行表项。
- **风险：** 渲染层缺少组件级行为测试；时序错误只在端到端暴露。
- **验证方法：** reducer 单测覆盖开始、分片、终态、取消、重试、抢占；`regression` 套件通过；按 R21 在安装版走两个核心场景。
- **预估批次：** 4（reducer 与测试；订阅迁移；动作表；视图拆分）。
- **需要决策：** `isProcessing` 是否随本票收拢。架构现行约定是“下次修改回答入口时处理，不单独提前重构”；默认遵守，即批次 2 等回答入口有改动时做。`handleAnswerNow` 的提示词是否移到主进程（会改接口，建议归 REF-04）。

### REF-03 拆分 `AppState`

- **问题与证据：** `main.ts` 同时承担权限辅助、语音工厂与错误分类（`createSTTProvider` 180 行）、两套采集看门狗、音频测试、会议生命周期、笔试模式切换、截图采集会话、智能事件批量转发、窗口偏好、托盘与快捷键分发。两个服务靠懒加载 `require('../main')` 回指。50 次提交、9 次修复。
- **方案：**
  - A（推荐）：按独立状态逐个提出：语音适配器工厂（并入国内两家）、采集健康监测（对齐架构里的 `monitorCapture` 归属）、窗口偏好、截图采集会话。回指改为注入回调。`AppState` 保留装配与会议生命周期。
  - B：把 `AppState` 拆成多个互相持有 `AppState` 的类。只搬代码，耦合不变。
- **涉及文件：** `electron/main.ts`、`electron/audio/*`、`electron/ipc/sttHandlers.ts`、`electron/ProcessingHelper.ts`、四个窗口辅助类、`KeybindManager`、`StealthKeyboardManager`、读 `main.ts` 源码的 30 个测试文件。
- **预期收益：** 采集与退出时序可单独测试；去掉运行期循环依赖。
- **风险：** 会议开始、结束、休眠恢复、退出的时序最易回归，且部分只能在真实设备验证。
- **验证方法：** 现有 `electron/audio/__tests__` 全过；每个提出的模块带行为测试；`startup` 套件；R21 实机场景。
- **预估批次：** 4（语音工厂；采集健康；窗口偏好与截图；窗口辅助类公共部分与回指）。
- **需要决策：** 批次 4 是否做（窗口保护逻辑改动频率低但出错后果大）。三个辅助窗口的 `isDev` 判断是否按 `WindowHelper` 的条件收紧。

### REF-04 回答目标、上下文与数据范围归位

- **问题与证据：** `LLMHelper` 混合客户端注册、选择与推理状态、生成编排、数据范围、提示词组装、语言指令、缓存与输出上限表、图片处理；`_streamChatBody` 有 10 个位置参数（`LLMHelper.ts:914` 起）。问题 D-04、D-05、D-06。提示词身份靠字符串比较驱动行为。47 次提交、8 次修复。
- **方案：**
  - A（推荐）：①模型默认值、别名、官方地址收到 `src/types` 的单一表；②回答上下文改为结构化输入，数据范围由字段声明，不再靠正则猜文本；③再从 `LLMHelper` 提出提示词组装。
  - B：只做①。风险低，主要的理解成本还在。
- **涉及文件：** `electron/LLMHelper.ts`、`electron/llm/*`、`src/types/llmTarget.ts`、`src/types/modelCapabilities.ts`、`electron/utils/preparedTranscriptContext.ts`、`electron/SessionTracker.ts`、渲染层上下文拼接。
- **预期收益：** 换默认模型改一处；撤销某类数据权限的效果可以由类型和测试保证。
- **风险：** 数据范围是产品承诺（[数据安全](../../../product.md)），漏标会多发数据；提示词文本任何变化都影响回答质量。
- **验证方法：** 改动前对各入口记录发给模拟服务的请求体，改动后逐项一致；撤权测试（`LocalContext`、`ScopeLocalFallback`、`SpeechActions`、`IntelligenceEnginePreparedContext`）通过。
- **预估批次：** 3。
- **需要决策：** 两套能力表保持分开（推荐）；随 Groq 回答退役后精简档提示词只可能由小模型 ID 触发（推断），是否保留。

### REF-05 快捷动作执行器与模式封装收拢

- **问题与证据：** D-07 与六个浅模式类。差异是语义性的：追问列表不写入助手消息；代码提示发出 `suggested_answer`；What to answer 失败向上抛，其他吞掉返回 `null`。25 次提交中 11 次是修复。
- **方案：**
  - A（推荐）：一个执行器处理公共生命周期（开始、分片、过期丢弃、终态、记录），差异用每个模式的描述项显式声明；取消统一到任务信号；六个模式类收成提示词表加一个函数。
  - B：只提取几个辅助函数。重复减少，两套取消机制仍在。
- **涉及文件：** `electron/IntelligenceEngine.ts`、`electron/llm/{Answer,Clarify,CodeHint,FollowUp,FollowUpQuestions,Recap}LLM.ts`、`llm/index.ts`、`IntelligenceManager.ts`、对应测试。
- **预期收益：** 取消、重试、历史记录规则只改一处；这类修复历史说明收益直接。
- **风险：** 合并时抹掉模式间差异。
- **验证方法：** 先为每个模式写“成功、取消、失败、重试”表格测试（现状快照），再合并；`regression` 通过。
- **预估批次：** 2。建议排在 REF-10 之后。
- **需要决策：** 现有差异是否都要保留；流式回顾目前不做 5 条限制（限制只在测试路径），按现状删除限制代码还是补进产品路径。

### REF-06 配置项与偏好单一定义

- **问题与证据：** D-03、D-11；`localStorage` 键和默认值跨四个组件重复；`credentials.enc` 存大量非密钥配置；`SettingsOverlay` 单组件 1798 行、约 51 个 `useState`，部分页签仍内联（音频页约 380 行）。
- **方案：**
  - A（推荐）：语音服务商与渲染层偏好各建一张类型化定义表；`SettingsManager` 收成一个“校验、原子写、再更新内存”的内部方法，按调用方保留是否抛错；音频页签提出为组件。不搬动任何已存数据。
  - B：同时把非密钥配置迁出 `credentials.enc`。需要数据迁移和回退方案，当前收益小。
- **涉及文件：** `SettingsManager.ts`、`CredentialsManager.ts`、`SettingsOverlay.tsx`、`SettingsPopup.tsx`、`App.tsx`、`NativelyInterface.tsx`、`electron.d.ts`、`preload.ts`。
- **预期收益：** 新增语音服务商或偏好时改动点从约十处降到一两处。
- **风险：** 写入失败语义被统一掉；键名拼错会丢用户偏好。
- **验证方法：** 持久化格式快照测试（旧文件读入、写回逐键一致）；写失败注入测试；凭据事务测试通过。
- **预估批次：** 3。
- **需要决策：** `SETTINGS-SLIM` 字段未定，本票不删配置项；是否确认不做数据迁移（推荐不做）。

### REF-07 REST 语音分段上传合一

- **问题与证据：** D-01、D-02。同类尾段缺陷分两次修复。
- **方案：**
  - A（推荐）：提出“REST 分段上传器”（缓冲、尾段与封口、静音、WAV、重采样、结果上报），请求构造与结果过滤由各家注入；沿用已共享的 `restBatches.ts`。连接测试复用它。
  - B：只共享纯函数（WAV、静音、补零）。风险最低，但出过缺陷的尾段记账仍是两份。
- **涉及文件：** `RestSTT.ts`、`OpenAIStreamingSTT.ts`、`restBatches.ts`、`ipcHandlers.ts`（`test-stt-connection`）。
- **预期收益：** 尾段规则一处修改。
- **风险：** 必须保留差异：Groq 的术语提示、回声过滤、可配置模型；OpenAI 的 `whisper-1`、自定义地址、从 WebSocket 降级时的环形缓冲移交。
- **验证方法：** 现有 REST 尾段与批次测试不改断言通过；对两家录制请求体前后一致。
- **预估批次：** 2。
- **需要决策：** A 还是 B。`RestSTT` 未被构造的 `openai` 分支是否删除。

### REF-08 IPC 契约单一来源

- **问题与证据：** D-12 与“对外契约”。通道名和参数在处理器、preload 接口、preload 实现、`electron.d.ts` 四处手写；preload 56 次提交、13 次修复。
  - 独立审计的补充数据（AST 计数，本次未复算）：`src/types/electron.d.ts:13` 声明 198 个成员，`preload.ts:57` 的同名接口 178 个，桥接对象实际提供 200 个，末尾以 `as ElectronAPI`（`preload.ts:1206`）收口。已复核的实例：`updateContentDimensionsCentered` 已实现，渲染层（`NativelyInterface.tsx:959` 起）却要绕过类型调用；`testInjectTranscript` 只在 preload 中声明（`:214`、`:779`），被 `tests/margin/meeting-storage.test.mjs` 使用，需要独立的测试扩展类型。两个契约检查脚本都不验证参数和回调载荷。
- **方案：**
  - A（推荐）：保留一份 `ElectronAPI`（放共享类型文件），preload 用 `satisfies` 对照实现，删去 `as`；门禁改为双向检查（声明与实现、处理器与调用方）。
  - B：定义通道表，由表推导处理器与桥接类型。约束更强，改动面大，可在 A 之后评估。
  - C：只补门禁脚本。不解决两份声明。
- **涉及文件：** `electron/preload.ts`、`src/types/electron.d.ts`、两个契约检查脚本、`nativeModuleLoader.ts`。
- **预期收益：** 接口缺口在类型检查阶段暴露；新增通道少改一处。
- **风险：** 去掉 `as` 会一次暴露较多类型错误；读 preload 源码的 8 个测试需调整。
- **验证方法：** 两个 `tsc` 步骤；门禁脚本对故意制造的缺口报错。
- **预估批次：** 3（合并声明；`satisfies` 与门禁；preload 过滤状态归属与重复常量）。
- **需要决策：** A 还是 B。

### REF-09 重构护栏

- **问题与证据：**
  - `electron/tsconfig.json` 只开 `noImplicitAny`；本次试开 `--strictNullChecks` 报 14 个错误、`--strict` 报 16 个（TypeScript 5.9.3，`scans/tsc-strict.txt`）。
  - 大量测试读取产品源码做字符串断言（粗略扫描：163 个测试文件中 87 个读取产品源码，含转译后执行的用法；其中 27 个看不到任何执行产品代码的迹象，推断）。字面引用 `main.ts` 的 30 个、`ipcHandlers.ts` 24 个、`NativelyInterface.tsx` 14 个。
  - Rust 单元测试 31 个，`margin-gates` 不运行 `cargo test`；手动的 `windows-compile` 只跑 14 个。
  - Windows 本机门禁不可用（见 [验证基线](#验证基线)）：`run-gates.mjs:27, 51-53` 无法启动 `vite` / `tsc`；超时清理（约 252–254 行）不结束进程树；记录命令时的路径前缀替换（约 301 行）不匹配反斜杠；`gate-evidence.mjs:119` 要求零跳过，而 `startup` 在非 macOS 必跳过 1 个；`outbound-renderer` 超过 300 秒限时；部分测试夹具写死 POSIX 路径或依赖 macOS 工具。
- **方案：**
  - A（推荐）：①主进程开 `strict` 并清掉报错；②CI 加 `cargo test`；③修门禁脚本的 Windows 问题（启动命令、进程树清理、跳过计数），让本机能跑静态与单元步骤。热点区域的行为测试随 REF-01、02、03 各自补，按 R22 替换源码字符串测试。
  - B：只做①②。便宜，但 Windows 本机仍无法在提交前跑门禁。
  - 不推荐：一次性重写全部源码字符串测试。
- **涉及文件：** `electron/tsconfig.json`、少量源码类型修复、`.github/workflows/margin-gates.yml`、`scripts/margin/run-gates.mjs`、相关测试。
- **预期收益：** 之后每张票的回归能被类型和行为测试发现。
- **风险：** 类型修复可能顺带改变空值行为；CI 时间增加。
- **验证方法：** 门禁与 macOS CI；`cargo test` 在 CI 实际执行并计数。
- **预估批次：** 3。
- **需要决策：** 是否授权修改 CI 工作流；Windows 是否作为本机门禁目标（当前 CI 门禁在 macOS，Windows 验收已延后）。

### REF-10 删除死路径

- **问题与证据：** [疑似死代码](#疑似死代码) 表。屏幕上下文、细化、冷却等分支让热点文件里的控制流看起来比实际复杂。
- **方案：**
  - A（推荐）：按链路整条删除，每批一条链：①屏幕上下文与未使用的组装字段；②细化、冷却、旧聊天通道、旧事件；③自定义笔记、知识模式参数、零散未引用符号。数据库表、迁移步骤和已存字段保留。
  - B：只标注弃用。理解成本不降。
- **涉及文件：** 见死代码表；`retired-check` 清单可加相应条目。
- **预期收益：** REF-01、04、05 的改动面变小。
- **风险：** 文本检索漏掉动态访问；删仅测试覆盖的代码时误删唯一的行为测试（R22）。
- **验证方法：** 全门禁；每条链删除前再检索一次通道名与键名；保留测试所覆盖行为的替代用例。
- **预估批次：** 3。
- **需要决策：** `gemini-chat` 的图片路径校验测试改挂 `gemini-chat-stream` 是否可接受；`PRACTICE` 或未来功能是否需要屏幕上下文占位（默认删除）。

### REF-11 会议使用记录的类型与旧格式解码

- **问题与证据：** 写入端 `SessionTracker.pushUsage(entry: any)`（`SessionTracker.ts:563`）没有类型。`DatabaseManager.ts` 写入时（约 403 行起）按 `items`、数组形态的 `answer` 等多种形状拼 `metadata_json`，读出时（约 528 行起）再反向重建 `items`、生成信息和 `displayQuestion`。消费端 `MeetingDetails.tsx:33` 与 `pdfGenerator.ts:16` 各自手写一份相同的 `usage` 形状。相关修复：`7d91e678f`（保存后 Retry 关联）、`4fccb66f5`（导出显示的问题）。展示规则已共用 `src/lib/meetingUsageExport.mjs`，本票不动它。
- **方案：**
  - A（推荐）：在数据库边界提出一对编码、解码函数，区分新写入的规范记录、历史磁盘行和读出的界面记录三种类型；详情页和 PDF 引用读出类型，删掉两份手写形状。不改表，不重写已有数据。
  - B：只给 `pushUsage` 加类型。写入端有约束，读出端仍是三份。
- **涉及文件：** `electron/SessionTracker.ts`、`electron/db/DatabaseManager.ts`、`src/components/MeetingDetails.tsx`、`src/utils/pdfGenerator.ts`、`src/types/generationMetadata.ts`、对应测试。
- **预期收益：** 新增一种使用记录字段时只改编解码一处；旧数据兼容规则集中、可单测。
- **风险：** `metadata_json` 有空值、裸数组、对象三种历史形状，旧记录可能缺 `entryPoint`；用户自己输入的 “Recap Meeting” 不能因文本相同被当成动作标签。
- **验证方法：** 先为三种历史形状写编解码往返测试；扩展 `tests/margin/meeting-storage.test.mjs` 的真实 SQLite 往返，并对照历史页和 PDF 输出。
- **预估批次：** 2。
- **需要决策：** 无产品决策。`practice-mode` 分支也改了 `DatabaseManager.ts`，与 REF-01 等同样要先定先后。

## 建议执行顺序与总体决策

分数反映哪里最值得改，执行顺序还要看依赖：

1. REF-09 批次 1（`strict`）与 REF-10：便宜，缩小后续改动面。
2. REF-07、REF-08：独立，与热点重叠少。
3. REF-05 → REF-01 → REF-03。
4. REF-02、REF-04、REF-06、REF-11（REF-11 与练习模式分支重叠在 `DatabaseManager.ts`）。

需要先定的事：

1. **与练习模式的先后。** `origin/codex/practice-mode`（`3bb3ae071`，比主线多 16 个提交、少 4 个）改了 `main.ts`、`NativelyInterface.tsx`、`preload.ts`、`ipcHandlers.ts`、`LLMHelper.ts`、`SettingsManager.ts`、`DatabaseManager.ts` 等；主线 wayfinder 仍写“未开始”。建议先决定该分支是否合并，再动 REF-01、02、03、04、06、08；REF-07、REF-09 批次 1 不与它重叠。`PRACTICE` 在首发关键路径上。
2. **是否在首发前做重构。** 建议首发前只做 REF-09 批次 1、REF-10 和缺陷 B-01，其余排到练习模式之后。
3. **B-01、B-02 是否单独立缺陷票。**
4. 各票“需要决策”项。

## 与独立审计的交叉核对

2026-12-02 用 Codex（`gpt-6.2-astra`，high）在同一基线 `b3303bbf0` 上做了一次独立审计，它没有读取本文。它的沙箱不能写 `.git`，所以只有静态分析，没有跑门禁和测试，也没有提交；原文保存在仓库外。它给出 7 张票（CRF-01 至 CRF-07），与本文的对应关系：

| 独立审计 | 本文 | 说明 |
| --- | --- | --- |
| CRF-01 统一回答终态的历史写入 | REF-01、REF-05 | 范围更窄：只统一写使用记录的入口，3 批 |
| CRF-02 会议结束流程交给可实例化的生命周期对象 | REF-03 | 指出测试夹具从源码提取方法拼类，无法验证生产接线 |
| CRF-03 集中快捷动作的并发收尾 | REF-02、REF-05 | 只提取开始、异常归属和结束逻辑 |
| CRF-04 用同一份公共类型检查 preload | REF-08 | 成员计数等数据已补入 REF-08 |
| CRF-05 复用设置的事务写入原语 | REF-06 | 可作为 REF-06 的第一批，1 批 |
| CRF-06 会议使用记录的写入类型与旧格式解码 | REF-11 | 本文原先没有，已补为 REF-11 |
| CRF-07 移除服务回指 `main` 的两条依赖 | REF-03 批次 4 | 一致 |

两份审计独立指出的热点相同：`ipcHandlers.ts`、`main.ts`、`NativelyInterface.tsx`、`preload.ts`，以及 `KeybindManager`、`StealthKeyboardManager` 对 `main` 的回指。本文的 REF-04、REF-07、REF-09、REF-10 在独立审计中没有对应票（它把死代码只列为疑似）。执行时，若某张 REF 票的首批改动面过大，可以先按对应 CRF 票的窄范围做。

## 本次没做

- 没有改源码，没有开始重构。
- 没有在 macOS 上运行任何东西，没有调用真实服务或设备。
- 没有修复基线失败；除安装依赖、复制 Electron 二进制和生成构建产物（均被 `.gitignore` 忽略）外，工作树只新增文档与日志。
- 各票“预估批次”是估计，没有做实现试验。
- Rust 模块只看了接口与测试分布，没有逐文件审查。
- `ScreenshotHelper`、`services/proxy`、`HelpSettings` 内容没有逐行审查。
