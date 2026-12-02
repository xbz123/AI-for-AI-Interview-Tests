# REF-10 主线程验收（2026-12-01）

补充 [verification.md](verification.md)。基线 `b3303bbf0593c675811b8b9981bdef963d54a54b` 加本分支未提交改动，Windows 11，Node 26.0.0。

## 独立复跑

| 检查 | 结果 |
| --- | --- |
| `run-gates.mjs --only clean-dist,build-electron,retired,preload-contract,ipc-channels,tests`（输出到临时目录） | tests 以外全部通过 |
| 单元测试 | 1315 条，1273 通过，42 失败；守卫拦截 0，无未完成文件 |
| 与审计基线 43 条失败对比 | 没有新增；少的 1 条是随处理器删除的 `gemini-chat` 图片路径用例 |
| `tsc --noEmit -p .`、`tsc -p electron/tsconfig.json --noEmit`、`vite build` | 退出 0 |
| `startup-smoke`（经守卫） | 退出 0（1 通过，1 条 macOS 专用跳过） |

`outbound-renderer` 没有复跑，结果以 `gates/outbound-renderer.log` 为准。

## 差异审查

审查了产品代码差异、删除位置参数后的调用点和测试断言改动，没有发现用户可见行为改变。

遗留（未改）：

- `src/i18n.zh.ts` 里 `Screen vision did not return a result for this turn.` 的译文已无使用方。
- `localStorage` 的 `natively_last_meeting_start` 现在只写入和删除、不读取；练习模式分支改过它的写入行，所以保留。
- `retired` 门禁规则没有为本次删除项增加条目（候选见 verification.md）。

未验证：macOS、`regression`（本次改过其中一条断言）、`storage`、`guard-selftest`、公开 CI、真实服务。

## Codex 审查与公开 CI（2026-12-02）

- Codex（`codex review --base main`）静态审查没有发现产品行为回归。唯一一条 P2：要求在合并后的版本上跑完整门禁，包括 `regression`、`storage`、`guard-selftest`、`practice-demo`。
- 分支并入含 B-01 的最新 `main` 后（`6d931c3ca`），推到公开仓库的临时分支，跑了两套 CI：
  - Windows compile：通过。
  - macOS 完整门禁：通过。tests 1385/1385，regression 24/24，storage 4/4，practice-demo 4/4，startup 2/2，outbound-renderer 15/15，guard-selftest 通过。
- 2026-12-02 合入 `main`。
