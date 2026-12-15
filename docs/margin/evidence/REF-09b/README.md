# REF-09b · Margin gates 运行 Rust 单元测试

分支 `claude/ref-09b`，基于 `main` 的 `d4a596dac`。只改 CI 工作流、新增检查脚本和测试，不改 Rust 源码、Cargo 文件、工具链和 N-API 导出，应用运行行为不变。

## 改了什么

| 文件 | 改动 |
|---|---|
| `.github/workflows/margin-gates.yml` | 在 “Collect the native module” 和 `margin-native-<sha>` 上传之后、“Run gates” 之前新增 “Rust unit tests (native-module)” 步骤（见下） |
| `scripts/margin/rust-test-log.mjs` | 新增：核对 `cargo test` 的 libtest 日志，写出摘要 JSON |
| `scripts/margin/isolation/run-native-tests.mjs` | 新增：复用 `run-node.mjs` 的隔离设施（`makeSandbox()` + `isolatedEnv()`）启动 `cargo test --frozen --lib`，参数白名单，沙箱内新建只链接依赖缓存的 `CARGO_HOME`，预检祖先 Cargo 配置（R6，用户 2026-12-12 选定方案 A） |
| `electron/margin/__tests__/nativeGatesWorkflow.test.mjs` | 新增：工作流接线契约测试，含 38 个内存变异负例 |
| `electron/margin/__tests__/runNativeTests.test.mjs` | 新增：用假的 cargo 子进程测启动脚本的隔离行为 |
| `electron/margin/__tests__/rustTestLog.test.mjs` | 新增：用合成日志测检查脚本的行为 |
| `docs/margin/PLAN.md`、`docs/wayfinder.md` | REF-09 第 2 批进度；PLAN R6 补一句原生 Rust 测试的隔离方式与能力边界 |

新步骤（`working-directory: native-module`，所以仓库固定的工具链 1.98.1 和 `.cargo/config.toml` 都生效）：

```bash
set -o pipefail
mkdir -p "$GITHUB_WORKSPACE/ci-evidence"
{
  echo "commit: $GITHUB_SHA"
  echo "run: $GITHUB_RUN_ID (attempt $GITHUB_RUN_ATTEMPT)"
  rustc -V
  cargo -V
} > "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"
cargo fetch --locked --target aarch64-apple-darwin 2>&1 | tee -a "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"
node "$GITHUB_WORKSPACE/scripts/margin/isolation/run-native-tests.mjs" test --frozen --lib 2>&1 | tee -a "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log"
node "$GITHUB_WORKSPACE/scripts/margin/rust-test-log.mjs" "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.log" "$GITHUB_WORKSPACE/ci-evidence/rust-unit-tests.json"
cmp index.darwin-arm64.node "$RUNNER_TEMP/native-artifact/index.darwin-arm64.node"
cd "$RUNNER_TEMP" && grep -E '^[0-9a-f]{64}  native-artifact/' native-artifact/BUILD-INFO.txt | shasum -a 256 -c -
```

- 依赖先准备、测试离线：`cargo fetch --locked` 在沙箱外按锁文件准备依赖。前面的 Native setup 已用同一 `Cargo.lock` 构建过 `aarch64-apple-darwin`，所以这一步基本不下载；只取 runner 目标，不会把 Windows 专用依赖也拉下来。随后测试在隔离环境里以 `--frozen`（= `--locked` + `--offline`）运行，不联网取依赖。
- 可追溯：Rust 原始日志开头先写提交 SHA、运行编号、attempt 和 `rustc`/`cargo` 版本，cargo 输出再用 `tee -a` 追加，单独下载这份日志也能对上提交和运行。
- 失败传递：GitHub 默认 shell 是 `bash -e`，再加 `pipefail`（覆盖 `cargo … | tee -a`），编译失败或用例失败时 `tee` 不会掩盖退出码，步骤立即失败，此时只有原始 `.log`，没有摘要 `.json`；日志已经写进 `ci-evidence/`，由最后一步 `if: always()` 的 `margin-gates-<sha>` 上传带走。
- 原生产物：`cargo test` 不经过 `napi build`，不会写 `native-module/index.darwin-arm64.node`；它的产物在 `native-module/target/debug/`，与 setup:native 的 `target/aarch64-apple-darwin/release/` 分开。但 `.cargo/config.toml` 的 `[target.aarch64-apple-darwin]` 链接参数在不带 `--target` 的主机构建里也生效，测试二进制（及构建脚本）链接时会改写 `native-module/target/natively-audio-aarch64-apple-darwin.map`。收集步骤此前已把映射和 `link-set.json` 复制到 `$RUNNER_TEMP/native-artifact`，之后没有步骤再读 `native-module/target` 下的映射（已用 grep 核对 `scripts/`、`electron/`）。新步骤最后用 `cmp` 确认门禁加载的 `.node` 仍是收集的那份，用 BUILD-INFO 里的 sha256 确认收集副本未变。
- 对 run-gates 的影响：`ci-evidence/` 不在 `.gitignore`，run-gates 开始时记录的 `uncommittedPathList` 会多出 `?? ci-evidence/`（以前此时目录为空，不会出现）。没有检查读这个字段，16 个门禁步骤和 S42 必跑检查不变。
- 耗时：本机 Windows 上 debug 测试构建约 1 分钟；macOS 还要编译 `cidre` 等，实际耗时要看 CI。`native-module/target` 的缓存只在未命中时保存，会多带 debug 产物。

## 计数下限策略

`rust-test-log.mjs` 的 `MACOS_LIB_TESTS`：总数至少 25，且逐模块不少于源码里字面 `#[test]` 数（`capture_tail` 2、`microphone` 4、`silence_suppression` 3、`speaker::core_audio` 3、`speaker::sck` 3、`speaker::loopback` 10）。另外要求：

- 日志里恰好一次 `running N tests` 和一行 `test result:`（`--lib` 只有一个测试二进制；缺任一行即编译失败、崩溃或截断）；
- 结果为 `ok`，`failed`、`ignored`、`measured`、`filtered out` 全为 0，`passed == N`；
- 每个用例一行 `test … ... ok`，行数等于 N，名字不重复。

理由：只设总数下限挡不住“某个模块被 cfg 掉、另一个模块新增了用例”这种缩水，所以加逐模块下限；用“至少”而不是“恰好”，与 `gate-evidence.mjs` 的 `PINNED_NODE_TEST_STEPS` 一致，新增用例不会让 CI 变红，但新增时应同步上调下限。25 来自源码计数和 macOS 编译条件（`core_audio`、`sck` 只在 macOS 编译，`loopback` 在测试构建下所有平台都编译），macOS 上的实际执行数要由公开 CI 确认；若实际不是 25，以 CI 日志为准再定，不下调到能通过为止。

## R6 处理依据

用户 2026-12-12 选定方案 A（最小实现）：Rust 测试经 `scripts/margin/isolation/run-native-tests.mjs` 运行，复用 `run-node.mjs` 的 `makeSandbox()` 和 `isolatedEnv()`，不另建隔离体系。PLAN R6 已补上对应的一句。

**环境隔离（启动脚本做到的）**

- cargo 拿到的是临时 HOME；Windows 上 USERPROFILE、APPDATA、LOCALAPPDATA、TEMP/TMP 也指入沙箱。沙箱里预置了合成的 Margin 等旧数据目录（`identity-sentinel`），与 Node 测试相同。
- 环境变量按 `isolatedEnv()` 的白名单构造，只放行找工具和系统 DLL 需要的少数变量（PATH 等）。API 密钥、`GITHUB_TOKEN`、`CARGO_REGISTRY_TOKEN`、代理以及 `CARGO_*`、`RUSTUP_TOOLCHAIN` 等设置都不传进去。另设 `RUSTUP_AUTO_INSTALL=0`，rustup 不会在测试时自动安装工具链。
- `CARGO_HOME` 是沙箱内新建的目录，只把真实 `CARGO_HOME` 的 `registry/` 依赖缓存链接进去（macOS 用目录符号链接，Windows 用 junction），不带 `credentials.toml`、`config.toml`、`env`、`bin/`，也不再带 `git/`：`Cargo.lock` 的外部来源全部是 crates.io，没有 git 依赖，将来出现 git 依赖时再评估是否开放 `git/`。启动前检查沙箱 `CARGO_HOME` 里只有这个链接。这个共享缓存是可写的，cargo 离线运行时仍可能解压依赖、写索引缓存和锁文件，原生进程也有能力写入链接目标；本票不承诺缓存内容绝对安全，只保证 Cargo 主目录里的凭据和配置文件不进入沙箱。沙箱有自己的 `.package-cache` 锁，与其他同时运行的 cargo 进程不共享完整锁机制；CI 上 fetch 与测试顺序执行、runner 一次性，风险可接受。运行结束（包括非零退出、cargo 启动失败、初始化中途失败）时在 finally 里逐个删除链接（不删目标）；进程被强制终止时链接可能残留在临时目录里。
- `RUSTUP_HOME` 显式传真实路径，否则 Windows 上的 rustup 会去沙箱 USERPROFILE 下找工具链。工具链仍由 `native-module/rust-toolchain.toml` 固定为 1.98.1。
- 参数白名单：只精确接受 `test --frozen --lib`，外加可选的 `--target-dir <绝对路径>`（仅供本机验证，把产物放到工作树外），其他任何参数都拒绝（`--`、`--config`、`--manifest-path`、测试过滤器、`--offline` 等）。`--frozen` 即 `--locked` 加 `--offline`，测试阶段 cargo 自身不联网取依赖。cargo 在 `native-module/` 下运行，`native-module/.cargo/config.toml` 照常生效。
- 祖先 Cargo 配置预检：cargo 会从工作目录逐级向上读 `.cargo/config.toml` 和旧式 `.cargo/config`，新的 `CARGO_HOME` 挡不住这条路径。启动前从 `native-module/` 一直查到文件系统根，只检查文件是否存在、不读内容；除 `native-module/.cargo/config.toml` 外发现任何一个就拒绝运行，并报出路径。本机这条链上没有其他 Cargo 配置（`C:\Users\user\.cargo\` 下只有 `bin/`、`registry/` 和锁文件），预检通过，没有改动任何用户文件。CI runner 的 `~/.cargo/config.toml` 等若存在，这一步会以清楚的报错失败，需要到时再处理，不能放宽预检。
- 行为测试 `runNativeTests.test.mjs` 用一个假的 cargo（Node 脚本）真的起子进程，核对启动脚本给子进程的环境、`CARGO_HOME` 内容、参数白名单、祖先配置预检、退出码透传和链接清理。它不能验证真实 Cargo 的参数语义和配置层级、rustup 的工具链选择、Cargo 对缓存的写入以及 macOS 上的目录别名和链接行为；这些由本机真实 cargo 实跑（Windows）和首次 macOS CI 补充。

**能力边界（启动脚本做不到的）**

Node 守卫只在 Node 进程里生效，拦不住 cargo、rustc 和 Rust 测试二进制自身发起的网络或设备调用。启动脚本只隔离环境变量、HOME 和 Cargo 配置，不宣称能拦截原生代码联网或访问设备。所以每个 Rust 测试都要在评审中确认不碰设备、网络、密钥和用户数据，PLAN R6 已写明这一点。本票对现有 25 个测试的审查如下：

| 模块 | 测试内容 | 设备 / 网络 / 密钥 / 用户数据 |
|---|---|---|
| `capture_tail` (2) | 内存队列与线程交错下的排空顺序 | 无 |
| `microphone` (4) | `normalize_device_name` 字符串处理 | 无（不枚举设备） |
| `silence_suppression` (3) | 用合成帧跑 RMS / WebRTC VAD | 无 |
| `speaker::loopback` (10) | 字节解码、排空、静音时钟 | 无 |
| `speaker::core_audio` (3)、`speaker::sck` (3) | `OsVersion::at_least` 与 `NSProcessInfo.isOperatingSystemAtLeastVersion` 查询系统版本 | 无（只读系统版本，不建 tap、不开 ScreenCaptureKit 流，不触发 TCC） |

另外核对了 napi 导出：`napi-derive-backend` 5.0.2 生成的模块注册代码带 `#[cfg(all(not(test), …))]`，测试二进制里不注册任何 N-API 导出。依赖下载（`cargo fetch --locked`）在沙箱外用调用方自己的环境和 Cargo 配置进行，访问 crates.io；它不属于测试代码，不在上面的审查和隔离范围内，本票也不对它作“不带凭据”的保证（CI runner 上没有配置 Cargo 凭据）。

## 新测试：旧工作流失败 → 新工作流通过

- 旧工作流（[workflow-test-before.log](workflow-test-before.log)）：3 项中 2 项失败——`exactly one "Rust unit tests (native-module)" step`（0 !== 1）和找不到 Rust 步骤块；解析器自测通过。
- 新工作流（[workflow-test-after.log](workflow-test-after.log)）：3/3 通过（最终版本，含两轮复审补充）。38 个负例覆盖：删掉步骤、改名、移到收集之前、移到 Run gates 之后、另加一个 `cargo test` 步骤、去掉 pipefail、去掉 `--locked`、去掉 `--lib`、加测试过滤、日志不进 `ci-evidence`、不收 stderr、`|| true` 吞失败、去掉 `working-directory`、去掉计数检查、去掉 `.node` 比对、去掉 BUILD-INFO 比对、加 `if:` 条件；复审补充：步骤级 `continue-on-error: true`（`run` 前或后）、给步骤加 `env:`（Rust 步骤只允许 name、working-directory、run 三个键）、`tee -a` 改成 `tee`（覆盖日志头）、删掉日志头、日志头缺运行编号、日志头写到别处、证据上传 `path` 不是 `ci-evidence/`、证据上传换成 `run` 步骤、证据上传不再 `always()`；R6 方案 A 补充：直接调用 `cargo test`（替换启动脚本，或与启动脚本并存）、另加一个启动脚本步骤、`--frozen` 改回 `--locked`、去掉 `--frozen`、去掉 `cargo fetch`、`cargo fetch` 不带 `--locked`、`cargo fetch` 挪到测试之后、`cargo fetch` 的失败被吞；第二轮复审补充：检查器失败被 `|| :` 吞掉、BUILD-INFO 哈希校验换成 `echo`、`.node` 比对换成 `echo`（检查器、`cmp`、哈希校验三行现在都按整行精确比对）。步骤解析限定在 `jobs.gates` 内，`steps:` 之前另有 job 时不会读错。（原先针对 `cargo test --locked` 的 3 个负例改为针对启动脚本参数。）
- 复审指出的两个漏检，修补检查前的证明见 [review-mutations-before-fix.log](review-mutations-before-fix.log)：在旧检查下，给 Rust 步骤加 `continue-on-error: true`、改证据上传的 `path`、把证据上传换成 `run` 步骤，三者 `checkRustStep` 都通过，最后一步只检查了 `always()`，所以都漏过。修补后同一脚本三者都被拒绝（[review-mutations-after-fix.log](review-mutations-after-fix.log)）。解析器现在读取 `continue-on-error` 字段和 `with.path`，不再只看 `run` 文本。
- 检查脚本（[rust-test-log-test.log](rust-test-log-test.log)）：7/7 通过。新增一项手写的逐模块下限断言（不从 `MACOS_LIB_TESTS` 生成），防止下限与测试夹具一起漂移；合成日志开头带与工作流相同的提交、运行和工具链头。合成日志覆盖：完整成功（含 CRLF、多于下限）、用例失败并列名、编译失败、截断、崩溃（SIGSEGV）、零用例、空日志、过滤、忽略、缺 macOS 模块（19 个）、总数不变但模块缺失、摘要与逐行不一致、重复名字、两次运行、`measured`、命令行退出码和摘要 JSON。
- 启动脚本（[run-native-tests-test.log](run-native-tests-test.log)）：4/4 通过（最终脚本）。子进程看到的 HOME 以及 Windows 上的 USERPROFILE、APPDATA、LOCALAPPDATA、TEMP、TMP 都在沙箱内（路径两侧都先 `realpathSync`，避免 macOS `/var` 与 `/private/var` 误报），合成 Margin 数据目录存在；`CARGO_HOME` 在沙箱内，只有 `registry`，没有 `git`、`bin`、`credentials*`、`config*`、`env`，缓存文件可读；`OPENAI_API_KEY`、`GITHUB_TOKEN`、`CARGO_REGISTRY_TOKEN`、`CARGO_TARGET_DIR`、`CARGO_BUILD_RUSTC_WRAPPER`、`RUSTUP_TOOLCHAIN` 不可见；`RUSTUP_HOME` 透传，`RUSTUP_AUTO_INSTALL=0`；假 cargo 的退出码由测试专用环境注入，不占用 cargo 参数，101、3 原样透传；cargo 启动不了时非零退出；正常退出、非零退出、启动失败和初始化中途失败（注入异常）后链接都已删除，真实缓存和 `credentials.toml` 完好；19 组非法参数（含 `test --lib -- --frozen`、`--config ./x.toml`、`--manifest-path ../x/Cargo.toml`、`test --frozen --lib microphone`、相对 `--target-dir`）被拒；在合成的祖先目录和 `native-module/.cargo/config` 放 Cargo 配置时，运行在建沙箱之前就被拒并报出路径。
- 三个新测试文件都在 `electron/margin/__tests__/**/*.test.mjs` 下，被 run-gates 的 `tests` 步骤收进，见最终复跑的文件清单 [gates-rerun-3/tests.files.json](gates-rerun-3/tests.files.json)（首次 `gates/` 时只有两个）。

## 本机 cargo test（Windows，仅供参考）

经最终启动脚本的隔离运行：先在沙箱外运行 `cargo fetch --locked --target x86_64-pc-windows-msvc`（退出 0，无下载），再在 `native-module` 下运行 `node ../scripts/margin/isolation/run-native-tests.mjs test --frozen --lib --target-dir <工作树外临时目录>`。结果见 [cargo-test-windows-isolated-final.log](cargo-test-windows-isolated-final.log)：祖先配置预检通过，`CARGO_HOME` 只链接 `registry`，退出码 0，构建 1 分 06 秒，**19 passed; 0 failed; 0 ignored; 0 filtered out**。工具链 1.98.1、MSVC 链接和离线缓存依赖都能找到；运行后沙箱 `CARGO_HOME` 里链接已删除，只剩 cargo 写的 `.package-cache`、`.global-cache` 等文件。检查脚本按预期报 19 < 25、缺 `core_audio`、`sck`（[cargo-test-windows-isolated-final.json](cargo-test-windows-isolated-final.json)）。

重复编译的本机证据：这次与上一次隔离运行（[cargo-test-windows-isolated.log](cargo-test-windows-isolated.log)，第一版启动脚本，输出文案不同，只作可行性证据）用的是同一个 `--target-dir`，但两次都有 81 行 `Compiling`，依赖全部重编。这支持“沙箱 `CARGO_HOME` 路径每次不同，导致依赖重编”的判断；本票按要求不改路径和缓存键，等首次 CI 数据再定。

下面是方案 A 之前直接运行 cargo 的首次参考结果，保留作对照：

在 `native-module` 下运行 `cargo test --locked --lib`，`CARGO_TARGET_DIR` 指向工作树外的临时目录（产物不进工作树）。工具链按 `rust-toolchain.toml` 用 1.98.1。结果 [cargo-test-windows.log](cargo-test-windows.log)：退出码 0，构建 1 分 02 秒，**19 passed; 0 failed; 0 ignored; 0 filtered out**，无编译警告。19 = 25 − `core_audio` 3 − `sck` 3，这两个模块只在 macOS 编译。用检查脚本核对该日志（[cargo-test-windows.json](cargo-test-windows.json)）按预期失败：`19 tests ran; at least 25 are pinned`，以及 `core_audio`、`sck` 各 0 个；这说明下限对缺模块的运行有效，也说明这份下限只适用于 macOS 步骤。

## 门禁结果与基线对照（Windows 11 本机，便携 Node v26.0.0）

`node scripts/margin/run-gates.mjs --out docs/margin/evidence/REF-09b/gates`，退出码 1，[summary.json](gates/summary.json)。对照两份基线，引用时分开写：完整门禁基线 [PRERELEASE-FIXES](../PRERELEASE-FIXES/README.md)（[summary.json](../PRERELEASE-FIXES/gates/summary.json)，下称“完整基线”）；2026-12-12 复审在短 TEMP 路径下的 Electron 分步复跑（[refactor-reaudit](../refactor-reaudit/audit.md)，下称“复审短路径复跑”），它不是完整门禁。

| 步骤 | 结果 | 对照与归类 |
|---|---|---|
| clean-dist、build-electron、retired、preload-contract、ipc-channels、diff-check | 通过 | 同基线 |
| vite-build、tsc-renderer、tsc-electron | 失败（spawn `node_modules/.bin/*` ENOENT） | 已知 `.bin` 启动问题。直接运行均通过（[direct/](direct/)）：两次 `tsc` 退出 0，`build-electron.js` 退出 0，`vite build` 退出 0 |
| guard-selftest | 失败 | 已知：找不到 `natively-audio-win32-x64-msvc`（本工作树没构建 Windows 原生模块） |
| tests | 1421 项：通过 1407，失败 12，跳过 2 | 失败用例按名字与 [完整基线 test-failures.txt](../PRERELEASE-FIXES/gates/test-failures.txt) 逐行比对，**完全相同**（11 个 symlink EPERM + `licenseInventory` 父项连带）。2 个跳过与基线相同（macOS `iconutil`、Windows 上 `chmod`）。按文件对比 163 → 165 个文件：新增本票两个文件（3 + 6 项全过）；`releaseWorkflow.test.mjs` 1 → 3 项全过，是基线之后已合入 main 的 `c2fde63fd` 的改动，不是本票；没有文件丢失，其余文件计数不变 |
| regression | 600 秒步骤超时，没有完整统计；日志里记录到的用例均失败；有守卫拦截 `taskkill` 的记录 | 本次日志里没有帧率诊断，也没有 `chrome-error://`，超时的具体原因未独立确认。完整基线为 0/24（launcher 窗口未出现）；帧率前置检查失败是复审短路径复跑里的现象，不能直接套用到本次。不能据此声称回答行为通过 |
| storage | 600 秒步骤超时，没有完整统计；日志记录 4 项失败；有守卫拦截 `taskkill` 的记录 | 本次日志里没有 SQLite 绑定错误详情，超时原因未独立确认。完整基线同样整步超时；`better-sqlite3` 绑定缺失是复审短路径复跑里的证据 |
| practice-demo | 0/4 | 本次日志明确记录 `better-sqlite3` 绑定文件找不到、launcher 窗口未出现，归因成立。完整基线为整步超时，复审短路径复跑为 0/4（其中 3 项缺同一绑定） |
| startup | 300 秒步骤超时，没有完整统计；1 项失败（单项 60 秒超时），1 项 macOS 平台跳过；有守卫拦截 `taskkill` 的记录 | 本次没有 TEMP 长度或 Chromium 锁文件错误的证据，不能确定是长路径。完整基线为 0/1（launcher 窗口未出现）+ 1 跳过；复审短路径复跑为 1 过 1 跳过 |
| outbound-renderer | 300 秒步骤超时 | 本次日志明确记录 launcher 等窗口为 `chrome-error://chromewebdata/`，窗口加载失败成立；没有启动成功的用例。完整基线同样整步超时，超时前也出现 `chrome-error://` |

结论：普通单测无新增失败、丢失或异常跳过。完整门禁仍为 6 过、10 失败。Electron 部分步骤的失败表现与历史环境问题相符，但 regression、storage、startup 本次均未生成完整统计，且存在守卫拦截进程清理的记录，具体超时原因尚未独立确认。未发现由本票引入应用回归的直接证据。本票只改 CI 工作流、新增检查脚本与测试，没有改这些步骤执行的应用代码。本机门禁不能全绿，按任务书第 6 节，需用户接受“完整运行、逐项归类、无新增失败、同 SHA 的 macOS CI 全绿”的例外验收方式。

验收决定：用户 2026-12-13 接受本票 Windows 本机门禁例外验收，条件是普通单测无新增失败，且合入后同一 SHA 的 macOS 公开 CI 全绿（R18）。第三轮复审的两条 P2 建议登记为后续事项，本票未做：一是 `runNativeTests()` 的测试钩子 `testEnv`、`onLinked` 仍可由导入该模块的调用者传入（CLI 和工作流不能），可改为不对外暴露的测试接口；二是假 cargo 的行为测试也会做祖先 Cargo 配置预检，夹具在 `os.tmpdir()` 下，若开发机存在 `~/.cargo/config.toml` 等祖先配置，正常路径用例会被拒绝。

复审修补后只重跑普通单测：`node scripts/margin/run-gates.mjs --only tests --out docs/margin/evidence/REF-09b/gates-rerun-1`（[summary.json](gates-rerun-1/summary.json)），1422 项：通过 1408，失败 12，跳过 2。12 项失败与完整基线 `test-failures.txt` 逐行相同，2 个跳过相同；165 个文件，新增两个文件 3 + 7 项全过，`releaseWorkflow.test.mjs` 仍为 3 项全过，没有文件丢失或守卫拦截。整套门禁没有重跑，上表仍是修补前那次的结果；修补只涉及工作流的日志头、新测试和文档。

R6 方案 A 实现后再次只重跑普通单测：`node scripts/margin/run-gates.mjs --only tests --out docs/margin/evidence/REF-09b/gates-rerun-2`（[summary.json](gates-rerun-2/summary.json)），1425 项：通过 1411，失败 12，跳过 2。12 项失败与完整基线逐行相同，2 个跳过相同；166 个文件，新增三个文件 3 + 7 + 3 项全过，`releaseWorkflow.test.mjs` 3 项全过，没有文件丢失或守卫拦截。

第二轮复审修补（参数白名单、祖先配置预检、只链接 `registry/`、清理与路径比较等）后第三次只重跑普通单测：`node scripts/margin/run-gates.mjs --only tests --out docs/margin/evidence/REF-09b/gates-rerun-3`（[summary.json](gates-rerun-3/summary.json)），1426 项：通过 1412，失败 12，跳过 2。12 项失败与完整基线逐行相同，2 个跳过相同；166 个文件，新增三个文件 3 + 7 + 4 项全过，`releaseWorkflow.test.mjs` 3 项全过，没有文件丢失或守卫拦截。整套门禁仍只有修补前那一次（上表）。

`git diff --check`：退出码 0。

## 未验证事项

- macOS CI 实跑（R18，合入 main 之后）：新步骤能否在 macos-15 上编译并执行、实际计数是否为 25、`cidre` 测试二进制在 `-undefined dynamic_lookup` 下能否启动、耗时及是否影响 75 分钟上限、`cmp` 与 BUILD-INFO 比对是否通过，以及完整 gates、S42 必跑检查、两次身份契约检查。
- 隔离运行在 macOS 上的衔接：临时 HOME 下 `xcrun`、clang 和 cidre 的构建脚本能否正常工作；rustup 代理在沙箱 `CARGO_HOME` 下能否找到 `RUSTUP_HOME` 里的 1.98.1（本机 Windows 已验证可以）；`cargo fetch --locked --target aarch64-apple-darwin` 是否确实基本不下载、离线解析是否不缺依赖（若缺，备用办法是 fetch 去掉 `--target`，测试仍用 `--frozen`）；runner 上从 checkout 到根目录是否存在别的 Cargo 配置（存在则祖先预检会失败）。
- 首次 CI 要记录：Rust 步骤耗时、日志里 `Compiling` 的行数、cargo 目标缓存是否命中。本机已见同一目标目录下两次隔离运行都全量重编（见上），macOS 上预计同样如此；是否改为固定的沙箱 `CARGO_HOME` 路径、是否给缓存键加版本后缀，等这些数据再定。
- 若 macOS 上的测试二进制因 napi 符号在启动时无法解析而失败，这是测试构建配置问题，要保留失败日志，由主线程决定拆票；不能放宽检查或跳过。
- 本机门禁中依赖原生模块、SQLite 绑定和 Electron 窗口的步骤（guard-selftest、regression、storage、practice-demo、startup、outbound-renderer）在本机没有跑通，其中 macOS 对应的行为只能由 macOS CI 确认。macOS CI 不能替代 Windows 原生模块、SQLite 绑定和启动环境的验收，这些仍是 Windows 上的未验证项（REF-09c 范围）。
