#!/bin/bash
# Convert a fine-tuned HuggingFace Whisper model to GGML format for whisper.cpp
#
# Usage:
#   bash convert_to_ggml.sh models/finetuned/merged
#
# Output:
#   ../Helpers/whisper.cpp/models/ggml-large-v3-turbo-finetuned.bin

set -e

MERGED_DIR="${1:-models/finetuned/merged}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
WHISPER_CPP_DIR="$SCRIPT_DIR/../Helpers/whisper.cpp"
MODELS_DIR="$WHISPER_CPP_DIR/models"
OUTPUT="$MODELS_DIR/ggml-large-v3-turbo-finetuned.bin"

if [ ! -d "$MERGED_DIR" ]; then
  echo "Error: merged model directory not found: $MERGED_DIR"
  echo "Run finetune_whisper.py first."
  exit 1
fi

if [ ! -f "$MODELS_DIR/convert-h5-to-ggml.py" ]; then
  echo "Error: convert-h5-to-ggml.py not found in $MODELS_DIR"
  exit 1
fi

# Need the original openai/whisper-large-v3-turbo as reference for the conversion
ORIGINAL_DIR="$SCRIPT_DIR/models/original"
if [ ! -d "$ORIGINAL_DIR" ]; then
  echo "Downloading original whisper-large-v3-turbo for reference..."
  mkdir -p "$ORIGINAL_DIR"
  python3 -c "
from transformers import WhisperForConditionalGeneration, WhisperProcessor
model = WhisperForConditionalGeneration.from_pretrained('openai/whisper-large-v3-turbo')
processor = WhisperProcessor.from_pretrained('openai/whisper-large-v3-turbo')
model.save_pretrained('$ORIGINAL_DIR')
processor.save_pretrained('$ORIGINAL_DIR')
print('Original model saved.')
"
fi

echo "Converting to GGML..."
cd "$MODELS_DIR"
python3 convert-h5-to-ggml.py "$MERGED_DIR" "$ORIGINAL_DIR" "$OUTPUT"

echo ""
echo "✓ Converted: $OUTPUT"
echo ""
echo "The app will automatically use this model on next restart"
echo "(it's listed first in resolveWhisperModelPath candidates)."
