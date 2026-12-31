<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="assets/brand/stardust-icon.png">
    <img src="assets/brand/stardust-icon.png" width="128" height="128" alt="Stardust Agent icon">
  </picture>
</p>

<h1 align="center">Stardust Agent</h1>

<p align="center">
  <strong>A bilingual AI desktop workbench for Mac and Windows</strong><br />
  Tell the chief once. It hands work to the right assistant, shows who is busy and brings back the result.
</p>

<p align="center">
  <a href="https://www.xiaoxin666.cn/stardust/en/"><strong>Website & Interactive Workshop</strong></a> ·
  <a href="#download">Download v1.4.0</a> ·
  <a href="https://github.com/zds-xiaoxin/stardust-legacy/releases">历史版本 / Older releases</a> ·
  <a href="#release-highlights">v1.4.0</a> ·
  <a href="#highlights">Highlights</a> ·
  <a href="#workshop">Stardust Kit</a> ·
  <a href="#updates-privacy">Updates & Privacy</a> ·
  <a href="README.md"><strong>中文</strong></a>
</p>

---

<a id="release-highlights"></a>

## v1.4.0: find anything you said, however long the chat

**[Download for macOS](https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-macOS-arm64.zip)** · **[Download for Windows](https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-Windows-x64.exe)** · [Install and upgrade notes](#download)

- **Message dial**: scroll at the right of a chat to look through every message you sent, then click to jump there. Press ⌘⇧U (Ctrl+Shift+U on Windows) for a searchable list grouped by day.
- **Assistant avatars**: pick a shape and color for each assistant, or go back to the default at any time.
- **Drafted responsibilities**: when you create an assistant, Stardust drafts its responsibilities for you to edit. Existing assistants can get a draft too.
- **Longer chief chats for less**: with large-window Claude models, very long chats are condensed automatically.
- **Fixed**: Antigravity limits show again, Sync History no longer misses repeated messages, and the chief starts normally the first time you use terminal mode on a new install.

The message dial replaces the tick marks on the left of the chat and the previous and next turn arrows.

[Full release notes](docs/releases/1.4.0.md)

---

<a id="highlights"></a>

## Highlights & Live Motion Previews

These recordings show the earlier workbench. The current model picker uses the galaxy slider, with effort levels determined by the model.

### 1. V18 "Starship Launch Stack" Effort Slider (Pre-baked Sprite Atlas + 2s Auto-Sleep)

Switch reasoning effort across 5 high-contrast stages of a continuous Starship launch — **Pad standby → Raptor ignition → Max-Q breaking clouds → Earth-limb vacuum plume → Deep-space warp** — complete with 180ms tactile upshift feedback (2-frame hitstop, exposure flash, capsule micro-shake, knob recoil, dispersion & shockwave ring) and a Liquid Glass magnifying capsule.

- **Smoothness work**: Volumetric plumes, Mach diamonds, star streaks, clouds, and batched particles are pre-baked into an offscreen sprite atlas (per-frame gradient objects cut from ~120–180 to 6 or fewer). After **2 seconds of idle** the canvas stops redrawing, and resumes instantly on hover, focus, click, or drag.

<p align="center">
  <img src="assets/community/v1.2.0/demo-starship-slider.gif" alt="V18 Starship Launch Stack 5-stage animated effort slider" width="92%" />
</p>

### 2. Composer V9 & 3-Layer Session / Token Spring Popovers

- **Unified Model Capsule (Right Composer Cluster)**: Displays provider logo, active model name, and effort accent dot/tier; opens an upward popover stacking Spotlight search, horizontal provider pills, model list with remaining quota, the reasoning slider, and a 3-segment sliding permissions footer (default `Full access` stays out of the footer; `Auto` / `Supervised` shows an adjacent chip to the left of the model button).
- **Centered Session Stats Dock**: Magnetic hover pill smoothly tracks between **Session Overview** (rounds, steps, tok/s, model vs tool time split) and **Tokens & Cache** (total tokens, cache read & hit rate) with compositor-only spring popovers.

<p align="center">
  <img src="assets/community/v1.2.0/demo-composer-stats.gif" alt="Composer V9 and 3-layer Session Stats & Token/Cache spring popover" width="92%" />
</p>

### 3. Usage, Cost, Multi-Account Quotas & macOS Cleanup Center

- **4-Tab Analytics Workbench** (Cost / Tokens / Limits / Cleanup): One-shot data animations (rolling numbers, animated trend curves, multi-account quota rings, burndown forecasts, and prior-period comparison) with fast first-open rendering.
- **Persistent Topbar Quota Capsule**: Monitor remaining Claude & Codex windows at a glance without leaving your conversation.
- **Preview-First Disk Cleanup (macOS)**: Inspect per-volume usage, protected directories, and exact removal paths before confirming anything.

<p align="center">
  <img src="assets/community/v1.2.0/demo-usage-dashboard.gif" alt="Usage, cost trend, and multi-account quota rings" width="92%" />
</p>

### 4. Human-Readable Task Step Cards, Preview Pin Annotations & Artifact Wall

- **Task Step Cards**: Turns verbose shell commands into clean step timelines with durations and artifact counts (expand to view raw commands).

<p align="center"><a href="assets/community/v1.2.6/en-steps.png"><img src="assets/community/v1.2.6/en-steps.png" alt="Task steps" width="880"></a></p>

- **Pin Annotations in Built-in Preview**: Click any DOM element to drop a pin, filter by pending/resolved, jump bidirectionally, and attach cropped screenshots automatically.

<p align="center"><a href="assets/community/v1.2.6/en-annotations.webp"><img src="assets/community/v1.2.6/en-annotations.webp" alt="Preview annotations" width="880"></a></p>

- **Artifact Wall**: Browse all generated docs, images, and deliverables per thread or project.

<p align="center"><a href="assets/community/v1.2.6/en-artifacts.webp"><img src="assets/community/v1.2.6/en-artifacts.webp" alt="Thread artifacts" width="880"></a></p>


---

<a id="workshop"></a>

## Stardust Kit · Try & Remix Every Slider Engine

Alongside the **V18 Fluid Starship**, we open-sourced all alternative reasoning slider concepts explored during development — **V16 Stardust Observatory**, **V19-A 16-Bit Pixel Starship**, **V19-B Cyber Mecha HUD**, and **V17 High-Contrast Experiments** (Fusion Reactor / Solar Eclipse / Starsteel Forge).

Try every engine live in the **[Stardust Interactive Workshop](https://www.xiaoxin666.cn/stardust/en/#workshop)**, or open **[`stardust-kit/`](stardust-kit/README.md#english)**: every engine ships a `demo.html` you can open in any browser, plus standalone source code and an AI integration prompt for your own workbench.

<p align="center">
  <img src="assets/community/v1.2.0/demo-slider-gallery.gif" alt="Stardust Kit slider engines running side-by-side" width="94%" />
</p>

| Kit Module | Visual Style | Directory | Live Demo |
| --- | --- | --- | --- |
| **V18 Fluid Starship** | Workshop demo · 5-stage launch + sprite atlas + 2s auto-sleep | [`stardust-kit/v18-starship-fluid`](stardust-kit/v18-starship-fluid/) | [demo.html](stardust-kit/v18-starship-fluid/demo.html) |
| **V16 Stardust Observatory** | Cozy pixel narrative · Midnight robot waking observatory props | [`stardust-kit/v16-stardust-observatory`](stardust-kit/v16-stardust-observatory/) | [demo.html](stardust-kit/v16-stardust-observatory/demo.html) |
| **V19-A 16-Bit Pixel Starship** | Retro hi-bit arcade pixel rocket & fireball plumes | [`stardust-kit/v19-pixel-starship`](stardust-kit/v19-pixel-starship/) | [demo.html](stardust-kit/v19-pixel-starship/demo.html) |
| **V19-B Cyber Mecha HUD** | Telemetry grid, luminous ribbon contrails & warp shield | [`stardust-kit/v19-cyber-hud`](stardust-kit/v19-cyber-hud/) | [demo.html](stardust-kit/v19-cyber-hud/demo.html) |
| **V17 Experiments (4 Themes)** | Starship / Fusion Reactor / Solar Eclipse / Starsteel Forge | [`stardust-kit/v17-thrill-experiments`](stardust-kit/v17-thrill-experiments/) | [demo.html](stardust-kit/v17-thrill-experiments/demo.html) |

---

<a id="earlier-releases"></a>

## v1.3: tell the chief once, and someone takes it on

<p align="center"><a href="assets/community/v1.3.0/en-chief.png"><img src="assets/community/v1.3.0/en-chief.png" alt="The Stardust chief and its assistants on Windows" width="880"></a></p>

<p align="center"><sub>A real screenshot of the English interface on Windows.</sub></p>

- **Name an assistant**: ask the chief to have the research assistant look something up, and it works from its own instructions.
- **See who is busy**: active assistants and chats say “Working”, and their icons move briefly on new progress.
- Assistant mode is on for new installs. Upgrades keep your setting, under Settings → General.

### Open a subtask to see what was handed over

The right panel lists subtasks: what the chief asked, which instructions went with it, and what came back.

### A result card for WeChat articles

Give a draft to a chief with image generation for a cover and layout. Once it passes checks, accept it, ask for edits or revisit earlier versions.

### Less to keep track of

The quota ring turns amber at 20% remaining. Chat images are cached on your computer, so they stay viewable after the originals move. At 1 GB, the least recently viewed go first.

[1.3.1 release notes](docs/releases/1.3.1.md)

## In-app update fixes in v1.2.9

macOS and Windows download updates into a fresh staging directory so a busy or unremovable cache does not interrupt the download.

## Stability fixes in v1.2.8

Retrying a Codex rewind retains imported history and the intended turns. Imported sessions keep their saved titles. Antigravity tasks can complete when the provider goes silent after its final reply. A first send can wait for its worktree to be ready.

## Inside Stardust v1.2.7

### Choose a workspace before sending

The project name in the greeting opens the project picker. In a Git project, use the controls below the composer to work in the current checkout or start a new worktree from a branch you choose.

<p align="center"><a href="assets/community/v1.2.6/en-draft.gif"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.2.6/en-draft-still.png"><img src="assets/community/v1.2.6/en-draft.gif" alt="Choose a workspace before sending" width="880"></picture></a></p>

### When does this account reset?

Click an account in the top bar to see the remaining quota and reset time for each reported window. To compare accounts across the week, open Usage & limits and select a row on the seven-day timeline.

<p align="center"><a href="assets/community/v1.2.6/en-quota.gif"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.2.6/en-quota-still.png"><img src="assets/community/v1.2.6/en-quota.gif" alt="When does this account reset?" width="880"></picture></a></p>

### See what is taking up space

Scan a Mac volume to see what is safe to clean, what needs a closer look and what is only flagged. Review the selection and rescue setting. The final dialog shows how much will be deleted directly and warns when that deletion is irreversible.

<p align="center"><a href="assets/community/v1.2.6/en-storage.gif"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.2.6/en-storage-still.png"><img src="assets/community/v1.2.6/en-storage.gif" alt="See what is taking up space" width="880"></picture></a></p>

### Pin a thread or come back to it later

Press ⌘K (Ctrl+K on Windows) in a thread to pin, settle or snooze it. Drag the right edge inward to hide the sidebar, then use the left window edge to bring it back. The timeline also appears sooner when switching threads.

<p align="center"><a href="assets/community/v1.2.6/en-commands.gif"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.2.6/en-commands-still.png"><img src="assets/community/v1.2.6/en-commands.gif" alt="Pin a thread or come back to it later" width="880"></picture></a></p>

### What carries over when you switch

Checking out a pull request keeps your unsent draft. After a failed Claude start, Stardust can continue the conversation from its saved history if the native transcript is missing. Downstream GitLab checks follow the correct host. Large terminal pastes finish before other input is written. Workflow pools limit how many runs can use a shared step at once.

<p align="center"><a href="assets/community/v1.2.6/en-workflow-guide.png"><img src="assets/community/v1.2.6/en-workflow-guide.png" alt="What carries over when you switch" width="880"></a></p>

### Window controls on Mac and Windows

On macOS the title bar adapts to native fullscreen. On Windows x64 the workbench controls leave room for the system caption buttons. The image shows a detail from each platform.

<p align="center"><a href="assets/community/v1.2.6/en-titlebars.png"><img src="assets/community/v1.2.6/en-titlebars.png" alt="Window controls on Mac and Windows" width="880"></a></p>

---

<a id="updates-privacy"></a>

## Update Alerts & Privacy

### Updates and privacy in Settings

Open Settings → About. Supported standard installs offer Update and restart, with an optional background download for the next launch. Source mode links to changes for custom builds. Active-device counting has its own switch.

<p align="center"><a href="assets/community/v1.2.6/en-update.png"><img src="assets/community/v1.2.6/en-update.png" alt="Updates and privacy in Settings" width="880"></a></p>

When the install cannot self-update, the card links to the GitHub release instead.

<a id="privacy"></a>

### Usage Counting & Privacy
- **Daily active installations** (on by default). At most once per UTC day, Stardust posts a random installation ID, app version, OS type and chip type to `https://www.xiaoxin666.cn/api/stardust`. This count excludes chats, accounts, project names and paths. The receiving server necessarily sees the network address of the connection, which may be a proxy address. Client-side checks cannot establish whether the server retains addresses or request headers.
- The welcome page includes a **Turn off** button; you can switch it any time under **Settings → About → "Count me as an active Stardust user"**. Off means nothing is sent.
- [xiaoxin666.cn/stardust](https://www.xiaoxin666.cn/stardust) publishes a single number: devices active in the last 7 days.
- Upstream usage analytics are disabled in the Stardust distribution. Model requests go to the service you select.

---

<a id="download"></a>

## Download & Install

[macOS ARM64 ZIP](https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-macOS-arm64.zip) · [Windows x64 installer](https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-Windows-x64.exe) · [GitHub Releases / SHA256SUMS.txt](https://github.com/zds-xiaoxin/stardust/releases/latest)

### Upgrading from an older version

- **Windows 1.3.1**: update inside the app. If that fails, download the 1.4.0 installer, quit the old app and install over it.
- **Windows 1.3.0 or earlier**: don’t use the in-app update. It can close Stardust without installing the new version. Download the 1.4.0 installer, quit the old app and install over it. If you already tried it, just open Stardust again to keep using the old version.
- **Mac 1.2.7 or later**: update inside the app. If that fails, download the installer again.
- **Mac 1.2.6 or earlier**: the in-app update can’t install this version. Download it again, quit the old app and replace Stardust in Applications.

Back up before upgrading. If you go back to 1.3.1, chats and settings stay, but editing any assistant there resets every avatar you picked. 1.2.10 lacks the workbench and may not read newer result cards if you go back.

### macOS · Apple Silicon

Requires macOS 13 or later. Match the ZIP’s SHA-256 to the same release, then unzip and drag the app to Applications.

The Mac app is ad hoc signed and hasn’t been notarized by Apple. Upgrades may prompt you for Keychain access.

**First launch**　Double-click Stardust. If macOS can’t verify it, click **Done**. If you trust the source and the checksum matches, go to **System Settings → Privacy & Security**, scroll down to **Open Anyway**, then confirm with **Open**. [Wording may vary by macOS version](https://support.apple.com/en-us/102445).

If the app is **damaged**, don’t force it open. Download the ZIP again and verify its SHA-256. Stop if it doesn’t match or the warning persists.

Before replacing an existing install, let running tasks finish, quit the desktop app and back up your local data. On first launch, connect your signed-in agent CLI.

### Windows · x64

Windows 10/11 x64 beta. Verify the installer’s SHA-256 before running it. The installer isn’t code signed, so SmartScreen may show a warning on first run. Stop if your organization blocks installation.

[Windows installation and verification guide](docs/user/stardust-windows-install.md)

---

## Credits & License

<img src="assets/community/v1.2.6/author.png" width="56" height="56" alt="OpenSource Xiaoxin">

Stardust Agent is an independent project maintained by **OpenSource Xiaoxin** and contributors. It is distributed under the [MIT License](LICENSE). See [NOTICE](NOTICE.md) for project origins, copyright and third-party components. Please report Stardust Agent issues in [this repository](https://github.com/zds-xiaoxin/stardust/issues).
