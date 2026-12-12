"""Offline speech evidence. Never synthesize, truncate or upload audio."""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path


def main():
    request = json.loads(Path(sys.argv[1]).read_text())
    for cache in [request.get("cache", ""), str(Path.home() / ".cache/huggingface"), "/private/tmp/muse-qa-transcription-cache"]:
        if cache and Path(cache, "hub/models--openai--whisper-base").is_dir():
            os.environ["HF_HOME"] = cache
            break
    os.environ["HF_HUB_OFFLINE"] = "1"
    import torch
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline
    torch.set_num_threads(4)
    processor = AutoProcessor.from_pretrained("openai/whisper-base", local_files_only=True)
    model = AutoModelForSpeechSeq2Seq.from_pretrained("openai/whisper-base", local_files_only=True)
    asr = pipeline("automatic-speech-recognition", model=model, tokenizer=processor.tokenizer,
                   feature_extractor=processor.feature_extractor, device=-1)
    with tempfile.TemporaryDirectory(prefix="muse-asr-") as directory:
        wav = Path(directory, "speech.wav")
        subprocess.run([request["ffmpeg"], "-v", "error", "-y", "-i", request["video"],
                        "-vn", "-ar", "16000", "-ac", "1", str(wav)], check=True, capture_output=True)
        result = asr(str(wav), return_timestamps="word", generate_kwargs={
            "language": request.get("language", "vi"), "task": "transcribe",
            "max_new_tokens": 256, "no_repeat_ngram_size": 4,
        })
    Path(request["output"]).write_text(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
