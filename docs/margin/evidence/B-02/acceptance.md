# B-02 修复主线程验收（2026-12-01）

补充 [verification.md](verification.md) 末尾的「修复」一节。基线 `b3303bbf0593c675811b8b9981bdef963d54a54b` 加本分支未提交改动，Windows 11，Node 26.0.0。

## 差异审查

- `electron/services/navigationPolicy.ts`：`isAppPage` 在 `fileURLToPath` 抛异常时返回 `false`；`will-navigate` 处理器在检查抛异常时也调用 `preventDefault`。没有改动其它导航、`window.open` 和外链规则。
- `navigationPolicy.test.mjs`：模拟应用路径改成按平台取值。原来用的是无盘符路径，在 Windows 上修复前就会失败。另外新增了两类断言：无盘符和编码分隔符的地址不抛异常且被拒绝；检查本身抛异常时导航仍被拒绝。
- `outbound-renderer.test.mjs` 的 AG24 用例：在真实窗口里由脚本执行 `location.href = 'file:///etc/hosts'`，断言页面仍停在应用页，且 `electronAPI` 仍然可用。

## 独立复跑

日志不入库。

| 步骤 | 结果 |
| --- | --- |
| 清空 `dist-electron` 后运行 `node scripts/build-electron.js` | 退出 0 |
| `tsc -p electron/tsconfig.json --noEmit` | 退出 0 |
| `navigationPolicy.test.mjs`（经守卫） | 4/4，退出 0 |
| `outbound-renderer.test.mjs`（参数同 run-gates） | 15/15，退出 0 |

- 修复前的失败以子代理的 `fix-before.log` 为准：AG24 中页面变成了 `chrome-error://chromewebdata/`。主线程没有另行复现。
- `loggingPrivacy` 和 `appIdentity` 各有 2 条失败，均属已有的 Windows 失败（写死了 POSIX 路径；创建 symlink 报 EPERM），换回 HEAD 源码后结果相同，见 `fix-baseline-unrelated.log`。
- 复跑后没有残留本工作树的 `electron.exe`。

未验证：macOS、打包版、公开 CI。

## Codex 审查后复验（同日）

Codex（`gpt-6.2-astra`，medium，`codex review --uncommitted`）提了 4 条 P2，主线程逐条核对后都成立，已由子代理修正，详见 verification.md「审查后修正」：

1. AG24 原来固定等待后看页面地址，现改为在主进程监听这次 `will-navigate`，断言 `defaultPrevented`。换回修复前源码跑，它会失败（`fix2-before.log`）。
2. 三个实验脚本里的无盘符目标改成只在 win32 运行，并且不读页面正文，避免在 macOS/Linux 上读到真实的 `/etc/hosts`。
3. 实验脚本每次运行写到新目录，写文件用 `wx`，不再覆盖原有的 `raw/`。
4. 按 `raw/markdown-links.json` 改写「结果三」Markdown 那一行。主线程把「结论」里相应的说法也同步改了。

主线程复跑：清空后重建 `dist-electron` 退出 0；三个实验脚本 `node --check` 都退出 0；`navigationPolicy` 4/4；`outbound-renderer` 15/15；跑完没有残留进程。实验脚本修改后没有重新运行，非 Windows 平台的跳过分支也未验证。

## 收尾（第二轮审查和成本收益评估之后，同日）

第二轮审查后又和 Codex 讨论了取舍，结论是保留现有补丁，B-02 只做收尾，不做入口统一重构。辅助窗口入口的问题另立 B-03（分支 `claude/helper-window-dev-url`），其余加固项登记为 NAV-HARDEN。

- AG24 的目标改成测试沙箱里带 `%2F` 的 file URL。旧实现在 Windows 和 POSIX 上都会在这一步抛异常，所以不再依赖 `/etc/hosts` 这个系统路径。换回修复前的源码跑，AG24 失败（`fix3-before.log`）。
- 三个实验脚本已冻结：开头加了平台检查，不是 Windows 就直接退出，检查放在任何建目录、建沙箱的操作之前。`verification.md` 末尾追加了勘误，前文未改。

主线程复跑：

| 步骤 | 结果 |
| --- | --- |
| 清空后重建 `dist-electron` | 退出 0 |
| 三个实验脚本 `node --check` | 通过 |
| `navigationPolicy` | 4/4 |
| `outbound-renderer` 整个文件 | 14/15，AG24 通过；失败的是 AG60（界面切换语言的断言） |
| AG60 单独重跑两次 | 都通过 |

AG60 与导航无关。B-03 子代理在未改动的 HEAD 上也跑出过一次通过、一次失败，判断是时序抖动，不归入本修复。复跑后没有残留进程。

同一用例前半段还有一行 `window.open('file:///etc/hosts')`，它会被 `setWindowOpenHandler` 拒绝，不会加载这个文件，所以保持不动。

## Codex 第三轮审查后（同日）

- **[P3] 采纳**：AG24 检查探测地址时扫的是整个 URL，临时目录名里本身带 `%2F` 时会误判。已改成只检查地址是否以 `/sub%2Fpage.html` 结尾。
  - 子代理跑完整个 outbound-renderer 文件，15/15，日志见 `fix4-after.log`。
  - 主线程单独重跑 AG24，1/1，退出 0，跑完没有残留 `electron.exe`。
- **[P2] 不修，只登记**：冻结的实验脚本只脱敏未编码的用户名。如果用户名里有空格之类会被 URL 编码的字符（例如编码成 `%20`），编码后的形式会漏掉。本机用户名没有这类字符，这些脚本也已冻结、不会再跑，所以只在这里登记。
