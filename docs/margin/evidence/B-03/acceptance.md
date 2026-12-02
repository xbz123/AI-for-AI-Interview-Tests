# B-03 主线程验收（2026-12-01）

补充 [verification.md](verification.md)。基线 `b3303bbf0593c675811b8b9981bdef963d54a54b`，加上本分支未提交的改动。环境：Windows 11，Node 26.0.0。

## 差异审查

- 只改了 `SettingsWindowHelper.ts`、`ModelSelectorWindowHelper.ts`、`CropperWindowHelper.ts` 三个文件，各一行：`isDev` 改成 `!app.isPackaged && process.env.NODE_ENV === "development"`，与 `WindowHelper.ts` 的判断一致。其它行为没有改动。
- 新测试 `helperWindowStartUrl.test.mjs` 加载真实的 WindowHelper 和三个 helper，从启动时实际调用的入口截获 5 个窗口传给 `loadURL` 的地址：
  - 打包且 `NODE_ENV=development`：5 个都是包内的 `dist/index.html`。
  - 未打包的开发运行：5 个都是 `localhost:5180`。
  - 未打包的生产运行：5 个都是包内页面。
  - darwin 和 win32 各跑一遍。
- 修复前失败以子代理的 `before.log` 为准：两个平台的“打包加 development”用例都失败，settings、model-selector、cropper 加载的是 `localhost:5180`。主线程没有另行复现。

## 独立复跑

| 步骤 | 结果 |
| --- | --- |
| 清空后重建 `dist-electron` | 退出 0 |
| `tsc -p electron/tsconfig.json --noEmit` | 退出 0 |
| `helperWindowStartUrl`（经守卫） | 6/6 |
| `startup-smoke`（经守卫） | 1 通过，1 条 macOS 专用用例跳过 |

`outbound-renderer` 由子代理跑过：第一次 AG60 失败，第二次 15/15；在 HEAD 上同样出现过一次通过、一次失败。主线程没有在这个分支上复跑。复跑后没有残留进程。

子代理在做 HEAD 对照时出过一次失误：有一轮标成“修复后”的结果，实际跑的仍是 HEAD 源码。这段日志已移进 `head-baseline.log`，修复后的结果以 `after.log` 末段为准，`verification.md` 里已写明。

未验证：打包版实机启动、macOS 实机、公开 CI。

## Codex 第三轮审查后（同日）

Codex 指出新测试给 VM 的 `__dirname` 是源码目录 `electron/`，`WindowHelper` 由此解析的 `../../dist/index.html` 在仓库外，而断言只看路径结尾，所以分辨不出是不是包内页面。核实成立，子代理已修：

- `__dirname` 改为构建产物位置 `<getAppPath()>/dist-electron/electron`。
- 每个窗口的地址（去掉查询串）必须逐字等于 `file://<getAppPath()>/dist/index.html`。
- preload 必须逐字等于 `<__dirname>/preload.js`。

| 验证 | 结果 |
| --- | --- |
| 修正后（`fix2-after.log`） | 6/6 |
| `__dirname` 临时改回源码目录（`fix2-mutation-dirname.log`） | 4 条失败，launcher 和 overlay 指向仓库外 |
| 三个 helper 换回 HEAD（`fix2-before.log`） | packaged+development 两条失败 |
| 主线程独立复跑 | 6/6，退出 0 |

审查的另一条意见是“提交前跑完整门禁”。其中 regression 和 storage 在本机 Windows 跑不了：regression 受隐藏窗口 1 fps 影响，storage 缺少 better-sqlite3 原生模块。这两项留给公开 CI。

## Codex 第四轮审查后（同日）

窗口逻辑没有新意见。唯一一条 [P2]：`fix2-before.log` 和 `fix2-mutation-dirname.log` 里留着本机用户目录。已由主线程把用户目录前缀统一替换成 `<USER>`，与同目录其他日志一致。日志里仍能区分包外路径 `.worktrees\dist` 和包内路径 `claude-b03-helper-dev\dist`。替换后本目录不再含用户名。

## 登记

架构审查提出的其余加固（`will-redirect`、`frame-src 'none'`、IPC 发送方校验、session 下载与权限）经评估只登记，不做，见 PLAN 的 NAV-HARDEN 条目。
