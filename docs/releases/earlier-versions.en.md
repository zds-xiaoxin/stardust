# Earlier features and demos

This content was on the repository home page until December 31, 2026. The text is unchanged and two images were left out. They show v1.2 to v1.3, which differ from the current version. For the current version, see the [home page](../../README.en.md).

<a id="earlier-releases"></a>

## v1.3: tell the chief once, and someone takes it on

<p align="center"><a href="../../assets/community/v1.3.0/en-chief.png"><img src="../../assets/community/v1.3.0/en-chief.png" alt="The Stardust chief and its assistants on Windows" width="880"></a></p>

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

[1.3.1 release notes](1.3.1.md)

## In-app update fixes in v1.2.9

macOS and Windows download updates into a fresh staging directory so a busy or unremovable cache does not interrupt the download.

## Stability fixes in v1.2.8

Retrying a Codex rewind retains imported history and the intended turns. Imported sessions keep their saved titles. Antigravity tasks can complete when the provider goes silent after its final reply. A first send can wait for its worktree to be ready.

## Inside Stardust v1.2.7

### Choose a workspace before sending

The project name in the greeting opens the project picker. In a Git project, use the controls below the composer to work in the current checkout or start a new worktree from a branch you choose.

<p align="center"><a href="../../assets/community/v1.2.6/en-draft.gif"><picture><source media="(prefers-reduced-motion: reduce)" srcset="../../assets/community/v1.2.6/en-draft-still.png"><img src="../../assets/community/v1.2.6/en-draft.gif" alt="Choose a workspace before sending" width="880"></picture></a></p>

### When does this account reset?

Click an account in the top bar to see the remaining quota and reset time for each reported window. To compare accounts across the week, open Usage & limits and select a row on the seven-day timeline.

<p align="center"><a href="../../assets/community/v1.2.6/en-quota.gif"><picture><source media="(prefers-reduced-motion: reduce)" srcset="../../assets/community/v1.2.6/en-quota-still.png"><img src="../../assets/community/v1.2.6/en-quota.gif" alt="When does this account reset?" width="880"></picture></a></p>

### See what is taking up space

Scan a Mac volume to see what is safe to clean, what needs a closer look and what is only flagged. Review the selection and rescue setting. The final dialog shows how much will be deleted directly and warns when that deletion is irreversible.

### Pin a thread or come back to it later

Press ⌘K (Ctrl+K on Windows) in a thread to pin, settle or snooze it. Drag the right edge inward to hide the sidebar, then use the left window edge to bring it back. The timeline also appears sooner when switching threads.

<p align="center"><a href="../../assets/community/v1.2.6/en-commands.gif"><picture><source media="(prefers-reduced-motion: reduce)" srcset="../../assets/community/v1.2.6/en-commands-still.png"><img src="../../assets/community/v1.2.6/en-commands.gif" alt="Pin a thread or come back to it later" width="880"></picture></a></p>

### What carries over when you switch

Checking out a pull request keeps your unsent draft. After a failed Claude start, Stardust can continue the conversation from its saved history if the native transcript is missing. Downstream GitLab checks follow the correct host. Large terminal pastes finish before other input is written. Workflow pools limit how many runs can use a shared step at once.

<p align="center"><a href="../../assets/community/v1.2.6/en-workflow-guide.png"><img src="../../assets/community/v1.2.6/en-workflow-guide.png" alt="What carries over when you switch" width="880"></a></p>

### Window controls on Mac and Windows

On macOS the title bar adapts to native fullscreen. On Windows x64 the workbench controls leave room for the system caption buttons. The image shows a detail from each platform.

<p align="center"><a href="../../assets/community/v1.2.6/en-titlebars.png"><img src="../../assets/community/v1.2.6/en-titlebars.png" alt="Window controls on Mac and Windows" width="880"></a></p>

---

### Updates and privacy in Settings

Open Settings → About. Supported standard installs offer Update and restart, with an optional background download for the next launch. Source mode links to changes for custom builds. Active-device counting has its own switch.

<p align="center"><a href="../../assets/community/v1.2.6/en-update.png"><img src="../../assets/community/v1.2.6/en-update.png" alt="Updates and privacy in Settings" width="880"></a></p>

When the install cannot self-update, the card links to the GitHub release instead.

---

<a id="highlights"></a>

## Highlights & Live Motion Previews

These recordings show the earlier workbench. The current model picker uses the galaxy slider, with effort levels determined by the model.

### 1. V18 "Starship Launch Stack" Effort Slider (Pre-baked Sprite Atlas + 2s Auto-Sleep)

Switch reasoning effort across 5 high-contrast stages of a continuous Starship launch — **Pad standby → Raptor ignition → Max-Q breaking clouds → Earth-limb vacuum plume → Deep-space warp** — complete with 180ms tactile upshift feedback (2-frame hitstop, exposure flash, capsule micro-shake, knob recoil, dispersion & shockwave ring) and a Liquid Glass magnifying capsule.

- **Smoothness work**: Volumetric plumes, Mach diamonds, star streaks, clouds, and batched particles are pre-baked into an offscreen sprite atlas (per-frame gradient objects cut from ~120–180 to 6 or fewer). After **2 seconds of idle** the canvas stops redrawing, and resumes instantly on hover, focus, click, or drag.

<p align="center">
  <img src="../../assets/community/v1.2.0/demo-starship-slider.gif" alt="V18 Starship Launch Stack 5-stage animated effort slider" width="92%" />
</p>

### 2. Composer V9 & 3-Layer Session / Token Spring Popovers

- **Unified Model Capsule (Right Composer Cluster)**: Displays provider logo, active model name, and effort accent dot/tier; opens an upward popover stacking Spotlight search, horizontal provider pills, model list with remaining quota, the reasoning slider, and a 3-segment sliding permissions footer (default `Full access` stays out of the footer; `Auto` / `Supervised` shows an adjacent chip to the left of the model button).
- **Centered Session Stats Dock**: Magnetic hover pill smoothly tracks between **Session Overview** (rounds, steps, tok/s, model vs tool time split) and **Tokens & Cache** (total tokens, cache read & hit rate) with compositor-only spring popovers.

<p align="center">
  <img src="../../assets/community/v1.2.0/demo-composer-stats.gif" alt="Composer V9 and 3-layer Session Stats & Token/Cache spring popover" width="92%" />
</p>

### 3. Usage, Cost, Multi-Account Quotas & macOS Cleanup Center

- **4-Tab Analytics Workbench** (Cost / Tokens / Limits / Cleanup): One-shot data animations (rolling numbers, animated trend curves, multi-account quota rings, burndown forecasts, and prior-period comparison) with fast first-open rendering.
- **Persistent Topbar Quota Capsule**: Monitor remaining Claude & Codex windows at a glance without leaving your conversation.
- **Preview-First Disk Cleanup (macOS)**: Inspect per-volume usage, protected directories, and exact removal paths before confirming anything.

<p align="center">
  <img src="../../assets/community/v1.2.0/demo-usage-dashboard.gif" alt="Usage, cost trend, and multi-account quota rings" width="92%" />
</p>

### 4. Human-Readable Task Step Cards, Preview Pin Annotations & Artifact Wall

- **Task Step Cards**: Turns verbose shell commands into clean step timelines with durations and artifact counts (expand to view raw commands).

<p align="center"><a href="../../assets/community/v1.2.6/en-steps.png"><img src="../../assets/community/v1.2.6/en-steps.png" alt="Task steps" width="880"></a></p>

- **Pin Annotations in Built-in Preview**: Click any DOM element to drop a pin, filter by pending/resolved, jump bidirectionally, and attach cropped screenshots automatically.

<p align="center"><a href="../../assets/community/v1.2.6/en-annotations.webp"><img src="../../assets/community/v1.2.6/en-annotations.webp" alt="Preview annotations" width="880"></a></p>

- **Artifact Wall**: Browse all generated docs, images, and deliverables per thread or project.

<p align="center"><a href="../../assets/community/v1.2.6/en-artifacts.webp"><img src="../../assets/community/v1.2.6/en-artifacts.webp" alt="Thread artifacts" width="880"></a></p>

---

<a id="workshop"></a>

## Stardust Kit · Try & Remix Every Slider Engine

Alongside the **V18 Fluid Starship**, we open-sourced all alternative reasoning slider concepts explored during development — **V16 Stardust Observatory**, **V19-A 16-Bit Pixel Starship**, **V19-B Cyber Mecha HUD**, and **V17 High-Contrast Experiments** (Fusion Reactor / Solar Eclipse / Starsteel Forge).

Try every engine live in the **[Stardust Interactive Workshop](https://www.xiaoxin666.cn/stardust/en/#workshop)**, or open **[`stardust-kit/`](../../stardust-kit/README.md#english)**: every engine ships a `demo.html` you can open in any browser, plus standalone source code and an AI integration prompt for your own workbench.

| Kit Module | Visual Style | Directory | Live Demo |
| --- | --- | --- | --- |
| **V18 Fluid Starship** | Workshop demo · 5-stage launch + sprite atlas + 2s auto-sleep | [`stardust-kit/v18-starship-fluid`](../../stardust-kit/v18-starship-fluid/) | [demo.html](../../stardust-kit/v18-starship-fluid/demo.html) |
| **V16 Stardust Observatory** | Cozy pixel narrative · Midnight robot waking observatory props | [`stardust-kit/v16-stardust-observatory`](../../stardust-kit/v16-stardust-observatory/) | [demo.html](../../stardust-kit/v16-stardust-observatory/demo.html) |
| **V19-A 16-Bit Pixel Starship** | Retro hi-bit arcade pixel rocket & fireball plumes | [`stardust-kit/v19-pixel-starship`](../../stardust-kit/v19-pixel-starship/) | [demo.html](../../stardust-kit/v19-pixel-starship/demo.html) |
| **V19-B Cyber Mecha HUD** | Telemetry grid, luminous ribbon contrails & warp shield | [`stardust-kit/v19-cyber-hud`](../../stardust-kit/v19-cyber-hud/) | [demo.html](../../stardust-kit/v19-cyber-hud/demo.html) |
| **V17 Experiments (4 Themes)** | Starship / Fusion Reactor / Solar Eclipse / Starsteel Forge | [`stardust-kit/v17-thrill-experiments`](../../stardust-kit/v17-thrill-experiments/) | [demo.html](../../stardust-kit/v17-thrill-experiments/demo.html) |
