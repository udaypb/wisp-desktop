#!/usr/bin/env python3
"""
Fine-tune whisper-large-v3-turbo on a custom dataset using LoRA (PEFT).
Runs on Apple Silicon (MPS) or CUDA GPU. CPU fallback is very slow.

Usage:
    python finetune_whisper.py --dataset data/dataset --output models/finetuned
"""

import argparse
import json
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
import torch
from datasets import Dataset
from peft import LoraConfig, TaskType, get_peft_model
from transformers import (
    Trainer,
    TrainingArguments,
    WhisperFeatureExtractor,
    WhisperForConditionalGeneration,
    WhisperProcessor,
    WhisperTokenizer,
)

MODEL_ID = "openai/whisper-large-v3-turbo"
SAMPLING_RATE = 16_000


def load_dataset(dataset_dir: Path) -> Dataset:
    meta_path = dataset_dir / "metadata.jsonl"
    if not meta_path.exists():
        raise FileNotFoundError(f"metadata.jsonl not found in {dataset_dir}")

    records = []
    with open(meta_path) as f:
        for line in f:
            item = json.loads(line)
            audio_path = dataset_dir / item["audio"]
            audio = np.load(str(audio_path))
            records.append({
                "audio": {"array": audio, "sampling_rate": SAMPLING_RATE},
                "text": item["text"],
            })

    print(f"Loaded {len(records)} training samples")
    return Dataset.from_list(records)


def prepare_sample(batch, processor: WhisperProcessor):
    audio = batch["audio"]
    inputs = processor.feature_extractor(
        audio["array"],
        sampling_rate=audio["sampling_rate"],
        return_tensors="pt",
    )
    batch["input_features"] = inputs.input_features[0]

    batch["labels"] = processor.tokenizer(batch["text"]).input_ids

    return batch


@dataclass
class DataCollator:
    processor: WhisperProcessor
    decoder_start_token_id: int

    def __call__(self, features):
        input_features = torch.tensor(
            [f["input_features"] for f in features], dtype=torch.bfloat16
        )

        label_features = [{"input_ids": f["labels"]} for f in features]
        batch = self.processor.tokenizer.pad(label_features, return_tensors="pt")

        labels = batch["input_ids"].masked_fill(
            batch.attention_mask.ne(1), -100
        )
        if (labels[:, 0] == self.decoder_start_token_id).all():
            labels = labels[:, 1:]

        return {"input_features": input_features, "labels": labels}


def main():
    parser = argparse.ArgumentParser(description="Fine-tune Whisper with LoRA")
    parser.add_argument("--dataset", required=True, help="Dataset directory from prepare_dataset.py")
    parser.add_argument("--output",  required=True, help="Output directory for fine-tuned model")
    parser.add_argument("--epochs",  type=int, default=3,    help="Training epochs (default: 3)")
    parser.add_argument("--batch",   type=int, default=4,    help="Per-device batch size (default: 4)")
    parser.add_argument("--lr",      type=float, default=1e-4, help="Learning rate (default: 1e-4)")
    parser.add_argument("--lora-r",  type=int, default=32,   help="LoRA rank (default: 32)")
    args = parser.parse_args()

    dataset_dir = Path(args.dataset)
    output_dir  = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    # Device
    if torch.backends.mps.is_available():
        device = "mps"
        print("Using Apple Silicon GPU (MPS)")
    elif torch.cuda.is_available():
        device = "cuda"
        print(f"Using CUDA GPU: {torch.cuda.get_device_name()}")
    else:
        device = "cpu"
        print("Warning: using CPU — this will be very slow")

    # Load processor + model
    print(f"\nLoading {MODEL_ID}...")
    processor = WhisperProcessor.from_pretrained(MODEL_ID, language="English", task="transcribe")
    model = WhisperForConditionalGeneration.from_pretrained(MODEL_ID, torch_dtype=torch.bfloat16)
    model.config.forced_decoder_ids = None
    model.config.suppress_tokens = []
    model.config.use_cache = False

    # Apply LoRA — only train attention projection matrices
    lora_config = LoraConfig(
        task_type=TaskType.SEQ_2_SEQ_LM,
        r=args.lora_r,
        lora_alpha=64,
        lora_dropout=0.05,
        target_modules=["q_proj", "v_proj"],
        bias="none",
    )
    model = get_peft_model(model, lora_config)
    model.print_trainable_parameters()

    # Load + prepare dataset
    print("\nPreparing dataset...")
    dataset = load_dataset(dataset_dir)
    dataset = dataset.map(
        lambda batch: prepare_sample(batch, processor),
        remove_columns=dataset.column_names,
    )

    # Split 90/10 train/eval
    split = dataset.train_test_split(test_size=0.1, seed=42)

    # Training args
    training_args = TrainingArguments(
        output_dir=str(output_dir),
        per_device_train_batch_size=args.batch,
        per_device_eval_batch_size=args.batch,
        gradient_accumulation_steps=max(1, 16 // args.batch),
        learning_rate=args.lr,
        warmup_steps=50,
        num_train_epochs=args.epochs,
        evaluation_strategy="epoch",
        save_strategy="epoch",
        load_best_model_at_end=True,
        metric_for_best_model="eval_loss",
        greater_is_better=False,
        fp16=False,          # MPS doesn't support fp16 training
        bf16=True,           # bfloat16 supported on M-series MPS (torch 2.4+)
        logging_steps=10,
        report_to="none",
        use_mps_device=(device == "mps"),
    )

    data_collator = DataCollator(
        processor=processor,
        decoder_start_token_id=model.config.decoder_start_token_id,
    )

    class WhisperTrainer(Trainer):
        def compute_loss(self, model, inputs, return_outputs=False):
            # Bypass PeftModel.forward() which injects input_ids — call the
            # underlying WhisperForConditionalGeneration directly. LoRA weights
            # are already patched into the attention layers so they still apply.
            whisper = model.base_model.model if hasattr(model, "base_model") else model
            outputs = whisper(
                input_features=inputs["input_features"],
                labels=inputs["labels"],
            )
            return (outputs.loss, outputs) if return_outputs else outputs.loss

    trainer = WhisperTrainer(
        model=model,
        args=training_args,
        train_dataset=split["train"],
        eval_dataset=split["test"],
        data_collator=data_collator,
        tokenizer=processor.feature_extractor,
    )

    print(f"\nTraining on {len(split['train'])} samples, eval on {len(split['test'])} samples")
    print(f"Epochs: {args.epochs}, batch size: {args.batch}, lr: {args.lr}, LoRA rank: {args.lora_r}\n")

    trainer.train()

    # Save the merged model (LoRA weights merged into base for GGML conversion)
    print("\nMerging LoRA weights into base model...")
    merged = model.merge_and_unload()
    merged.save_pretrained(str(output_dir / "merged"))
    processor.save_pretrained(str(output_dir / "merged"))

    print(f"\n✓ Fine-tuned model saved to {output_dir}/merged/")
    print(f"  Next: bash convert_to_ggml.sh {output_dir}/merged")


if __name__ == "__main__":
    main()
