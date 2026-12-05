# INTERVIEW-PY-DARK · 暗色主题文字颜色检查

分支 `claude/interview-python-dark-text`，基于 `main` `266b74ab1`。2026-12-05 在本机 Windows 11 上运行，未提交。

## 做了什么

- 问题：暗色主题下有部分文字是黑色。根因是 `src/index.css` 的 `body` 没设 `color`，没写文字颜色类的元素（以及 Tailwind preflight 让表单控件 `color: inherit`）都继承了浏览器默认黑色；原生控件也没设 `color-scheme`。
- 修复：`body { color: var(--text-primary) }`；`:root { color-scheme: dark }`，`[data-theme='light'] { color-scheme: light }`。另外把 `SettingsOverlay.tsx`、`HelpSettings.tsx` 图标样式默认分支写死的 `text-gray-600` 改为 `text-text-secondary`。
- 检查脚本 `tests/margin/dark-text-scan.mjs`：在隔离守卫下启动构建后的应用，切到暗色主题，然后检查启动器、设置小弹窗、设置的 11 个标签页、浮窗和模型选择器。对每个能看见文字的元素用 `getComputedStyle` 取文字颜色和背后叠加出来的背景色，列出近黑文字（相对亮度 < 0.06）在暗背景（< 0.3）上的元素。浅色主题做镜像检查，找近白文字在亮背景上的元素。背后是渐变或图片的文字不比较。

## 怎么跑

先 `node scripts/build-electron.js` 和 `npx vite build`，然后：

```
node scripts/margin/isolation/run-node.mjs --allow-exec Electron tests/margin/dark-text-scan.mjs --out <目录> --screenshots
```

修复前的结果是这样得到的：把 `src/index.css`、`src/components/SettingsOverlay.tsx`、`src/components/settings/HelpSettings.tsx` 临时换成 `266b74ab1` 的版本，重新 `vite build` 后运行脚本，再换回来。回归测试 `tests/margin/dark-text.test.mjs` 用同一个扫描，断言暗色和浅色都是 0 条。

## 结果

| | 暗色：检查元素 | 暗色：近黑文字 | 浅色：检查元素 | 浅色：近白文字 | body 颜色（暗 / 浅） | color-scheme |
| --- | --- | --- | --- | --- | --- | --- |
| 修复前 [before/](before/findings.json) | 549 | **8** | 572 | 0 | `rgb(0,0,0)` / `rgb(0,0,0)` | `normal` |
| 修复后 [after/](after/findings.json) | 549 | **0** | 572 | 0 | `rgb(255,255,255)` / `rgb(17,24,39)` | `dark` / `light` |

每个主题检查 15 个页面，没有打不开的窗口，隔离守卫没有拦到任何外发尝试。修复前的 8 条：

| 窗口 | 文字 | 颜色 / 背景 |
| --- | --- | --- |
| 设置小弹窗 | Automatic capture · 20s | `#000000` / `#181819` |
| 设置小弹窗 | Interview mode | `#000000` / `#181819` |
| 设置 / Written exam mode | seconds | `#000000` / `#242429` |
| 设置 / Context & Skills | Scenario（标签） | `#000000` / `#242429` |
| 设置 / Context & Skills | Interview（下拉框） | `#000000` / `#1a1a1a` |
| 设置 / Context & Skills | Selected prompt Skill（标签） | `#000000` / `#242429` |
| 设置 / Context & Skills | None（下拉框） | `#000000` / `#1a1a1a` |
| 设置 / Context & Skills | Additional instructions (up to 4000 characters)（标签） | `#000000` / `#242429` |

主线程复核截图时发现：设置小弹窗的两条在修复前计算颜色虽是黑色，但 [before/settings-popup.png](before/settings-popup.png) 里已经显示为白字，和 [after/settings-popup.png](after/settings-popup.png) 看不出差别，说明弹窗的玻璃样式另有处理，这两条不算肉眼可见的问题。肉眼可见的修复在 Context & Skills 页（[修复前](before/settings-context-skills.png)几处标签和下拉框是黑字，[修复后](after/settings-context-skills.png)变为白字），Written exam mode 页的 “seconds” 同理。AGY 复跑的结果在 [after-agy/](after-agy/findings.json)，门禁输出在 [gates/](gates/summary.json)。

截图都是暗色主题，`before/` 和 `after/` 各 4 张：启动器、设置小弹窗、Written exam mode、Context & Skills。设置小弹窗本身是半透明的，截图里它背后显示为浅灰，实际使用时背后是桌面。

## 没覆盖的

- 只检查默认打开时的状态。展开的下拉菜单、出错提示、会议进行中的浮窗内容、裁剪窗口和启动引导页（固定浅色背景，自带颜色）都没扫。
- 只在 Windows 上跑过，macOS 没跑。
