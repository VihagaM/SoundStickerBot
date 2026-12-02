import argparse
import json
import subprocess
import sys
import tempfile
from pathlib import Path

EXPLICIT_CLASSES = {
    "ANUS_EXPOSED",
    "BUTTOCKS_EXPOSED",
    "FEMALE_BREAST_EXPOSED",
    "FEMALE_GENITALIA_EXPOSED",
    "MALE_GENITALIA_EXPOSED",
}
MIN_CONFIDENCE = 0.65
MAX_FRAMES = 20


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("video_path", type=Path)
    parser.add_argument("duration", type=float)
    args = parser.parse_args()

    try:
        import cv2
        from nudenet import NudeDetector
    except ImportError as err:
        raise SystemExit(
            "Local video moderation needs NudeNet. Install server/requirements.txt "
            "with `python -m pip install -r server/requirements.txt`."
        ) from err

    with tempfile.TemporaryDirectory(prefix="sound-sticker-frames-") as temp_dir:
        frame_pattern = str(Path(temp_dir) / "frame_%03d.jpg")
        ffmpeg_args = [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(args.video_path),
            "-t",
            str(min(max(args.duration, 0.1), 10)),
            "-vf",
            "fps=2",
            "-frames:v",
            str(MAX_FRAMES),
            "-q:v",
            "3",
            frame_pattern,
        ]
        try:
            subprocess.run(ffmpeg_args, check=True, capture_output=True, text=True, timeout=60)
        except FileNotFoundError as err:
            raise SystemExit("ffmpeg is required for local video moderation.") from err
        except subprocess.TimeoutExpired as err:
            raise SystemExit("Timed out while extracting video frames for moderation.") from err
        except subprocess.CalledProcessError as err:
            details = (err.stderr or "").strip()
            raise SystemExit(f"Could not inspect video frames: {details[-500:]}") from err

        frames = sorted(Path(temp_dir).glob("frame_*.jpg"))
        if not frames:
            raise SystemExit("No video frames could be extracted for moderation.")

        detector = NudeDetector()
        for frame_path in frames:
            frame = cv2.imread(str(frame_path))
            if frame is None:
                raise SystemExit("Could not read an extracted video frame for moderation.")

            # NudeNet's image preprocessing expects four-channel input arrays.
            frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGBA)
            detections = detector.detect(frame)
            if any(
                detection["class"] in EXPLICIT_CLASSES
                and detection["score"] >= MIN_CONFIDENCE
                for detection in detections
            ):
                print(json.dumps({"blocked": True}))
                return

    print(json.dumps({"blocked": False}))


if __name__ == "__main__":
    main()
