from pathlib import Path
import os

ROOT = Path(__file__).resolve().parent
DATA_DIR = Path(os.getenv("CAMPUSIQ_AI_DATA_DIR", str(ROOT / "data"))).expanduser()
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "campusiq_ai.db"
MODEL_NAME = os.getenv("CAMPUSIQ_FACE_MODEL", "buffalo_l")
DET_SIZE = int(os.getenv("CAMPUSIQ_DET_SIZE", "640"))
# These are conservative starting points only; calibrate on held-out local footage.
MATCH_THRESHOLD = float(os.getenv("CAMPUSIQ_MATCH_THRESHOLD", "0.50"))
MIN_OBSERVATIONS = int(os.getenv("CAMPUSIQ_MIN_OBSERVATIONS", "2"))
