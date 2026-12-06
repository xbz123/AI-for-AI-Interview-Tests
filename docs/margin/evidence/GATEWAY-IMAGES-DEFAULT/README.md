# GATEWAY-IMAGES-DEFAULT · 网关“支持图片”默认开启

2026-12-06 用户决定：网关模型的“支持图片”选项默认开启，包括新建网关、更换地址/协议/模型之后，以及以前保存的网关；用户仍可手动关闭；备用网关同理；官方模型规则不变（[product.md](../../../product.md#s44)）。

## 改动

`main` 的 `2886a9163`。网关不再记录“已确认支持图片”（`imageSupportConfirmedFor`），改为记录“用户对哪个网关 + 协议 + 模型关闭了图片”（`imageSupportDisabledFor`，备用模型是 `backupImageSupportDisabledFor`）。没有关闭记录就发送图片；关闭后在发送前拒绝并保留附件；改地址/协议/模型后关闭记录失效。旧配置里的确认字段读取时丢弃。

## 自动测试

- 本机：两份类型检查通过；相关测试文件 answerReasoning 14、generationInterfaces 58、multiProtocolGeneration 43、credentialTransactions 77、gateEvidence 7、generateTask 25、generateOnce 17 全部通过。全量 tests 步失败 12 条，和本机已知基线（没开开发者模式不能建 symlink）逐条相同。
- `answer-regression` 在本机因浮窗帧率不足无法运行（`main` 上相同）。公开 CI 在 `2886a9163` 上 Margin gates 通过（`47652984784`），回归 24 个用例全过，包括改写后的 AG33“关闭后输入和附件保留、重新开启后可重试”。

## 安装版实测（test.31）

test.31（`976cc28ca`，Windows）装在本机 `F:\margin\temp`，由 AGY（gemini-4-hydrogen）经 CDP 在页面 DOM 内操作，主线程复核截图和最终配置。全程没有发出真实模型生成调用，没有点“获取模型”和“保存并测试”。脚本是 `test_step2.cjs`–`test_step6.cjs`。

| 步骤 | 结果 | 依据 |
| --- | --- | --- |
| 1 初始配置 | 通过 | 旧网关（test.30 时保存，带旧确认字段）升级后：模型 `vertex-hydrogen`，没有关闭记录 |
| 2 默认状态 | 通过 | “此模型支持图像”已勾选，说明文字为新文案（[截图](step2_default_checked.png)） |
| 3 改模型（只改草稿） | 通过 | 改成其他模型仍勾选；取消勾选后再换模型，自动恢复勾选；关掉设置放弃草稿后配置不变 |
| 4 关闭并保存 | 通过 | 只点“保存”，配置出现关闭记录（[截图](step4_disabled_saved.png)） |
| 5 关闭后发截图 | 通过 | 会话切到该网关模型，截图后直接发送：132 ms 收到错误，没有任何 token；浮窗显示“这个网关模型的图片支持已关闭。请在设置中开启，或选择其他模型；附件已保留。”，附件仍在输入区（[截图](step5_overlay_error.png)，已裁掉附件缩略图） |
| 6 重新开启 | 通过 | 勾选后保存，关闭记录清除（[截图](step6_reenabled_saved.png)）；残留附件已删除 |
| 7 收尾 | 通过 | 会话模型切回 `gemini-3.1-flash-lite`，应用退出；主线程重新启动核对：网关没有关闭记录，默认模型未变 |

## 没覆盖的

- 开启状态下真实发送截图给网关没有在 test.31 上做（会产生真实调用，本次没授权）；test.29 上同一网关模型的真实截图用例见 [INTERVIEW-PY-DARK](../INTERVIEW-PY-DARK/README.md#真实模型实测2026-12-06)。
- 备用网关模型的开关只有单元测试，没在安装版上点过。
- 只在 Windows 上测过。
