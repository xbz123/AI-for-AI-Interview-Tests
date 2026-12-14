# Margin 仓库指南

Margin 是一款桌面辅助应用（笔试练习与软件工程师面试），包含 Electron 主进程、React 界面与 Rust 原生音频。

## 权威文档与分支

- 产品规格（唯一产品行为入口）：[docs/product.md](docs/product.md)
- 执行规则与门禁：[docs/margin/PLAN.md](docs/margin/PLAN.md)
- 当前进度与待办：[docs/wayfinder.md](docs/wayfinder.md)
- 五分钟产品总览：[docs/overview.md](docs/overview.md)
- 系统结构与状态归属：[docs/architecture.md](docs/architecture.md)
- 分支、提交、文档归属和代理的工作方式：[CONTRIBUTING.md](CONTRIBUTING.md)（每次改动前先读）
- 主线是 `main`。改动在从主线开出的工作分支上做，当天推送，验收后合回主线并删除分支（[PLAN R16](docs/margin/PLAN.md#执行规则)、[CONTRIBUTING](CONTRIBUTING.md#branches)）。

## 核心执行规则

- **R9 需要用户同意的动作**：提交、推送、打标签出测试包、安装或替换本机应用、正式发布、建 PR、建远程 issue 及联系上游，必须先获用户同意；修改文档本身不算授权（[PLAN R9](docs/margin/PLAN.md#执行规则)）。
- **R10 正式 Margin 身份只在 CI 构建**：正式身份 `Margin`（`io.github.xbz123.margin`）只在 GitHub Actions 中构建，构建出的包可在用户电脑上运行；代理和测试不在开发机上启动正式包，也不伪造 CI 环境，发现读写真实 Margin 数据立即停止（[PLAN R10](docs/margin/PLAN.md#执行规则)）。
- **R6 测试在隔离守卫下运行**：自动测试和启动冒烟都经隔离守卫运行，不读写真实用户数据与密钥，也不调用付费服务；试跑不传 `--out`，默认写 `.margin-cache/gates/`；仅每票最终验收运行 `node scripts/margin/run-gates.mjs --out docs/margin/evidence/<票号>`（完整步骤、新目录；[PLAN R6](docs/margin/PLAN.md#门禁与-ci)、[PLAN R17](docs/margin/PLAN.md#门禁与-ci)）。
- **R3 来源边界**：不引入 2026-06-01（IST）及以后公开的上游代码、测试、提示词或资源，不合并也不 cherry-pick 旧 ai-assistant 线（只在私有存档仓库 `xbz123/ai-assistant-archive` 里，不得推送到 `origin`），旧 Margin 代码须逐文件审查来源并登记后再用（[PLAN R3](docs/margin/PLAN.md#执行规则)）。
- **R24 / R25 执行分工**：主线程负责定范围、写计划、审 diff 与最终验收，实现和测试都交给 Claude Opus 5.5（medium）子代理；同一工作树同一时间只有一个写入者（[PLAN R24 / R25](docs/margin/PLAN.md#执行规则)）。

## 工程原则

1. **单一权威来源**：每个业务规则、数据定义、配置、状态和设计规范只有一个定义处。
2. **唯一标准实现**：同一语义和职责只保留一种实现；有真实调用方或契约要求的兼容能力保留。
3. **深模块**：接口简单稳定，复杂性封装在内部。删掉某层抽象后复杂性只是消失而非扩散到调用方，就删掉它。
4. **高内聚低耦合**：模块有明确的职责、状态归属和依赖方向；不引入循环依赖、跨层访问和共享可变状态。
5. **修改局部性**：改一个业务概念，应尽量只改一个逻辑位置。
6. **优先删除**：引入新实现时迁移全部调用方并删除旧实现，不让两套长期并存。
7. **规范可执行**：已确立的关键规范尽量用类型、Lint、契约测试或 CI 检查来防止回归。

边界：不过度抽象，不做无价值的目录搬迁，不为减少行数牺牲可读性，不合并语义不同的概念。
