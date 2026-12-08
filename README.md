<div align="center">

<img src="docs/images/wisp-mark.svg" alt="Wisp mark" width="88" />

# Wisp

**A quiet workspace for the AI tools you already use.**

A transparent, always-on-top macOS window for browser-based AI, screen context, and transcription.

<p>
  <img alt="macOS 13+" src="https://img.shields.io/badge/macOS-13%2B-171717?style=flat-square&logo=apple&logoColor=white" />
  <img alt="Electron 30" src="https://img.shields.io/badge/Electron-30-1B1C26?style=flat-square&logo=electron&logoColor=9FEAF9" />
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-1B1C26?style=flat-square&logo=typescript&logoColor=3178C6" />
  <img alt="React 18" src="https://img.shields.io/badge/React-18-1B1C26?style=flat-square&logo=react&logoColor=61DAFB" />
</p>

<p>
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#current-status">Status</a>
</p>

<p>
  <img src="docs/images/wisp-codex.png" alt="Real screenshot of Wisp's Codex pane" width="330" />
  <img src="docs/images/wisp-settings.png" alt="Real screenshot of Wisp's settings panel" width="330" />
</p>

<sub>Captured from the running Electron UI in a clean demo session. The project path shown is a placeholder.</sub>

</div>

## Why Wisp?

Wisp keeps several AI services within reach while you work elsewhere on your Mac. Open ChatGPT, Claude, Gemini, or Perplexity in persistent browser tabs; move the overlay out of your way with click-through mode; and send a screen capture to the current service or all four services. The app also includes a Codex terminal pane and local whisper.cpp transcription support.

You sign in directly on each service's website. Browser sessions and app settings are stored on your Mac.

## Features

| Area | What the current app does |
| --- | --- |
| Floating window | Transparent, resizable window with always-on-top and click-through modes; macOS content protection is enabled. |
| Browser tabs | Persistent sessions for ChatGPT, Claude, Gemini, and Perplexity, plus a localhost tab. |
| Split view | Shows ChatGPT and Gemini together from the top bar. |
| Screen capture | Captures the display behind the overlay and attaches the image to the current tab or all four AI tabs. |
| Voice | Can trigger microphone controls in the embedded AI tabs. A local whisper.cpp process can create session transcripts. |
| Codex pane | Runs a local Codex terminal inside the window and can pass it a screenshot file. |
| Remote controls | Serves a control page on the local network; a Cloudflare quick tunnel starts when `cloudflared` is installed. See [Network access](#network-access). |
| Settings | Stores opacity, default service, API key, Vision model, and prompt preferences with `electron-store`. |

## Screenshots

<p align="center">
  <img src="docs/images/wisp-codex.png" alt="Wisp Codex pane screenshot" width="340" />
  <br />
  <sub>Codex pane</sub>
</p>

<p align="center">
  <img src="docs/images/wisp-settings.png" alt="Wisp settings screenshot" width="340" />
  <br />
  <sub>Settings panel</sub>
</p>

These are captures of the actual React UI running in Electron with a clean demo profile. No signed-in conversations or API keys are included.

## Quick start

### Requirements

- macOS 13 Ventura or newer for the ScreenCaptureKit helper
- Node.js 20 or newer and npm
- Xcode Command Line Tools for compiling the Swift helper
- CMake and SDL2 for the local whisper.cpp setup
- An OpenAI API key only for the unfinished API-based Vision and Whisper pipeline; browser tabs use your own web logins

```bash
xcode-select --install
brew install cmake sdl2
```

### Install and run

```bash
git clone https://github.com/udaypb/wisp-desktop.git
cd wisp-desktop
npm install
npm run build:sck
npm run setup:whisper
npm run dev
```

The repository is currently private, so cloning requires access to the owner's GitHub account. `setup:whisper` clones whisper.cpp, downloads the `base.en` model, and builds `whisper-stream`. The Swift helper and whisper.cpp output stay local and are ignored by Git.

### First use

1. Grant macOS **Screen Recording** access when prompted for screenshots and ScreenCaptureKit.
2. Grant **Microphone** access when using voice features.
3. Pick an AI tab and sign in on that service's website. Its browser partition persists between launches.
4. Drag the blue header to place Wisp. Use **Option+Command+C** to switch click-through on or off.
5. Use the camera buttons to attach a screenshot to the current tab or all AI tabs.

## Everyday workflows

### Keep an AI tab beside your work

Select a service in the tab strip. Wisp preserves browser sessions separately for each service. Use **Option+Command+S** to hide or show the overlay and **Option+Command+[** or **Option+Command+]** to change its opacity.

### Share screen context

Use the header camera buttons or **Option+Command+H** to capture the display and attach the screenshot to all four AI tabs. **Option+Command+J** sends it only to the current tab. The capture code temporarily makes Wisp transparent so the overlay does not cover the image.

### Work in Codex

Open the **Codex** tab to use a local terminal. Screenshot actions in this pane send a local image path to Codex. This requires a working local Codex CLI installation.

### Read local transcripts

The local whisper.cpp stream writes session text files under Wisp's Electron user-data directory in `transcripts/`. Run `npm run setup:whisper` first. The microphone buttons in the footer control the embedded services' voice input; the local transcription process is separate.

## Keyboard shortcuts

The table reflects the shortcuts registered in [`electron/shortcuts.ts`](electron/shortcuts.ts).

| Shortcut | Action |
| --- | --- |
| `Option+Command+S` | Hide or show Wisp |
| `Option+Command+C` | Toggle click-through |
| `Option+Command+H` | Screenshot to all AI tabs |
| `Option+Command+J` | Screenshot to the current tab |
| `Option+Command+M` | Toggle microphone controls |
| `Option+Command+R` | Reset the current UI state |
| `Option+Command+,` | Open settings |
| `Option+Command+]` | Increase opacity |
| `Option+Command+[` | Decrease opacity |

macOS or another app may already own a shortcut. Wisp logs a warning when registration fails.

## How it works

```mermaid
flowchart LR
  UI[React HUD] <-->|IPC through preload| MAIN[Electron main process]
  MAIN --> VIEWS[Persistent BrowserViews]
  MAIN --> CAPTURE[Desktop capture]
  MAIN --> CODEX[Local Codex CLI]
  MAIN --> LOCAL[Local whisper.cpp process]
  MAIN --> STORE[Local settings and transcripts]
  MAIN --> REMOTE[Remote control HTTP server]
```

| Path | Purpose |
| --- | --- |
| `electron/` | Window, browser views, shortcuts, capture, IPC, terminal, transcription, and remote controls |
| `renderer/` | React HUD, tabs, settings, controls, and hooks |
| `Helpers/SCKCapture.swift` | Native macOS system audio helper source |
| `Helpers/setup-whisper-cpp.sh` | Local whisper.cpp setup |
| `finetune/` | Experimental local training scripts and notes; generated data is excluded |
| `docs/images/` | README logo and app screenshots |

## Configuration and permissions

The Settings panel exposes the default AI service, window opacity, an OpenAI API key field, Vision model selection, a custom Vision prompt, and an auto-send preference. The API-based Vision workflow is not connected to the current HUD; see [Current status](#current-status). Settings are saved locally by `electron-store`, including the API key as local JSON rather than in Keychain.

| macOS permission | Used for |
| --- | --- |
| Screen Recording | Screen captures and native ScreenCaptureKit audio helper |
| Microphone | Browser voice input and local transcription |

### Network access

Browser tabs connect to their respective AI websites. The remote control server currently listens on all network interfaces without authentication. If `cloudflared` is installed, Wisp also starts a public quick tunnel automatically. Anyone who can reach either remote URL can issue control actions. Run Wisp only on a trusted network, and do not expose the tunnel unless you intend to use it. Remote access controls and authentication are open work.

## Current status

This is an active local build, not a finished release. The app currently forwards single screenshots into browser tabs and Codex. The two-image queue, in-HUD GPT-4o Vision analysis, API Whisper chunk pipeline, BlackHole fallback, and native system-audio UI controls described in [`AGENTS.md`](AGENTS.md) have code or designs in the repository but are **not fully wired into the running app**. The README documents current behavior; the build spec tracks the target experience.

## Build and package

```bash
npm run build
npm run package-mac
```

`npm run build` compiles the Vite renderer and Electron TypeScript. `package-mac` invokes electron-builder to create a DMG; packaging and signing have not been verified as a release workflow. For a new checkout, build the native helper and local transcription dependency before packaging. Generated binaries, models, datasets, logs, and `node_modules` are intentionally excluded from Git.

## Troubleshooting

<details>
<summary>The window opens, but a browser tab is blank</summary>

Check your network connection and try another service. The embedded service may also change its login or browser requirements independently of Wisp.

</details>

<details>
<summary>Screenshots are empty or fail</summary>

Enable Screen Recording for the app or development Electron process in **System Settings → Privacy & Security → Screen Recording**, then restart it.

</details>

<details>
<summary>No local transcript appears</summary>

Run `npm run setup:whisper` and confirm the `whisper-stream` binary and `base.en` model were created under `Helpers/whisper.cpp/`. Grant microphone permission, then restart Wisp.

</details>

<details>
<summary>A shortcut does nothing</summary>

Another app may have registered it first. Check the Electron console for `Shortcut not registered` or `Shortcut rejected` messages.

</details>

## Development

```bash
npm install
npm run dev       # Vite + Electron + TypeScript watcher
npm run build     # Production compile check
```

The app uses TypeScript, React 18, Vite, Tailwind CSS, and Electron 30. Browser content runs in separate persistent Electron partitions. The repo has no automated test suite yet; use `npm run build` and exercise the affected app workflow when making changes.

## License

No license file has been added. This repository is private; permission to redistribute or reuse its code has not been granted.
