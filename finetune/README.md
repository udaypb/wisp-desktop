# Whisper Fine-Tuning Pipeline

Fine-tunes `whisper-large-v3-turbo` on domain-specific audio to fix vocabulary
(Codex, LangGraph, RLHF, etc.) and converts to GGML for use in the app.

## Setup

```bash
cd finetune
python -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

## Workflow

### Step 1 — Download YouTube audio + captions
```bash
python download_youtube.py --urls urls.txt --out data/raw
```

### Step 2 — Review & fix transcripts
Open `data/raw/*.vtt` files, fix misrecognised tech terms, save.

### Step 3 — Prepare dataset
```bash
python prepare_dataset.py --input data/raw --output data/dataset
```

### Step 4 — Fine-tune
```bash
python finetune_whisper.py --dataset data/dataset --output models/finetuned
```
Takes ~2-4 hours on M-series Mac (MPS), faster on a GPU.

### Step 5 — Convert to GGML
```bash
bash convert_to_ggml.sh models/finetuned
```
Outputs `models/ggml-large-v3-turbo-finetuned.bin` — copy to
`../Helpers/whisper.cpp/models/` and restart the app.
