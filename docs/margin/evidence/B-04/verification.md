# B-04 Windows 上本地资料和 SKILL.md 导入跟随链接

日期 2026-12-02，Windows 11（10.0.26200），Node v26.0.0，分支 `claude/windows-ci-unit-tests`，基于 `b9008dbc3`，改动未提交。日志里的用户目录已替换为 `<USER>`。

## 问题

公开 CI 的 Windows runner（能创建 symlink）上两条测试失败，symlink 断言报 Missing expected exception：

- `electron/services/__tests__/LocalContext.test.mjs`：AG50 rejects unsupported files, binary, invalid UTF-8, symlinks and oversize without partial saves
- `electron/services/__tests__/PromptSkillConsumerChain.test.mjs`：AG51 rejects non-text/link imports and excess installs without partial writes

产品承诺是本地资料和 SKILL.md 导入只接受普通文件，拒绝目录和链接。Windows 上这条承诺没有兑现：指向普通文件的 symlink 会被导入。

## 根因

`LocalContextStore.ts` 的 `readLimited` 和 `PromptSettingsStore.ts` 的 `readPromptFile` 只靠 `fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK)` 拒绝链接。Windows 上 Node 没有 `fs.constants.O_NOFOLLOW`（本机实测 `O_NOFOLLOW`、`O_NONBLOCK` 都是 `undefined`，`O_RDONLY` 为 0），按位或后 flags 为 0，open 跟随链接，`fstat` 看到的是目标普通文件。macOS 上 `O_NOFOLLOW` 生效，所以不受影响。

## 修法

新增 `electron/services/regularFileOpen.ts`，导出 `openRegularFile(file, reject)`，两处入口都改用它：

1. `fs.lstatSync(file, { bigint: true })`：是 symlink、不是普通文件，或 `ino` 为 0（没有可用的文件身份）时抛 `reject()`，不 open。本机实测目录 junction 的 lstat 报 `isSymbolicLink() === true`。
2. `fs.openSync(file, O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0))`：POSIX 上保留 `O_NOFOLLOW` 的原子保护。
3. `fs.fstatSync(fd, { bigint: true })`：必须是普通文件，且 `dev`、`ino` 与 lstat 一致，否则关闭 fd 再抛 `reject()`，用来拒绝 lstat 与 open 之间被换掉的文件。
4. lstat / open 的系统错误（ENOENT、EACCES 等）原样抛出，调用方原有的 ENOENT 处理不变。成功时返回 `{ fd, size }`，调用方仍在 `finally` 里关闭 fd。

`ino` 比较的依据：Windows 上 libuv 的 stat/fstat 都从 `GetFileInformationByHandle` 类接口取卷序列号（`dev`）和 64 位文件索引（`ino`），用 `bigint` 读不会丢精度。本机实测同一文件 lstat 与 fstat 的 `dev`/`ino` 完全相同（`dev` 为卷序列号，`ino` 为 17 位十进制数）。若某文件系统报 `ino` 为 0，比较失去意义，按要求拒绝而不是跳过比较。

两个调用方的错误类型和文案不变：`LocalContextError('Select a regular text file, not a directory or link.')`、`PromptSettingsError('Select a regular UTF-8 SKILL.md file up to 32 KiB.')`；大小限制、UTF-8 校验、读取循环不变。`addFiles` 对非 `LocalContextError` 的包装、`list()` / `read()` 对 ENOENT 的处理也不变。

一处可观察的差别：以前目录或 FIFO 会先被 open（带 `O_NONBLOCK`）再被 fstat 拒绝，现在在 lstat 就被拒绝，文案相同。

不覆盖的情况：路径中间的目录分量是链接（例如 `junction\a.txt`）时，lstat 只看最后一个分量，这条和 POSIX 上 `O_NOFOLLOW` 的语义一致，不在本次范围。

## 新增测试

`electron/services/__tests__/RegularFileOpen.test.mjs`，15 条。用 `vm` 加载 `dist-electron` 里构建好的 `LocalContextStore.js`、`PromptSettingsStore.js`、`regularFileOpen.js`，把其中的 `node:fs` 换成记录调用、可覆盖返回值的替身，所以不需要创建 symlink 的权限。两个入口各 6 条：

- lstat 报 symlink，且 constants 里没有 `O_NOFOLLOW` / `O_NONBLOCK` → 抛原有文案，openSync 没被调用
- fstat 的 `ino` 不同（模拟被替换）→ 拒绝，open 出来的 fd 被关闭
- fstat 的 `dev` 不同 → 同上
- 普通文件、没有 `O_NOFOLLOW` → 导入成功，flags 是整数且等于 `O_RDONLY`，fd 被关闭
- 真实文件系统上的目录链接（Windows 用 junction，其它平台用 dir symlink；建不了就 skip）→ 抛原有文案，openSync 没被调用
- 文件不存在 → `readPromptFile` 仍抛 ENOENT，`addFiles` 仍是原来的 “readable regular UTF-8 text file” 文案

helper 另 3 条：有 `O_NOFOLLOW` 时 flags 包含它；`ino` 为 0 时拒绝且不 open；fstat 不再是普通文件时拒绝并关闭 fd。

现有 AG50 / AG51 的 symlink 断言没改，也没 skip。

## 验证

| # | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 1 | 旧 store 代码 + 新测试：`node scripts/build-electron.js`，`node scripts/margin/isolation/run-node.mjs --test electron/services/__tests__/RegularFileOpen.test.mjs` | 0 / 1 | 15 条 7 过 8 失败：两入口各 4 条失败（lstat 报 symlink、ino 不同、dev 不同、junction 走到了 open）。见 [before.log](before.log) |
| 2 | 修改后 `node scripts/build-electron.js` | 0 | [build-typecheck.log](build-typecheck.log) |
| 3 | `node_modules/.bin/tsc.cmd -p electron/tsconfig.json --noEmit` | 0 | 同上 |
| 4 | `node_modules/.bin/tsc.cmd --noEmit -p .` | 0 | 同上 |
| 5 | 修改后 RegularFileOpen.test.mjs（经隔离守卫） | 0 | 15/15 通过，junction 两条真实运行未 skip。见 [after.log](after.log) |
| 6 | 修改后 LocalContext.test.mjs | 1 | 9 条 7 过 1 失败 1 skip：失败的是 AG50，`fs.symlinkSync` 报 EPERM（本机没开开发者模式，不能建文件 symlink），断言本身没跑到；skip 是 WIN-UNIT 已有的 chmod 用例 |
| 7 | 修改后 PromptSkillConsumerChain.test.mjs | 1 | 6 条 5 过 1 失败：AG51 同样是 `fs.symlinkSync` EPERM |
| 8 | `node scripts/margin/run-gates.mjs --only tests --out docs/margin/evidence/B-04/gates-tests` | 1 | 151 个文件、1341 条：1326 通过、13 失败、2 skip；没有守卫拦截、无法解释的退出或未完成的文件。见 [gates-tests/summary.json](gates-tests/summary.json) |

第 8 项的 13 条失败与 WIN-UNIT 合并 B-02、B-03 后的基线（150 个文件、1326 条、13 失败）是同一批，都是本机不能建 symlink（EPERM），其中 1 条是父用例因子用例失败而失败：

| 文件 | 失败条数 |
| --- | --- |
| `electron/margin/__tests__/appIdentity.test.mjs` | 2 |
| `electron/margin/__tests__/licenseInventory.test.mjs` | 3（含 1 条父用例） |
| `electron/services/__tests__/ImagePathValidation.test.mjs` | 6 |
| `electron/services/__tests__/LocalContext.test.mjs` | 1（AG50） |
| `electron/services/__tests__/PromptSkillConsumerChain.test.mjs` | 1（AG51） |

文件数和用例数比基线多的 1 个文件、15 条就是新增的 RegularFileOpen.test.mjs。

## 同类常量检查

在 `electron/`、`src/`、`scripts/` 中查 `O_NOFOLLOW`、`O_NONBLOCK`、`fs.constants`、`constants.O_` 等：修改后只剩新 helper 和新测试，没有别的产品代码依赖 Windows 上不存在的 open 常量。`isSymbolicLink` / `lstatSync` / `fstatSync` 也只在新 helper 里；`electron/utils/imagePathValidation.ts` 用 `realpathSync` 做规范化，是另一套机制，未改动。

## 未验证

- 真实 Windows 文件 symlink 的拒绝：本机建不了，要在公开 CI 的 Windows runner 上重跑 AG50 / AG51 确认。
- macOS 回归：没在 macOS 上跑。POSIX 路径上 `O_NOFOLLOW` 仍在 flags 里，新增的 lstat 与 dev/ino 比较只会多拒绝，不会放行原来拒绝的情况；ext4/APFS 的 `ino` 不为 0。
- ReFS 等 128 位文件 ID 的卷：libuv 取的是 64 位索引，lstat 与 fstat 走同一路径所以仍一致，但没有实测。

## 补充：测试加载器按被加载文件解析相对依赖（Codex 审查 P2）

问题：`RegularFileOpen.test.mjs` 用 vm 加载构建产物时，传给模块的 `require` 以测试文件所在目录为基准解析。用 `npm run build:electron:tsc` 或 `npm run watch`（`tsc -p electron/tsconfig.json`，同样输出到 `dist-electron`）构建时，两个 Store 保留 `require("./regularFileOpen")`，在 `__tests__` 目录下解析会 MODULE_NOT_FOUND。默认 esbuild 构建把 helper 内联了，所以之前没暴露。

改法（只改测试文件）：每个被加载模块拿到 `createRequire(file)`，相对 id 从被加载文件的目录解析；解析结果在 `dist-electron` 内的 `.js` 也用 vm 加载，注入同一个 fs 替身（同一次加载共用缓存），不会拿到真实 fs。`node:fs` / `fs` 仍直接返回替身，其它包名照常 require。

| 步骤 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/build-electron.js` 后跑 RegularFileOpen.test.mjs | 0 / 0 | 15/15 |
| `node_modules/.bin/tsc.cmd -p electron/tsconfig.json`（即 `build:electron:tsc`），确认两个 Store 的输出里有 `require("./regularFileOpen")`，再跑测试 | 0 / 0 | 15/15；lstat 报 symlink 那几条能通过，说明 tsc 输出里单独的 helper 用的也是替身 |
| 再跑 `node scripts/build-electron.js` 恢复 esbuild 输出，然后跑测试 | 0 / 0 | 15/15 |

日志：[fix2-require-resolution.log](fix2-require-resolution.log)。旧 store 代码的 esbuild 构建产物里没有相对 require（只有 `node:fs`、`node:path`、`node:crypto`），所以这次改动不影响它在旧代码上的失败结果，[before.log](before.log) 的 8 条失败仍然成立；这次没有重跑 before。tsc 构建可能在 `dist-electron` 里留下 esbuild 不会生成的额外文件，那是构建输出目录，不在版本库里。
## 公开 CI 复验（2026-12-02，主线程）

本分支提交 `0510c4787` 后，推到公开仓库的临时分支，手动触发两套 CI，两次运行的 `headSha` 都是 `0510c4787`：

- Windows compile（run 46807877026）：success，用时 4 分 31 秒。
  - 全部单测：151 个文件、1341 条，1339 通过、0 失败、2 条按平台 skip（`iconutil`、`chmod 0o000`）。
  - 用真实文件 symlink 的 AG50 和 AG51 在 runner 上通过：`LocalContext` 8/9（另 1 条 skip），`PromptSkillConsumerChain` 6/6。
  - `RegularFileOpen` 15/15。
  - 守卫自检 15 通过、1 条 skip；`windows-isolation` 4/4。
- Margin gates（macOS，run 46807881169）：success，用时 9 分 46 秒。15 步门禁、S42 必需证据检查和两项身份契约检查都通过。

所以这个修复在 Windows 和 macOS 上都已经在 CI 上验证过。
