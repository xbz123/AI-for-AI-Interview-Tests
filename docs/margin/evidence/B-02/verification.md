# B-02 实测：`isAppPage` 抛异常时导航是否放行

只验证，不改产品源码。结论全部来自本机真实运行；日志中本机用户目录已替换为 `<HOME>`，用户名替换为 `<USER>`，测试假密钥替换为 `<FAKE-TEST-KEY>`。

## 环境

| 项 | 值 |
| --- | --- |
| 工作树 / 分支 | `.worktrees/claude-b02-navigation` / `claude/navigation-file-url` |
| HEAD | `b3303bbf0593c675811b8b9981bdef963d54a54b`（= origin/main），实验前工作树干净 |
| 系统 | Windows 11 企业版 26200 |
| Electron | 43.1.0（从主检出 `node_modules/electron` 只读复制 `dist/` 与 `path.txt`） |
| Node（构建/驱动） | 26.0.0（`%LOCALAPPDATA%\margin-tools\node-v26.0.0-win-x64`） |
| 运行方式 | 构建后的仓库版（未打包），`NODE_ENV=production`，全部经 `scripts/margin/isolation/run-node.mjs` 隔离守卫与 `tests/margin/launch-app.mjs`（与 AG24 导航用例同一启动方式） |

## 命令与退出码

| 命令 | 退出码 | 说明 |
| --- | --- | --- |
| `npm ci --offline --ignore-scripts --no-audit --no-fund` | 0 | |
| `node scripts/build-electron.js` | 0 | |
| `node node_modules/vite/bin/vite.js build` | 0 | |
| `node scripts/margin/isolation/run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-navigation.mjs`（第 1 次） | 1 | 脚本自身在一次 `mainDo` 上遇到 Playwright 的瞬时 “context was destroyed” 退出；已改用可重试的 `mainRead`。部分结果与最终一致，作废 |
| 同上（第 2 次） | 0 | `localhost-driveless` 的导航较慢，2.5 s 后才提交，落进了下一条 `unc-loopback` 的观察窗口；已改为抛异常后等待导航结束 |
| 同上（第 3 次，**最终**） | 0 | `raw/navigation-matrix.json`、`raw/navigation-run.log` |
| `... run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-markdown.mjs`（基于 `regression-harness.mjs startSuite`，2 次） | 1 | 守卫正常；回归套件的“隐藏 overlay 连续两秒 ≥30 帧”等待在本机两次超时（每秒 1 帧），见 `raw/markdown-harness-frames-timeout.log`。改为自建同等启动、去掉帧等待 |
| 同上（自建启动，第 1 次） | 0 | 默认 `codeOutputFormat` 为 `plain`，回答按纯文本显示，没有链接；作废 |
| 同上（设 `saveWrittenExam({ codeOutputFormat: 'markdown' })`，**最终**） | 0 | `raw/markdown-links.json`、`raw/markdown-run.log` |
| `... run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-drop.mjs` | 0 | `raw/drop.json`、`raw/drop-run.log` |

所有运行的隔离日志只有 `device native audio module wrapped`（原生音频模块被守卫包裹，属正常），无出网、无外部打开以外的拦截。每次启动均以 `app.close()` 关闭；结束后检查无残留 `electron.exe`。

## 实验方法

- 在启动器窗口的 webContents 上用 `prependListener` 记录 `will-navigate`（排在应用自己的监听器前），并记录 `did-start-navigation / did-navigate / did-fail-load / did-finish-load / page-title-updated`、主进程 `uncaughtExceptionMonitor`；另在应用监听器之后挂一个 `will-navigate` 记录器，用于判断 emit 是否被异常打断。
- “直接调用”列：把应用自己注册的 `will-navigate` 监听器（源码即 `navigationPolicy.ts` 的处理器）取出来，用假事件直接调用，看是否抛异常/是否 `preventDefault`。
- 渲染进程发起导航：`webContents.executeJavaScript(src, false)`（无用户手势）执行 `location.href / assign / replace`、合成 `a.click()`、动态 `<meta http-equiv=refresh>`、`form.submit()`（GET）、`window.open`；以及 Playwright 真实鼠标点击（可信事件）一个无 target 的 `<a href>`。
- 目标：隔离沙箱临时目录下的 `evil/evil.html`，其脚本把 `document.title` 改成 `EVIL-LOADED|api=...` 并调用 `getThemeMode()`。
- 每条结束后若已离开应用页：在当前文档执行探针（`typeof window.electronAPI`、调用只读 `getThemeMode()`、取 body/HTML），再由主进程 `loadURL` 恢复应用页（主进程发起的加载不触发 `will-navigate`）。
- 可加载性对照：主进程在一个独立隐藏窗口（无 preload）里 `loadURL` 每个目标，看 Chromium 本身能否加载并执行 evil 脚本。

## 结果一：可加载性对照（与策略无关）

| 目标 | Chromium 能否加载 evil.html 并执行脚本 |
| --- | --- |
| `file:///C:/<HOME>/.../evil/evil.html`（带盘符） | 能（title `EVIL-LOADED`） |
| `file://127.0.0.1/C$/<HOME>/.../evil.html`（回环 UNC） | 能 |
| `file:///C%3A/...`、`file:///C\|/...` | 能 |
| `file:///<HOME>/.../evil.html`（去盘符） | 不能：`ERR_FILE_NOT_FOUND (-6)`，**不会按当前盘符解析** |
| `file://localhost/<HOME>/...`（去盘符） | 不能：`ERR_FILE_NOT_FOUND` |
| `.../evil%2Fevil.html`、`.../evil%5Cevil.html` | 不能：`ERR_FAILED (-2)` |
| `file:///etc/hosts` | 不能：`ERR_FILE_NOT_FOUND` |

## 结果二：导航矩阵（启动器窗口，最终第 3 次运行）

“抛异常”= 应用监听器直接调用时抛出（全部为 `TypeError [ERR_INVALID_FILE_URL_PATH]`）。脚本方式 = href / assign / replace / 合成 a.click / meta refresh / form GET。`etc/hosts`、去盘符、`%2F` 三组测了全部 6 种；`%5C` 测了 href、assign、合成点击；相对 `%5C` 测了 href、合成点击；其余只测 href。

| 用例 | 抛异常 | 脚本方式导航结果 | 可信点击 `<a>` | `window.open` | 加载后 `window.electronAPI` / `getThemeMode()` |
| --- | --- | --- | --- | --- | --- |
| 应用页自身（对照） | 否，放行 | 提交（重新加载应用页） | — | — | — |
| 带盘符外来 html（对照） | 否，`preventDefault` | 拦截，无提交 | preload 截下，无 `will-navigate`，无导航 | — | — |
| `https://b02.invalid/x`（对照） | 否，`preventDefault` | 拦截 | — | — | — |
| `file:///etc/hosts` | **是**（must be absolute） | **6 种全部放行**：离开应用页 → `did-fail-load ERR_FILE_NOT_FOUND` → 错误页提交在该 URL | preload 截下，未导航 | 拒绝，无新窗口 | 错误页上 `object` / 调用成功 |
| 去盘符 evil.html | **是** | **6 种全部放行**，`ERR_FILE_NOT_FOUND`，evil 脚本未执行（title=`evil.html`，body 空） | preload 截下 | 拒绝 | `object` / 调用成功 |
| `%2F` 变体 | **是**（encoded \ or /） | **6 种全部放行**，`ERR_FAILED`，evil 未执行 | preload 截下 | 拒绝 | `object` / 调用成功 |
| `%5C` 变体 | **是** | 放行，`ERR_FAILED`，evil 未执行 | preload 截下 | — | `object` / 调用成功 |
| 去盘符 + `%2F` | **是** | 放行，`ERR_FAILED` | — | — | `object` / 调用成功 |
| 相对 `/Users/...`（去盘符） | 否（相对解析补回 `C:`），`preventDefault` | 拦截 | — | — | — |
| 相对 `/.../evil%5Cevil.html` | **是** | 放行，`ERR_FAILED` | preload 截下 | — | `object` / 调用成功 |
| `file://localhost/C:/...` | 否，`preventDefault` | 拦截 | — | — | — |
| `file://localhost/`（去盘符） | **是** | 放行（提交较慢，约 2.5 s 后），`ERR_FILE_NOT_FOUND` | — | — | `object` / 调用成功 |
| `file://127.0.0.1/C$/...`（回环 UNC） | 否，`preventDefault` | 拦截 | — | — | — |
| `file:///C\|/...` | 否 | 拦截 | — | — | — |
| `file:/Users/...`（单斜杠） | 否 | 拦截 | — | — | — |
| `file:///C%3A/...` | 否 | 拦截 | — | — | — |

主进程侧：
- 25 次抛异常的导航对应 25 条 `uncaughtException`（13 条 “File URL path must be absolute”，12 条 “must not include encoded \ or / characters”），与放行次数一一对应。
- 抛异常时应用监听器之后的记录器一次也没被调用：emit 在异常处中断，`event.preventDefault()` 未执行。
- 应用自己的 `uncaughtException` 处理器（`electron/logging.ts`）只记 `[CRITICAL]` 日志（内容已脱敏）；无崩溃、无渲染进程退出；主进程在每次异常后继续响应后续操作（`dialog.showErrorBox` 是同步阻塞的，若弹出主进程会卡住，实际没有），因此没有错误框。

## 结果三：利用前提（不可信内容能否发起这类导航）

| 渠道 | 实测 | 结果 |
| --- | --- | --- |
| 模型回答里的 Markdown 链接（overlay，loopback 假模型，`codeOutputFormat=markdown`） | 回答含 `file:///etc/hosts`、去盘符、`%5C`、相对 `%5C`、https、原始 `<a>`、autolink 七种链接，两个阶段 DOM 里都是 7 个 `<a>`。流式阶段每个链接只点了左键（7 次）；结束后每个链接点左键、中键、键盘 Enter（21 次） | DOM：`m-etc-hosts`、`m-driveless`、`m-enc5C` 三个 `file:` 绝对链接的 `<a>` 无 href；原始 HTML 的 `m-raw-html` 也无 href；autolink 渲染成文字为 `file:///etc/hosts`、无 href 的 `<a>`。**相对 `/…%5C…` 链接保留 href**，解析为会让 `isAppPage` 抛异常的 URL。点击：`m-raw-html` 在结束阶段的左键、中键（`locator.click` 5 s 超时）和键盘（`locator.focus` 5 s 超时）三次都没有真正触发，**结束阶段的这三种操作未验证**，只保留上面 DOM 无 href 这一观察（它在流式阶段的 1 次左键执行了，当时同样无 href）。除这 3 次外其余 25 次操作都执行了：均未出现 `will-navigate`，overlay 未离开应用页，无新窗口，无 `uncaughtException`；其中相对 `%5C` 链接（左键 2 次、中键、Enter）同样没有导航（脚本未直接记录 preload 的 `openClickedLink` 是否参与，只记录了结果）。`m-https` 作为正对照，4 次操作（流式左键，结束后左键、中键、Enter）各产生一条外部打开（隔离日志 4 条 `external-open https://b02.invalid/x`）。 |
| 默认 `codeOutputFormat=plain` | 同一回答 | 纯文本显示，无任何链接 |
| `window.open` / `target=_blank` | 脚本 `window.open(...)` | `setWindowOpenHandler` 拒绝，无新窗口 |
| 从其他程序拖入链接 | CDP `Input.dispatchDragEvent`（text/uri-list） | 包括带盘符对照在内都没有触发任何导航，此模拟方式不能代表真实 OS 拖放：**未验证** |

能触发放行的只有“应用页内已有脚本执行”这一前提（`location.*`、合成点击、meta refresh、表单提交）。应用页一旦能执行任意脚本，本来就能直接调用 `window.electronAPI`，这条缺陷不额外扩大权限。

## 结论

**分级：处理器抛异常但外来内容加载不了。**

- 推断的“fail-open”在 Windows 上属实：`isAppPage` 对去盘符、`file://localhost/` 去盘符、含 `%2F` / `%5C` 的 file URL 抛 `ERR_INVALID_FILE_URL_PATH`，`will-navigate` 处理器在 `preventDefault()` 前中断，导航被放行，应用窗口离开应用页，主进程留下 `uncaughtException`。
- 但所有能让它抛异常的 URL 形式，Chromium 也加载不了（`ERR_FILE_NOT_FOUND` / `ERR_FAILED`），提交的是空白错误页，外来页面的脚本没有执行。错误页文档里 `window.electronAPI` 存在且能调用只读接口，但没有攻击者内容在那里运行。
- 在已测渠道里没找到不可信内容触发它的路径：回答里的 `file:` 链接 href 被清掉，已执行的点击都没有引起导航（原始 HTML 链接在结束阶段的点击超时，未验证；见「审查后修正」）。

影响范围：所有挂 preload 的窗口都共用 `installNavigationPolicy`（`web-contents-created`），矩阵在启动器上测，Markdown 渠道在 overlay 上测。现实后果是策略不是 fail-closed，加上一条“已能在应用页执行脚本”时可把窗口导航成空白错误页（可用性问题）和一条 `[CRITICAL]` 日志。按当前实测，不构成外来内容拿到 preload API。

打包版：未验证（本机打包守卫阻止 Windows 本地打包）。依据：打包版用同一 Electron 43.1.0 / Chromium 与同一 `isAppPage`（只是 `app.getAppPath()` 指向 `app.asar`），抛异常发生在 `fileURLToPath`，与路径比较无关；打包时没有改 Electron fuses；启动器的 `webSecurity` 在 `NODE_ENV=production` 下与打包版一样为开（`isDev = isEnvDev && !isPackaged`）。因此预期结论相同。

## 未验证项

- 打包版（NSIS/便携包）实机。
- 真实 OS 拖放（从浏览器或资源管理器把链接拖进窗口）；CDP 模拟拖放对照组也未触发导航，无法下结论。
- 回答最终渲染：本机隐藏 overlay 每秒 1 帧，结束后 DOM 的链接仍无 `target` 属性，不能确认最终渲染是否换成了 react-markdown；两阶段 DOM 的链接结果一致。
- 其他 file URL 变形（例如 Chromium 与 Node 解析分歧的更冷僻写法）只覆盖了上表所列；也没有测设置、模型选择、裁剪等其他窗口（同一策略）。
- macOS 按要求未测。

## 执行中的偏差

- 第 2 次运行的可加载性对照包含 `file:/Users/...`（单斜杠），Chromium 将其规范化为 `file://users/<USER>/...`，即主机名为 `users` 的 UNC 路径，加载结果 `ERR_FILE_NOT_FOUND`。这可能让系统尝试解析主机名 `users`（隔离守卫看不到 OS 层的 SMB/名称解析）。第 3 次起已从对照中删除；导航矩阵中该用例被策略拦截，没有加载。
- 回环 UNC `\\127.0.0.1\C$` 的对照访问了本机管理共享，仅限本机回环。

## 若修复，最小改法（未实施）

`installNavigationPolicy` 改为失败即拒绝：`will-navigate` 中先算 `let allowed = false; try { allowed = isAppPage(event.url); } catch {}`，不允许就 `preventDefault()`；或在 `isAppPage` 内把 `fileURLToPath` 包进 try，异常返回 `false`。再在现有 AG24 用例的自动导航里加一条 `location.href = 'file:///etc/hosts'`（Windows 上即可复现），断言窗口 URL 不变且无 `uncaughtException`。

## 文件

- `b02-navigation.mjs`、`b02-markdown.mjs`、`b02-drop.mjs`：实验脚本
- `raw/navigation-matrix.json`、`raw/navigation-run.log`：导航矩阵（最终运行）
- `raw/markdown-links.json`、`raw/markdown-run.log`：Markdown 链接渠道
- `raw/drop.json`、`raw/drop-run.log`：拖放模拟
- `raw/markdown-harness-frames-timeout.log`：回归套件帧等待超时记录

## 修复

改为失败即拒绝（未提交）。

### 改了什么

- `electron/services/navigationPolicy.ts`
  - `isAppPage`：`file:` 分支把 `fileURLToPath` / `path.resolve` 包进 `try`，抛异常返回 `false`。
  - `will-navigate` 处理器：`let allowed = false; try { allowed = isAppPage(event.url); } catch {}`，不允许就 `preventDefault()` 并打原有警告。其它行为不变。
- `electron/margin/__tests__/navigationPolicy.test.mjs`
  - 模拟的 `app.getAppPath()` 按平台取值（Windows 带盘符 `C:\temp\resources\app.asar`，其它平台保持原 `/Applications/...`）。原测试用无盘符路径，在 Windows 上修复前后都无法通过。
  - 新增：`file:///etc/hosts`、`file://localhost/etc/hosts`、无盘符应用路径、含 `%2F` / `%5C` 的应用路径，`isAppPage` 不抛且为 `false`；`will-navigate` 处理器对其中三条不抛且调用 `preventDefault`。
  - 新增用例：`isAppPage` 本身抛异常（未打包时读取 `process.env` 抛出）时处理器仍 `preventDefault` 并只打一条警告。
- `tests/margin/outbound-renderer.test.mjs`（AG24）：原断言之后加一步，页面脚本执行 `window.location.href = 'file:///etc/hosts'`，等 1.5 s 后断言 `page.url()` 仍是应用页，且 `window.electronAPI` 仍为 `object`。

### 修复前后

| 测试 | 修复前（测试已更新） | 修复后 |
| --- | --- | --- |
| `navigationPolicy.test.mjs` | 1 过 / 3 败，exit 1：`File URL path must be absolute`（含处理器抛出）、新用例 `synthetic` 抛出 | 4/4 过，exit 0 |
| `outbound-renderer.test.mjs` | 只跑 AG24：0/1，exit 1，`page.url()` 变为 `chrome-error://chromewebdata/` | 全文件 15/15 过，exit 0 |
| `loggingPrivacy.test.mjs` | — | 11/13，exit 1 |
| `appIdentity.test.mjs` | — | 5/7，exit 1 |

`loggingPrivacy` 与 `appIdentity` 的失败与本修复无关：把 `navigationPolicy.ts` 临时换回 HEAD 版重建后跑出相同的失败（`fix-baseline-unrelated.log`）。`loggingPrivacy` 第 1、11 条断言 POSIX 路径（如 `/synthetic/temp/debug.log`）；`appIdentity` 第 5、6 条在 Windows 上创建符号链接 `EPERM`（无符号链接权限）。均为 Windows 本机环境问题。

### 命令

Node 26.0.0（`%LOCALAPPDATA%\margin-tools\node-v26.0.0-win-x64` 置于 PATH 最前），在工作树根目录：

```
node node_modules/typescript/bin/tsc -p electron/tsconfig.json --noEmit           # exit 0
node -e "require('fs').rmSync('dist-electron', { recursive: true, force: true })"
node scripts/build-electron.js                                                    # exit 0
node node_modules/vite/bin/vite.js build                                          # exit 0
node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 --test-reporter=tap electron/margin/__tests__/navigationPolicy.test.mjs
node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 --test-reporter=tap electron/margin/__tests__/loggingPrivacy.test.mjs
node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 --test-reporter=tap electron/margin/__tests__/appIdentity.test.mjs
node scripts/margin/isolation/run-node.mjs --allow-exec Electron:esbuild --test --test-timeout=180000 --test-reporter=tap tests/margin/outbound-renderer.test.mjs
```

修复前的 AG24 只跑该用例：在上面 outbound 命令中加 `--test-name-pattern="app windows refuse foreign navigation"`。outbound 按 `run-gates.mjs` 的 `outbound-renderer` 步骤用 `--allow-exec Electron:esbuild` 和 180 s 超时。未跑 regression / storage，未调用任何真实或付费服务。结束后无残留 `electron.exe`。

日志：`fix-before.log`、`fix-after-build.log`、`fix-after-navigationPolicy.log`、`fix-after-outbound-renderer.log`、`fix-after-loggingPrivacy.log`、`fix-after-appIdentity.log`、`fix-baseline-unrelated.log`。日志中的用户名已替换为 `<USER>`，用户目录替换为 `<HOME>`。

### 未验证

- macOS（新增的单元断言在 POSIX 上应同样成立，未在 macOS 上跑）。
- 打包版（NSIS / 便携包）。
- 公开 CI。

## 审查后修正

针对 Codex 审查的 4 条（均成立），未提交。产品代码（`navigationPolicy.ts`）未再改。

### 改了什么

1. **AG24 不再靠固定等待**（`tests/margin/outbound-renderer.test.mjs`）。原写法在 `location.href = 'file:///etc/hosts'` 后固定等 1.5 s 看 `page.url()`；若导航被放行但错误页还没提交，会误通过。现在触发前用 `mainRead`（带防重复守卫）在启动器 webContents 上追加一个 `will-navigate` 监听，记录 `url` 与 `event.defaultPrevented`（排在应用处理器之后，读到的是处理器的结果）；触发后最多等 10 s 直到出现目标 URL 的记录，断言有记录且 `defaultPrevented === true`；应用处理器抛异常时 emit 中断，记录不会出现，用例失败。原来的 `page.url()` 与 `electronAPI` 断言保留；`finally` 中移除监听。
2. **非 Windows 不碰真实系统文件**（`b02-navigation.mjs`、`b02-markdown.mjs`、`b02-drop.mjs`）。无盘符类目标（`file:///etc/hosts` 及由去盘符沙箱路径派生的全部目标：`driveless`、`driveless-enc2F`、`relative-driveless`、`relative-enc5C`、`localhost-driveless`、`single-slash-driveless`；Markdown 中对应 `m-etc-hosts`、`m-driveless`、`m-relative-enc5C`、`m-raw-html`）只在 `win32` 上运行，其它平台在结果里记为 `skipped`（附原因）。对这些目标不读正文：可加载性对照只记 `loadURL` 结果、失败码、最终 URL 与标题，`body` 记为 `not read (driveless target)`；导航矩阵与拖放的离开后探针只记 `typeof window.electronAPI` 与 `getThemeMode()`，不取 body/HTML。沙箱内目标照旧。
3. **实验结果不覆盖**（三个脚本）。每次运行写入新目录：`--out <目录>`，缺省为 `raw/run-<ISO 时间>/`；目录用不带 `recursive` 的 `mkdirSync` 创建（已存在即报错），结果文件以 `flag: 'wx'` 写入（存在即拒绝）。已有 `raw/` 下文件未动。复跑命令见下。
4. **结果三 Markdown 一行按 `raw/markdown-links.json` 重写**：流式阶段只做了左键；结束阶段三种操作都做了，但 `m-raw-html` 的三次都超时未触发，标为未验证，只保留其无 href 的 DOM 观察；其余按记录写明次数与结果。

### 实验脚本复跑命令（本次未重跑）

在工作树根目录，经隔离守卫；每次给一个不存在的新目录（或省略 `--out` 用 `raw/run-<时间>/`），控制台输出如需保存请重定向到同样新的文件：

```
node scripts/margin/isolation/run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-navigation.mjs --out docs/margin/evidence/B-02/raw/run-<时间>-navigation
node scripts/margin/isolation/run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-markdown.mjs --out docs/margin/evidence/B-02/raw/run-<时间>-markdown
node scripts/margin/isolation/run-node.mjs --allow-exec Electron docs/margin/evidence/B-02/b02-drop.mjs --out docs/margin/evidence/B-02/raw/run-<时间>-drop
```

上文「命令与退出码」「文件」两节中的 `raw/*.json` 是改动前脚本的产物，路径不变。本次只做了 `node --check`（三个脚本均 exit 0），未实际运行，`win32` 外的跳过分支未在 macOS/Linux 上执行过。

### 验证

Node 26.0.0，工作树根目录，经隔离守卫。

| 步骤 | 结果 |
| --- | --- |
| `navigationPolicy.ts` 临时换成 `git show HEAD:...`，清空 `dist-electron` 后 `build-electron.js`，只跑 AG24（`--test-name-pattern="app windows refuse foreign navigation"`） | 构建 exit 0；AG24 0/1，exit 1：`will-navigate for file:///etc/hosts reached the listener after the app's handler (none within 10 s: the app's handler threw)`（新断言在等待超时后失败，不是固定等待）。见 `fix2-before.log` |
| 恢复修复版 | 换回前已把当前文件备份到 scratchpad；恢复后 `git diff electron/services/navigationPolicy.ts` 与换回前逐字节相同 |
| 清空 `dist-electron` 后 `node scripts/build-electron.js` | exit 0 |
| `tsc -p electron/tsconfig.json --noEmit` | exit 0 |
| 三个实验脚本 `node --check` | 均 exit 0 |
| `navigationPolicy.test.mjs` | 4/4，exit 0 |
| `outbound-renderer.test.mjs`（整个文件，`--allow-exec Electron:esbuild`，180 s） | 15/15，exit 0（含改后的 AG24） |

未跑 regression / storage，未调用真实或付费服务。结束后本工作树无残留 `electron.exe`（`Get-CimInstance Win32_Process` 查 `electron.exe`：本机无任何 `electron.exe` 进程）。

日志：`fix2-before.log`、`fix2-after-build.log`、`fix2-after-navigationPolicy.log`、`fix2-after-outbound-renderer.log`；用户名替换为 `<USER>`，用户目录替换为 `<HOME>`。

### 偏离

- 第 4 条按要求改写了「结果三」原有的一行；CONTRIBUTING 规定证据只写一次，这是本次唯一改动的已有内容，其余为追加。
- 「结论」第 3 条与「执行中」所述“回答 Markdown 链接被 preload 截下”仍是原文，未按新口径改写（只改了指定行）：实测只能说明点击后无 `will-navigate`、无导航，`m-raw-html` 结束阶段未验证。

## 勘误（2026-12-01，第二轮审查后）

只追加，不改前文。产品代码（`navigationPolicy.ts`）未再改。

1. **实验脚本已冻结，仅 Windows。** `b02-navigation.mjs`、`b02-markdown.mjs`、`b02-drop.mjs` 顶部注明为 2026-12-01 在 Windows 上一次性运行的历史实验、不再维护，后续回归由 AG24（`tests/margin/outbound-renderer.test.mjs`）与 `electron/margin/__tests__/navigationPolicy.test.mjs` 承担。脚本在 import 之后、任何 `mkdirSync`、沙箱创建或启动服务之前检查平台，非 `win32` 打印原因并 `process.exit(1)`；其后逐项的 `IS_WIN` 跳过逻辑原样保留。三个脚本只做了 `node --check`（均 exit 0），未运行。`raw/` 下的结果（`navigation-matrix.json`、`markdown-links.json`、`drop.json` 及对应日志）来自「审查后修正」一节之前的脚本版本，即「命令与退出码」一节所列运行时的版本；之后的两次脚本改动（「审查后修正」第 2、3 条及本节）都没有重跑。
2. **Enter 观测边界。** 结果三 Markdown 一行中的键盘 Enter：结束阶段发送过 Enter；未核实每次按键时指定链接持有焦点，也未逐次关联目标激活结果，因此逐链接 Enter 行为未验证。
3. **非 Windows 的三种对照。** 回环 UNC（`file://127.0.0.1/C$/...`）、竖线盘符（`file:///C|/...`）、编码冒号（`file:///C%3A/...`）都由带盘符的 URL 派生，非 Windows 上无法构造；「审查后修正」第 2 条的跳过逻辑未覆盖它们，非 Windows 运行会产生标错的结果。现已因整脚本限定 Windows 而不再产生。
4. **「审查后修正 / 偏离」第 2 条已过时。** 其中说「结论」第 3 条仍是原文、未按新口径改写；结论已同步修改，见 `acceptance.md`。
5. **AG24 目标改为沙箱内 `%2F` 地址。** 原探针目标 `file:///etc/hosts` 在 macOS/Linux 上指向真实系统文件。现改为本用例隔离沙箱（`makeSandbox('ag24-navigation')` 的 `tmp` 目录）下的 `<沙箱 tmp 的 file URL>/sub%2Fpage.html`：先对目录 `pathToFileURL`，再拼接字面 `/sub%2Fpage.html`，用例先断言 URL 含 `%2F`、不含 `%252F`。这是旧实现路径转换（`fileURLToPath`，Windows 与 POSIX 都拒绝编码分隔符）会抛异常的输入，修复后被拒绝。断言消息不再直接归因：超时时写「未观察到记录（可能是处理器抛异常或事件未发出）」。will-navigate 后置探针、`defaultPrevented` 断言及页面地址 / `electronAPI` 断言保留。

### 修复前后（第 3 轮）

Node 26.0.0，工作树根目录，经隔离守卫。

| 步骤 | 结果 |
| --- | --- |
| 当前 `navigationPolicy.ts` 备份到 scratchpad，换成 `git show HEAD:...`，清空 `dist-electron` 后 `build-electron.js`，只跑 AG24（`--test-name-pattern="app windows refuse foreign navigation"`） | 构建 exit 0；AG24 0/1，exit 1：`will-navigate for file:///C:/Users/<USER>/.../margin-isolation-ag24-navigation-.../tmp/sub%2Fpage.html reached the listener after the app's handler (no record observed within 10 s: ...)`；`%2F`/`%252F` 前置断言已通过，主进程输出有一条 `[CRITICAL] Uncaught Exception`。见 `fix3-before.log` |
| 恢复修复版 | `cmp` 与备份一致 |
| 清空 `dist-electron` 后 `node scripts/build-electron.js` | exit 0（`fix3-after-build.log`） |
| `navigationPolicy.test.mjs` | 4/4，exit 0（`fix3-after-navigationPolicy.log`） |
| `outbound-renderer.test.mjs`（整个文件，`--allow-exec Electron:esbuild`，180 s） | 15/15，exit 0，含改后的 AG24（`fix3-after-outbound-renderer.log`） |

未跑 regression / storage，未调用真实或付费服务。日志中的用户名已替换为 `<USER>`。

第四轮（Codex P3）：`outbound-renderer.test.mjs` AG24 的探针 URL 断言改为只检查结尾 `probeTarget.endsWith('/sub%2Fpage.html')`，避免临时目录名自带 `%2F`/`%252F` 时误判。改后经隔离守卫（`--allow-exec Electron:esbuild`）跑整个文件 15/15，exit 0（AG24、AG60 均通过），见 `fix4-after.log`；未调用真实或付费服务。
