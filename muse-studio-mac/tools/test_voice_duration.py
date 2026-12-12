"""Local media regression: short narration must never truncate the source video."""
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("voice_engine", ROOT / "resources/scripts/voice_engine.py")
voice = importlib.util.module_from_spec(spec)
spec.loader.exec_module(voice)
FFMPEG = voice.FFMPEG_BIN
FFPROBE = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"


def run(*args):
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout


def video_info(path):
    return json.loads(run(FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration,width,height", "-of", "json", str(path)))["streams"][0]


def video_hash(path):
    return run(FFMPEG, "-v", "error", "-i", str(path), "-map", "0:v:0", "-c", "copy", "-f", "hash", "-hash", "sha256", "-")


class FullVideoDuration(unittest.TestCase):
    def test_short_and_long_voice_keep_all_frames_with_and_without_original_audio(self):
        with tempfile.TemporaryDirectory(prefix="muse-voice-duration-") as folder:
            root = Path(folder)
            for has_audio, speech_duration in [(False, 0.7), (True, 0.7), (False, 5)]:
                with self.subTest(has_audio=has_audio, speech_duration=speech_duration):
                    video = root / "source.mp4"
                    speech = root / "speech.wav"
                    output = root / "mixed.mp4"
                    args = [FFMPEG, "-y", "-v", "error", "-f", "lavfi", "-i", "color=c=blue:s=160x240:r=10:d=3.2"]
                    if has_audio:
                        args += ["-f", "lavfi", "-i", "sine=frequency=220:duration=3.2", "-c:a", "aac"]
                    run(*args, "-c:v", "libx264", str(video))
                    run(FFMPEG, "-y", "-v", "error", "-f", "lavfi", "-i", f"sine=frequency=440:duration={speech_duration}", str(speech))
                    original = video_info(video)
                    voice.duck_and_mix_audio(str(video), str(speech), str(output))
                    result = video_info(output)
                    self.assertAlmostEqual(float(result["duration"]), float(original["duration"]), delta=0.15)
                    self.assertEqual((result["width"], result["height"]), (160, 240))
                    self.assertEqual(video_hash(output), video_hash(video), "every encoded video frame must be retained unchanged")


if __name__ == "__main__":
    unittest.main()
