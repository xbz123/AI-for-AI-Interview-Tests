# B-03 验证记录：设置 / 模型选择 / 截图选区窗口在打包版不再加载开发地址

基线 `origin/main` = `b3303bbf0`，分支 `claude/helper-window-dev-url`，Windows 11 本机，Node 26.0.0，全部测试经隔离守卫运行。

## 问题

`electron/SettingsWindowHelper.ts`、`electron/ModelSelectorWindowHelper.ts`、`electron/CropperWindowHelper.ts` 只用 `process.env.NODE_ENV === "development"` 判断开发模式；启动器 / overlay（`electron/WindowHelper.ts`）和导航策略（`electron/services/navigationPolicy.ts`）要求 `!app.isPackaged && NODE_ENV === 'development'`。

## 触发条件

打包版进程继承了 `NODE_ENV=development`（例如从设了该变量的终端、IDE 或系统环境启动）。三个窗口在启动时就被预建（`main.ts` 的 `preloadWindow()` / `preload()`），主进程直接 `loadURL('http://localhost:5180?window=…')`，不经过 `will-navigate`，导航策略拦不住。5180 无服务时三个窗口不可用；有其它服务时，该页面装在带 preload 的窗口里，可调用 `electronAPI`。

## 改动

- 三个文件各一行：`const isDev = !app.isPackaged && process.env.NODE_ENV === "development"`（与 `WindowHelper` 一致）。不改其它行为，不改 `WindowHelper` 与 `navigationPolicy`。
- 新增行为测试 `electron/margin/__tests__/helperWindowStartUrl.test.mjs`：用 `typescript.transpileModule` + `vm` 加载真实的 `WindowHelper`、`SettingsWindowHelper`、`ModelSelectorWindowHelper`、`CropperWindowHelper`，模拟 `electron`（`BrowserWindow` 记录 `loadURL` 实参），调用启动时的真实入口（`WindowHelper.createWindow()` 建 launcher 与 overlay，settings / model-selector 的 `preloadWindow()`，cropper 的 `preload()`），在 darwin 与 win32 两种 `process.platform` 下断言 5 个窗口：
  - 打包 + `NODE_ENV=development`：全部 `file:`，路径以 `/dist/index.html` 结尾，`window=` 依次为 `launcher, overlay, settings, model-selector, cropper`，且都带 preload；
  - 未打包 + `development`：全部 `http://localhost:5180`，`window=` 同上；
  - 未打包 + `production`：全部 `file:` 且以 `/dist/index.html` 结尾。

## 修复前后

| 检查 | 修复前（HEAD） | 修复后 |
| --- | --- | --- |
| helperWindowStartUrl | 6 项 4 过 2 败，exit=1：两种平台的打包 + development 用例中 settings、model-selector、cropper 均加载 `http://localhost:5180?window=…`；launcher / overlay 已是 `file:`（[before.log](before.log)） | 6/6，exit=0（两次） |
| tsc `-p electron/tsconfig.json --noEmit` | — | exit=0 |
| build-electron | exit=0 | exit=0 |
| navigationPolicy.test.mjs | 3 项 1 过 2 败 | 3 项 1 过 2 败（同 HEAD） |
| appIdentity.test.mjs | 7 项 5 过 2 败 | 7 项 5 过 2 败（同 HEAD） |
| outbound-renderer | 第 1 次 15/15；第 2 次 14/15（AG60 败） | 第 1 次 14/15（AG60 败）；第 2 次 15/15 |
| startup-smoke | — | 两次均 1 过 1 跳过（macOS 专项），exit=0；5 个窗口都出现，launcher 与 settings 就绪 |

说明：

- navigationPolicy 的 2 条失败是 Windows 专有问题：测试用 macOS 形式的 `file:///Applications/...` 地址，在 win32 上 `fileURLToPath` 抛 `ERR_INVALID_FILE_URL_PATH`。本改动不涉及该文件，HEAD 上结果相同。
- appIdentity 的 2 条失败是已知的 Windows symlink EPERM，HEAD 上相同。
- outbound-renderer 的 AG60（帮助 / 会议记录 / 错误回退切换语言）在 HEAD 和修复后各失败一次、通过一次，属于时序抖动，与本改动无关。
- 一次过程失误：做 HEAD 对照时用补丁回贴修复失败（换行差异），随后那次标为“with fix”的 build + outbound-renderer 实际仍是 HEAD 源码，已在日志中改名并移入 [head-baseline.log](head-baseline.log)；修复随后按原方式重新写回，并重跑了 build、tsc、新测试、outbound-renderer、startup-smoke（[after.log](after.log) 末段）。

## 命令

均把 `%LOCALAPPDATA%\margin-tools\node-v26.0.0-win-x64` 放 PATH 最前，后台无窗口运行；日志里用户名已替换为 `<USER>`。

```
node node_modules/typescript/bin/tsc -p electron/tsconfig.json --noEmit
node -e "require('fs').rmSync('dist-electron',{recursive:true,force:true})"
node scripts/build-electron.js
node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 electron/margin/__tests__/helperWindowStartUrl.test.mjs
node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 electron/margin/__tests__/navigationPolicy.test.mjs
node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 electron/margin/__tests__/appIdentity.test.mjs
node node_modules/vite/bin/vite.js build
node scripts/margin/isolation/run-node.mjs --allow-exec Electron:esbuild --test --test-timeout=180000 tests/margin/outbound-renderer.test.mjs
node scripts/margin/isolation/run-node.mjs --allow-exec Electron:osascript --test --test-timeout=180000 tests/margin/startup-smoke.test.mjs
```

未跑 regression / storage，未调用真实或付费服务，未更新快照。跑完后本工作树无残留 `electron.exe`。

## 未验证

- 打包版实机：未在真实打包产物中设 `NODE_ENV=development` 启动核对。
- macOS：darwin 分支只在模拟的 `process.platform` 下覆盖，未在 macOS 实机运行。
- 公开 CI：未推送，未在 GitHub Actions 上运行。

## 审查后修正（Codex 第三轮）

问题：测试给 VM 的 `__dirname` 是 `REPO/electron`，`WindowHelper.ts` 的 `path.join(__dirname, '../../dist/index.html')` 因此解析到仓库外的 `<REPO 上一级>/dist/index.html`，而旧断言只查 `pathname.endsWith('/dist/index.html')`，分辨不出是否加载包内页面。

改动（仅 `electron/margin/__tests__/helperWindowStartUrl.test.mjs`）：

- `APP_ROOT = REPO`，与 mock 的 `app.getAppPath()` 相同；VM 的 `__dirname` 改为构建产物位置 `path.join(APP_ROOT, 'dist-electron', 'electron')`，`__filename` 相应为该目录下的 `<名称>.js`。
- `assertBundled` 改为逐字比较：每个窗口 URL 在 `?`/`#` 之前的部分必须等于 `` `file://${path.join(APP_ROOT, 'dist', 'index.html')}` ``（与产品代码同样拼接，不经 `new URL`）；失败信息列出所有出错窗口及期望值。
- preload 断言为精确等于 `path.join(<VM __dirname>, 'preload.js')`。

结果（均经 `node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 electron/margin/__tests__/helperWindowStartUrl.test.mjs`，Node 26）：

| 运行 | 日志 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 修改后的测试，当前修复版 | `fix2-after.log` | 0 | 6 pass / 0 fail |
| 变异：`__dirname` 改回 `path.dirname(file)` | `fix2-mutation-dirname.log` | 1 | 2 pass / 4 fail（packaged+development 与 unpackaged+production，darwin/win32 各二；均为 launcher、overlay 指向 `.worktrees\dist\index.html`） |
| 变异：三个 helper 换回 HEAD 版本 | `fix2-before.log` | 1 | 4 pass / 2 fail（packaged+development，darwin/win32；settings、model-selector、cropper 加载 `http://localhost:5180`） |

两次变异后均已恢复：测试文件改回构建目录 `__dirname`，三个 helper 从备份拷回，`git diff` 确认三处 `const isDev = !app.isPackaged && process.env.NODE_ENV === "development"` 仍在，恢复后重跑 `fix2-after.log` 为 6/6。