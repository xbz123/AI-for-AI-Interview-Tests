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

## 真实模型实测（2026-12-06）

在本机安装的 test.29（`a1b45adfa`，包含新提示词）上，用 Margin 里保存的 CPA 网关（OpenAI Chat Completions）的 `vertex-hydrogen` 跑 5 个用例，应用处于面试模式。用户授权（R7）最多 10 次真实调用，实际用了 5 次。原始结果在 [real-model/](real-model/)。

- 网关模型：AGY 在设置页“兼容网关”里点“获取模型”，把模型从 `vertex-flash` 改成 `vertex-hydrogen`，确认图片支持后点“保存”。地址、协议和默认模型没变。会话模型切到 `llm-gateway:<网关id>:chat-completions:vertex-hydrogen`。
- 用例 2、4、5 由 AGY 跑；用例 1、3 由主线程补跑。AGY 当时截图得到 0 字节文件，误以为 Windows 锁屏（常驻的 `LockApp.exe` 其实是挂起状态），停下来提问。主线程重试时截图正常。为了不让屏幕上的对话内容进入截图，题目用铺满每块屏幕的置顶窗口显示（[case1.shot.png](real-model/case1.shot.png)、[case3.shot.png](real-model/case3.shot.png)）。
- 截图用例的调用方式和界面一致：`streamGeminiChat('Solve the question in this screenshot directly', [截图], …, { generationKind: 'interview', screenshotOnly: true })`。
- 每个回答结束时，事件里的提供方和模型都是 `gateway` / `vertex-hydrogen`，状态 `completed`。
- 测完后会话模型切回 `gemini-3.1-flash-lite`；网关保存的模型保留为 `vertex-hydrogen`。

| 用例 | 输入 | 期望 | 回答开头 | 结果 |
| --- | --- | --- | --- | --- |
| 1 | 截图：回文判断，没写语言 | Python | 直接给 ```` ```python ```` 双指针代码，再讲思路 | 通过；[case1.py](real-model/case1.py) 4 条断言通过 |
| 2 | 打字：“写一个函数，返回列表里第二大的数” | Python | ```` ```python ```` 代码块 | 通过；[case2.py](real-model/case2.py) 3 条断言通过 |
| 3 | 截图：两数之和 + Java `class Solution` 模板 | Java | ```` ```java ```` 补全模板里的 `twoSum` | 通过（没编译） |
| 4 | 打字：“不要写代码，只用伪代码说一下二分查找的思路” | 伪代码 | 一段说明加中文伪代码，没有 Python | 通过 |
| 5 | 语音（TTS）：“请你写一个函数，把一个整数列表里的零都移到末尾，保持其他元素顺序”，再点“该怎么回答？” | Python | ```` ```python ```` 双指针代码 | 通过；[case5.py](real-model/case5.py) 3 条断言通过 |

断言脚本用 `python -I` 加 10 秒超时运行，代码是模型原样输出加上断言。耗时（从发出到结束）：用例 1 约 20 秒，2 约 12 秒，3 约 8 秒，4 约 9 秒，5 约 16 秒。

没覆盖的：每个用例只跑了 1 次，没测回答是否稳定；只测了 `vertex-hydrogen` 一个模型和 Windows；用例 5 的 TTS 声音同时被麦克风那一路收到，转写里多了一条“用户”文字，没有影响回答。
