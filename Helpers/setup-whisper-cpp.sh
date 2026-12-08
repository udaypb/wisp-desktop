#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HELPERS_DIR="$ROOT_DIR/Helpers"
WHISPER_DIR="$HELPERS_DIR/whisper.cpp"

if ! command -v cmake >/dev/null 2>&1; then
  echo "cmake is required. Install it with: brew install cmake"
  exit 1
fi

if [ ! -d "$WHISPER_DIR/.git" ]; then
  git clone https://github.com/ggml-org/whisper.cpp.git "$WHISPER_DIR"
fi

cd "$WHISPER_DIR"

sh ./models/download-ggml-model.sh base.en

SDL2_PREFIX="$(brew --prefix sdl2 2>/dev/null || true)"
if [ -n "$SDL2_PREFIX" ]; then
  cmake -B build -DWHISPER_SDL2=ON -DCMAKE_PREFIX_PATH="$SDL2_PREFIX"
else
  cmake -B build -DWHISPER_SDL2=ON
fi
cmake --build build -j --config Release

echo
echo "whisper-stream: $WHISPER_DIR/build/bin/whisper-stream"
echo "model:          $WHISPER_DIR/models/ggml-base.en.bin"
