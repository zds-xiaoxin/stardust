<p align="center">
  <img src="assets/brand/stardust-icon.png" width="112" height="112" alt="Stardust icon: a violet gradient star">
</p>

<h1 align="center">Stardust Agent</h1>

<p align="center">
  <strong>An AI desktop workbench for Mac and Windows</strong><br />
  Tell the chief once. It hands the work to the right assistant and brings back the result.
</p>

<p align="center">
  <a href="https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-macOS-arm64.zip"><img src="assets/community/v1.4.0/en-download-mac.png" width="260" height="60" alt="Download for macOS (Apple Silicon, macOS 13 or later)"></a>
  <a href="https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-Windows-x64.exe"><img src="assets/community/v1.4.0/en-download-win.png" width="260" height="60" alt="Download for Windows (x64 beta)"></a>
</p>

<p align="center">
  <a href="#download">Install and upgrade</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="https://www.xiaoxin666.cn/stardust/en/">Website</a> ·
  <a href="README.md"><strong>中文</strong></a>
</p>

> [!WARNING]
> **On Windows 1.3.0 or earlier**, don’t use the in-app update. It can close Stardust without installing the new version. [Download the 1.4.0 installer](https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-Windows-x64.exe), quit the old app and install over it.

<p align="center"><a href="assets/community/v1.4.0/en-hero-still.webp"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.4.0/en-hero-still.webp"><img src="assets/community/v1.4.0/en-hero.webp" alt="Asking the Stardust chief for a book club notice. It hands the job to the writing assistant, the sidebar shows who is working, and the finished notice comes back" width="880"></picture></a></p>

<p align="center"><sub>The real v1.4.0 interface with sample content. Stardust is free and uses your own accounts, through agents already signed in on your computer such as Claude Code, Codex and Antigravity.</sub></p>

<a id="highlights"></a>

## What it does for you

### Find what you said, however long the chat

Scroll the message dial at the right of a chat to look through every message you sent, then click to jump there. Press ⌘⇧U (Ctrl+Shift+U on Windows) for a searchable list grouped by day.

<p align="center"><a href="assets/community/v1.4.0/en-dial-still.webp"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.4.0/en-dial-still.webp"><img src="assets/community/v1.4.0/en-dial.webp" alt="Scrolling the message dial through sent messages, clicking to jump to one, then searching the list for budget" width="880"></picture></a></p>

### See what’s left of your limits

The capsule in the top bar shows what each account has left. Click it for reset times. It turns amber at 20% remaining.

<p align="center"><a href="assets/community/v1.4.0/en-quota-still.webp"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.4.0/en-quota-still.webp"><img src="assets/community/v1.4.0/en-quota.webp" alt="Opening the quota capsule to see remaining limits and reset times for Claude and Antigravity" width="420"></picture></a></p>

### Make each assistant your own

Pick a shape and color for each assistant, or go back to the default at any time. When you create one, Stardust drafts its responsibilities for you to edit.

<p align="center"><a href="assets/community/v1.4.0/en-avatar-still.webp"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.4.0/en-avatar-still.webp"><img src="assets/community/v1.4.0/en-avatar.webp" alt="Choosing a new shape and color for the review assistant. The sidebar avatar changes after saving" width="880"></picture></a></p>

### Drag a star to set how hard it thinks

The galaxy slider sets the model’s reasoning effort. The levels on offer depend on the model.

<p align="center"><a href="assets/community/v1.4.0/en-slider-still.webp"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.4.0/en-slider-still.webp"><img src="assets/community/v1.4.0/en-slider.webp" alt="Dragging the galaxy slider in the model menu from low to extreme reasoning effort" width="360"></picture></a></p>

### Look at your disk before you clean it

Scanning only reads. Results are sorted into Safe to clean, Take a look and Remind only, and nothing is cleaned until you confirm. Files deleted directly can’t be restored. macOS only.

<p align="center"><a href="assets/community/v1.4.0/en-storage-still.webp"><picture><source media="(prefers-reduced-motion: reduce)" srcset="assets/community/v1.4.0/en-storage-still.webp"><img src="assets/community/v1.4.0/en-storage.webp" alt="Disk scan results sorted into safe to clean, take a look and remind only" width="880"></picture></a></p>

See the [full 1.4.0 release notes](docs/releases/1.4.0.md) for everything else. For older versions, see [earlier features and demos](docs/releases/earlier-versions.en.md), [1.3.1](docs/releases/1.3.1.md), [1.3.0](docs/releases/1.3.0.md) and [older installers](https://github.com/zds-xiaoxin/stardust-legacy/releases).

<a id="workshop"></a>

## Stardust Kit

Like the sliders and small components in Stardust? Put them in your own workbench. [Try them on the website](https://www.xiaoxin666.cn/stardust/en/#workshop), then get the source, demo pages and AI prompts from [`stardust-kit/`](stardust-kit/README.md#english).

<a id="download"></a>

## Download & Install

[macOS ARM64 ZIP](https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-macOS-arm64.zip) · [Windows x64 installer](https://github.com/zds-xiaoxin/stardust/releases/download/v1.4.0/Stardust-v1.4.0-Windows-x64.exe) · [GitHub Releases / SHA256SUMS.txt](https://github.com/zds-xiaoxin/stardust/releases/latest)

The Mac app isn’t notarized by Apple and the Windows installer isn’t code signed, so your system may stop the first launch. Verify the SHA-256, then follow the steps below.

<details>
<summary><strong>macOS: install and first launch</strong></summary>

Requires macOS 13 or later. Match the ZIP’s SHA-256 to the same release, then unzip and drag the app to Applications.

The Mac app is ad hoc signed and hasn’t been notarized by Apple. Upgrades may prompt you for Keychain access.

**First launch**　Double-click Stardust. If macOS can’t verify it, click **Done**. If you trust the source and the checksum matches, go to **System Settings → Privacy & Security**, scroll down to **Open Anyway**, then confirm with **Open**. [Wording may vary by macOS version](https://support.apple.com/en-us/102445).

If the app is **damaged**, don’t force it open. Download the ZIP again and verify its SHA-256. Stop if it doesn’t match or the warning persists.

Before replacing an existing install, let running tasks finish, quit the desktop app and back up your local data. On first launch, connect your signed-in agent CLI.

</details>

<details>
<summary><strong>Windows: install</strong></summary>

Windows 10/11 x64 beta. Verify the installer’s SHA-256 before running it. The installer isn’t code signed, so SmartScreen may show a warning on first run. Stop if your organization blocks installation.

[Windows installation and verification guide](docs/user/stardust-windows-install.md)

</details>

### Upgrading from an older version

- **Windows 1.3.1**: update inside the app. If that fails, download the 1.4.0 installer, quit the old app and install over it.
- **Windows 1.3.0 or earlier**: don’t use the in-app update. It can close Stardust without installing the new version. Download the 1.4.0 installer, quit the old app and install over it. If you already tried it, just open Stardust again to keep using the old version.
- **Mac 1.2.7 or later**: update inside the app. If that fails, download the installer again.
- **Mac 1.2.6 or earlier**: the in-app update can’t install this version. Download it again, quit the old app and replace Stardust in Applications.

Back up before upgrading. If you go back to 1.3.1, chats and settings stay, but editing any assistant there resets every avatar you picked. 1.2.10 lacks the workbench and may not read newer result cards if you go back.

If you don’t see the chief after upgrading, turn on assistant mode in Settings → General. New installs have it on.

### Updates in the app

Open Settings → About. Supported standard installs offer Update and restart, with an optional background download for the next launch. Source mode links to changes for custom builds. Active-device counting has its own switch.

When the install cannot self-update, the card links to the GitHub release instead.

<a id="updates-privacy"></a>
<a id="privacy"></a>

## Privacy

- **Daily active installations** (on by default). At most once per UTC day, Stardust posts a random installation ID, app version, OS type and chip type to `https://www.xiaoxin666.cn/api/stardust`. This count excludes chats, accounts, project names and paths. The receiving server necessarily sees the network address of the connection, which may be a proxy address. Client-side checks cannot establish whether the server retains addresses or request headers.
- The welcome page includes a **Turn off** button; you can switch it any time under **Settings → About → "Count me as an active Stardust user"**. Off means nothing is sent.
- [xiaoxin666.cn/stardust](https://www.xiaoxin666.cn/stardust) publishes a single number: devices active in the last 7 days.
- Upstream usage analytics are disabled in the Stardust distribution. Model requests go to the service you select.

## Credits & License

<img src="assets/community/v1.4.0/author.png" width="56" height="56" alt="OpenSource Xiaoxin">

Stardust Agent is an independent project maintained by **OpenSource Xiaoxin** and contributors. It is distributed under the [MIT License](LICENSE). See [NOTICE](NOTICE.md) for project origins, copyright and third-party components. Please report Stardust Agent issues in [this repository](https://github.com/zds-xiaoxin/stardust/issues).
