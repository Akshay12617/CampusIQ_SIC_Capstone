# CampusIQ AI attendance starter (Apple silicon)

This is an **add-on** to the existing `~/smart-campus` project. It does not overwrite your current frontend, backend, or database.
It provides an isolated AI service using InsightFace (RetinaFace detector + ArcFace embeddings) and OpenCV video sampling. It generates attendance candidates from repeated high-confidence matches. Uncertain matches remain `Pending Review`.

## Important
- Start with consented test footage and authorized enrollment images.
- Validate thresholds on your own camera before real attendance use.
- Face recognition can make mistakes. Keep a manual correction process and audit results.
- InsightFace's pretrained model-pack licensing may restrict commercial use; review its current licence before deployment.
- This starter creates an AI service with its own SQLite database. Integration with the existing CampusIQ backend is done through a signed-off review/import step, not by silently writing to your existing database.

## 1. Install on Apple silicon
Open Terminal. Keep your existing frontend and backend terminals running.

```bash
cd ~/smart-campus
mkdir -p ai/campusiq_face_ai
```

Copy the files from this bundle into `~/smart-campus/ai/campusiq_face_ai/`.

Then:

```bash
cd ~/smart-campus
python3 -m venv ai/.venv
source ai/.venv/bin/activate
python -m pip install --upgrade pip setuptools wheel
python -m pip install -r ai/campusiq_face_ai/requirements.txt
```

If `insightface` or `onnxruntime` fails to install on your Python version, use Python 3.11 via Miniforge/Conda, create the venv with that Python, and rerun pip. Do not change or delete `backend/.venv`.

## 2. Start the AI service
From the project root, with `ai/.venv` active:

```bash
uvicorn ai.campusiq_face_ai.main:app --reload --port 8002
```

Open http://127.0.0.1:8002/docs and test `/health`.

## 3. Enroll a test student
Place one or more authorized, consented portrait images in a local folder, for example `~/Desktop/campusiq-test-enrollment/`. Use one person's images only per roll number. Then call `POST /enroll` in `/docs` with:
- `roll_number`: existing CampusIQ student roll number, e.g. `CSE001`
- `image_paths`: absolute paths to those image files

The AI service must be able to read the paths on the same Mac. This API is intended for local development, not internet exposure.

## 4. Process a recorded video
Call `POST /process-video` in `/docs` with:
- `video_path`: absolute path to a test video
- `class_name`: e.g. `CSE-A`
- `subject`: e.g. `Data Structures`
- `session_date`: `2026-10-14`
- `start_time`: `08:50`
- `end_time`: `10:40`
- `first_check_seconds`: `1200` (20 min after start, adjust for test)
- `second_check_seconds`: `6000` (100 min after start, adjust for test)

The service samples frames near both configured checkpoints. For a fast demo video, use timestamps appropriate to the clip duration.

## 5. Review results
- `GET /attendance-candidates` returns candidate records.
- High-confidence repeated matches can be marked `Present` automatically **within this AI service**.
- Unknown/uncertain results are `Pending Review`.
- Use `POST /attendance-candidates/{id}/review` to set a human-reviewed status.
- This starter does not automatically write to your existing CampusIQ attendance tables. That final integration should be added after confirming your current backend schemas and testing against a backup database.

## Troubleshooting
- If you get `No module named insightface`, activate `ai/.venv` and rerun pip install.
- If model download fails, check internet access on first startup.
- If macOS blocks the video path, copy a test clip into a folder you own.
- Never expose port 8002 publicly; the example has no authentication and is intended for local development only.
