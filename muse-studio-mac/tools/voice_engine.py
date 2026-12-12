#!/usr/bin/env python3
"""
Muse Studio Mac - AI Voice & Audio Mastering Engine
Supports:
1. F5-TTS Zero-Shot Voice Cloning (Apple Silicon MPS accelerated)
2. Microsoft Neural TTS (HoaiMy / NamMinh - 0.5s ultra-fast generation)
3. FFmpeg Smart Audio Ducking (-14 LUFS standard for TikTok/Reels)
"""

import sys
import os
import json
import argparse
import subprocess
import asyncio
import unicodedata
from pathlib import Path

FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg"
if not os.path.exists(FFMPEG_BIN):
    FFMPEG_BIN = "/usr/local/bin/ffmpeg" if os.path.exists("/usr/local/bin/ffmpeg") else "ffmpeg"

VOICE_PRESETS = {
    "nu_reviewer": {
        "id": "nu_reviewer",
        "name": "Nữ Reviewer Hào Hứng (TikTok Hot)",
        "edge_voice": "vi-VN-HoaiMyNeural",
        "gender": "female",
        "rate": "+2%",
        "description": "Giọng nữ năng động, trẻ trung, truyền cảm, hợp mỹ phẩm & thời trang",
    },
    "nu_tram_am": {
        "id": "nu_tram_am",
        "name": "Nữ Trầm Ấm (Kể Chuyện & Tâm Sự)",
        "edge_voice": "vi-VN-HoaiMyNeural",
        "gender": "female",
        "rate": "-4%",
        "description": "Giọng nữ trầm ấm, nhẹ nhàng, hợp sản phẩm mẹ & bé, chăm sóc sức khỏe",
    },
    "nam_boc_hop": {
        "id": "nam_boc_hop",
        "name": "Nam Bóc Hộp Năng Động",
        "edge_voice": "vi-VN-NamMinhNeural",
        "gender": "male",
        "rate": "+1%",
        "description": "Giọng nam dứt khoát, tự tin, hợp đồ chơi, công nghệ, gia dụng thông minh",
    },
    "hoai_my": {
        "id": "hoai_my",
        "name": "Microsoft Hoài My (Chuẩn MC)",
        "edge_voice": "vi-VN-HoaiMyNeural",
        "gender": "female",
        "rate": "+0%",
        "description": "Giọng đọc chuẩn đài truyền hình, phát âm số và tên hãng cực chuẩn",
    },
    "nam_minh": {
        "id": "nam_minh",
        "name": "Microsoft Nam Minh (Trầm Lắng)",
        "edge_voice": "vi-VN-NamMinhNeural",
        "gender": "male",
        "rate": "+0%",
        "description": "Giọng nam truyền cảm chuẩn miền Bắc",
    },
}

def clean_script_text(raw_text: str) -> str:
    """Sanitize and normalize text for natural Vietnamese TTS reading."""
    if not raw_text:
        return ""
    # NFC normalization is critical for Vietnamese diacritics
    normalized = unicodedata.normalize("NFC", raw_text)
    lines = normalized.splitlines()
    cleaned_lines = []
    for l in lines:
        t = l.strip()
        if t.startswith("#") or "http" in t or t.startswith("===") or t.startswith("QUY ĐỊNH") or t.startswith("LƯU Ý"):
            continue
        cleaned_lines.append(t)
    clean = " ".join(cleaned_lines)
    # Filter out characters that cause SSML errors in Microsoft Speech server
    for ch in ["\t", "\r", "_", "*", "~", "`", "&", "<", ">", "\"", "'", "/", "\\"]:
        clean = clean.replace(ch, " ")
    # Replace commas with periods to create natural human breath pauses and avoid SSML syntax errors
    clean = clean.replace(",", ".")
    while ".." in clean:
        clean = clean.replace("..", ".")
    # Limit to reasonable voiceover length for 20-40s short video (around 60-120 words)
    words = clean.split()
    if len(words) > 130:
        clean = " ".join(words[:130]) + "."
    return " ".join(clean.split())

async def run_edge_tts(text: str, voice: str, output_path: str, rate: str = "+0%"):
    """Generate high-quality speech with Edge-TTS."""
    import edge_tts
    # Ensure text is NFC normalized
    nfc_text = unicodedata.normalize("NFC", text)
    comm = edge_tts.Communicate(nfc_text, voice, rate=rate)
    await comm.save(output_path)
    return output_path

def run_f5_tts(text: str, ref_audio_path: str, ref_text: str, output_path: str):
    """Generate voice cloning with F5-TTS (with fallback to Edge-TTS)."""
    nfc_text = unicodedata.normalize("NFC", text)
    if not ref_audio_path or not os.path.exists(ref_audio_path):
        # Fallback to high quality Edge-TTS
        asyncio.run(run_edge_tts(nfc_text, "vi-VN-HoaiMyNeural", output_path))
        return output_path

    try:
        import torch
        device = "mps" if torch.backends.mps.is_available() else "cpu"
        cmd = [
            sys.executable, "-m", "f5_tts.infer.infer_cli",
            "--gen_text", nfc_text,
            "--ref_audio", ref_audio_path,
            "--ref_text", ref_text or "Xin chào các bạn đã đến với video hôm nay.",
            "--output_file", output_path,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if res.returncode == 0 and os.path.exists(output_path) and os.path.getsize(output_path) > 1000:
            return output_path
        else:
            print(f"[F5-TTS Fallback]: {res.stderr[:200]}", file=sys.stderr)
            asyncio.run(run_edge_tts(nfc_text, "vi-VN-HoaiMyNeural", output_path))
            return output_path
    except Exception as e:
        print(f"[F5-TTS Exception]: {e}, fallback sang Edge-TTS", file=sys.stderr)
        asyncio.run(run_edge_tts(nfc_text, "vi-VN-HoaiMyNeural", output_path))
        return output_path

def duck_and_mix_audio(video_path: str, voice_path: str, output_path: str, duck_volume: float = 0.30):
    """
    Apply FFmpeg audio ducking:
    Ducks the ambient/foley background audio from the video under the AI voiceover,
    normalizes loudness to -14 LUFS, and keeps video quality 100% losslessly copied.
    """
    if not os.path.exists(video_path):
        raise FileNotFoundError(f"Video file not found: {video_path}")
    if not os.path.exists(voice_path):
        raise FileNotFoundError(f"Voice file not found: {voice_path}")

    # Inspect if video has an audio stream
    probe_cmd = [FFMPEG_BIN, "-i", video_path]
    probe = subprocess.run(probe_cmd, capture_output=True, text=True)
    has_audio = "Audio:" in probe.stderr

    if has_audio:
        # Filter complex:
        # [0:a] is video background music/ambient Foley
        # [1:a] is AI voiceover
        # sidechaincompress ducks [0:a] whenever [1:a] speaks
        # amix mixes ducked bg with voiceover
        # loudnorm standardizes loudness to broadcast -14 LUFS
        filter_str = (
            f"[0:a]volume={duck_volume}[bg];"
            f"[bg][1:a]sidechaincompress=threshold=0.08:ratio=5:attack=20:release=320[ducked_bg];"
            f"[ducked_bg][1:a]amix=inputs=2:weights=1 1.3[mixed];"
            f"[mixed]loudnorm=I=-14:LRA=7:TP=-1.5[out_a]"
        )
        cmd = [
            FFMPEG_BIN, "-y",
            "-i", video_path,
            "-i", voice_path,
            "-filter_complex", filter_str,
            "-map", "0:v",
            "-map", "[out_a]",
            "-c:v", "copy",
            "-c:a", "aac",
            "-b:a", "192k",
            "-movflags", "+faststart",
            "-shortest",
            output_path
        ]
    else:
        # Video is silent -> directly mux voiceover with slight normalization
        cmd = [
            FFMPEG_BIN, "-y",
            "-i", video_path,
            "-i", voice_path,
            "-filter_complex", "[1:a]loudnorm=I=-14:LRA=7:TP=-1.5[out_a]",
            "-map", "0:v",
            "-map", "[out_a]",
            "-c:v", "copy",
            "-c:a", "aac",
            "-b:a", "192k",
            "-movflags", "+faststart",
            "-shortest",
            output_path
        ]

    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg ducking failed: {res.stderr[-300:]}")
    return output_path

def main():
    parser = argparse.ArgumentParser(description="Muse Studio Mac Voice & Audio Engine")
    subparsers = parser.add_subparsers(dest="command")

    # Command: presets
    subparsers.add_parser("presets")

    # Command: tts
    tts_parser = subparsers.add_parser("tts")
    tts_parser.add_argument("--text", required=True, help="Text to speak")
    tts_parser.add_argument("--engine", default="edge", choices=["edge", "f5"], help="TTS Engine")
    tts_parser.add_argument("--voice", default="nu_reviewer", help="Voice preset or ID")
    tts_parser.add_argument("--ref-audio", default="", help="Path to reference audio for cloning")
    tts_parser.add_argument("--ref-text", default="", help="Transcript of reference audio")
    tts_parser.add_argument("--output", required=True, help="Output audio path (.wav / .mp3)")

    # Command: mix
    mix_parser = subparsers.add_parser("mix")
    mix_parser.add_argument("--video", required=True, help="Input video path")
    mix_parser.add_argument("--voice", required=True, help="Voiceover audio path")
    mix_parser.add_argument("--duck-volume", type=float, default=0.30, help="Ducking volume ratio")
    mix_parser.add_argument("--output", required=True, help="Output mastered video path")

    # Command: process (TTS + Mix in one step)
    proc_parser = subparsers.add_parser("process")
    proc_parser.add_argument("--video", required=True, help="Input video path from Muse.ai")
    proc_parser.add_argument("--text", required=True, help="Product review text / script")
    proc_parser.add_argument("--engine", default="edge", choices=["edge", "f5"], help="TTS Engine")
    proc_parser.add_argument("--voice", default="nu_reviewer", help="Voice preset or ID")
    proc_parser.add_argument("--ref-audio", default="", help="Reference audio for cloning")
    proc_parser.add_argument("--duck-volume", type=float, default=0.30, help="Ducking ratio")
    proc_parser.add_argument("--output", required=True, help="Final output video path")

    args = parser.parse_args()

    if args.command == "presets":
        print(json.dumps(list(VOICE_PRESETS.values()), ensure_ascii=False))

    elif args.command == "tts":
        clean_text = clean_script_text(args.text)
        preset = VOICE_PRESETS.get(args.voice, VOICE_PRESETS["nu_reviewer"])
        voice_id = preset["edge_voice"]
        rate = preset.get("rate", "+0%")

        if args.engine == "f5" and args.ref_audio and os.path.exists(args.ref_audio):
            out = run_f5_tts(clean_text, args.ref_audio, args.ref_text, args.output)
        else:
            out = asyncio.run(run_edge_tts(clean_text, voice_id, args.output, rate=rate))
        print(json.dumps({"ok": True, "output": out}))

    elif args.command == "mix":
        out = duck_and_mix_audio(args.video, args.voice, args.output, args.duck_volume)
        print(json.dumps({"ok": True, "output": out}))

    elif args.command == "process":
        clean_text = clean_script_text(args.text)
        tmp_voice = f"/tmp/muse_voice_{os.getpid()}.mp3"
        try:
            preset = VOICE_PRESETS.get(args.voice, VOICE_PRESETS["nu_reviewer"])
            voice_id = preset["edge_voice"]
            rate = preset.get("rate", "+0%")

            if args.engine == "f5" and args.ref_audio and os.path.exists(args.ref_audio):
                run_f5_tts(clean_text, args.ref_audio, "", tmp_voice)
            else:
                asyncio.run(run_edge_tts(clean_text, voice_id, tmp_voice, rate=rate))

            # Mix with ducking into target output
            final_out = duck_and_mix_audio(args.video, tmp_voice, args.output, args.duck_volume)
            print(json.dumps({"ok": True, "output": final_out}))
        finally:
            if os.path.exists(tmp_voice):
                try:
                    os.remove(tmp_voice)
                except:
                    pass
    else:
        parser.print_help()

if __name__ == "__main__":
    main()
