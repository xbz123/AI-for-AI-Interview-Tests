# Margin

Margin is a desktop meeting assistant derived from the documented AGPLv3 Natively
baseline. It uses your configured providers for answers and transcription; it is
not a hosted service operated by this repository. The exact upstream baseline and
source boundaries are recorded in [BASELINE](docs/margin/BASELINE.md) and
[PROVENANCE](docs/margin/PROVENANCE.md).

The [product spec](docs/product.md) owns current expectations; the
[plan](docs/margin/PLAN.md) owns execution and acceptance records, and
[Wayfinder](docs/wayfinder.md) records current progress. Expectations are not
claims that implementation or real-world acceptance is complete.

## Current implementation

### Intended interview scope

Interview mode is intended only for **software engineering interviews**:
technical fundamentals, project and behavioral questions, system design,
coding and debugging. Its concise English system instructions do not require
English answers; the configured answer language and explicit user requests
still apply. It does not add sales, negotiation or general-meeting guidance.
Written-question practice remains a separate mode.

面试模式仅用于软件开发工程师面试，包括基础知识、项目与行为问题、系统设计、
编程和调试。英文系统提示词不限制回答语言；不附加销售、谈判或通用会议规则。
笔试练习仍是独立模式。

For coding questions in interview mode (typed, spoken or in a screenshot,
including simple warm-up questions), the default answer is complete, runnable
**Python 3** code first, not pseudocode. To prefer another language or form
(for example Java, or only the approach), open **Settings → Context & Skills**,
and under **Prompt Skills and additional instructions** set **Scenario** to
**Interview**, write the preference in **Additional instructions**, then
**Save**. Additional instructions are appended to the default instructions;
they do not replace them.

面试模式中的编程题（打字、语音或截图里的，包括简单的热身题）默认先给完整、可运行的
**Python 3** 代码，而不是伪代码。想要别的语言或形式（例如 Java、只要思路），打开
**设置 → 上下文与技能**，在 **提示词 Skills 与附加指令** 中把 **场景** 选为 **面试**，
在 **附加指令** 里写明偏好后 **保存**。附加指令追加在默认提示词之后，不会替换默认提示词。

### Features

- Written-question practice and manual real-time meeting assistance, using text,
  screenshots, microphone speech and system-audio transcription.
- Timed screenshots in written-exam mode: when you turn on auto-capture, Margin
  takes a screenshot at a fixed interval (20 s by default, 5-300 s) during a
  written-exam session and answers it. It stays off until you enable it.
- Practice mode: **Demo** plays a built-in script with no configuration and no
  outbound requests; **Rehearsal** has Margin act as the interviewer while using
  your real configuration, so you can check devices and services before a real
  interview.
- Separate **What to answer**, **Answer / Stop** and text-send entry points;
  Clarify, Recap and Follow Up Question remain available (Brainstorm was
  removed). Stop finishes the current dictation for sending, not the meeting;
  ending a meeting is separate.
  - **What to answer** takes the interviewer's most recent words as the question,
    including a sentence still being spoken, and shows them above the answer.
  - **Answer / Stop** takes what you say into the microphone between the two
    presses as the question. A sentence you had already begun when you pressed
    Answer is included whole; a sentence that had been idle for more than five
    seconds is not. If you say nothing and the interviewer spoke between fifteen
    seconds before Answer and Stop, Stop answers the interviewer's words instead
    of reporting that no speech was detected.
  - Pressing Answer or Stop again starts a new question and replaces the previous
    round, including an answer that is still streaming.
- Streamed answers, configurable deadlines and a retry of the current failed
  question. Retry retains the original input/context but uses current model and
  credential settings. Partial output stays separate from the retry answer;
  starting another question releases the old retry snapshot.
- OpenAI Chat/Responses, Anthropic Messages and Gemini answer protocols, including
  configured compatible endpoints. Cloud STT choices are **OpenAI, Soniox, Groq,
  Alibaba Cloud Bailian and Doubao**. There is no automatic answering or Judge.
- Full-text Local Context and prompt-only Skills configured before use. Context
  imports accept UTF-8 `.md`, `.markdown` and `.txt`, not PDF/DOCX. Skills append
  instructions; they do not run tools or scripts.
- Local meeting transcript and answer-usage records, with list/detail/copy. No
  automatic post-meeting summary, generated title or unfinished-meeting recovery.
- Network proxy settings: follow the system proxy (default), set an HTTP,
  HTTPS or SOCKS5 proxy manually, or use none. Local and private addresses and some
  services always connect directly; see the product spec for details.
- English/Simplified Chinese interface, independent recognition/answer language
  settings, configurable shortcuts, window protection, mouse passthrough and
  application disguise. Disguise does not hide a process from other software.
- Recognition and answer languages are Auto (Chinese & English), English or
  Chinese. A value saved by an older build is read as English (any English
  accent) or Auto (any other removed language); the settings file is not rewritten.

### Configure before use

Choose an answer provider/model in **Settings → AI Providers** and save its
configuration. Choose a speech provider and input devices under **Audio** when
using voice. For Bailian, Workspace ID is optional: blank selects the configured
generic Beijing endpoint; a supplied ID selects the dedicated workspace endpoint.
For Doubao, select the hourly or concurrent resource matching your account; the
application does not guess or silently switch billing resources.

Grant only the microphone/screen permissions needed for the workflow. Add optional
context and Skills under **Context & Skills**. Adding Local Context means it can
be sent in full to the chosen answer provider; review sensitive text first.
Configuration indicators do not prove account access, image support, device
operation or service connectivity. Connection tests are explicit user actions
and can send synthetic input to a provider; they are not automatic setup checks.

Primary and backup models are selected together. Reasoning is set once as
**Default reasoning** next to the primary model and can be changed per meeting in
the overlay (**Reasoning for this meeting**). Gateway options describe protocol fields, not
verified server support, and rejected settings are not silently downgraded.
Context-window figures are reference information only; custom gateways allow an
optional note. Requests are not rejected by a local model-capacity estimate, while
privacy, withdrawal, attachment and memory limits still apply. A provider may
reject an oversized request.

Default budgets are 10 seconds to the first **visible answer text** and 60 seconds
overall for interview answers; written answers have a 180-second total budget
without the interview first-text limit. These values are configurable deadlines,
not measured speed or accuracy guarantees. Timing begins with the action, Stop
or text submission and includes speech tail collection where applicable. Speech
actions collect both channels within the bounded window. With Doubao or Alibaba
Cloud Bailian, each action ends the microphone channel's current request and
continues on a new one; the system-audio channel keeps its connection. Late
revisions may update the transcript, not an answer already sent. With Doubao, a
sentence followed by silence is finalized only when speech resumes or the request
ends, so words spoken just before Answer can join the next question when new
speech continues the same sentence.

### Platform and sharing status

All development happens on the single mainline `main`, where the macOS and
Windows lines have already been merged; the `main` branch itself is active
development, while formal unsigned releases are published per platform on the
[Releases page](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases)
(macOS first and Windows second; Margin uses independent `1.0.0` versioning
instead of inheriting upstream Natively's `2.7.0`). The default local build
identity is `temp`.
The formal `Margin` identity (`io.github.xbz123.margin`) is built only in
GitHub Actions; a package built there runs on users' machines with its own
`Margin` data directory. Each formal release still needs its own approval.
The separately approved `local` test identity uses `Natively Local` /
`local.natively.desktop` and a fresh `Natively Local` data directory, not the
legacy `natively-local` or `Margin` directory. On macOS arm64,
`MARGIN_APP_VARIANT=local node scripts/build-local.cjs` packages committed source
using existing verified native binaries without rebuilding them. It does not
install, migrate data or publish the package automatically.

**Windows versions.** Windows support is x64 only. The project has been tested
on a single Windows 11 machine (Windows 11 Enterprise x64, build 26200).
Windows 10 has not been tested, and no minimum Windows version or build is
verified or promised.

**Screen-sharing protection status.** A protection switch or successful API call
is not by itself proof of invisibility, and a black replacement rectangle is not
an acceptable result:

- **Windows 11 (x64, build 26200).** Whole-screen sharing has been verified on
  Windows 11 with **Zoom**, **Tencent Meeting**, and **Feishu**; the assistant
  window was not visible to the receiver and no black rectangle appeared.
  Windows 10 has not been tested.
- **macOS (Apple Silicon).** Margin retains the same window-protection
  implementation inherited from Natively (`setContentProtection` /
  `NSWindowSharingNone` with non-activating panels, intended to hide windows
  from screen capture where supported by macOS and the sharing application).
  - **Chrome (macOS):** Whole-screen sharing in Chrome has been verified with no
    issue (the assistant window was not visible to the receiver and no black
    rectangle appeared).
  - **Known limitations on macOS:**
    - **WeMeet** on macOS has been tested and confirmed **ineffective** (window
      protection does not hide the window in WeMeet on macOS).
    - **ScreenCaptureKit limitation:** On newer macOS versions, screen-sharing
      and capture applications built on Apple's ScreenCaptureKit can capture
      windows even when `NSWindowSharingNone` / `setContentProtection` is set,
      so invisibility on macOS cannot be guaranteed across sharing applications
      or macOS versions. Other macOS sharing applications have not been
      separately receiver-tested on this repository's builds.

**Quitting on Windows while window protection is on.** Closing the launcher
(the title-bar button or `Alt+F4`) only hides it; the app keeps running. With
protection on there is no tray icon and, once the launcher is hidden, no taskbar
button either, so the only in-app way to quit is **Settings → Quit**. To reach
it, bring the window back with the show/hide shortcut (`Ctrl+B` by default) or
by starting the app again, click the window once to focus it, then open
Settings. During a meeting, end the meeting first to return to the launcher.
With protection off, the tray menu also offers Quit. There is no quit shortcut,
and Windows shutdown or sign-out is not handled: end the meeting before
shutting down, or its record may be lost.

**An interview answer needs the overlay to draw.** In interview mode the
first-token deadline (10 s by default) stops only when the overlay has actually
drawn the first answer text. If the overlay draws no frame until the deadline,
for example because the screen is locked or the display sleeps right after
asking, or because macOS stops drawing a hidden or fully covered overlay, the
answer fails with `timeout:first-token` even when the model replied in time. The
text received so far stays as partial output and Retry is offered. Keep the
overlay on screen until the first answer text appears. When macOS stops drawing
a window has not been measured on real hardware; CI virtual machines keep
drawing in every one of these states.

Tests use synthetic data and loopback transports. Local/macOS CI checks do not
establish real-device, real-provider, Windows/Linux, keychain or adversarial
security acceptance. This repository has no local model downloads, managed API,
paid activation, telemetry or automatic updater. Scope settings remain enforced
at the covered outbound boundary; remote Markdown images are not loaded.
Cancellation cannot retract data already received by a provider. See
[PRIVACY](PRIVACY.md) and [OUTBOUND](docs/margin/OUTBOUND.md) for precise boundaries.

#### Unsigned packages

Margin packages are **unsigned and not notarized**: there is no Apple Developer
ID signature, no Apple notarization and no Windows code signature. Do not
present them as signed. Your system will warn you the first time you open one.
This repository's
[Releases page](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases)
offers both unsigned formal Releases built with the `Margin` identity and
unsigned test pre-releases built with the `temp` identity (what each kind
carries is defined in PLAN
[R13 and R14](docs/margin/PLAN.md#测试包与发布)). Only bypass the warning for a
package you downloaded from there.

- **macOS (Apple Silicon).** Gatekeeper refuses to open the app on the first
  attempt and says that Apple cannot verify it; the exact wording depends on the
  macOS version. Close that dialog, open **System Settings → Privacy &
  Security**, scroll to the security section, click **Open Anyway** next to the
  message about Margin, and confirm (macOS may ask for your login password).
  Recent macOS versions no longer let Control-click → **Open** bypass this
  check. Advanced alternative, after moving the app to Applications: run
  `xattr -dr com.apple.quarantine /Applications/Margin.app` in Terminal, which
  removes the download quarantine flag so Gatekeeper no longer checks the app.
- **Windows x64.** Microsoft Defender SmartScreen shows "Windows protected your
  PC" when you run the installer. Click **More info**, check the file name, then
  click **Run anyway**.

## Development and checks

The source includes Node/Electron, React/TypeScript and a Rust native module.
Use the exact versions in `package-lock.json` and `native-module/Cargo.lock`.
Install dependencies without package lifecycle scripts. Clean installation and
native builds are separate checks, not consequences of a successful JS build.

```sh
npm ci --ignore-scripts
node scripts/build-electron.js
npx vite build
# Before the Electron regression suite: install the Electron binary and build
# native dependencies (not done by --ignore-scripts).
npm run setup:native
node scripts/margin/isolation/run-node.mjs --allow-exec Electron \
  --test --test-timeout=180000 tests/margin/answer-regression.test.mjs
```

The example test uses a temporary profile, mock keychain, fake credentials and
synthetic screenshots. The isolation guard blocks real provider traffic and
device access. Native rebuilds require the appropriate toolchain; on macOS some
dependencies require full Xcode, not only CommandLineTools. Do not launch an
unverified build against a personal profile. Packaging and inspection use
separate development and release identities; configuration alone does not prove
that a distributable artifact passed review. See [CONTRIBUTING](CONTRIBUTING.md).

## License and notices

The application source is **AGPL-3.0-only**; the full text is in [LICENSE](LICENSE).
Preserve copyright and license notices. Distribution of modified copies and
remote interaction with a modified program have the source availability
requirements specified in the AGPL; this description does not replace its terms.

[NOTICE](NOTICE) records Natively provenance, free-cluely attribution and changes.
Third-party code, fonts and icons retain their own licenses. [licenses](licenses/README.md)
contains original texts and a versioned candidate inventory. Large Electron/
Chromium notices are copied from the fixed distribution during packaging and
hash-checked in Resources. Candidate coverage is not an actual-package or legal
verdict: unresolved texts, native vendored notices and copyleft corresponding-
source/relinking obligations must be closed before distribution.
