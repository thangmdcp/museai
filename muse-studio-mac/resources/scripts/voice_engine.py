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

async def run_edge_tts_single(text: str, voice: str, output_path: str, rate: str = "+0%"):
    """Generate high-quality speech with Edge-TTS with 3-attempt retry."""
    import edge_tts
    nfc_text = unicodedata.normalize("NFC", text)
    last_err = None
    for attempt in range(3):
        try:
            comm = edge_tts.Communicate(nfc_text, voice, rate=rate)
            await comm.save(output_path)
            if os.path.exists(output_path) and os.path.getsize(output_path) > 200:
                return output_path
        except Exception as e:
            last_err = e
            await asyncio.sleep(0.3 * (attempt + 1))

    # Fallback voice if primary voice fails
    fallback_v = "vi-VN-NamMinhNeural" if "HoaiMy" in voice else "vi-VN-HoaiMyNeural"
    try:
        comm = edge_tts.Communicate(nfc_text, fallback_v, rate=rate)
        await comm.save(output_path)
        return output_path
    except Exception as e:
        if last_err:
            raise last_err
        raise e

async def synthesize_dialogue(text: str, default_voice: str, output_path: str, rate: str = "+0%"):
    """
    Synthesize single speaker or multi-KOL dialogue with turn-taking speakers.
    If text contains speaker indicators (e.g. KOL 1:, KOL 2:, KOL 3:, Character 1:, Nam:, Nữ:, etc.),
    it splits into turns and uses matching voice profiles (Female HoaiMy / Male NamMinh).
    """
    import re
    # Check for speaker turn tags: "KOL 1:", "KOL 2 (Nam):", "KOL 2 (Nữ):", "Nhân vật 1:", "Nam:", "Nữ:", etc.
    pattern = r"(?:^|\s*)(?:\[|\()? *(KOL\s*[1-3]|Nhân\s*vật\s*[1-3]|Character\s*[1-3]|Speaker\s*[1-3]|Nam|Nữ) *(?:\([^)]*\))? *(?:\]|\))? *[:：]\s*"
    matches = list(re.finditer(pattern, text, re.IGNORECASE))

    if len(matches) <= 1:
        # Single speaker
        cleaned = re.sub(pattern, "", text, flags=re.IGNORECASE).strip()
        return await run_edge_tts_single(cleaned or text, default_voice, output_path, rate=rate)

    # Multi-speaker dialogue!
    segments = []
    default_is_female = "hoaimy" in default_voice.lower()
    for i, m in enumerate(matches):
        full_match = m.group(0).lower()
        speaker_tag = m.group(1).lower()
        start = m.end()
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        line = text[start:end].strip()
        if not line:
            continue

        # Check gender markers in match
        is_male = "nam" in full_match or "male" in full_match
        is_female = "nữ" in full_match or "nu" in full_match or "female" in full_match

        if is_male:
            v = "vi-VN-NamMinhNeural"
            r = "+1%"
        elif is_female:
            v = "vi-VN-HoaiMyNeural"
            if "2" in speaker_tag:
                r = "+7%"
            elif "3" in speaker_tag:
                r = "-3%"
            else:
                r = rate
        else:
            # No explicit gender in tag (e.g. 'KOL 1', 'KOL 2', 'KOL 3')
            if "1" in speaker_tag:
                v = default_voice
                r = rate
            elif "2" in speaker_tag:
                # If default is female, alternate to male for classic duo; or if default is male, alternate to female
                v = "vi-VN-NamMinhNeural" if default_is_female else "vi-VN-HoaiMyNeural"
                r = "+1%"
            elif "3" in speaker_tag:
                v = "vi-VN-HoaiMyNeural"
                r = "+5%"
            else:
                v = default_voice
                r = rate

        segments.append((v, r, line))

    if not segments:
        return await run_edge_tts_single(text, default_voice, output_path, rate=rate)

    # Synthesize each turn to temp mp3
    temp_files = []
    pid = os.getpid()
    for idx, (v, r, line) in enumerate(segments):
        t_path = f"/tmp/muse_turn_{pid}_{idx}.mp3"
        try:
            await run_edge_tts_single(line, v, t_path, rate=r)
            if os.path.exists(t_path) and os.path.getsize(t_path) > 200:
                temp_files.append(t_path)
        except Exception as e:
            print(f"[Turn {idx} Err]: {e}", file=sys.stderr)

    if not temp_files:
        return await run_edge_tts_single(text, default_voice, output_path, rate=rate)

    if len(temp_files) == 1:
        import shutil
        shutil.move(temp_files[0], output_path)
        return output_path

    # Concat all turns with ffmpeg
    list_path = f"/tmp/muse_concat_{pid}.txt"
    with open(list_path, "w", encoding="utf-8") as f:
        for tf in temp_files:
            f.write(f"file '{tf}'\n")

    concat_cmd = [
        FFMPEG_BIN, "-y", "-f", "concat", "-safe", "0",
        "-i", list_path, "-c", "copy", output_path
    ]
    subprocess.run(concat_cmd, capture_output=True)

    # Clean up temp turn files
    for tf in temp_files:
        try:
            os.remove(tf)
        except:
            pass
    try:
        os.remove(list_path)
    except:
        pass

    return output_path

def run_f5_tts(text: str, ref_audio_path: str, ref_text: str, output_path: str):
    """Generate voice cloning with F5-TTS (with fallback to Edge-TTS)."""
    nfc_text = unicodedata.normalize("NFC", text)
    if not ref_audio_path or not os.path.exists(ref_audio_path):
        # Fallback to high quality Edge-TTS
        asyncio.run(synthesize_dialogue(nfc_text, "vi-VN-HoaiMyNeural", output_path))
        return output_path

    try:
        cmd = [
            sys.executable, "-m", "f5_tts.infer.infer_cli",
            "--gen_text", nfc_text,
            "--ref_audio", ref_audio_path,
            "--ref_text", ref_text or "Xin chào các bạn đã đến với video hôm nay.",
            "--output_file", output_path,
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
        if res.returncode == 0 and os.path.exists(output_path) and os.path.getsize(output_path) > 1000:
            return output_path
        else:
            print(f"[F5-TTS Fallback]: {res.stderr[:200]}", file=sys.stderr)
            asyncio.run(synthesize_dialogue(nfc_text, "vi-VN-HoaiMyNeural", output_path))
            return output_path
    except Exception as e:
        print(f"[F5-TTS Exception]: {e}, fallback sang Edge-TTS", file=sys.stderr)
        asyncio.run(synthesize_dialogue(nfc_text, "vi-VN-HoaiMyNeural", output_path))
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
            "[1:a]apad,asplit=2[side][voice];"
            f"[0:a]volume={duck_volume}[bg];"
            f"[bg][side]sidechaincompress=threshold=0.08:ratio=5:attack=20:release=320[ducked_bg];"
            f"[ducked_bg][voice]amix=inputs=2:weights=1 1.3:duration=first[mixed];"
            f"[mixed]loudnorm=I=-14:LRA=7:TP=-1.5,apad[out_a]"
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
            "-filter_complex", "[1:a]loudnorm=I=-14:LRA=7:TP=-1.5,apad[out_a]",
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
            out = asyncio.run(synthesize_dialogue(clean_text, voice_id, args.output, rate=rate))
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
                asyncio.run(synthesize_dialogue(clean_text, voice_id, tmp_voice, rate=rate))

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
