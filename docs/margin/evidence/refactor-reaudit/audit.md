# Margin 架构复审 · 2026-12-12

复审分支 `codex/refactor-reaudit`，审计时的 HEAD 与当时的 `origin/main` 均为 `396e73dba846cf121636be0c4a52df86af46fde3`。对照 [11 月审计](../refactor-audit/audit.md) 的 `b3303bbf0593c675811b8b9981bdef963d54a54b` 和 [12 月审查](../PRERELEASE-FIXES/architecture-review-2026-12-12.md) 的正文编号。路径相对仓库根，行号均指审计基线。

**建议首发后先完成 REF-09 剩余护栏，再固定 REF-08 边界。** 10 张未完票中 5 张仍成立、5 张需调范围，无整票失效。12 月审查第 04–12 项中，第 11 项归 REF-08，其他 8 项继续沿用原编号。只新增两票，均待确认。REF-12 有明确的选择失败路径，REF-13 证明回执会碰撞，真实迟到概率未知。首发范围、原票状态和用户已定顺序均未擅改。

Windows 本机两套类型检查和标准构建均通过。**普通单测 1,398 通过、12 失败、2 跳过**，失败均与创建符号链接时的 `EPERM` 有关。完整本地门禁未通过。见[验证基线](#验证基线)。本报告记录候选与排期建议，不授权实施。

## 架构地图变化

先读工程规则、架构及进度背景，暂留两份文档中的旧票与排序，独立扫描依赖、状态、契约、调用链和历史，再回看原审计、PLAN 票面及 Wayfinder 的决定。未从上游取材。架构文档是目标描述，以下以可达代码为准。

| 边界 | 从旧基线到 HEAD | 目前由谁负责 |
| --- | --- | --- |
| 启动与会话 | 新增演示、彩排及练习标记，`5e2b24aa6`、`e7dc8449d`。不再等待练习分支 | `electron/main.ts:1482–1565,1654–1683` 装卸练习来源、驱动会议和复位。启动排序由 `electron/audio/meetingLifecycleQueue.ts:11–37` 控制。演示用 `electron/practice/PracticeSession.ts:25–47` 替换 STT、回答和图片，彩排由 `RehearsalPacer.ts` 决定时机，浮窗朗读 |
| 输入与生成 | `2dc312b6b` 移除旧屏幕上下文等路径。Local Context 上限和缓存、网关图片默认值已变 | `electron/ipc/speechActions.ts` 和 `audio/MeetingSttSession.ts` 冻结语音，`services/WrittenExamMode.ts` 管定时帧，IPC 仍串接消费与抢占。`electron/LLMHelper.ts:185–197,222–287` 建任务、检查授权与记录缓存，`electron/llm/generateOnce.ts:105,127–151` 区分剧本及协议，`src/types/modelImageSupport.ts:9–36` 区分官方能力与用户关闭的网关绑定 |
| 持久化 | SQLite `user_version` 17 → 18。`meetings.practice` 为 INTEGER，默认 0。历史自定义笔记等建表迁移仍在 | `electron/db/DatabaseManager.ts:231–256,297–304,317–344,453,524`。原表无需删列。运行中由 `SessionTracker` 收集，`MeetingPersistence.ts:33–91` 在 reset 前取元数据。会议标记与每条回答的 `metadata_json` 分开 |
| 配置与窗口 | 主进程严格类型已开，三个辅助窗口已收紧打包判断，Windows 文件导入有 `electron/services/regularFileOpen.ts:17`。开发覆盖新增剧本入口 `electron/margin/devOverrides.ts:58–69` | `electron/services/CredentialsManager.ts:610–665` 加密读写 `credentials.enc`，`SettingsManager.ts:43–44,104–148` 管 `settings.json` 和练习期间的内存覆盖。主题、快捷键、本地资料、提示词仍各自存储，不能按同一种失败策略迁移 |
| 原生及构建 | `native-module/src` 两基线无差异。Windows CI 增加普通单测，正式身份仍只准 CI 构建 | `native-module/src/lib.rs:115–154,337–408` 暴露采集，`electron/audio/nativeModuleLoader.ts:37–43,72` 有手写接口及加载校验。与 `native-module/index.d.ts` 的对应关系另核对，IPC 类型检查不能覆盖 N-API |

### 规模、热点与依赖

两次均用 `git ls-tree -r` 枚举、`git cat-file --batch` 读 blob。只计下列目录下 ts、tsx、js、mjs、cjs、rs，去掉声明、`__tests__`、`tests` 目录、`.test.`，末行无换行也计一行。Rust 包括未接入模块树的文件。旧报告的组件跨度与整文件行数分开比较。

| 生产源 | b3303bbf0 文件 / 行 | HEAD 文件 / 行 |
| --- | ---: | ---: |
| `electron/` | 105 / 26,845 | 110 / 27,111 |
| `src/` | 98 / 18,912 | 100 / 19,124 |
| `native-module/src/` | 15 / 4,496 | 15 / 4,496 |

热度窗口为 `git log -100 --no-merges --format=::%s --name-only -- electron src native-module/src`，含测试改动的提交也入样，按当前路径计次，不跟随更名。标题以 `fix` 单词开头的有 50 次，作为修复代理指标。分支点是 TypeScript AST 中 if、case、三元、catch 和循环节点之和，衡量阅读负担，不等同圈复杂度或缺陷数。

| 文件 | 旧行 → 现行 | 分支点 | 触及 / fix |
| --- | ---: | ---: | ---: |
| `electron/ipcHandlers.ts` | 2168 → 2085 | 271 | 25 / 13 |
| `electron/main.ts` | 2770 → 2837 | 358 | 17 / 6 |
| `src/components/NativelyInterface.tsx` | 4611 → 4620 | 460 | 16 / 6 |
| `electron/preload.ts` | 1206 → 1223 | 29 | 16 / 5 |
| `electron/IntelligenceEngine.ts` | 959 → 886 | 98 | 14 / 8 |
| `electron/LLMHelper.ts` | 1029 → 1050 | 181 | 14 / 2 |
| `src/components/SettingsOverlay.tsx` | 2165 → 2165 | 193 | 9 / 3 |

`src/i18n.zh.ts` 28 / 13，但主要是字典更新。反过来 `src/utils/pdfGenerator.ts` 仅 169 行却有 8 / 7，`4fccb66f5`、`305886267` 都涉及用户看到的问题或标签，支持先做 REF-11。练习修复 `8202d4ce1`（预热）、`957bb9772`（回声）、`22463349d`（切笔试）说明生命周期边界应单独验证。

**依赖图。** 对 210 个 JS/TS 源用 TypeScript 转成 CommonJS 后取字面量本地依赖，解析相对路径、`@/` 与 `@hooks/`，按双向可达分组。含延迟加载，未解析计算路径、打包器改写和事件回调。发现一组 7 文件的潜在运行时环。它描述可达边，不能证明初始化期间必然重入。

- `electron/main.ts` 引用四个窗口辅助类及两个服务。四个窗口为 `WindowHelper.ts`、`SettingsWindowHelper.ts`、`ModelSelectorWindowHelper.ts`、`CropperWindowHelper.ts`，经服务返回 main。真正的反向边是 `electron/services/KeybindManager.ts:462`、`StealthKeyboardManager.ts:224` 的延迟 `require('../main')`。旧报告的 9 文件口径含类型边。`ipcHandlers.ts:15`、`ProcessingHelper.ts:3`、`WindowHelper.ts:3` 的 AppState 导入在转译中消失。生产 Electron 源的相对路径字面量 require 仍为 72 处，其中 IPC 39、main 13。
- 跨目录共享仍是双向的。`electron/services/mainStrings.ts:1` 取 `src/i18n.zh.ts`，`electron/preload.ts:8` 取 `src/lib/directAssistAnswerState`，`src/logging.ts:1–2` 和 `src/components/NativelyInterface.tsx:29` 反向取主进程纯工具。保留纯函数复用，禁止这些共享叶子引入 Electron 运行时。目录交叉本身不足以单开搬迁票。
- 删除检验。去掉 `electron/IntelligenceManager.ts:256–264` 会把两种 reset 的顺序散给调用方，去掉 `electron/ProcessingHelper.ts:50–86` 会散开配置恢复及重新初始化。保留这两处行为，减少经 getter 穿透。无消费者的 Provider 包裹可以直接删。无运行时入边也可能是入口或类型，例如 `electron/services/context/ContextPacket.ts:3` 由 `PromptAssembler.ts:6,27` 作类型使用。

### 对外契约复算

`scripts/margin/ipc-channel-check.mjs:17–31` 的字面量口径为调用 137、处理 142、正向缺口 0。反向差集是 clarify、code-hint、follow-up、follow-up-questions、recap 五个 `generate-*` 通道，都经 `electron/preload.ts:512,791–797` 动态 invoke。旧 `gemini-chat` 孤立处理器已去掉，流式入口仍在。这里不计所有事件订阅。

`scripts/margin/preload-contract-check.mjs` 的逐行扫描报告声明 200、提供 207、缺失 0。另按 TypeScript AST 只数顶层成员，`electron/preload.ts:58` 的接口 181 名，`:520–1223` 的桥接对象 201 名，`src/types/electron.d.ts:14` 有 200 项、199 个不同名字（`toggleSettingsWindow` 在 84、226 重复）。实现比 preload 接口多 20 名，如 `deleteMeeting`；比渲染声明多 `updateContentDimensionsCentered` 和 `testInjectTranscript`。行扫描不能验证参数、返回值、事件载荷或多余成员。

## 原票复审

表中批次仅为工作量建议。沿用[原票的详细方案](../refactor-audit/audit.md#重构票)，以下修正范围与验收。163 个普通测试文件中字面含 `main.ts`、`ipcHandlers.ts`、`NativelyInterface.tsx`、`preload.ts` 的分别为 35、24、14、7 个。这个计数包含转译执行，不能据此认定全是字符串断言。按 R22 先有等价行为覆盖。

| 票 | 结论 | HEAD 证据与执行边界 |
| --- | --- | --- |
| REF-01 | 部分成立需调整范围 | `electron/ipcHandlers.ts:51–2085` 仍为 2035 行函数，使用 49 个 AppState 成员，108–110、416–417 回填五个回调。笔试接线 378–458，流处理器 461–700 共 240 行。练习已合入，删掉等待分支的前提。4 批沿用，先固化演示不截真屏、手动抢占、自动帧只消费一次和迟到终态不串窗，归属校验留在 IPC。 |
| REF-02 | 仍成立 | `src/components/NativelyInterface.tsx:405–4618` 组件 4214 行，整文件 36 次 useState、45 次 useRef、46 次 useEffect、113 处 window.electronAPI。动作 1946–2180，口述 2319 起，快捷键表 3166、3206。4 批保留。按架构约定仅在改回答入口时把 439 的 isProcessing 对齐 owner/requestId，验证重试与抢占。朗读、手动录音、笔试调度分开。 |
| REF-03 | 部分成立需调整范围 | `electron/main.ts:725–906` 的工厂含剧本强转，912–1120 两组看门狗，`electron/audio/MeetingAudioPipeline.ts:335` 保存清理函数。保留两路各自的零填充和设备逻辑。4 批中去掉重新收紧 isDev，`electron/{WindowHelper:16,SettingsWindowHelper:6,ModelSelectorWindowHelper:5,CropperWindowHelper:5}.ts` 均已排除打包环境。先断上述两条回指，再按工厂、监测、窗口与截图拆，覆盖预热到演示、退出和恢复。 |
| REF-04 | 部分成立需调整范围 | `electron/LLMHelper.ts:344–360,626–636,936–946` 仍有范围推断、别名和 9 个位置参数。官方地址在 `electron/llm/llmTarget.ts:7–10` 与 `src/types/modelCapabilities.ts:11–14` 重复。默认值已有 `src/types/llmTarget.ts:55–63`，`electron/IntelligenceManager.ts:21` 的同值导出未见生产消费者，先核对再删。3 批只收同义规则，保留精确能力与前缀预算的区别。模拟请求比较撤权、缓存断点和网关图片绑定，未证实泄露。 |
| REF-05 | 部分成立需调整范围 | `electron/IntelligenceEngine.ts:331–494,504–565,577–636,648–705,717–774,790–860` 重复维护 generationId、分片和终态。先做六模式行为矩阵再提公共执行器，共 2 批。不能一概视为纯提示词表。341–355 有 AnswerLLM 非流式后备分支（正常初始化可达性待证），`electron/llm/RecapLLM.ts:20–47` 的压缩、截断和流式语义不同，`WhatToAnswerLLM.ts:99–119` 负责编排。保留追问列表记账、代码提示事件和异常差异。 |
| REF-06 | 仍成立 | `electron/services/SettingsManager.ts:65–93,123–148,182–190` 四处候选写入与吞错旧写法并存。58–61 通用 set 先改内存，`electron/main.ts:2362` 用于日志。练习覆盖 104–125 不落盘。Groq 默认转写模型在 `electron/audio/RestSTT.ts:37`、`electron/services/CredentialsManager.ts:208`、`src/components/SettingsOverlay.tsx:816` 重复。3 批按偏好、服务商、写入机制收拢，注入 rename 失败，保留调用方错误语义，不迁移凭据或代定 SETTINGS-SLIM。 |
| REF-07 | 仍成立 | `electron/audio/RestSTT.ts:312,544`、`OpenAIStreamingSTT.ts:1070,1119,1248` 各做上传、补齐和 WAV，`electron/ipcHandlers.ts:1312,1400–1434` 另造测试帧。2 批先共享纯编码再统一封口记账，复用 `restBatches.ts`。按 `electron/main.ts:753–775` 生产仅 Groq 构造 RestSTT，先查测试再删旧分支。保留术语、回声、WS 降级和自定义地址，双路测尾段只交一次。 |
| REF-08 | 部分成立需调整范围 | 见上方 AST 差异与下表 11。先为启动种类及队列加一批，再做共享声明、实现与双向门禁、过滤状态，共 4 批。移除 `as ElectronAPI`，把测试扩展隔开，覆盖动态调用、参数及回调载荷；`NativelyInterface.tsx:994,1018` 的窗口尺寸调用必须继续可用。N-API 另验。 |
| REF-09 | 仍成立 | 只剩 2、3 批。`electron/tsconfig.json:8` 已 strict。Rust 源实际有 25 个字面 `#[test]`，不等于任一平台执行数。`.github/workflows/windows-compile.yml:80–88` 仅直接编译 loopback 和 capture_tail（10+2），`margin-gates.yml:75,115` 未跑 cargo test，须在收集原生产物后追加。Windows 普通测试已有 taskkill（`scripts/margin/run-gates.mjs:118–125`），仍查 27、51–53 的 .bin 启动、253–259 的其他步骤进程树及 `gate-evidence.mjs:120` 跳过策略。本次未复现旧全门禁的全部失败。 |
| REF-11 | 仍成立 | `electron/SessionTracker.ts:564` 仍接收 any，`electron/db/DatabaseManager.ts:375–395,488–511` 分别编码和解码，`src/components/MeetingDetails.tsx:34`、`src/utils/pdfGenerator.ts:16` 重写 usage 类型。2 批先测 null、裸数组、对象及缺 entryPoint，再共享读出类型。保留 `src/lib/meetingUsageExport.mjs` 的展示职责，用 SQLite、历史页和 PDF 对照 displayQuestion、Retry 与练习标记，不改表。 |

REF-10 已完成（`2dc312b6b`，合入 `6d931c3ca`），不重开。旧屏幕服务、旧 llm/types 等已移除，保留历史建表与练习测试钩子符合既定边界。REF-09 第 1 批合入 `eeb95f362`，旧版 16 个诊断不再是当前待办。

## 12 月审查复核

编号按原文小节，末尾排序表的行号不作票号。04–10、12 没有独立 PLAN 条目，沿用原编号排入下文，不重复开 REF 票。

| 项 | 结论 | 现状、处理及验收 |
| --- | --- | --- |
| 04 Rust 孤立文件 | 仍成立 | `native-module/src/lib.rs:15–25` 未接入 vad、resampler，全树未见其他 mod、path 或 include 接入。`resampler.rs:2` 独用 `native-module/Cargo.toml:17` 的 rubato。`audio_config.rs:4–29` 旧常量只命中本文件及 vad。删前保留 `silence_suppression.rs:168,312` 和实际采样率链，核对两平台编译、测试、锁及许可。 |
| 05 Cargo 依赖 | 部分成立需调整范围 | `native-module/Cargo.toml:16,18,31–32,39,44` 的 once_cell、rand、objc2-app-kit、objc2-foundation、core-graphics、windows 0.52 未见直接 crate 使用。检查 `src/speaker/mod.rs:22–31` 可见 windows 为本地模块，`src/keyboard_tap.rs:517–539` 为 FFI（均相对 native-module）。无引用不足以排除链接和 feature 影响。按平台逐项核对 cargo tree、链接、导出与锁，不能连带清传递依赖。 |
| 06 React Query 与插件 | 仍成立 | `src/App.tsx:2,18,229–234,247–252,263–279,314–334` 仅创建和包裹，未见查询消费者。两个 vite-plugin-electron 包只见 `package.json:166–167`，React Query 在 177，`vite.config.mts:1–6,16` 未启用这两插件。删除后没有缓存编排向外转移。锁、许可、各窗口启动与渲染构建一起验。 |
| 07 只写状态 | 仍成立 | `src/components/ui/ChannelCard.tsx:38,45–46` 丢弃读值仍设定时器；`src/components/settings/AIProvidersSettings.tsx:32,113,125` 同样丢弃。先改 `electron/margin/__tests__/credentialTransactions.test.mjs:1388,1420,1432,1508` 注视 setter 的断言，验证输入保留、成功清空、错误及凭据，再删状态，保留剪贴板写入。 |
| 08 Groq 回答 | 部分成立需调整范围 | `src/types/llmTarget.ts:4,57–63` 区分候选与旧预设，`electron/llm/llmTarget.ts:130,144` 和 `electron/ipcHandlers.ts:1471` 已拒绝回答，1492 仍读旧 Key。`electron/LLMHelper.ts:183,318,420,558`、`electron/services/RateLimiter.ts:119`、`electron/llm/generateOnce.ts:4,13` 尚有客户端、计时及类型。运行期清理随 REF-04 的目标整理，另验旧配置读回与拒绝提示，保留 `ipcHandlers.ts:1241–1276,1428–1434` 的真实 Groq 转写。 |
| 09 提示词元数据 | 仍成立 | `electron/services/context/TrustLevels.ts:37–54,73–87` 的检测器未见外部调用，`PromptAssembler.ts:173–182` 填写 evidenceRefs，92–140 的裁剪依赖整体预算，`electron/llm/WhatToAnswerLLM.ts:119` 实际消费 userMessage。只删无读者字段和检测器，保留信任顺序、预算、授权；对比模拟请求逐字节一致。 |
| 10 Electron 构建入口 | 部分成立需调整范围 | `scripts/build-electron.js:16–49` 枚举 110 个非声明 TS 入口，各自 bundle 并产 map。`package.json:4,29–37` 从 bootstrap 启动并纳入 dist-electron，`electron/WindowHelper.ts:222,329` 另取 preload，`scripts/margin/collect-licenses.mjs:128` 扫产物。先量干净构建的包内容、映射和许可，再分离测试与发行入口。旧 106 个 JS / 193.6 MiB 与本次本地构建产物均不可当作当前发行体积。 |
| 11 会议种类 | 应与 REF-08 合并 | `src/App.tsx:158,182` 发启动意图，`electron/preload.ts:225,818`、`src/types/electron.d.ts:162`、`electron/ipcHandlers.ts:1675` 仍接受 any。`electron/main.ts:1519–1525,1550–1551` 认字符串，`electron/SessionTracker.ts:126` 透传，`electron/MeetingPersistence.ts:76,91` 认 true。队列 `electron/audio/meetingLifecycleQueue.ts:20–23` 只看 active。用区分真实、演示、彩排的启动类型，记录标志仅内部派生。同种幂等，异种并发明确拒绝或串行，需确认策略。正常 UI 未见传 true。 |
| 12 依赖与门禁 | 部分成立需调整范围 | 12A、B、C 触及不同交付环节，分开验收，见下。12C 与 REF-09 共用门禁变更，12A 先于 06，12B 先于构建裁剪。 |

- **12A**　`src/components/NativelyInterface.tsx:76`、`scripts/build-electron.js:8`、`scripts/margin/package-check.cjs:158`、`tests/margin/launch-app.mjs:11` 直接使用 dompurify、esbuild、@electron/asar、playwright。根清单未直列这四个包。按 `package-lock.json` 的 packages 逆查，分别由 jspdf 可选依赖、vite、app-builder-lib 等、@playwright/test 带入。现锁版本为 3.4.4、0.21.5、3.4.1、1.60.0。显式声明并验证干净安装、清洗与构建，不借机升级。
- **12B**　`.github/workflows/margin-release.yml:225–226`、`margin-test-release.yml:51–52` 先 build-native 再 setup:native，`scripts/margin/setup-native.mjs:67` 再构建。先在测试发布验证只构建一次，再改正式流程。`windows-compile.yml:75–98,128–135` 首次构建及 Electron 准备支撑原生加载和单测，保留这些前置条件。
- **12C**　`scripts/margin/gate-evidence.mjs:42–49` 五套下限 24、4、4、2、16，`electron/margin/__tests__/gateEvidence.test.mjs:33–40,52–83` 和 `package.json:23–24` 重复维护数量或旧入口，`run-gates.mjs:36–75` 才是实际运行集。由登记表生成正例，保留独立数源码用例和缺失、少跑、跳过、取消负例。勿让检查与夹具从同一错误同时得出通过。

## 新票

### REF-12

**会中模型选择只显示主进程确认的结果** · 待确认，优先级高，1 批。直接影响用户判断下一次回答使用哪个目标。

- **问题与证据。** `src/utils/answerModelOptions.ts:25–42` 列出已保存候选，包含可作备用的模型。`src/components/ModelSelectorWindow.tsx:20,54–58,72–86,110–118` 点击即改勾选和 cached-current-model，只 catch 拒绝的 Promise。`electron/LLMHelper.ts:566–568,626–637` 在修改前拒绝主备相同，`electron/ipcHandlers.ts:1563–1578` 捕获后正常返回 `{success:false}`，不发成功事件也不隐藏窗口。于是主进程仍为 A，界面可显示 B。不是说请求实际发给了 B。
- **证据强度。** 隔离探针转译现有 handleSelectFn，给 setModel 一个兑现为失败的 Promise，初值 A，点击 B 后等待下一轮事件循环，setter 与缓存都为 B。调用方行为已复现。没有实机点击，实际持续时间取决于下一次 focus 或广播。`src/components/NativelyInterface.tsx:803–815` 挂载也写默认模型并忽略失败，作为同一状态边界核查。
- **建议与备选。** 主进程保留唯一运行时选择，复用 `electron/ipcHandlers.ts:1007–1016` 的查询和 `electron/main.ts:637–645` 的广播。选择中只标待处理，成功按已确认的规范 ID 更新显示及缓存，失败或异常保持旧值并提示，必要时重读。过期查询不得覆盖新广播。备选为乐观显示加序号回滚，要处理连续点击和跨窗变更，成本更高。用现有 IPC 即可，不新建全局模型仓库。
- **文件与边界。** 改选择窗和浮窗的消费逻辑，测试参考 `electron/audio/__tests__/ModelChangedTargeting.test.mjs` 并补渲染行为。默认模型持久化、候选解析、备用规则与推理强度不合并。REF-04 管目标定义，REF-06 管持久化，本票管命令失败后两窗的可见结果。
- **收益、风险与验收。** 避免错误勾选进入下次启动缓存。防止广播先于返回、窗口已隐藏或旧查询迟到造成回跳。隔离测试覆盖 A→备用 B 被拒、IPC 抛错、成功规范化、连续点击、重新聚焦，断言勾选、缓存、浮窗和下一次模拟生成目标一致。先让失败用例在旧实现上变红。**待决**为拒绝时的提示位置，建议留在选择窗且不改候选列表。

### REF-13

**把彩排朗读回执绑定到具体会话** · 待确认，优先级中，1 批。碰撞在模块级可复现，用户遇到的概率未知。

- **问题与证据。** `electron/practice/PracticeSession.ts:34–40` 每场新建 pacer。`electron/practice/RehearsalPacer.ts:48,65–74,165–168` 从 0 递增，仅匹配阶段、当前行和播放号。相同剧本两场首句均可为 `(q1,1)`。`src/components/NativelyInterface.tsx:931–952` 取消后的声音加载回调、onend 或 onerror 仍可能回报。`electron/ipcHandlers.ts:354–355` 校验类型，`electron/main.ts:1509–1516` 把回执交给**当前** pacer。若旧回执延迟到下一场相同行播放时，新场可提前进入等待或结束。
- **证据强度。** 用真实转译后的 RehearsalPacer、单行合成剧本和可控计时器。启动 A，取首句回执并停止，再启动 B。B 收到 `(q1,99)` 无动作，收到 A 的 `(q1,1)` 即发 `script-finished`。现有 `electron/audio/__tests__/RehearsalPacer.test.mjs:280–293` 测的是同场取消重播。未证明系统语音会跨过下一场 2.5 秒首句延时才送达，真实发生属推断。
- **建议与备选。** 在主进程分配每场唯一的临时标识，speak 和完成回执带同一标识，切场即失效；同场仍由 pacer 核对行和播放号。备选为主进程签发一次性播放 ID 并映射到当前 pacer，少传一项但要保证取消、超时后清理。只在渲染层忽略取消无法排除已发出的回执。
- **涉及文件。** 上述主进程、浮窗和测试，另有 `src/types/practice.ts:6–8`、`electron/preload.ts:293–294,576–579` 及 REF-08 合一后的桥接声明（现 `src/types/electron.d.ts:62–63`）。无需写入 SQLite。12 月审查第 11 项处理启动意图，本票处理已经开始后的异步回执。
- **收益、风险与验收。** 隔离旧回执，避免误报剧本结束或提前推进。风险是新回执被误拒后只能等待超时。用两个实例接真实分发入口，交叉送旧、新、重复、暂停重播、切笔试、超时、结束后回执，断言旧回执无效且新回执只推进一次，保留演示零出站测试。**待决**为采用会话标识还是全局播放 ID，建议前者，不改彩排节奏。

## 首发后执行顺序

[12 月 10 日的决定](../../../wayfinder.md#waiting)仍是已批准的相对顺序。下列为复审建议，保持十张旧票先后，每票独立分支。12 月项目沿用小节号，同行不表示混在一次提交。新票和调整须确认，首发前不追加重构。

| 顺位 | 工作 | 依赖与退出条件 |
| --- | --- | --- |
| 1 | REF-09 第 2、3 批，随第 3 批处理 12C | 先补 Rust 执行证据、Windows 进程与用例登记。区分缺运行依赖和代码断言失败。 |
| 2 | REF-08（含 11）→ REF-12 → REF-13 | 先定启动、调用返回及事件契约，再修两处可观察状态。12 可用现有接口独立做，13 应复用统一后的声明。 |
| 3 | REF-11 → 07 → 09 → REF-05 | 先锁住历史、PDF 和失败显示，再移除无读者状态与元数据。用模式矩阵守住执行器的历史写入、取消及终态。 |
| 4 | REF-01 → REF-07 → REF-03 | 先确定 IPC 调用边界，再收拢 REST 尾段，最后改主进程工厂、采集及窗口接线，避免同时重写链路两端。 |
| 5 | REF-02 → REF-04（含 08 的回答清理）→ REF-06 | 在主进程事件稳定后迁浮窗，随后比对请求体和旧配置读回。Groq 转写仍须可用。 |
| 6 | 12A → 06 → 04 → 05 → 12B → 10 | 交付链单独排。先补直接依赖，再删无消费者依赖。Rust 清理须等第 1 步并分别过双平台。先消除重复构建，再量发行入口收益，无法证明收益时停在测量。 |

第 6 组的 12A、06 只依赖干净安装和可运行门禁，可在第 1 组后提前安排。最后放置是为减少锁文件、许可及发布工作流对行为复审的干扰。每批先补行为验证，再移除重复路径；执行期按 PLAN R6、R17、R18、R22，真实服务及设备仍受 R7 约束。

## 验证基线

**复审文档已由主线程提交为 `dacf37622`。** 本次在该提交补跑，上一轮受沙箱限制的本地构建和补测结果作废。复审基线 `396e73dba` 的 [#306](https://github.com/xbz123/AI-for-AI-Interview-Tests/actions/runs/48949647644) 为 skipped。其父提交 `6ab9e8ca7` 的 [#305 · 48947720087](https://github.com/xbz123/AI-for-AI-Interview-Tests/actions/runs/48947720087) 在 macOS 15 上通过，含原生准备、完整门禁和必跑项检查。两次 `gh run view` 均退出 0。`git diff --name-only 6ab9e8ca7 dacf37622` 仅列出 5 份文档和证据文件。该 CI 可对照同一份代码，不能替代 Windows 本机验证。

**本地环境。** Windows x64，仅在当前进程把 `%LOCALAPPDATA%\margin-tools\node-v26.0.0-win-x64` 放在 PATH 首位。Node 26.0.0，TypeScript 5.9.3，Vite 5.4.21，`MARGIN_APP_VARIANT=local`。两份 `package-lock.json` 的 SHA-256 相同，工作树通过 `node_modules` 目录联接复用主检出依赖和已有 Electron。未安装、重建或下载依赖。测试走 R6 隔离守卫，未模拟 CI、构建正式身份、更新快照、自动修复或调用付费服务。

| 命令 | 退出码 | 结果 |
| --- | ---: | --- |
| `node scripts/margin/isolation/run-node.mjs node_modules/typescript/bin/tsc --noEmit -p .` | 0 | 渲染层无诊断 |
| `node scripts/margin/isolation/run-node.mjs node_modules/typescript/bin/tsc -p electron/tsconfig.json --noEmit` | 0 | 主进程无诊断 |
| `node scripts/build-electron.js` | 0 | 从无旧产物的工作树构建，生成 110 个 JS，身份文件为 `local` |
| `node node_modules/vite/bin/vite.js build` | 0 | 生成 `dist/index.html`，供后续 Electron 测试使用 |
| `node scripts/margin/run-gates.mjs --only tests --out .reaudit-tmp/gates` | 1 | 163 文件，1,412 项，1,398 通过、12 失败、2 跳过 |
| `node scripts/margin/run-gates.mjs --out .reaudit-tmp/full` | 1 | 108 秒，16 步中 6 通过、10 失败。普通单测结果与上行完全一致 |
| `node scripts/margin/run-gates.mjs --only regression,storage,practice-demo,startup,outbound-renderer --out .reaudit-tmp/short` | 1 | 只缩短 TEMP/TMP 的路径写法，分步结果见下表 |

**普通单测。** 两轮均有 158 个文件通过，5 个文件失败，无未完成文件、守卫拦截或未解释退出。[逐文件结果](unit-results.json) 的 `gates` 和 `full` 分别取自两轮的 `summary.json`、`tests.files.json`，只统计各自的 `tests` 步，不累加。`failedFiles` 依次列出路径、退出码、总数、通过数、失败数、守卫拦截。

12 个失败名称与[此前的 Windows 记录](../PRERELEASE-FIXES/gates/test-failures.txt)逐项相同。11 项创建合成符号链接时报 `EPERM`，另 1 项是 `licenseInventory` 第 15 项随子测试失败。按文件计，`appIdentity` 2 项、`licenseInventory` 3 项、`ImagePathValidation` 5 项、`LocalContext` 和 `PromptSkillConsumerChain` 各 1 项。跳过的是 macOS 的 `iconutil` 和 POSIX 的 `chmod` 用例。`RehearsalPacer` 现有 18 项全过，未覆盖 REF-13 的跨场迟到回执。

**完整门禁。** `clean-dist`、`build-electron`、`retired`、`preload-contract`、`ipc-channels`、`diff-check` 均退出 0。Windows 直接启动 `.bin/vite` 和 `.bin/tsc` 报 `spawn ENOENT`，`vite-build`、`tsc-renderer`、`tsc-electron` 的退出码均为 `null`。上表直接调用 Node 的三项已通过，门禁内仍按启动失败计。`guard-selftest` 退出 1，14 通过、1 失败、1 跳过，缺少 `index.win32-x64-msvc.node` 及备用包 `natively-audio-win32-x64-msvc`。

**Electron 分步复核。** 首轮 TEMP/TMP 为工作树内 `.reaudit-tmp` 的绝对路径，启动冒烟的隔离 `userData` 路径已有 255 个字符。下列五步均退出 1，共 49 项失败、1 项跳过。失败日志均有 Chromium 的 `Lock file can not be created! Error code: 3`，清理时守卫还拦截了 Playwright 的 `taskkill`。改用同一临时目录的 Windows 8.3 短路径后，启动冒烟通过，支持路径过长导致首轮启动失败的判断。以下重跑结果单列，不抵消原门禁失败。

| 步骤 | 退出码 | 通过 / 失败 / 跳过 | 归类及证据 |
| --- | ---: | --- | --- |
| `regression` | 1 | 0 / 24 / 0 | 已知 Windows 帧率问题。共用启动检查连续 30 秒每秒只测得 1 帧，未达到连续两秒每秒至少 30 帧，未进入回答断言 |
| `storage` | 1 | 0 / 4 / 0 | 环境缺失。4 项均找不到 `better-sqlite3` 的 `better_sqlite3.node` |
| `practice-demo` | 1 | 0 / 4 / 0 | 3 项缺同一绑定。演示在结束会议前失败，随后彩排收到“会议仍在进行”。该彩排单独运行 1/1 通过，符合前项失败留下会话的表现 |
| `startup` | 0 | 1 / 0 / 1 | 启动、打开设置和退出通过，跳过 macOS 专用项 |
| `outbound-renderer` | 1 | 未生成完整统计 | 300 秒步骤上限触发，`timedOut=true`，日志已报 12 项通过，余下 4 项另跑全过。整套仍计超时 |

**隔离复跑。** 继续使用短路径，以下两条命令均退出 0。分次覆盖不能算作整套在时限内通过。

```powershell
node scripts/margin/isolation/run-node.mjs --allow-exec Electron --test --test-timeout=240000 '--test-name-pattern=^a.rehearsal' tests/margin/practice-demo.test.mjs
node scripts/margin/isolation/run-node.mjs --allow-exec Electron:esbuild --test --test-timeout=180000 '--test-name-pattern=^(AG33|all.seven|app.windows|mounted.Launcher)' tests/margin/outbound-renderer.test.mjs
```

结合[此前的 Windows 基线](../PRERELEASE-FIXES/README.md)和同代码的 macOS CI，本次没有确认新的产品缺陷。依赖缺失或前置检查失败的用例仍未验证相应行为。复审各票及 REF-12、REF-13 的结论不变，本次未重跑两张新票原有的内存探针。
