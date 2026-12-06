# GATEWAY-MODEL-LIST · 网关模型下拉显示全部已拉取的模型

分支 `claude/gateway-model-list`，基于 `main` `a1b45adfa`。2026-12-06 在本机 Windows 11 上运行。

## 问题

用户 2026-12-06 在 test.29 的设置 → AI 服务商 → 兼容网关里点“获取模型”后发现：模型字段里有当前模型名（如 `vertex-flash`）时，下拉只显示和它匹配的项，要先清空字段才能看到其他模型。用户要求：只要拉取过模型，下拉任何时候都显示全部模型。

根因：`src/components/settings/GatewayPanel.tsx` 的模型字段是 `<input list>` + 原生 `<datalist>`，Chromium 会按输入框当前文字过滤 datalist。

## 改动

- `GatewayPanel.tsx`：换成同文件里的 `ModelField`。拉取到模型后，输入框是 combobox，下拉（listbox）总是按顺序列出全部拉取到的模型，当前模型打勾高亮；仍可手动输入任意模型 ID。没拉取过时还是普通输入框。键盘：↑/↓ 移动，Enter 选中，Esc 只关下拉（不关设置窗口），点外面或 Tab 关闭。样式只用主题令牌。保存逻辑和数据结构不变，网关仍只保存一个模型。
- `src/i18n.zh.ts`：新增 “显示已获取的模型”“已获取的模型” 两条翻译。
- `docs/product.md`：网关一条写明拉取后下拉总是列出全部模型。
- `tests/margin/outbound-renderer.test.mjs`：新增 `GATEWAY-MODEL-LIST` 用例（门禁 `outbound-renderer` 步骤会跑）。在隔离守卫下的 Electron 隐藏窗口里挂载真实 `GatewayPanel`，假 `electronAPI` 返回 30 个模型，不发真实网关请求。覆盖：没拉取时没有下拉；字段里已有 `vertex-flash` 或输入 `vertex-p` 时仍列出全部模型；鼠标、键盘、▼ 按钮选择和关闭；长列表滚动；手动输入；暗色、浅色对比度 ≥ 4.5；中文界面。把组件换回旧版时该用例失败。

## 验证

| 检查 | 结果 |
| --- | --- |
| `node scripts/build-electron.js`、`npx vite build`、两项 `tsc --noEmit` | 通过（子代理） |
| `tsc --noEmit -p .` | 通过（主线程复跑） |
| `tests/margin/outbound-renderer.test.mjs` 全文件 | 16/16 通过（主线程复跑，含新用例和已有的 S45 网关设置用例） |
| `settingsFoundation`、`localizedErrorText` 单测 | 20/20 通过（子代理） |
| `git diff --check` | 通过 |

截图：[暗色](gateway-model-list-dark.png)、[浅色](gateway-model-list-light.png)。由 [gateway-shots.mjs](gateway-shots.mjs) 在隔离守卫下启动构建后的应用，存一个指向本机 127.0.0.1 假 `/v1/models`（返回 20 个模型）的合成网关，打开设置 → AI Providers → Gateway → Fetch Models → 下拉后截图。[shots.json](shots.json) 记录：两种主题下字段都是 `vertex-flash`，下拉列出 20 项，`vertex-flash` 被标为已选；列表在视口内，最上层是列表本身，没被设置窗口裁掉；唯一请求是本机假接口，守卫没有拦到外发。

复现：先 `node scripts/build-electron.js` 和 `npx vite build`，再 `node scripts/margin/isolation/run-node.mjs --allow-exec Electron docs/margin/evidence/GATEWAY-MODEL-LIST/gateway-shots.mjs`。

## 公开 CI 第一次失败

合入 `main`（`df2354b3b`）后公开 CI [47619954206](https://github.com/xbz123/margin/actions/runs/47619954206) 只有 `tests` 步失败：`electron/margin/__tests__/gateEvidence.test.mjs` 要求 `scripts/margin/gate-evidence.mjs` 里 `outbound-renderer` 的用例数 pin 等于套件里顶层 `test(` 的个数，新增用例后套件是 16 个，pin 还是 15。原因是提交前只跑了改到的测试文件，没跑门禁的全量 `tests` 步。修复：pin 改为 16，`gateEvidence.test.mjs` 里相应数字顺移（含义不变，没放宽），`docs/margin/OUTBOUND.md` 里原本就过时的 “17” 改为 16。复核：`gateEvidence.test.mjs` 7/7 通过；本机 `run-gates.mjs --only tests` 1394 个用例 1380 通过、2 跳过、12 失败，失败清单和本机符号链接 EPERM 基线逐条一致。

## 没覆盖的

- 没跑完整本地门禁；macOS 没验证；没用真实屏幕阅读器试过。
- 同一页有多个网关面板时，下拉盖住下一个面板的情况没专门测。
