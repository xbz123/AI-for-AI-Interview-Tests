# B-01 主线程验收复跑（2026-12-01）

补充 [verification.md](verification.md)。HEAD `b3303bbf0593c675811b8b9981bdef963d54a54b` 加本分支改动，Windows 11，Node 26.0.0。

复跑前从主工作区 `margin-mac/node_modules/electron`（43.1.0，与 lockfile 一致）只读复制 `dist/` 和 `path.txt` 到本工作树。每个文件单独经隔离守卫运行：`node scripts/margin/isolation/run-node.mjs --test --test-timeout=60000 --test-reporter=tap <file>`。

| 测试文件 | 结果 | 守卫拦截 |
| --- | --- | --- |
| `TccRepairBundleId` | 2/2，退出 0 | 0 |
| `TccRepairButtonAndIpc` | 10/10，退出 0 | 0 |
| `IntelligenceEngineRetryQuestion` | 19/19，退出 0 | 0 |
| `ResetConversation` | 6/6，退出 0 | 0 |
| `RetryHistoryPersistence` | 4/4，退出 0 | 0 |
| `SpeechActions` | 100/100，退出 0 | 0 |

- 后四个文件就是门禁里比基线多出的 4 条失败；有 Electron 二进制后全部通过，确认是依赖缺失所致。没有重新跑整个 tests 步骤。
- 构建产物 `dist-electron/electron/ipcHandlers.js` 中已无 `com.electron.meeting-notes`；打包版分支为 `APP_IDENTITY.appId`（本次构建身份 `temp`，`io.github.xbz123.temp`）。
- 产品代码里剩下的旧标识只在 `scripts/margin/isolation/storage-guard.cjs:22`，用于禁止测试碰其他应用的数据，保持不动。
- 修复前失败以 `new-test-before-fix.log` 为准（打包版场景实际值为旧标识），主线程没有另行复现。
- 未验证：macOS 实机点击“修复权限”及 TCC 记录是否重置；完整门禁和公开 CI。
