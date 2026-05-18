# Weed Detection System Configuration
# Edit this file with your settings

# Video source: set VIDEO_PATH to a file (e.g. "final.mp4") or leave empty for live stream
VIDEO_PATH = r'D:\Weed\VisionComputer\final.mp4'
STREAM_URL = "http://192.168.1.5:4747/video"

# Model Configuration
MODEL_PATH = "best.pt"  # Path to your YOLO model weights

# Detection Parameters
CONFIDENCE_THRESHOLD = 0.5  # Minimum confidence (0.0 - 1.0)
CONSECUTIVE_DETECTIONS = 3  # So khung lien tiep truoc khi gui alertSent len backend

# Performance Settings
FRAME_SKIP = 2  # Process every Nth frame (higher = faster but less accurate)
TARGET_SIZE = (640, 640)  # Processing resolution
FLIP_HORIZONTAL = False  # Mirror camera image (useful for front-facing phone cam)
ROTATE = "auto"  # Landscape: auto | cw | ccw | none
USE_TRACKING = True  # True = count unique weeds by ID (needs lap package)
DEVICE = "cpu"

# Backend API — Python chi gui du lieu, Telegram xu ly o Node.js
API_STREAM_URL = "http://localhost:3000/home/api/weed-detection/stream"
API_STREAM_INTERVAL = 0.15   # giay (~6-7 fps len web)
API_JPEG_QUALITY = 55
