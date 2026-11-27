from functools import lru_cache
from pathlib import Path
import cv2
import numpy as np
from insightface.app import FaceAnalysis
from .config import MODEL_NAME, DET_SIZE, MATCH_THRESHOLD

@lru_cache(maxsize=1)
def get_face_app():
    # CoreML is not assumed; CPU provider is the reliable Apple-silicon baseline.
    app = FaceAnalysis(name=MODEL_NAME, providers=["CPUExecutionProvider"])
    app.prepare(ctx_id=0, det_size=(DET_SIZE, DET_SIZE))
    return app

def read_faces(image_path: str):
    path = Path(image_path).expanduser()
    if not path.is_file():
        raise ValueError(f"Image does not exist: {path}")
    image = cv2.imread(str(path))
    if image is None:
        raise ValueError(f"Could not read image: {path}")
    faces = get_face_app().get(image)
    return [np.asarray(face.embedding, dtype=np.float32) for face in faces]

def frame_faces(frame):
    return [np.asarray(face.embedding, dtype=np.float32) for face in get_face_app().get(frame)]

def normalized(v):
    v = np.asarray(v, dtype=np.float32)
    norm = float(np.linalg.norm(v))
    if norm == 0:
        return v
    return v / norm

def best_match(embedding, enrollments):
    query = normalized(embedding)
    best_roll, best_score = None, -1.0
    for roll, reference in enrollments:
        score = float(np.dot(query, normalized(reference)))
        if score > best_score:
            best_roll, best_score = roll, score
    if best_score < MATCH_THRESHOLD:
        return None, best_score
    return best_roll, best_score

def sample_video_at(video_path: str, seconds: float):
    cap = cv2.VideoCapture(str(Path(video_path).expanduser()))
    if not cap.isOpened():
        raise ValueError(f"Could not open video: {video_path}")
    try:
        fps = cap.get(cv2.CAP_PROP_FPS) or 0
        frame_count = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
        duration = frame_count / fps if fps > 0 else 0
        if duration and seconds > duration:
            raise ValueError(f"Requested checkpoint {seconds}s exceeds video duration ({duration:.1f}s)")
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0, seconds) * 1000)
        ok, frame = cap.read()
        if not ok:
            raise ValueError(f"Could not read frame at {seconds}s")
        return frame
    finally:
        cap.release()
