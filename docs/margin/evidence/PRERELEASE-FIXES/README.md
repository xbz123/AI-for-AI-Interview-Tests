# PRERELEASE-FIXES：首发前三处小修复

分支 `claude/prerelease-fixes`，基于 `main` `433108698`。2026-12-12 在 Windows 11 开发机上实现和验证，未提交、未推送。没有在 macOS 上跑任何检查。

## 改了什么、为什么

### 1. 正式发布工作流的附件上传指定仓库

- `.github/workflows/margin-release.yml`：`macos` 和 `windows` 两个 job 的 “Attach to the draft release” 步骤，`env:` 各加 `GH_REPO: ${{ github.repository }}`。
- 原因：这两个步骤最后 `cd "$RUNNER_TEMP/release-assets"` 再运行 `gh release upload`。离开 checkout 后 `gh` 无法从 git remote 推断仓库，也没有 `GH_REPO`/`--repo`，上传会失败，而前面的步骤已经清空了草稿附件。设在步骤级 `env:` 后，同一步骤里的 create/edit/view/delete-asset/upload 都指向同一个仓库。其他逻辑没改。
- 新测试 `electron/margin/__tests__/releaseWorkflow.test.mjs`，不引入 YAML 依赖：
  - 用一个按缩进读取的小解析器定位 `jobs.<job>.steps`，读取每个步骤的 `name`、`env` 映射和 `run` 块。看不懂的结构（如 `steps: []`、内联 `env`、折叠的 `run`）直接报错，不去猜。
  - 对 `macos` 和 `windows` 分别断言：恰好有一个 “Attach to the draft release” 步骤；它的 `env.GH_REPO` 恰好等于 `${{ github.repository }}`；`run` 里有一行以 `gh release upload` 开头。
  - 负例都在内存里改，不碰工作流文件：去掉 `GH_REPO`、改成 `other/repo`、去掉 env 但在 run 里写 `GH_REPO=` 加 `--repo`、去掉 upload、改掉步骤名，这五种都会失败。另有一例确认 `steps: # 注释` 能读取，`steps: []` 和不存在的 job 会报错。
  - 它在 `TEST_GLOBS` 的 `electron/margin/__tests__/**/*.test.mjs` 下，门禁普通单测会跑到。
  - 修复前：第一版测试在工作流修复前失败过（`step "Attach to the draft release" runs gh release without GH_REPO or --repo`），那次没有保存日志。加固后的解析器在修复前的工作流（`git show HEAD:...`）上读出两个 job 的 `GH_REPO` 都是 `undefined`，断言会失败，见 [rerun/release-workflow-prefix-head.log](rerun/release-workflow-prefix-head.log)。
  - 修复后：见 [rerun/release-tests.log](rerun/release-tests.log)。

### 2. 删除启动器没人读取的状态和时间戳

- `src/App.tsx`：删除 `const [, setIsLauncherMainView] = useState(true)`、传给 `Launcher` 的 `onPageChange={setIsLauncherMainView}`，以及 `localStorage` 键 `natively_last_meeting_start` 的写入（开始非练习会议时）和删除（`handleEndMeeting` 里，连同那行注释）。
- `src/components/Launcher.tsx`：删除 `LauncherProps.onPageChange`、解构参数里的 `onPageChange`，以及只为调用它而存在的 effect。
- 原因：状态值从未被读取（解构时就丢弃了），时间戳键只写不读。删除前用 `rg` 在 `src`、`electron`、`tests`、`scripts`、现行文档里核对过，没有其他读取方，也没有测试引用这些标识符。

### 3. 清理过时文档

- `docs/architecture.md`：
  - 不可逆点：数据库版本从“现为 17，新增一个版本”改为“17 → 18，已实现，当前版本为 18”（核对 `electron/db/DatabaseManager.ts` 的 v17 → v18 迁移和 `tests/margin/practice-demo.test.mjs` 断言 `schema.version === 18`）。
  - 路线：第 1–3 步已于 2026-12-02 合入 `main`（`f7496178a`，PR #2），去掉“分支 `codex/practice-mode`”；彩排补上 Windows 两场真实服务彩排（test.26、test.27）通过、Mac 尚未用真实服务实测；第 4 步改为“不做”，钩子保留。依据 `docs/margin/PLAN.md` PRACTICE 和 `docs/wayfinder.md` 练习模式条目。
- `README.md`：删除 `react-query` 别名异常那段。`package.json` 和 `package-lock.json` 里已没有 `react-query` 别名，只有 `@tanstack/react-query` 5.100.10。
- `electron/preload.ts`：删除两处空的 `// Groq Fast Text Mode` 分区注释（接口声明一处、实现一处，下面都直接是 `// Audio Test`）。`src/types/electron.d.ts` 里同样的空注释也一并删掉。
- 没有改 `docs/margin/evidence/` 下已有文件和 `docs/margin/archive/`。

## 一、门禁结果

命令 `node scripts/margin/run-gates.mjs --out docs/margin/evidence/PRERELEASE-FIXES/gates`，整体 exit 1。原样输出在 [gates/](gates/)，事后没有改动。

| 门禁步骤 | 结果 |
| --- | --- |
| clean-dist、build-electron、retired、preload-contract、ipc-channels、diff-check | 通过 |
| vite-build、tsc-renderer、tsc-electron | spawn ENOENT，命令根本没跑起来 |
| guard-selftest | 失败：缺原生模块 `natively-audio-win32-x64-msvc` |
| tests | 1410 个：1396 通过、12 失败、2 跳过。12 个都与 symlink EPERM 有关（`licenseInventory` 第 15 项是其中 symlink 子测试的父项）。`releaseWorkflow.test.mjs` 也在其中跑过（当时是第一版，通过） |
| regression | 0/24，launcher 窗口没出现 |
| storage、practice-demo | 整步超时（600 s） |
| startup | 0/1：launcher 窗口没出现 |
| outbound-renderer | 整步超时（300 s）。超时前两个 AG62 挂载用例已失败（日志只显示没取到应用启动输出）；之后的 AG61 窗口快照是 `chrome-error://chromewebdata/` |

同一次门禁里 vite-build 没有跑成，工作树里也没有旧的 `dist/`（事后 `ls dist` 不存在）。因此需要渲染页面的步骤（regression、startup、outbound-renderer，可能还有 storage、practice-demo）在这次门禁里加载不到界面。它们的门禁结果不能说明这次改动的界面行为，所以下面单独重跑。

## 二、单独重跑结果

先 `node scripts/build-electron.js` 和 `npx vite build`，再依次运行，测试命令参数与 `run-gates.mjs` 对应步骤相同，但没有门禁外层的步骤总限时：outbound-renderer 两次整套分别用了 448 s 和 575 s，都超过门禁的 300 s，所以即使没有这两个偶发失败，本机门禁里这一步也会超时。代码是 `433108698` 加上本次未提交的改动。每个日志开头记录了命令和时间，结尾记录 exit code（`release-workflow-prefix-head.log` 例外：只记输入来源和解析结果）。

| 检查 | 结果 | 日志 |
| --- | --- | --- |
| `node scripts/build-electron.js` | exit 0 | [rerun/build-electron.log](rerun/build-electron.log) |
| `npx vite build` | exit 0 | [rerun/vite-build.log](rerun/vite-build.log) |
| `npx tsc --noEmit -p .`（渲染进程） | exit 0 | [rerun/tsc-renderer.log](rerun/tsc-renderer.log) |
| `npx tsc -p electron/tsconfig.json --noEmit` | exit 0 | [rerun/tsc-electron.log](rerun/tsc-electron.log) |
| `releaseWorkflow.test.mjs` + `releasePreflight.test.mjs` | 15/15 通过 | [rerun/release-tests.log](rerun/release-tests.log) |
| 新解析器读修复前的工作流 | 两个 job 的 `GH_REPO` 都是 `undefined` | [rerun/release-workflow-prefix-head.log](rerun/release-workflow-prefix-head.log) |
| outbound-renderer 整套，第 1 次 | 15/16。两个 AG62 用例都通过；失败的是 `app windows refuse foreign navigation …`，报 `the timer was armed without user activation` | [rerun/outbound-renderer.log](rerun/outbound-renderer.log) |
| 上面这个导航用例单独跑 | 1/1 通过 | [rerun/outbound-navigation-only.log](rerun/outbound-navigation-only.log) |
| outbound-renderer 整套，第 2 次 | 15/16。两个 AG62 用例和导航用例都通过；失败的是 `AG60 mounted help, meeting history …`，在帮助页的一段文字断言上 | [rerun/outbound-renderer-2.log](rerun/outbound-renderer-2.log) |
| 上面这个 AG60 用例单独跑 | 1/1 通过 | [rerun/outbound-ag60-help-only.log](rerun/outbound-ag60-help-only.log) |
| startup | 1 通过、1 跳过（macOS 专用） | [rerun/startup.log](rerun/startup.log) |
| storage | 0/4，better-sqlite3 绑定找不到（`Could not locate the bindings file`） | [rerun/storage.log](rerun/storage.log) |
| practice-demo | 0/4。第一项是同样的绑定错误；彩排一项报 “A meeting is running. End it before starting a practice.” | [rerun/practice-demo.log](rerun/practice-demo.log) |

另外，读取 `App.tsx`/`Launcher.tsx` 源码的单测 `meetingEndNotice`、`RetentionUiReachability`，加上 `settingsFoundation`，在第一轮里单独跑过 23/23 通过，那次没有保存日志；门禁的 tests 步骤里它们也都通过（见 `gates/tests.tap`）。

## 三、基线判断

- **直接覆盖本次删改的两个 AG62 挂载用例**：在门禁里失败。结合门禁里 vite-build 没跑成、工作树没有 `dist`，以及构建后两次整套重跑都通过，推断失败与缺少 `dist` 有关。
- **与已知 Windows 本机基线一致的**：
  - vite/tsc spawn ENOENT：三条命令直接运行都通过。
  - guard-selftest 缺原生模块。
  - 12 个 symlink EPERM。
  - regression 0/24：本轮没有在有 `dist` 的情况下重跑 regression。第一轮在 `vite build` 后单独跑过，仍是 0/24，症状是等不到 overlay 连续两秒 ≥30 帧，和旧证据 `AG-62-RUNTIME/regression.log`、`PRACTICE/*/regression.log` 的症状相同。那次没有保存到 `rerun/`。
  - storage、practice-demo 0/4：better-sqlite3 绑定。practice-demo 的彩排一项报 “A meeting is running”，我推断是前一项演示因数据库失败没收尾造成的连锁，没有单独确认。
- **outbound-renderer**：两次整套重跑各有一个用例失败，但每次失败的用例不同；这两个用例在另一次整套运行里通过，单独运行也都通过，涉及的是导航策略和帮助页，不在本次改动范围内。我判断这是整套运行时的时序问题，但没有在 `origin/main` 的代码上整套运行来对照证明。旧证据 `refactor-audit/verification.md` 记录过整套 15/15 通过（当时 15 个用例，现在 16 个）。
- **startup**：门禁里失败是因为没有 `dist`；有了 `dist` 后通过。

结论：没有发现由本次改动引起的失败。outbound-renderer 整套 16/16 在本机这一轮没有一次跑全过，这一点只做了上面的推断，没有做 main 对照。

## 未做

- 没有在 macOS 上跑门禁。
- 没有真正运行发布工作流；`GH_REPO` 的效果只由离线文本测试和 `gh` 的文档行为保证。
- 没有运行 `scripts/margin/provenance-check.mjs`（已暂停）。
- 没有在 `origin/main` 上做 outbound-renderer 对照。

## 四、验收

Codex `gpt-6.3-astra`（high）只读验收两轮。第一轮要求补齐两个 AG62 挂载用例在构建后的结果（必须修），并建议补原始日志、加固工作流测试；第二轮确认已补齐，结论“可以合并”。第二轮另提的建议留到首发后：工作流测试先解析整个 job 的所有步骤，别的步骤用 `run: "…"` 或行内 `env: {…}` 时会误报；负例依赖当前文本顺序；上传命令里另写错误 `--repo` 的情况未覆盖。导航用例那次失败的具体触发原因未查明；AG60 帮助页那次失败与帮助页示例每 3.5 s 自动切换有关（`src/components/settings/HelpSettings.tsx`），都不涉及本次改动。
