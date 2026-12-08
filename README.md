# Wisp

A lightweight floating assistant for macOS, with embedded AI browser tabs, screenshots, and audio transcription. It runs locally and stores its settings on your Mac.

## Run

```sh
npm install
npm run build:sck
npm run setup:whisper
npm run dev
```

The app opens as a transparent always-on-top window with a persistent embedded browser session.

## Implemented v1

- Transparent protected floating Electron window
- Persistent ChatGPT, Claude, Gemini, and Perplexity browser tabs
- Global shortcuts for visibility, click-through, screenshots, analysis, mic, and opacity
- Screenshot capture queue with max 2 screenshots
- GPT-4o / GPT-4o mini Vision analysis through your OpenAI API key
- Optional auto-inject of Vision output into the active embedded browser
- Mic capture via `MediaRecorder` and Whisper transcription chunks
- Local settings via `electron-store`
- Native ScreenCaptureKit system audio capture

## System Audio

Build the native helper before using system audio:

```sh
npm run build:sck
```

The helper uses ScreenCaptureKit and streams 16 kHz mono PCM to Electron, which chunks it as WAV for Whisper. macOS will require Screen Recording permission.

## Build

Run `npm run build` to compile the app. The ScreenCaptureKit binary and downloaded whisper.cpp source, model, and build output are generated locally and are not included in this repository. Run the setup commands above on a new checkout before using those features.
