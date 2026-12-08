#!/usr/bin/env python3
"""
Download audio + captions from YouTube videos for Whisper fine-tuning.

Usage:
    python download_youtube.py --urls urls.txt --out data/raw
    python download_youtube.py --url https://youtube.com/watch?v=... --out data/raw
"""

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path


def download_video(url: str, out_dir: Path) -> tuple[Path | None, Path | None]:
    out_dir.mkdir(parents=True, exist_ok=True)

    # Download best audio + auto-captions (prefer manual captions if available)
    result = subprocess.run([
        "yt-dlp",
        "--extract-audio",
        "--audio-format", "wav",
        "--audio-quality", "0",
        "--postprocessor-args", "ffmpeg:-ar 16000 -ac 1",  # 16kHz mono for Whisper
        "--write-subs",
        "--write-auto-subs",
        "--sub-lang", "en",
        "--sub-format", "vtt",
        "--no-playlist",
        "-o", str(out_dir / "%(id)s.%(ext)s"),
        url,
    ], capture_output=True, text=True)

    if result.returncode != 0:
        print(f"[error] yt-dlp failed for {url}:\n{result.stderr}")
        return None, None

    # Find the downloaded files
    audio_file = next(out_dir.glob("*.wav"), None)
    caption_file = next(out_dir.glob("*.en.vtt"), None) or next(out_dir.glob("*.vtt"), None)

    if audio_file:
        print(f"[ok] audio  → {audio_file.name}")
    if caption_file:
        print(f"[ok] captions → {caption_file.name}")
        print(f"     ↳ Open {caption_file} and fix any misrecognised tech terms before running prepare_dataset.py")
    else:
        print(f"[warn] no captions found for {url} — you'll need to provide a transcript manually")

    return audio_file, caption_file


def vtt_to_text(vtt_path: Path) -> str:
    """Strip VTT markup and return clean transcript text."""
    text = vtt_path.read_text(encoding="utf-8")
    # Remove header
    text = re.sub(r"WEBVTT.*?\n\n", "", text, flags=re.DOTALL)
    # Remove timestamps
    text = re.sub(r"\d{2}:\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}:\d{2}\.\d{3}[^\n]*\n", "", text)
    # Remove VTT tags
    text = re.sub(r"<[^>]+>", "", text)
    # Remove duplicate lines (YouTube often repeats lines in auto-captions)
    lines = text.split("\n")
    seen = set()
    clean = []
    for line in lines:
        line = line.strip()
        if line and line not in seen:
            seen.add(line)
            clean.append(line)
    return " ".join(clean)


def main():
    parser = argparse.ArgumentParser(description="Download YouTube audio + captions for Whisper fine-tuning")
    parser.add_argument("--url", help="Single YouTube URL")
    parser.add_argument("--urls", help="Text file with one YouTube URL per line")
    parser.add_argument("--out", default="data/raw", help="Output directory")
    args = parser.parse_args()

    if not args.url and not args.urls:
        parser.error("Provide --url or --urls")

    urls = []
    if args.url:
        urls.append(args.url)
    if args.urls:
        urls_file = Path(args.urls)
        if not urls_file.exists():
            print(f"[error] {args.urls} not found")
            sys.exit(1)
        urls += [u.strip() for u in urls_file.read_text().splitlines() if u.strip() and not u.startswith("#")]

    out_dir = Path(args.out)
    print(f"Downloading {len(urls)} video(s) to {out_dir}/\n")

    for url in urls:
        print(f"→ {url}")
        # Each video gets its own subdirectory
        video_id = re.search(r"(?:v=|youtu\.be/)([^&\n?]+)", url)
        subdir = out_dir / (video_id.group(1) if video_id else "video")
        download_video(url, subdir)
        print()

    print("Done. Next step:")
    print("  1. Open the .vtt files in data/raw/*/  and fix misrecognised tech terms")
    print("  2. Run: python prepare_dataset.py --input data/raw --output data/dataset")


if __name__ == "__main__":
    main()
