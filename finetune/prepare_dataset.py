#!/usr/bin/env python3
"""
Convert downloaded YouTube audio + VTT captions into a Whisper training dataset.

Each VTT file is paired with its WAV, split into ~30s chunks (Whisper's context),
and saved as a HuggingFace dataset ready for fine-tuning.

Usage:
    python prepare_dataset.py --input data/raw --output data/dataset
"""

import argparse
import json
import re
import subprocess
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import soundfile as sf


@dataclass
class Segment:
    start: float   # seconds
    end: float
    text: str


def parse_vtt(vtt_path: Path) -> list[Segment]:
    """Parse WebVTT into timed segments."""
    content = vtt_path.read_text(encoding="utf-8")
    segments = []

    # Match timestamp lines + text — supports both HH:MM:SS.mmm and MM:SS.mmm
    pattern = re.compile(
        r"(\d{2}:\d{2}:\d{2}|\d{2}:\d{2})\.(\d{3}) --> (\d{2}:\d{2}:\d{2}|\d{2}:\d{2})\.(\d{3})[^\n]*\n((?:.+\n?)+)",
        re.MULTILINE,
    )

    def parse_ts(ts: str, ms: str) -> float:
        parts = ts.split(":")
        if len(parts) == 3:
            h, m, s = int(parts[0]), int(parts[1]), int(parts[2])
        else:
            h, m, s = 0, int(parts[0]), int(parts[1])
        return h * 3600 + m * 60 + s + int(ms) / 1000

    for m in pattern.finditer(content):
        start = parse_ts(m.group(1), m.group(2))
        end   = parse_ts(m.group(3), m.group(4))
        text  = re.sub(r"<[^>]+>", "", m.group(5)).strip()
        if text:
            segments.append(Segment(start, end, text))

    return segments


def merge_segments(segments: list[Segment], max_duration: float = 28.0) -> list[Segment]:
    """Merge short segments into chunks up to max_duration seconds."""
    merged = []
    current = None

    for seg in segments:
        if current is None:
            current = Segment(seg.start, seg.end, seg.text)
        elif seg.end - current.start <= max_duration:
            current.end = seg.end
            current.text = current.text + " " + seg.text
        else:
            merged.append(current)
            current = Segment(seg.start, seg.end, seg.text)

    if current:
        merged.append(current)

    return merged


def load_audio_chunk(wav_path: Path, start: float, end: float, target_sr: int = 16000) -> np.ndarray:
    """Extract a time slice from a WAV file."""
    audio, sr = sf.read(str(wav_path))
    if sr != target_sr:
        raise ValueError(f"Expected {target_sr}Hz, got {sr}Hz — re-run yt-dlp with -ar 16000")
    if audio.ndim > 1:
        audio = audio.mean(axis=1)
    start_sample = int(start * sr)
    end_sample   = int(end   * sr)
    return audio[start_sample:end_sample].astype(np.float32)


def clean_text(text: str) -> str:
    """Normalise whitespace and remove VTT artifacts."""
    text = re.sub(r"\s+", " ", text)
    text = text.strip()
    return text


def process_video(wav_path: Path, vtt_path: Path, out_dir: Path, video_id: str) -> int:
    """Process one video into dataset samples. Returns sample count."""
    print(f"  parsing captions: {vtt_path.name}")
    segments = parse_vtt(vtt_path)
    if not segments:
        print(f"  [warn] no segments found in {vtt_path.name}")
        return 0

    chunks = merge_segments(segments)
    print(f"  {len(segments)} caption segments → {len(chunks)} training chunks")

    samples_dir = out_dir / "samples"
    samples_dir.mkdir(parents=True, exist_ok=True)

    metadata = []
    for i, chunk in enumerate(chunks):
        text = clean_text(chunk.text)
        if len(text.split()) < 3:
            continue  # skip near-empty chunks

        try:
            audio = load_audio_chunk(wav_path, chunk.start, chunk.end)
        except Exception as e:
            print(f"  [warn] chunk {i} audio load failed: {e}")
            continue

        sample_id = f"{video_id}_{i:04d}"
        audio_out = samples_dir / f"{sample_id}.npy"
        np.save(str(audio_out), audio)

        metadata.append({
            "id": sample_id,
            "audio": str(audio_out.relative_to(out_dir)),
            "text": text,
            "duration": chunk.end - chunk.start,
        })

    meta_path = out_dir / f"{video_id}_metadata.jsonl"
    with open(meta_path, "w") as f:
        for item in metadata:
            f.write(json.dumps(item) + "\n")

    print(f"  saved {len(metadata)} samples → {meta_path.name}")
    return len(metadata)


def main():
    parser = argparse.ArgumentParser(description="Prepare Whisper fine-tuning dataset from downloaded YouTube audio")
    parser.add_argument("--input",  default="data/raw",     help="Directory containing video subdirectories")
    parser.add_argument("--output", default="data/dataset", help="Output dataset directory")
    args = parser.parse_args()

    in_dir  = Path(args.input)
    out_dir = Path(args.output)
    out_dir.mkdir(parents=True, exist_ok=True)

    total = 0
    video_dirs = [d for d in in_dir.iterdir() if d.is_dir()]
    if not video_dirs:
        # flat layout — single video in in_dir
        video_dirs = [in_dir]

    for vdir in sorted(video_dirs):
        wav_files = list(vdir.glob("*.wav"))
        vtt_files = list(vdir.glob("*.vtt"))
        if not wav_files or not vtt_files:
            continue

        wav = wav_files[0]
        vtt = vtt_files[0]
        print(f"\n→ {vdir.name}")
        total += process_video(wav, vtt, out_dir, vdir.name)

    # Write combined metadata index
    all_meta = out_dir / "metadata.jsonl"
    with open(all_meta, "w") as out_f:
        for meta_file in out_dir.glob("*_metadata.jsonl"):
            out_f.write(meta_file.read_text())

    print(f"\n✓ Dataset ready: {total} samples in {out_dir}/")
    print(f"  Next: python finetune_whisper.py --dataset {out_dir} --output models/finetuned")


if __name__ == "__main__":
    main()
