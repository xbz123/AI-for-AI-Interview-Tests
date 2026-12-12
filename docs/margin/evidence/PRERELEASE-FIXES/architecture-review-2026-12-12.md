# Margin 只读架构审查

**审查基线：** `main`，`433108698`，工作树干净。已阅读指定的背景文档和 2026-11-30 的架构审计，并对照当前实现重新检查。

本次得到 **12 条新增建议，其中删除 6 条、优化 6 条**。建议首发前只处理 3 条，其余留到首发后。

最值得关注的发现有四个。

- **正式发布工作流存在附件上传失败的风险。** 两个平台都有同样的问题，首次正式发布前值得修。
- **Rust 中存在两个没有编入模块树的源文件。** 其中一个还拖着整条 FFT 依赖和专门的许可处理逻辑。
- **Electron 把每个 TypeScript 文件都当成独立的打包入口。** 这造成大量重复打包，并把测试所需的独立模块和发布产物混在一起。
- **练习模式接入后，会议生命周期队列的去重条件已经不够精确。** 不同种类的启动请求可能被当成相同请求。

本次没有修改、创建或删除文件，没有安装依赖、访问网络、运行测试或构建，也没有执行来源检查。以下信心针对静态审查结果，未实测的部分单独标明。

---

## 一、门禁与兼容性基线

为避免在每条建议中重复，先明确共同约束。

当前 `scripts/margin/run-gates.mjs:36-75` 定义 16 步门禁，其中五个独立测试套件的数量由 `scripts/margin/gate-evidence.mjs:42-48` 钉住。我另外用 `rg -c '^test\(' tests/margin -g '*.test.mjs'` 核对了当前源码。

| 门禁步骤 | 当前顶层用例数 | `minTests` |
|---|---:|---:|
| `regression` | 24 | 24 |
| `storage` | 4 | 4 |
| `practice-demo` | 4 | 4 |
| `startup` | 2 | 2 |
| `outbound-renderer` | 16 | 16 |

还有一层容易漏掉的约束。`electron/margin/__tests__/gateEvidence.test.mjs:52-83` 既写死了部分数字，也要求顶层 `test()` 数量与登记值完全相等。

因此，下文说的**门禁数量不变**，均指保持上述五项现有数量。普通单测不受这五个数字限制。建议新增的行为测试优先放在普通单测中，或者扩展已有端到端用例。确实需要增加顶层端到端用例时，同步调整登记值和对应契约测试，不能降低验收标准。

另外，所有 npm、Cargo 依赖变动都需要同步处理锁文件和许可清单。`scripts/margin/license-bundle.cjs:32-35` 会校验两份锁文件的哈希，单改依赖声明会导致打包失败。

---

# 二、首发前建议

## 01．修正正式发布附件上传时的仓库定位

**优化 · 首发前 · 信心：可能**

### 证据

`.github/workflows/margin-release.yml:154-174` 和 `257-277` 分别包含 macOS、Windows 的草稿操作。

两边最后都执行：

```bash
cd "$RUNNER_TEMP/release-assets"
gh release upload "$GITHUB_REF_NAME" * --clobber
```

此时工作目录已经离开 Git checkout。该步骤只显式设置了 `GH_TOKEN` 等变量，没有指定 `GH_REPO` 或 `--repo`。

核对命令：

```text
rg -n 'GH_REPO|gh release upload|cd .*release-assets' .github/workflows/margin-release.yml
```

结果有两处切换目录、两处上传，没有 `GH_REPO`。

本机 `gh help environment` 和 `gh release upload --help` 也确认了 `GH_REPO`、`--repo` 的用途。

作为对照，已经成功使用的测试发布工作流 `.github/workflows/margin-test-release.yml:70,120` 在仓库目录内直接传入附件绝对路径。

### 建议

给正式发布的两个上传步骤显式指定仓库，例如：

```bash
gh release upload "$GITHUB_REF_NAME" * \
  --repo "$GITHUB_REPOSITORY" --clobber
```

也可以整个附件步骤统一设置 `GH_REPO`。

### 影响与风险

当前流程会先删除旧草稿的全部附件，再上传新附件。如果上传时无法确定仓库，可能留下空草稿。

不影响应用、preload、IPC、设置、构建身份或门禁数量。改动局部，风险很低。

### 验证

- 增加离线工作流契约测试，检查两个平台均显式指定目标仓库。
- 保留 `releasePreflight.test.mjs` 的现有预检用例。
- 首次获授权运行正式发布工作流时，核对草稿附件是否齐全。

正式发布工作流至今没有实际运行过，因此我将运行失败判断标为“可能”。

---

## 02．删除启动器没有消费的状态和会议时间戳

**删除 · 首发前 · 信心：确定**

### 证据

发现两条完整的无效状态链路。

**第一条是启动器页面状态。**

- `src/App.tsx:68` 创建 `const [, setIsLauncherMainView] = useState(true)`，直接丢弃读取值。
- `src/App.tsx:328` 将 setter 传给 `Launcher`。
- `src/components/Launcher.tsx:51,82,228-231` 声明并调用 `onPageChange`。

**第二条是会议开始时间戳。**

- `src/App.tsx:164` 写入 `natively_last_meeting_start`。
- `src/App.tsx:211` 删除该键。

搜索：

```text
rg -n 'setIsLauncherMainView|isLauncherMainView|\bonPageChange\b|natively_last_meeting_start' src electron tests scripts
```

结果只包含上述父子组件的回调链和时间戳写入、删除，没有时间戳读取方，也没有页面状态读取方。

### 建议

删除：

- `setIsLauncherMainView` 对应的整个 state。
- `LauncherProps.onPageChange` 及相应 effect。
- `natively_last_meeting_start` 的写入和删除。

保留 `selectedMeeting`、`isGlobalChatOpen` 等真正参与渲染的状态。

### 影响与风险

减少无意义的 React 更新，并消除启动和结束会议过程中两次无用的 `localStorage` 操作。

旧用户可能仍有该时间戳键，直接忽略即可，无需迁移或专门清除。没有 preload、IPC、设置文件格式变化，门禁数量不变。

### 验证

- 打开会议详情、返回列表、打开和关闭聊天。
- 启动及结束普通会议、演示和彩排。
- 核对 `startup`、`storage`、`practice-demo`、`outbound-renderer`。

---

## 03．清理已经失效的架构和安装文档

**删除 · 首发前 · 信心：确定**

### 证据

| 位置 | 当前问题 | 对照依据 |
|---|---|---|
| `docs/architecture.md:81` | 仍称数据库当前版本为 17，练习模式将新增版本 | `electron/db/DatabaseManager.ts:297-304` 已迁移到 18，`tests/margin/practice-demo.test.mjs:324` 断言版本为 18 |
| `docs/architecture.md:99-102` | 练习模式仍以开发分支和未来路线描述，彩排写为真机未验收，第四步仍列为可选 | `docs/margin/PLAN.md:150-152` 已合并且第四步不做，`docs/wayfinder.md:11` 记录 Windows 两场真实彩排通过 |
| `README.md:211-215` | 仍提示 `react-query` 别名异常 | `package.json:177` 和 `package-lock.json:15,4348-4350` 当前均直接登记 `@tanstack/react-query` |
| `electron/preload.ts:276` | 保留空的 `Groq Fast Text Mode` 分区注释 | `docs/margin/PLAN.md:105-111` 已登记删除快速回答模式 |

对依赖异常的复核：

```text
rg -n 'react-query' package.json package-lock.json README.md
```

当前清单中只有正常的 `@tanstack/react-query` 依赖，没有 README 所述的独立错误别名。

### 建议

删除失效说明，将练习模式路线改成当前实现与尚待验证的项目。数据库部分明确记录版本 18 和回退兼容规则。

### 影响与风险

不会改变程序行为、设置、数据库、IPC 或测试数量。

不要顺手改写历史审计和实测证据。`CONTRIBUTING.md:17-24` 要求历史证据保留原貌。

### 验证

复核现行文档之间的版本、功能状态和链接。纯文档改动按 R18 可以跳过公开 CI，涉及源码注释时按正常代码变更处理。

---

# 三、首发后可以删除的内容

## 04．删除未编入 Rust 模块树的 `vad.rs`、`resampler.rs` 和关联依赖

**删除 · 首发后 · 信心：确定**

这是本次最有价值的死代码发现。

### 证据

`native-module/src/lib.rs:15-28` 声明了实际使用的模块，包括：

```rust
pub mod audio_config;
mod capture_tail;
pub mod microphone;
pub mod silence_suppression;
pub mod speaker;
```

没有 `vad` 和 `resampler`。其他 Rust 文件也没有通过路径属性或包含宏接入这两个文件。

搜索：

```text
rg -n 'mod (vad|resampler)\b|\b(vad|resampler)\.rs|include!\(|#\[path' native-module scripts .github tests electron src -g '!*.json' -g '!*.lock'
```

结果为 **0 命中**。

进一步核对：

| 可删除对象 | 证据 |
|---|---|
| `native-module/src/vad.rs` | `:1-14,17,25,124-137`，旧版 UI 语音状态检测及兼容别名 |
| `native-module/src/resampler.rs` | `:1-77`，独立的 FFT 重采样实现 |
| `native-module/src/audio_config.rs:4-29` | 旧的 16 kHz、帧长、VAD 阈值和兼容常量，只在本文件及孤立的 `vad.rs` 中引用 |
| `native-module/Cargo.toml:17` | `rubato` 只被孤立的 `resampler.rs:2` 导入 |

常量搜索：

```text
rg -n 'VAD_PREROLL_CHUNKS|\b(FRAME_MS|SAMPLE_RATE|CHUNK_SAMPLES|FRAME_SAMPLES|VAD_START_RMS|VAD_END_RMS|VAD_HANGOVER_MS)\b' native-module -g '*.rs'
```

结果仅命中 `audio_config.rs` 和 `vad.rs`。

真正使用的语音活动检测在 `native-module/src/silence_suppression.rs:19,168,312`。实际音频处理从原生流取得采样率，见 `native-module/src/lib.rs:220-230`。

### 建议

删除两个孤立文件、对应无用常量，以及 `rubato` 直接依赖。保留正在使用的 `webrtc-vad`、`SilenceSuppressor` 和音频批处理常量。

**额外收益是减少许可维护负担。**

当前 `native-module/Cargo.lock:716,1088-1093,1146-1154` 显示：

```text
natively-audio
└── rubato
    └── realfft
        └── rustfft
```

当前锁文件中没有其他组件直接依赖 `realfft`。它恰好还有特殊许可处理：

- `scripts/margin/license-sources.json:803-835`
- `scripts/margin/collect-licenses.mjs:24,351-357`
- `licenses/README.md:96,120,178`
- `NOTICE:128`

删除依赖后，这部分现行登记也需要一起核对。

### 影响与风险

两个 Rust 文件本来就不进入产品编译，删除文件本身不会改变音频算法和 N-API 导出。

主要风险来自锁文件和许可处理。`electron/margin/__tests__/licenseInventory.test.mjs:251-279,349` 将 `realfft` 当成许可验证夹具。应将它改成独立的合成夹具，保留元数据不匹配、校验失败等回归测试。

不影响 preload、IPC 和设置，五项门禁数量不变。

### 验证

- 比较删除前后的 Cargo 依赖树和实际链接组件。
- 在 macOS arm64、Windows x64 分别编译原生模块。
- 运行 Rust 单测、原生导出检查、音频批处理和尾段测试。
- 重新核对许可清单、对应源码包及打包检查。
- 确认两平台 `.node` 导出集合不变。

---

## 05．清理没有直接使用的 Cargo 依赖

**删除 · 首发后 · 信心：可能**

### 证据

| 依赖 | 声明位置 | 当前情况 |
|---|---|---|
| `once_cell` | `native-module/Cargo.toml:16` | Rust 源码没有直接引用 |
| `rand` | `native-module/Cargo.toml:18` | Rust 源码没有直接引用 |
| `objc2-app-kit` | `native-module/Cargo.toml:31` | `stealth_window.rs:35-38` 使用的是 `objc2` 的底层接口 |
| `objc2-foundation` | `native-module/Cargo.toml:32` | 没有直接引用 |
| `core-graphics` | `native-module/Cargo.toml:39` | `keyboard_tap.rs:94-95,119-120,517-518` 直接声明系统框架 FFI |
| `windows` 0.52 | `native-module/Cargo.toml:44` | Windows 音频实现使用 `wasapi`，见 `speaker/windows.rs:13,30-37` |

搜索：

```text
rg -n '\b(once_cell|rand|core_graphics|objc2_app_kit|objc2_foundation)\b|\bwindows::' native-module -g '*.rs'
```

前五个标识符均为零命中。`windows::` 只有 `speaker/mod.rs:25-31` 的四次引用，均指向本地 `pub mod windows`。

我还检查了 `Cargo.lock` 的反向依赖。当前 `rand`、`core-graphics`、`objc2-app-kit`、`windows 0.52.0` 的直接上游只有根包。其他版本的 `windows` 和间接依赖的 `once_cell` 仍可能保留。

### 建议

分三组处理：

1. 通用依赖 `rand`、`once_cell`。
2. Windows 的 `windows 0.52`。
3. macOS 的三个框架依赖。

### 影响与风险

源码没有直接调用不代表一定能安全删除。Cargo feature 合并、系统框架链接和过程宏可能产生隐含依赖，所以不应一次性全部去掉。

不涉及 IPC、preload、设置或五项门禁数量。需要同步更新 Cargo 锁文件和许可清单。

### 验证

逐组做双平台编译，对照 feature 树、链接结果和 N-API 导出。特别验证 macOS 窗口行为、键盘事件以及 Windows 系统音频设备枚举。

---

## 06．删除没有消费者的 React Query 层和两个 Vite 插件

**删除 · 首发后 · 信心：确定**

### 证据

`src/App.tsx:2,18` 创建全局 `QueryClient`，在 `236-241`、`254-259`、`270-286`、`321-342` 四处挂载 `QueryClientProvider`。

搜索：

```text
rg -n '@tanstack/|\b(useQuery|useQueryClient|useMutation|useInfiniteQuery|QueryClientProvider|QueryClient|queryClient)\b' src electron scripts tests .github vite.config.mts
```

全部命中都在 `src/App.tsx`，只有导入、实例创建和 Provider 包裹，没有业务查询、缓存读取或 mutation 消费。

另外：

```text
rg -n 'vite-plugin-electron' --hidden -g '!.git/**' -g '!docs/**' -g '!licenses/**' -g '!package-lock.json' .
```

只命中 `package.json:166-167`。

`vite.config.mts:1-6,16` 实际使用 `viteBase64Assets()` 和 `react()`。主进程另由 `scripts/build-electron.js` 构建。

### 建议

删除：

- `@tanstack/react-query` 以及四处 Provider。
- `vite-plugin-electron`。
- `vite-plugin-electron-renderer`。

保留 `ToastProvider`、`ErrorBoundary` 等具有实际消费者的组件。

### 影响与风险

减少渲染入口层级、无用运行时初始化和安装依赖。具体包体积收益需要构建测量。

IPC、preload、设置和数据库不变。React Query 和 `query-core` 在许可清单中有记录，例如 `licenses/manifest.json:592-605`，需要同步处理。

门禁数量不变。

### 验证

重新安装锁定依赖，构建 React 和 Electron，覆盖启动器、浮窗、设置、模型选择、裁剪窗口。重点检查通知、错误边界和主题切换。

---

## 07．删除 UI 中只写不读的状态，以及围绕它们的测试耦合

**删除 · 首发后 · 信心：确定**

### 证据

**错误复制状态**

`src/components/ui/ChannelCard.tsx:38,42-46`：

```tsx
const [, setCopied] = useState(false);
```

复制后设置 `true`，再注册一个两秒定时器设回 `false`，但组件丢弃了状态值，界面没有消费。

**回答服务保存状态**

`src/components/settings/AIProvidersSettings.tsx:32,113,125`：

```tsx
const [, setSavedStatus] = useState<Record<string, boolean>>({});
```

这个状态同样没有读取方。真实界面使用 `setHasStoredKey`、`setCredentialNotice` 和保存结果。

搜索：

```text
rg -n 'setSavedStatus|\bsavedStatus\b' src electron tests scripts
```

产品代码只有声明和两次写入。另外四次命中位于 `electron/margin/__tests__/credentialTransactions.test.mjs:1388,1420,1432,1508`，测试直接观察 setter。

### 建议

删除两个无消费状态以及复制按钮的无效定时器。保留实际的剪贴板写入。

将凭据测试改为观察用户能感知的行为：

- 保存失败时输入内容保留。
- 保存成功后清空输入。
- 错误消息正确显示。
- 已保存凭据状态和磁盘内容一致。

`GlobalChatOverlay.tsx:105-106` 确实根据 `copied` 显示图标和文案，不能一起删。

### 影响与风险

产品配置格式、保存事务和 IPC 无需调整。风险主要在于修改测试时削弱对失败路径的覆盖，应先建立等价行为断言，遵守 R22。

普通单测需要修改，五项门禁数量不变。

### 验证

覆盖复制成功、保存成功、写入失败、解密失败及保存成功但随后刷新失败等情况。运行凭据事务测试和 `outbound-renderer`。

---

## 08．彻底退役 Groq 回答客户端，保留语音与历史配置兼容

**删除 · 首发后 · 信心：确定**

这条涉及上次审计对 Groq 残留的范围修正。此前只识别出个别方法和提示词选择问题，当前代码显示还有一整套退役回答客户端在初始化。

### 证据

业务入口已经明确拒绝 Groq 回答：

- `docs/product.md:82` 规定 Groq 不出现在回答入口。
- `src/types/llmTarget.ts:4` 的 `ANSWER_PROVIDERS` 不包含 Groq。
- `electron/llm/llmTarget.ts:130,144` 拒绝 Groq 模型选择。
- `electron/ipcHandlers.ts:1471` 拒绝 Groq 回答连接测试。

但初始化和执行层仍保留：

| 位置 | 残留 |
|---|---|
| `src/types/llmTarget.ts:57-63` | Groq 回答预设 |
| `electron/services/CredentialsManager.ts:243-253` | 遍历全部预设并读取对应 Key |
| `electron/ProcessingHelper.ts:25-29,54,60` | 初始化全部回答提供方 |
| `electron/LLMHelper.ts:2,183,318,419-420,558` | Groq SDK、客户端创建、选择和清理 |
| `electron/services/RateLimiter.ts:40,119` | Groq 限流器及其定时器 |
| `electron/llm/generateOnce.ts:4,13` | Groq 客户端联合类型 |
| `electron/ipcHandlers.ts:1492` | 在前面已经拒绝 Groq 后，仍保留其 Key 读取分支 |

特别值得注意的是：

`electron/llm/__tests__/generationInterfaces.test.mjs:319-329` 直接注入 `selectedTarget` 和 `groqClient`，断言 Groq 可以回答文字。

而 `electron/llm/__tests__/multiProtocolGeneration.test.mjs:309-315` 已经验证真正的产品入口拒绝 Groq。这两个测试在维护不同世代的行为。

### 建议

将“识别旧配置”和“运行可用回答客户端”分开：

- 删除 Groq 回答 SDK 初始化、执行分支、限流器及专用成功路径测试。
- 保留旧模型 ID、旧配置字段的解析和明确拒绝。
- 保留 `groqSttApiKey`、`groqSttModel`、术语提示及 `RestSTT`。
- 核实剩余测试用途后移除 `groq-sdk` 依赖。

### 影响与风险

这是删除类建议中风险最高的一条。

不能直接从所有 `LlmProvider` 联合类型和持久化结构中删除 `groq`，否则可能破坏旧配置读取，甚至导致其他有效模型配置无法加载。

还涉及：

- `NetworkProxy.test.mjs:383,406` 中的 SDK 代理测试。
- `ProviderRouting.test.mjs:26` 的限流器断言。
- `promptCacheUsage.test.mjs:134` 的旧提供方组合。
- `docs/margin/OUTBOUND.md:21,45,189,233` 中对应的 SDK 说明。

应保留 Groq 语音的出站和代理测试。五项门禁数量可以保持不变。

### 验证

使用合成旧配置分别覆盖旧主模型、旧备用模型、正常回答模型与 Groq STT 并存。确认旧回答目标明确拒绝、不会自动改选、语音转写继续工作，退役客户端不再创建。

---

## 09．删除提示词组装中没有消费的检测器和元数据

**删除 · 首发后 · 信心：确定**

### 证据

`electron/services/context/TrustLevels.ts:69-87` 定义 `DANGEROUS_PATTERNS` 和 `containsPromptInjection()`。

搜索：

```text
rg -n 'containsPromptInjection|DANGEROUS_PATTERNS' electron src scripts tests
```

只命中该文件中的声明和函数内部调用，外部调用方为零。

另有一组未消费的元数据：

- `TrustLevels.ts:37-54` 定义 `EvidenceRef`、`recency`、块级 `tokenBudget`。
- `PromptAssembler.ts:173,178-182` 为历史回答额外创建 `evidenceRefs`。
- `PromptAssembler.ts:92-140` 实际使用整体预算、信任顺序和 `block.content` 计算裁剪。
- `WhatToAnswerLLM.ts:99-119` 最终使用 `packet.userMessage`。

搜索：

```text
rg -n 'evidenceRefs|\.recency\b|\.tokenBudget\b' electron src scripts tests
```

没有 `evidenceRefs` 或 `recency` 的读取方，预算读取命中的是整体参数和整体元数据。

此外，`PromptAssembler.ts:105-133` 的两个超预算分支使用相同的裁剪逻辑。首块情况下 `totalTokens` 为零，可以共用计算。

### 建议

- 删除未被调用的正则检测器。
- 删除未使用的 `EvidenceRef`、`evidenceRefs`、`recency` 和块级预算。
- 合并超预算裁剪分支。
- 保留实际参与排序的 `TrustLevel`、转义逻辑、整体预算与数据范围控制。

### 影响与风险

删除未调用的检测器不改变现行防护行为。需要注意，现有代码中的检测器名称可能让维护者误以为已经具备对应防护。

主要风险是裁剪逻辑和提示词格式变化。该项应作为局部清理处理，避免扩大成提示词架构重写。

IPC、设置及门禁数量不变。

### 验证

运行 `PromptAssembler.test.mjs`、`IntelligenceEngineInterviewerQuestion.test.mjs`，比较空输入、极小预算、历史回答、截图和多段转写情况下生成的 `userMessage`，要求逐字节一致。

---

# 四、首发后值得优化的架构与流程

## 10．分离 Electron 的测试构建入口和发布构建入口

**优化 · 首发后 · 信心：需要实测**

这是我认为收益最大的构建架构优化。

### 证据

`scripts/build-electron.js:16-32` 递归寻找 `electron/` 下所有非声明 `.ts` 文件，然后在 `36-49` 使用：

```js
build({
  entryPoints,
  bundle: true,
  sourcemap: true,
})
```

当前源码中有 **110 个**符合这一条件的文件。

随后：

- `package.json:4` 定义程序入口为 `bootstrap.js`。
- `package.json:29-37` 把整个 `dist-electron` 纳入打包范围。
- `electron-builder.config.cjs:4-5` 继承该配置。
- `scripts/margin/package.config.cjs:14-17` 延续原文件列表。

每一个独立入口都会打包自己的依赖闭包。大量内部模块因此可能重复包含相同的实现。

我还只读统计了工作区已有的 `dist-electron`：

| 现有产物 | 文件数 | 未压缩体积 |
|---|---:|---:|
| JavaScript | 106 | 62.5 MiB |
| Source map | 106 | 131.1 MiB |
| 合计 | 212 | 193.6 MiB |

`electron/main.ts` 在其中八个不同入口的 source map 里出现。

**这份已有构建是旧产物。** 它缺少当前练习模式等七个源码文件对应的入口，部分 source map 与当前源码也不一致。因此这些数字只证明重复打包机制存在，不能当作当前版本安装包大小或预期节省量。

### 建议

保留同一个构建脚本，区分两种用途：

| 用途 | 入口策略 |
|---|---|
| 开发与测试 | 继续生成单测依赖的独立模块 |
| 应用打包 | 只生成实际运行入口及明确的动态加载入口 |

同时把 source map 留在构建与许可分析阶段，评估从最终安装包中排除。

### 影响与风险

不能直接只留下 `bootstrap.js` 和 `preload.js`。

已发现额外消费者：

- `scripts/margin/asar-smoke.mjs:41,69` 动态加载包内 `DatabaseManager.js`。
- `electron/margin/__tests__/appIdentity.test.mjs:64,168-169` 加载独立编译模块。
- `scripts/margin/collect-licenses.mjs:110-128,275-288` 通过 source map 识别打入主进程的依赖。
- `scripts/margin/package-check.cjs:167` 检查 `app-identity.json`。

这些都必须保留或迁移。还要验证开发版和打包版对模块单例的处理，以及 Rust 模块加载路径。

IPC、设置文件格式可以完全不变，五项门禁数量不变。

### 验证

先从同一提交生成两组全新构建，在 CI 中比较：

- 构建耗时。
- `dist-electron`、`app.asar` 和最终安装包体积。
- 实际包含的模块、许可清单差异。
- 各窗口加载、原生模块、数据库、启动冒烟和打包启动结果。

没有实测数据前，不建议承诺具体节省比例。

---

## 11．收紧会议启动种类与生命周期队列的契约

**优化 · 首发后 · 信心：确定**

这里有两处同一业务概念的边界问题，都是练习模式引入以后才变得重要。

### 证据 A：练习标记有两种含义

- `src/App.tsx:155-190` 发送 `practice: 'demo' | 'rehearsal'`。
- `electron/preload.ts:225,820` 和 `src/types/electron.d.ts:162` 接受 `metadata?: any`。
- `electron/ipcHandlers.ts:1675-1678` 原样传递 metadata。
- `electron/main.ts:1519` 只将两个字符串识别成练习。
- `electron/main.ts:1549-1551` 普通会议却直接将原始 metadata 交给记录层。
- `electron/SessionTracker.ts:126-131` 原样保存。
- `electron/MeetingPersistence.ts:76,91` 以 `metadata.practice === true` 判断记录是否为练习。
- `src/components/Launcher.tsx:599` 根据该标记显示历史记录标签。

因此，传入 `{ practice: true }` 时，启动逻辑按普通会议处理，保存逻辑却可能把记录标为练习。

当前正常 UI 没有发现发送这个布尔值的路径，所以这是明确的契约缺口，尚不能认定用户已经遇到。

### 证据 B：队列把不同种类的启动合并

`electron/audio/meetingLifecycleQueue.ts:20-23`：

```ts
if (this.last?.active === active) return this.last.done;
```

队列只区分启动和结束，没有区分普通会议、演示和彩排。

`electron/main.ts:1521-1525` 在进入队列前后做互斥检查，但如果第一个请求仍在启动，第二个请求可能直接复用第一个 Promise，第二个回调不会执行。

例如：

1. 普通会议开始，等待音频释放或权限结果。
2. 此时另一个演示启动请求到达。
3. 两个请求都是 `active = true`，队列返回相同 Promise。
4. 普通会议成功后，演示请求也可能收到 `success: true`，实际启动种类却不同。

`tests/margin/practice-demo.test.mjs:158-167` 测试的是已经启动后的互斥。`electron/audio/__tests__/MeetingLifecycleQueue.test.mjs:8-11` 则明确要求相邻重复启动共享 Promise。二者没有覆盖不同种类的并发启动。

### 建议

明确区分两种数据：

```ts
type MeetingKind = 'real' | 'demo' | 'rehearsal'
```

- 启动请求由主进程校验并归一化。
- 记录层的 `practice: boolean` 始终由主进程根据实际会话生成。
- 生命周期队列只合并相同种类的重复启动。
- 不同种类启动应明确拒绝，并保留现有启动、结束、再次启动的顺序。

### 影响与风险

需要调整 preload 类型及主进程校验，但可以保留现有 `start-meeting` 通道、合法请求形状和返回结构。

SQLite 的 `practice` 布尔列不需要迁移，设置文件不变。

改动涉及会话时序和互斥，应该放在首发后。实际 UI 是否能稳定触发并发问题仍需实测。

### 验证

在现有 `MeetingLifecycleQueue.test.mjs`、`DemoStart.test.mjs`、`RehearsalStart.test.mjs` 中加入：

- 相同种类重复启动。
- 普通会议与演示交叉启动。
- 演示与彩排交叉启动。
- 第一个启动失败后的恢复。
- 非法 `practice` 值不能污染保存结果。
- 启动、结束、再次启动的顺序不变。

现有 `practice-demo` 和 `storage` 各 4 项可以保持不变。

---

## 12．统一依赖声明、原生构建步骤和门禁用例登记

**优化 · 首发后 · 信心：确定**

这三处问题都来自构建流程中同一事实存在多个定义位置。建议分别提交，避免一次性调整整个 CI。

### 12A．显式声明直接使用的依赖

当前存在依赖传递安装满足直接导入的情况。

| 直接使用的包 | 使用位置 | 当前安装来源 |
|---|---|---|
| `dompurify` | `src/components/NativelyInterface.tsx:76,1444` | `package-lock.json:8540-8544`，`jspdf` 的可选依赖 |
| `esbuild` | `scripts/build-electron.js:8`、`tests/margin/outbound-renderer.test.mjs:6` | `package-lock.json:12573`，Vite 的依赖 |
| `@electron/asar` | `scripts/margin/package-check.cjs:158` | `package-lock.json:4800`，`app-builder-lib` 的依赖 |
| `playwright` | `tests/margin/launch-app.mjs:11`、`scripts/margin/packaged-launch.mjs:20` | `package-lock.json:3556`，`@playwright/test` 的依赖 |

其中 `dompurify` 尤其值得注意。`package-lock.json:6403-6409` 明确将其标记为 optional，但它在渲染层承担真实的 HTML 清洗职责。

搜索：

```text
rg -n 'dompurify|@electron/asar|esbuild|playwright' package.json
```

直接清单只有 `@playwright/test`。再搜索代码中的 `@playwright/test`，未发现实际导入。

**建议：** 使用当前锁定版本显式声明所需依赖，将 `@playwright/test` 换成实际使用的 `playwright`，不顺带升级版本。

### 12B．消除 Windows 发布流程的重复原生构建

`.github/workflows/margin-release.yml:219-224` 和 `.github/workflows/margin-test-release.yml:47-52` 都执行：

```bash
node scripts/build-native.js
npm run setup:native
```

但 `scripts/margin/setup-native.mjs:67` 已经无条件执行一次 `scripts/build-native.js`。后者在 `scripts/build-native.js:130-149` 再次调用 `napi build`。

因此两个发布工作流都会重复调用原生构建入口。

`windows-compile.yml:75-78,128-135` 在开启 `package_apps` 时也有类似重复，但第一次构建服务于单测和原生加载检查，不能直接删除。

**建议：**

- 测试发布和正式发布各保留一次完整原生准备。
- Windows 编译工作流保留测试前的构建，打包阶段复用已经验证的原生产物。
- 先在测试包工作流验证构建顺序，再应用于正式发布。

这里可以确定重复调用，实际额外耗时需要测量，因为 Cargo 可能命中增量缓存。

### 12C．减少门禁用例数量的重复维护

同一套数量目前出现在：

- `scripts/margin/gate-evidence.mjs:42-48`
- `electron/margin/__tests__/gateEvidence.test.mjs:33-40`
- `electron/margin/__tests__/gateEvidence.test.mjs:52-83`
- 同文件 `:138-148` 的部分失败夹具

`docs/wayfinder.md:33` 已经记录过新增网关用例后漏改数量导致 CI 失败的问题。

另外，`package.json:23-24` 独立维护普通测试目录和旧的三个端到端套件列表，`run-gates.mjs:36-75` 已经发展到五个套件。

**建议：**

让 `PINNED_NODE_TEST_STEPS` 成为套件文件和数量的唯一人工登记表，测试夹具由它生成。同时保留独立的源码数量检查及少跑、跳过、取消、失败的负例。

保留 `gate-evidence.mjs required`。它只读取证据，不重新运行测试，这一步具有独立价值。

`npm test`、`test:margin` 若继续保留，应复用门禁中的测试清单，并明确快捷命令覆盖范围。

### 影响与风险

不改变 IPC、preload、设置格式和产品逻辑。

依赖调整会影响锁文件与许可清单。原生构建调整会影响工作流顺序。门禁调整不能削弱独立的失败检测能力。

五套端到端验收基线仍为 **24 / 4 / 4 / 2 / 16**。

### 验证

- 检查干净安装后的模块解析和构建。
- 对照 Windows 原生构建日志，确认每个发布任务只构建一次，并完成原生加载与打包启动。
- 对门禁注入少一个用例、跳过一个用例、缺少计数、重复步骤和隔离拦截等情况，确保全部拒绝。

---

# 五、复核后不建议删除的内容

下面这些是此次确实检查过，但证据不足以支持删除的对象。

| 对象 | 保留理由 |
|---|---|
| `testInjectTranscript` | `tests/margin/meeting-storage.test.mjs` 仍在使用 |
| `resetIntelligence` | `tests/margin/regression-harness.mjs` 仍在使用 |
| `setProviderPreferredModel` | `electron/margin/__tests__/credentialTransactions.test.mjs:736,832,849,1323` 等仍覆盖凭据事务，已有明确保留决定 |
| `provenance-check.mjs` 和配置 | `docs/margin/PLAN.md:99` 明确暂停但保留 |
| `webrtc-vad` | `silence_suppression.rs:19,168,312` 有真实调用 |
| `gate-evidence.mjs required` | 验证实际运行证据，捕获退出码不能反映的少跑和跳过 |
| 旧数据库列与迁移 | 删除运行时功能不等于可以删除磁盘兼容逻辑 |
| 历史证据和旧审计记录 | `CONTRIBUTING.md:17-24` 要求保留，现有体积证据不足以推翻该规定 |

### IPC 和 preload 的额外复核

我使用 TypeScript AST 提取了 `electron/preload.ts:522` 暴露对象的 **201 个成员**，再扫描渲染层、测试、主进程和脚本引用。

渲染层没有直接引用的成员只有上述三个，全部存在测试消费者。没有发现值得另外删除的新 preload API。静态扫描也不能完全排除动态属性访问，因此不建议为了减少成员数量而删掉这些契约。

### 大体积证据

通过 `git ls-tree -rl HEAD` 按大小检查跟踪文件，较大的记录包括：

| 文件 | 大小 |
|---|---:|
| `docs/margin/evidence/S35-stage4-reuse/profile-all.json` | 1.22 MiB |
| `docs/margin/evidence/S35-stage4-reuse/hit-lines.json` | 635 KiB |
| 多份历史 CI 的 `libvips/build.log` | 每份约 626 KiB |

这些文件没有运行时成本，属于历史证据。相比之下，优先处理 Electron 重复构建产物更有实际收益。

---

# 六、汇总与建议执行顺序

以下按收益与风险的综合判断排序。改动量是实现估算，包含直接相关的测试调整，不包含人工验收和等待 CI 的时间。锁文件、许可清单等自动生成内容不按行数计算。

| 顺序 | 标题 | 类别 | 阶段 | 信心 | 估计改动量 |
|---:|---|---|---|---|---|
| 1 | 修正正式发布附件上传仓库定位 | 优化 | 首发前 | 可能 | 1–2 文件，约 5–20 行 |
| 2 | 清理失效架构和安装文档 | 删除 | 首发前 | 确定 | 3–4 文件，约 15–35 行 |
| 3 | 删除启动器无消费状态和时间戳 | 删除 | 首发前 | 确定 | 2 文件，约 15 行 |
| 4 | 删除未编入模块树的 Rust 文件和 FFT 依赖 | 删除 | 首发后 | 确定 | 7–12 文件，约 250–350 行 |
| 5 | 删除 React Query 层及无用 Vite 插件 | 删除 | 首发后 | 确定 | 3–5 文件，约 20–40 行 |
| 6 | 统一依赖声明、原生构建和门禁登记 | 优化 | 首发后 | 确定 | 8–12 文件，分 3 批 |
| 7 | 删除 UI 只写状态及测试耦合 | 删除 | 首发后 | 确定 | 3–5 文件，约 40–90 行 |
| 8 | 收紧会议种类与启动队列契约 | 优化 | 首发后 | 确定 | 6–10 文件，约 100–220 行 |
| 9 | 清理其他未直接使用的 Cargo 依赖 | 删除 | 首发后 | 可能 | 3–6 文件，分平台验证 |
| 10 | 清理提示词组装无消费元数据 | 删除 | 首发后 | 确定 | 3–5 文件，约 60–110 行 |
| 11 | 分离 Electron 测试构建与发布构建 | 优化 | 首发后 | 需要实测 | 5–9 文件，约 100–250 行 |
| 12 | 彻底退役 Groq 回答客户端 | 删除 | 首发后 | 确定 | 12–20 文件，约 200–450 行 |

## 最终判断

**首发前最值得做的是第 01 项。** 它直接关系首次正式发布能否完成附件上传。第 02、03 项属于低风险清理，可以一起安排，但不值得为此推迟发行。

首发后，优先处理 Rust 孤立模块、React Query 和构建依赖。这些改动能真正减少需要长期维护的代码、依赖和许可处理范围。

原定的重构票总体顺序仍然合理。本次没有发现需要取消已登记重构票的充分证据。新增的会议启动契约问题应纳入后续 IPC 契约工作的范围，Groq 退役则需要扩大到客户端初始化、限流器和测试，避免只删除界面入口。

**验证边界：** 本次完成的是离线静态架构审查，实际构建性能、跨平台链接行为、正式发布结果和真机操作均未验证。审查结束时工作树仍然干净。