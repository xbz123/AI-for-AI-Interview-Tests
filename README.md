<div align="center">

<img src="assets/icons/png/icon_128x128.png" width="88" height="88" alt="Margin" />

# Margin

**Open-source, bring-your-own-key desktop assistant for software engineering interviews & written coding exams.**

No subscription · No managed backend · No telemetry · macOS (Apple Silicon) & Windows (x64)

**English** | [简体中文](README.zh-CN.md)

[Download v1.0.0 (macOS)](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases/tag/margin-v1.0.0-macos) ·
[Download v1.0.0 (Windows)](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases/tag/margin-v1.0.0-windows) ·
[All Releases](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases) ·
[5-Min Overview (中文)](docs/overview.md)

</div>

---

**Margin** (published in this repository, `AI-for-AI-Interview-Tests`) is a desktop assistant built on the documented AGPL-3.0 Natively baseline for two focused workflows: **written-question practice** and **real-time software engineering interview assistance**. You bring your own LLM and speech-to-text API keys; Margin talks directly to the providers you configure and stores your settings, encrypted credentials, and meeting logs locally.

> **New here?** You can try the full interview workflow in 10 seconds with **Practice → Demo** — no API keys and zero network requests required.

## Highlights

- **Bring Your Own Key (BYOK), zero subscription, zero telemetry** — No hosted account, no cloud sync, no hidden proxy, and no automatic updater. Unconfigured providers never receive data.
- **Purpose-built for software engineering interviews** — Dual-channel live transcription (microphone + system audio) with explicit manual triggers (**What to answer**, **Answer / Stop**, typed input, plus **Clarify**, **Recap**, **Follow Up**, and **Get Code Hint**). Coding questions default to complete, runnable **Python 3** code first (customizable in Settings).
- **Dedicated Written Exam mode** — Full-screen or selective region screenshots, optional timed auto-capture (20 s default, 5–300 s), complete submittable ACM / LeetCode code, and plain-text math formatting when Markdown rendering is turned off.
- **Broad global & China provider support** — Supports **OpenAI (Chat & Responses)**, **Anthropic**, **Gemini**, **DeepSeek**, and custom compatible gateways for answers; **Doubao**, **Alibaba Cloud Bailian**, **Groq**, **OpenAI**, and **Soniox** for speech-to-text, with built-in HTTP/HTTPS/SOCKS5/system proxy settings and automatic direct routing for domestic services and local addresses.
- **Built-in Practice Mode** — **Demo** plays a built-in script offline with zero setup; **Rehearsal** has Margin play the interviewer using your real microphone, audio, and provider configuration so you can test everything before a real interview.
- **Honest privacy & window-protection boundaries** — Granular outbound data-scope toggles (transcript, screenshots, history), local Markdown/text context & prompt-only Skills, and clearly documented real-device sharing results without exaggerated "100% undetectable" claims.

## Quick Start

### 1. Download Margin 1.0.0

- **macOS (Apple Silicon / arm64):** Download `.dmg` or `.zip` from [Margin 1.0.0 (macOS)](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases/tag/margin-v1.0.0-macos).
- **Windows (x64):** Download `Margin-1.0.0-windows-x64-setup.exe` from [Margin 1.0.0 (Windows)](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases/tag/margin-v1.0.0-windows).

> Release builds are **unsigned and not notarized**. On first launch, macOS Gatekeeper or Windows SmartScreen will show a warning — see [Unsigned packages](#unsigned-packages) below for step-by-step instructions.

### 2. Try Demo or Configure Your Providers

- **Try offline first:** Open Margin and start **Practice → Demo** to walk through a full session with zero setup.
- **Configure real services:**
  1. Open **Settings → AI Providers**, choose a primary model (and optional backup model), save your API key, and run **Test**.
  2. Open **Settings → Audio**, choose a cloud speech-to-text provider and input devices, and save your credentials.
  3. *(Optional)* Open **Settings → Context & Skills** to import UTF-8 `.md`/`.txt` background notes (e.g. resume/project notes) or customize interview/written-exam instructions.
  4. *(Optional)* Open **Settings → Network & Proxy** if your LLM or STT endpoint needs a proxy (follows system proxy by default).

### 3. Essential Shortcuts

All global shortcuts can be customized in **Settings → Shortcuts** (`Cmd` on macOS, `Ctrl` on Windows):

| Shortcut | Action |
| --- | --- |
| `Cmd/Ctrl + B` | Show / hide window |
| `Cmd/Ctrl + Shift + B` | Toggle mouse passthrough |
| `Cmd/Ctrl + 1` | **What to Answer** (answer the interviewer's latest question) |
| `Cmd/Ctrl + 2` / `3` / `4` | **Clarify** / **Recap** (last 2 min) / **Follow Up** |
| `Cmd/Ctrl + 5` | **Answer / Stop** (start / finish microphone dictation) |
| `Cmd/Ctrl + 6` | **Get Code Hint** |
| `Cmd/Ctrl + H` / `Shift + H` | Full-screen / selective screenshot |
| `Cmd/Ctrl + Enter` / `Shift + Enter` | Send screenshots / capture screen & ask AI |
| `Cmd/Ctrl + Shift + Space` | Focus stealth input box |
| `Cmd/Ctrl + R` | Cancel current answer generation |
| `Cmd/Ctrl + ↑/↓` · `Alt + ←/→` | Scroll answer vertically / scroll code block horizontally |
| `Cmd/Ctrl + Shift + Arrows` | Move window |

## Supported Providers & Protocols

| Category | Supported Options | Notes |
| --- | --- | --- |
| **Answer Providers** | **Gemini**, **OpenAI** (Chat & Responses), **Anthropic**, **DeepSeek**, custom compatible gateways | Primary + backup model selection; per-meeting reasoning level; Groq is not an answer provider |
| **Speech-to-Text (STT)** | **Doubao**, **Alibaba Cloud Bailian**, **Groq**, **OpenAI**, **Soniox** | Dual-channel capture (mic + system audio); Bailian Workspace ID optional; Doubao supports hourly/concurrent resources |
| **Network & Proxy** | System proxy (default), manual HTTP / HTTPS / SOCKS5, or Direct | Local/private IPs, Bailian, Doubao STT, and DeepSeek always connect directly |
| **Context & Skills** | UTF-8 `.md` / `.markdown` / `.txt` Local Context; prompt-only Skills & Additional Instructions | No PDF/DOCX import; Skills append prompt text only and never execute tools/scripts |
| **Interface & Languages** | English & Simplified Chinese UI; recognition & answer language: Auto (ZH & EN), English, or Chinese | Explicit language requests in the conversation take priority |

## Platform Support & Screen-Sharing Protection

### Platform support

| Platform | Status | Notes |
| --- | --- | --- |
| **macOS (Apple Silicon / arm64)** | Formal release (`v1.0.0`) | Unsigned & not notarized (ad hoc only); Intel Macs are not targeted by release builds |
| **Windows 11 (x64)** | Formal release (`v1.0.0`) | Tested on Windows 11 Enterprise x64 (build 26200); unsigned NSIS installer |
| **Windows 10 (x64)** | Untested | Not verified; no minimum Windows build is promised |
| **Linux** | Not packaged | No formal release package |

### Screen-sharing protection

A toggle state or OS API call is not proof of invisibility, and a black replacement box is not an acceptable result. Current real-device findings:

| Platform | Sharing App | Mode | Result | Notes |
| --- | --- | --- | --- | --- |
| **Windows 11 (build 26200)** | **Zoom** | Whole screen | **Verified** | Invisible to receiver, no black rectangle |
| **Windows 11 (build 26200)** | **Tencent Meeting** | Whole screen | **Verified** | Invisible to receiver, no black rectangle |
| **Windows 11 (build 26200)** | **Feishu** | Whole screen | **Verified** | Invisible to receiver, no black rectangle |
| **macOS (Apple Silicon)** | **Chrome** | Whole screen | **Verified** | Invisible to receiver, no black rectangle |
| **macOS (Apple Silicon)** | **WeMeet** | Whole screen | **Ineffective** | Tested and confirmed visible on macOS |
| **macOS (Apple Silicon)** | Other apps / newer macOS | — | **Limited / Untested** | Retains Natively's `setContentProtection` / `NSWindowSharingNone` panel implementation, but Apple's **ScreenCaptureKit** can capture protected windows; other apps are not separately receiver-tested |

> **Application disguise** changes window/icon appearance only and does **not** hide the process from OS monitors or other software. **Mouse passthrough** only changes pointer interaction.

## Unsigned packages

Margin packages are **unsigned and not notarized**: there is no Apple Developer ID signature, no Apple notarization, and no Windows code signature. Do not present them as signed. Your OS will warn you the first time you open a package. Only bypass the warning for a package downloaded directly from this repository's [Releases page](https://github.com/xbz123/AI-for-AI-Interview-Tests/releases) (which hosts both unsigned formal `Margin` releases and unsigned `temp` test pre-releases; see [PLAN R13 & R14](docs/margin/PLAN.md#测试包与发布)).

- **macOS (Apple Silicon):**
  1. Drag `Margin.app` to `/Applications` and attempt to open it. Gatekeeper will refuse and show a warning.
  2. Close the dialog, open **System Settings → Privacy & Security**, scroll to the Security section, click **Open Anyway** next to Margin, and confirm (macOS may ask for your login password). Recent macOS versions no longer allow Control-click → Open to bypass this check.
  3. *Terminal alternative* (after moving the app to `/Applications`):
     ```sh
     xattr -dr com.apple.quarantine /Applications/Margin.app
     ```
- **Windows (x64):**
  1. Run `Margin-1.0.0-windows-x64-setup.exe`. Microsoft Defender SmartScreen shows **"Windows protected your PC"**.
  2. Click **More info**, verify the file name, and click **Run anyway**.

## Usage Notes & Boundaries

<details>
<summary><strong>Interview scope & customizing coding language</strong></summary>

- Interview mode is tailored specifically for **software engineering interviews** (fundamentals, projects/behavioral, system design, coding, and debugging). It does not add sales, negotiation, or general-meeting coaching.
- Coding questions in interview mode (typed, spoken, or screenshot — including warm-up questions) default to complete, runnable **Python 3** code first, not pseudocode.
- To prefer another language or format (e.g., Java, or approach-only), open **Settings → Context & Skills**, set **Scenario** to **Interview** under **Prompt Skills and additional instructions**, enter your preference in **Additional instructions**, and click **Save** (appended to default instructions).

</details>

<details>
<summary><strong>How answer triggers, speech tail collection, budgets, and retries work</strong></summary>

- **What to answer** answers the interviewer's most recent words (including an in-progress sentence) and displays them above the answer.
- **Answer / Stop** captures what you dictate between the two presses (including a sentence already started when pressing Answer unless idle > 5 s). If you stay silent and the interviewer spoke between 15 s before Answer and Stop, Stop answers the interviewer's words instead of reporting no speech. Pressing Answer or Stop again starts a new round and replaces any streaming answer.
- **No automatic answering or Judge:** Answers are always manually triggered (except optional timed screenshots in Written Exam mode, which is off by default).
- **Budgets & Retry:** Defaults are 10 s to first visible answer text and 60 s total for interview mode, and 180 s total for written-exam mode (configurable deadlines, not speed guarantees). Retry keeps the original input/context while using your current model/credential settings.
- **Overlay visibility on first token:** In interview mode, the first-token timer stops only when the overlay actually draws the first answer text. Locking the screen or completely hiding/covering the overlay right after asking can cause `timeout:first-token` even if the model replied in time; keep the overlay visible until text starts streaming.
- **STT specifics:** With Doubao or Bailian, each speech action finalizes the mic request and starts a fresh one while keeping system audio connected. With Doubao, a sentence followed by silence finalizes when speech resumes or the request ends. Connection tests are explicit user actions and send synthetic input.
- **Local records:** Meetings store transcripts and AI usage records locally with list/detail/copy and PDF export. There is no automatic post-meeting summary, generated title, or cross-restart recovery.

</details>

<details>
<summary><strong>Quitting on Windows while window protection is enabled</strong></summary>

Closing the launcher (title-bar `×` or `Alt+F4`) only hides it. With window protection enabled on Windows, there is no tray icon and, once hidden, no taskbar button. To quit:
1. Bring the window back with `Ctrl+B` (default) or by launching Margin again.
2. Click the window once to focus it, then open **Settings → Quit** (end any active meeting first to return to the launcher).

With window protection off, the tray menu also includes **Quit**. End any active meeting before shutting down or signing out of Windows so the meeting record is saved.

</details>

- **What Margin intentionally does NOT include:** Local model downloads, managed API, paid activation, telemetry, automatic updates, web search, OCR, local STT, or automatic interview answering. See [Product Spec (Non-goals)](docs/product.md#non-goals).
- **Privacy & security boundaries:** Local Context is sent in full with answer requests when added; review sensitive text first. Remote Markdown images are not loaded; cancellation cannot retract data already sent to a provider. Full details in [PRIVACY.md](PRIVACY.md), [OUTBOUND.md](docs/margin/OUTBOUND.md), and [SECURITY.md](SECURITY.md).

## Development & Documentation

All development happens on the single mainline `main`. The default local build identity is `temp`; the formal `Margin` identity (`io.github.xbz123.margin`) is built only in GitHub Actions so local dev builds never touch a user's `Margin` data directory (see [PLAN R10 / R13 / R14](docs/margin/PLAN.md#执行规则)).

The source uses Node/Electron, React/TypeScript, and a Rust native module. Install locked dependencies without lifecycle scripts:

```sh
npm ci --ignore-scripts
node scripts/build-electron.js
npx vite build
# Install the Electron binary and build native modules once before running Electron tests:
npm run setup:native
node scripts/margin/isolation/run-node.mjs --allow-exec Electron \
  --test --test-timeout=180000 tests/margin/answer-regression.test.mjs
```

Automated tests run under the isolation guard with a temporary profile, mock keychain, fake credentials, synthetic screenshots, and loopback transports. On macOS, native rebuilds may require full Xcode rather than CommandLineTools alone.

- **Product specification:** [docs/product.md](docs/product.md)
- **5-minute overview (中文):** [docs/overview.md](docs/overview.md)
- **Architecture:** [docs/architecture.md](docs/architecture.md)
- **Execution plan & gates:** [docs/margin/PLAN.md](docs/margin/PLAN.md)
- **Current status:** [docs/wayfinder.md](docs/wayfinder.md)
- **Contributing guide:** [CONTRIBUTING.md](CONTRIBUTING.md)

## License & Provenance

Application source code is licensed under **AGPL-3.0-only**; see [LICENSE](LICENSE). Distribution of modified copies and remote network interaction with a modified version carry the corresponding-source obligations defined in the AGPL.

Margin derives from the documented AGPLv3 Natively baseline recorded in [BASELINE.md](docs/margin/BASELINE.md) and [PROVENANCE.md](docs/margin/PROVENANCE.md). [NOTICE](NOTICE) records Natively provenance, `free-cluely` attribution, and changes. Third-party packages, fonts, and icons retain their own licenses (see [licenses/README.md](licenses/README.md)); Electron and Chromium notices are bundled and hash-verified during packaging.
