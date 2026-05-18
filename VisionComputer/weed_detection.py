"""
Real-time weed detection: YOLO + OpenCV, push data to Backend API.
"""

import base64
import os
import threading
import time
from datetime import datetime
from pathlib import Path

import cv2
import requests
from ultralytics import YOLO

import config

WINDOW_NAME = "He Thong Nhan Dien Co Dai"


class WeedDetectionSystem:
    def __init__(
        self,
        source,
        model_path,
        is_video_file=False,
        confidence_threshold=0.5,
        required_consecutive_detections=3,
        frame_skip=2,
        target_size=(640, 640),
        flip_horizontal=False,
        rotate="auto",
        use_tracking=True,
        device="cpu",
        api_stream_url=None,
        api_stream_interval=0.15,
        api_jpeg_quality=55,
        headless=False,
    ):
        self.source = source
        self.is_video_file = is_video_file
        self.confidence_threshold = confidence_threshold
        self.required_consecutive_detections = required_consecutive_detections
        self.frame_skip = frame_skip
        self.target_size = target_size
        self.flip_horizontal = flip_horizontal
        self.rotate = rotate
        self.use_tracking = use_tracking
        self.device = device
        stream = (
            api_stream_url
            or os.environ.get("API_STREAM_URL")
            or os.environ.get("API_BASE")
            or ""
        ).strip()
        self.api_stream_url = stream or None
        self.api_stream_interval = api_stream_interval
        self.api_jpeg_quality = api_jpeg_quality
        self.headless = headless or os.environ.get("HEADLESS_DEMO") == "1"
        self.last_stream_push = 0.0

        self.detection_counter = 0
        self.frame_count = 0
        self.total_frames = 0
        self.frames_with_weed = 0
        self.unique_weed_ids = set()
        self.total_weed_count = 0
        self.last_display_frame = None

        print("Loading YOLO model...")
        self.model = YOLO(model_path)
        print("Model loaded.")

    def to_landscape(self, frame):
        if self.rotate == "none":
            return frame
        if self.rotate == "cw":
            return cv2.rotate(frame, cv2.ROTATE_90_CLOCKWISE)
        if self.rotate == "ccw":
            return cv2.rotate(frame, cv2.ROTATE_90_COUNTERCLOCKWISE)
        h, w = frame.shape[:2]
        if h > w:
            return cv2.rotate(frame, cv2.ROTATE_90_CLOCKWISE)
        return frame

    def prepare_frame(self, frame):
        if self.flip_horizontal:
            frame = cv2.flip(frame, 1)
        return self.to_landscape(frame)

    def _post_stream_async(self, payload):
        def worker():
            try:
                requests.post(self.api_stream_url, json=payload, timeout=3)
            except Exception as e:
                print(f"API stream failed: {e}")

        threading.Thread(target=worker, daemon=True).start()

    def push_to_backend(self, frame, current_weeds, total_weeds, alert_sent=False, force=False):
        if not self.api_stream_url:
            return

        now = time.time()
        if not force and now - self.last_stream_push < self.api_stream_interval:
            return

        ok, buf = cv2.imencode(
            ".jpg",
            frame,
            [int(cv2.IMWRITE_JPEG_QUALITY), int(self.api_jpeg_quality)],
        )
        if not ok:
            return

        self.last_stream_push = now
        payload = {
            "currentWeeds": int(current_weeds),
            "totalWeeds": int(total_weeds),
            "quantity": int(current_weeds),
            "confidence": float(self.confidence_threshold),
            "detectedAt": datetime.now().isoformat(),
            "source": self.source,
            "alertSent": bool(alert_sent),
            "imageBase64": base64.b64encode(buf.tobytes()).decode("ascii"),
        }
        self._post_stream_async(payload)

    def _count_weeds_from_boxes(self, boxes):
        current = 0
        if boxes is None or len(boxes) == 0:
            return False, 0

        for box in boxes:
            class_id = int(box.cls[0])
            confidence = float(box.conf[0])
            if class_id not in (0, 1) or confidence <= self.confidence_threshold:
                continue
            current += 1
            if self.use_tracking and boxes.id is not None:
                track_id = int(box.id[0])
                self.unique_weed_ids.add(track_id)

        return current > 0, current

    def process_frame_track(self, frame):
        results = self.model.track(
            frame,
            persist=True,
            device=self.device,
            conf=self.confidence_threshold,
            verbose=False,
        )
        annotated = results[0].plot()
        weed_detected, num_detections = self._count_weeds_from_boxes(results[0].boxes)
        return annotated, weed_detected, num_detections

    def process_frame_detect(self, frame):
        resized = cv2.resize(frame, self.target_size)
        results = self.model(resized, verbose=False, device=self.device)

        weed_detected = False
        num_detections = 0
        annotated = frame.copy()
        h_orig, w_orig = frame.shape[:2]
        h_new, w_new = self.target_size

        for result in results:
            for box in result.boxes:
                class_id = int(box.cls[0])
                confidence = float(box.conf[0])

                if class_id not in (0, 1) or confidence <= self.confidence_threshold:
                    continue

                weed_detected = True
                num_detections += 1

                x1, y1, x2, y2 = box.xyxy[0]
                x1 = int(x1 * w_orig / w_new)
                y1 = int(y1 * h_orig / h_new)
                x2 = int(x2 * w_orig / w_new)
                y2 = int(y2 * h_orig / h_new)

                cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 0, 255), 2)

                label = f"WEED {confidence:.2f}"
                label_size, _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 2)
                cv2.rectangle(
                    annotated,
                    (x1, y1 - label_size[1] - 10),
                    (x1 + label_size[0], y1),
                    (0, 0, 255),
                    -1,
                )
                cv2.putText(
                    annotated,
                    label,
                    (x1, y1 - 5),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.5,
                    (255, 255, 255),
                    2,
                )

        return annotated, weed_detected, num_detections

    def process_frame(self, frame):
        if self.use_tracking:
            return self.process_frame_track(frame)
        return self.process_frame_detect(frame)

    def draw_info_panel(self, frame, fps, weed_detected, num_detections):
        overlay = frame.copy()
        cv2.rectangle(overlay, (10, 10), (420, 200), (0, 0, 0), -1)
        cv2.addWeighted(overlay, 0.6, frame, 0.4, 0, frame)

        status_color = (0, 0, 255) if weed_detected else (0, 255, 0)
        status_text = "CO DAI!" if weed_detected else "Binh thuong"
        if self.use_tracking:
            total_count = len(self.unique_weed_ids)
        else:
            total_count = self.total_weed_count

        y = 35
        cv2.putText(
            frame, f"Trang thai: {status_text}", (20, y),
            cv2.FONT_HERSHEY_SIMPLEX, 0.6, status_color, 2,
        )
        y += 30
        cv2.putText(frame, f"FPS: {fps:.1f}", (20, y), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        y += 30
        cv2.putText(
            frame, f"Hien tai: {num_detections} cay", (20, y),
            cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2,
        )
        y += 30
        cv2.putText(
            frame, f"Tong cong: {total_count} cay", (20, y),
            cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 255), 2,
        )
        y += 30
        cv2.putText(
            frame,
            f"Canh bao: {self.detection_counter}/{self.required_consecutive_detections}",
            (20, y),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.6,
            (255, 255, 255),
            2,
        )
        return frame

    def _should_exit(self, key):
        return key == 27 or key == ord("q")

    def run(self):
        label = "video file" if self.is_video_file else "stream"
        print(f"Opening {label}: {self.source}")
        cap = cv2.VideoCapture(self.source)

        if not cap.isOpened():
            print(f"Failed to open {label}")
            return

        if self.headless:
            print("Headless demo — du lieu day len backend.")
        else:
            print("Press ESC or Q to exit.")
            cv2.namedWindow(WINDOW_NAME, cv2.WINDOW_NORMAL)

        fps = 0.0
        prev_time = time.time()
        weed_detected = False
        num_detections = 0

        try:
            while True:
                ret, frame = cap.read()

                if not ret:
                    if self.is_video_file:
                        print("Da phat het video.")
                        break
                    print("Connection lost, reconnecting...")
                    cap.release()
                    time.sleep(2)
                    cap = cv2.VideoCapture(self.source)
                    continue

                self.total_frames += 1
                frame = self.prepare_frame(frame)

                self.frame_count += 1
                if self.frame_count % self.frame_skip != 0:
                    display = self.last_display_frame
                    if display is None:
                        display = self.draw_info_panel(frame.copy(), fps, False, 0)
                    if not self.headless:
                        cv2.imshow(WINDOW_NAME, display)
                        if self._should_exit(cv2.waitKey(1) & 0xFF):
                            break
                    continue

                annotated, weed_detected, num_detections = self.process_frame(frame)

                if not self.use_tracking:
                    self.total_weed_count += num_detections

                if weed_detected:
                    self.detection_counter += 1
                    self.frames_with_weed += 1
                else:
                    self.detection_counter = 0

                if self.detection_counter >= self.required_consecutive_detections:
                    print(f"ALERT: {num_detections} weed(s) -> gui len backend")
                    if self.use_tracking:
                        alert_total = len(self.unique_weed_ids)
                    else:
                        alert_total = self.total_weed_count
                    self.push_to_backend(
                        annotated,
                        num_detections,
                        alert_total,
                        alert_sent=True,
                        force=True,
                    )
                    self.detection_counter = 0

                now = time.time()
                fps = 1.0 / max(now - prev_time, 1e-6)
                prev_time = now

                display = self.draw_info_panel(annotated, fps, weed_detected, num_detections)
                self.last_display_frame = display

                if self.use_tracking:
                    total_weeds = len(self.unique_weed_ids)
                else:
                    total_weeds = self.total_weed_count

                self.push_to_backend(
                    display,
                    num_detections,
                    total_weeds,
                    alert_sent=False,
                )

                if not self.headless:
                    cv2.imshow(WINDOW_NAME, display)
                    if self._should_exit(cv2.waitKey(1) & 0xFF):
                        break

        except KeyboardInterrupt:
            print("Stopped by user")

        finally:
            frame_total = max(self.total_frames, 1)
            rate = self.frames_with_weed / frame_total * 100
            weed_total = len(self.unique_weed_ids) if self.use_tracking else self.total_weed_count
            label = "ID" if self.use_tracking else "dem"
            print(
                f"Khung hinh: {self.total_frames} | "
                f"Tong co dai ({label}): {weed_total} | "
                f"Khung co co dai: {self.frames_with_weed} ({rate:.2f}%)"
            )
            cap.release()
            if not self.headless:
                cv2.destroyAllWindows()


def resolve_source():
    env_video = os.environ.get("VIDEO_PATH")
    if env_video is not None:
        video = env_video.strip()
    else:
        video = (getattr(config, "VIDEO_PATH", "") or "").strip()

    if video:
        path = Path(video)
        if not path.is_absolute():
            path = Path(__file__).resolve().parent / path
        return str(path), True
    return getattr(config, "STREAM_URL", ""), False


def build_detector():
    source, is_file = resolve_source()

    return WeedDetectionSystem(
        source=source,
        model_path=config.MODEL_PATH,
        is_video_file=is_file,
        confidence_threshold=config.CONFIDENCE_THRESHOLD,
        required_consecutive_detections=config.CONSECUTIVE_DETECTIONS,
        frame_skip=config.FRAME_SKIP,
        target_size=config.TARGET_SIZE,
        flip_horizontal=config.FLIP_HORIZONTAL,
        rotate=config.ROTATE,
        use_tracking=config.USE_TRACKING,
        device=config.DEVICE,
        api_stream_url=getattr(config, "API_STREAM_URL", None)
        or getattr(config, "API_BASE", None),
        api_stream_interval=getattr(config, "API_STREAM_INTERVAL", 0.15),
        api_jpeg_quality=getattr(config, "API_JPEG_QUALITY", 55),
        headless=os.environ.get("HEADLESS_DEMO") == "1",
    )


def main():
    source, is_file = resolve_source()
    print("=" * 50)
    print("WEED DETECTION SYSTEM")
    print("=" * 50)
    print(f"Nguon: {'video' if is_file else 'stream'} -> {source}")
    print(f"Model: {config.MODEL_PATH}")
    print(f"Confidence: {config.CONFIDENCE_THRESHOLD}")
    print(f"Tracking: {config.USE_TRACKING} | Xoay ngang: {config.ROTATE}")
    api = getattr(config, "API_STREAM_URL", "") or ""
    print(f"API stream: {api or 'off'}")
    print("=" * 50)
    build_detector().run()


if __name__ == "__main__":
    main()
