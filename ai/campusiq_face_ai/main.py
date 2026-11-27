
from collections import defaultdict
from datetime import datetime
import cv2
import json
import numpy as np

from fastapi import (
    FastAPI, Depends, HTTPException, File, Form, UploadFile
)
from pathlib import Path
import tempfile
from sqlalchemy.orm import Session
from sqlalchemy import select
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool

from .db import Base, engine, get_db
from .models import Enrollment, Candidate, ThreeCheckpointReport
from .schemas import EnrollRequest, ProcessVideoRequest, ReviewRequest, ProcessVideoThreeCheckpointsRequest
from .vision import (
    read_faces,
    frame_faces,
    best_match,
    sample_video_at,
    normalized,
)
from .config import MATCH_THRESHOLD, MIN_OBSERVATIONS


Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="CampusIQ Face AI Service",
    description=(
        "Local development service for consented face enrollment, "
        "video analysis, and attendance candidates."
    ),
    version="0.1.0",
)


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "service": "campusiq-face-ai",
        "match_threshold": MATCH_THRESHOLD,
    }


def get_enrollments(db: Session):
    result = []

    for item in db.scalars(select(Enrollment)).all():
        try:
            embedding = np.asarray(
                json.loads(item.embedding_json),
                dtype=np.float32,
            )
            result.append((item.roll_number, embedding))
        except (ValueError, TypeError):
            continue

    return result


@app.post("/enroll")
def enroll(
    payload: EnrollRequest,
    db: Session = Depends(get_db),
):
    vectors = []

    for image_path in payload.image_paths:
        try:
            faces = read_faces(image_path)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

        if len(faces) != 1:
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Expected exactly one face in {image_path}; "
                    f"found {len(faces)}"
                ),
            )

        vectors.append(normalized(faces[0]))

    mean_vector = normalized(np.mean(np.stack(vectors), axis=0))

    existing = (
        db.query(Enrollment)
        .filter(Enrollment.roll_number == payload.roll_number)
        .first()
    )

    if existing:
        existing.embedding_json = json.dumps(mean_vector.tolist())
        existing.source_count = len(vectors)
    else:
        db.add(
            Enrollment(
                roll_number=payload.roll_number,
                embedding_json=json.dumps(mean_vector.tolist()),
                source_count=len(vectors),
            )
        )

    db.commit()

    return {
        "message": "Enrollment saved",
        "roll_number": payload.roll_number,
        "images_used": len(vectors),
    }


@app.get("/enrollments")
def list_enrollments(db: Session = Depends(get_db)):
    rows = db.scalars(select(Enrollment)).all()

    return [
        {
            "roll_number": row.roll_number,
            "source_count": row.source_count,
            "created_at": row.created_at,
        }
        for row in rows
    ]




@app.post("/enroll-upload")
async def enroll_upload(
    roll_number: str = Form(...),
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    roll_number = roll_number.strip()

    if not roll_number or len(roll_number) > 30:
        raise HTTPException(
            status_code=422,
            detail="Enter a valid roll number (maximum 30 characters).",
        )

    if not 1 <= len(files) <= 20:
        raise HTTPException(
            status_code=422,
            detail="Upload between 1 and 20 photographs.",
        )

    allowed_types = {
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
    }
    max_file_size = 5 * 1024 * 1024
    vectors = []

    try:
        with tempfile.TemporaryDirectory(prefix="campusiq-enroll-") as temp_dir:
            for index, upload in enumerate(files):
                suffix = Path(upload.filename or "").suffix.lower()

                if suffix not in allowed_types:
                    raise HTTPException(
                        status_code=415,
                        detail=f"Unsupported image format: {upload.filename}. Use JPG, PNG or WebP.",
                    )

                if upload.content_type and upload.content_type not in (
                    "application/octet-stream",
                    allowed_types[suffix],
                ):
                    raise HTTPException(
                        status_code=415,
                        detail=f"File content type does not match its extension: {upload.filename}",
                    )

                content = await upload.read(max_file_size + 1)

                if not content:
                    raise HTTPException(
                        status_code=400,
                        detail=f"The image is empty: {upload.filename}",
                    )

                if len(content) > max_file_size:
                    raise HTTPException(
                        status_code=413,
                        detail=f"Image exceeds the 5 MB limit: {upload.filename}",
                    )

                image_path = Path(temp_dir) / f"image_{index}{suffix}"
                image_path.write_bytes(content)

                try:
                    faces = read_faces(str(image_path))
                except ValueError as exc:
                    raise HTTPException(status_code=400, detail=str(exc))

                if len(faces) != 1:
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            f"Expected exactly one face in {upload.filename}; "
                            f"found {len(faces)}."
                        ),
                    )

                vectors.append(normalized(faces[0]))

    finally:
        for upload in files:
            await upload.close()

    mean_vector = normalized(np.mean(np.stack(vectors), axis=0))

    existing = (
        db.query(Enrollment)
        .filter(Enrollment.roll_number == roll_number)
        .first()
    )

    if existing:
        existing.embedding_json = json.dumps(mean_vector.tolist())
        existing.source_count = len(vectors)
    else:
        db.add(
            Enrollment(
                roll_number=roll_number,
                embedding_json=json.dumps(mean_vector.tolist()),
                source_count=len(vectors),
            )
        )

    db.commit()

    return {
        "message": "Enrollment saved successfully",
        "roll_number": roll_number,
        "images_used": len(vectors),
    }

@app.post("/process-video")
def process_video(
    payload: ProcessVideoRequest,
    db: Session = Depends(get_db),
):
    if payload.first_check_seconds == payload.second_check_seconds:
        raise HTTPException(
            status_code=422,
            detail="The two checkpoint times must differ.",
        )

    if payload.start_time >= payload.end_time:
        raise HTTPException(
            status_code=422,
            detail="end_time must be later than start_time.",
        )

    try:
        first_frame = sample_video_at(
            payload.video_path,
            payload.first_check_seconds,
        )
        second_frame = sample_video_at(
            payload.video_path,
            payload.second_check_seconds,
        )

        first_embeddings = frame_faces(first_frame)
        second_embeddings = frame_faces(second_frame)

    except (ValueError, cv2.error, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    enrollments = get_enrollments(db)

    if not enrollments:
        raise HTTPException(
            status_code=409,
            detail="No students enrolled. Call POST /enroll first.",
        )

    def scores_for(embeddings):
        scores = defaultdict(list)

        for embedding in embeddings:
            roll, score = best_match(embedding, enrollments)

            if roll is not None:
                scores[roll].append(score)

        return {
            roll: max(score_list)
            for roll, score_list in scores.items()
        }

    first_scores = scores_for(first_embeddings)
    second_scores = scores_for(second_embeddings)

    all_rolls = set(first_scores) | set(second_scores)
    results = []

    for roll in sorted(all_rolls):
        s1 = first_scores.get(roll, 0.0)
        s2 = second_scores.get(roll, 0.0)

        observations = int(s1 > 0) + int(s2 > 0)

        proposed_status = (
            "Present"
            if observations >= MIN_OBSERVATIONS
            else "Pending Review"
        )

        proposed_notes = (
            "Automatic high-confidence match at both checkpoints."
            if proposed_status == "Present"
            else "Matched at only one checkpoint; review required."
        )

        # Look for an existing candidate from the same exact session.
        existing = db.scalars(
            select(Candidate)
            .where(
                Candidate.roll_number == roll,
                Candidate.class_name == payload.class_name,
                Candidate.subject == payload.subject,
                Candidate.session_date == payload.session_date,
                Candidate.start_time == payload.start_time,
                Candidate.end_time == payload.end_time,
            )
            .order_by(
                Candidate.created_at.desc(),
                Candidate.id.desc(),
            )
        ).first()

        if existing is not None:
            # Preserve the decision and notes of a human-reviewed record.
            if existing.reviewed_at is None:
                existing.first_score = s1
                existing.second_score = s2
                existing.observations = observations
                existing.status = proposed_status
                existing.notes = proposed_notes

                action = "updated"
            else:
                action = "preserved_reviewed"

            results.append(
                {
                    "roll_number": roll,
                    "first_score": round(s1, 4),
                    "second_score": round(s2, 4),
                    "observations": observations,
                    "status": existing.status,
                    "record_id": existing.id,
                    "action": action,
                }
            )

        else:
            candidate = Candidate(
                roll_number=roll,
                class_name=payload.class_name,
                subject=payload.subject,
                session_date=payload.session_date,
                start_time=payload.start_time,
                end_time=payload.end_time,
                first_score=s1,
                second_score=s2,
                observations=observations,
                status=proposed_status,
                notes=proposed_notes,
            )

            db.add(candidate)
            db.flush()

            results.append(
                {
                    "roll_number": roll,
                    "first_score": round(s1, 4),
                    "second_score": round(s2, 4),
                    "observations": observations,
                    "status": proposed_status,
                    "record_id": candidate.id,
                    "action": "created",
                }
            )

    db.commit()

    return {
        "message": (
            "Video processed. Candidates are stored for verification; "
            "verify results before importing into official attendance."
        ),
        "faces_detected": {
            "first_checkpoint": len(first_embeddings),
            "second_checkpoint": len(second_embeddings),
        },
        "candidates": results,
        "threshold": MATCH_THRESHOLD,
    }


@app.get("/attendance-candidates")
def attendance_candidates(
    class_name: str | None = None,
    session_date: str | None = None,
    db: Session = Depends(get_db),
):
    query = select(Candidate).order_by(Candidate.created_at.desc())

    if class_name:
        query = query.where(Candidate.class_name == class_name)

    if session_date:
        query = query.where(Candidate.session_date == session_date)

    rows = db.scalars(query).all()

    return [
        {
            "id": row.id,
            "roll_number": row.roll_number,
            "class_name": row.class_name,
            "subject": row.subject,
            "session_date": row.session_date,
            "start_time": row.start_time,
            "end_time": row.end_time,
            "first_score": row.first_score,
            "second_score": row.second_score,
            "observations": row.observations,
            "status": row.status,
            "notes": row.notes,
            "created_at": row.created_at,
            "reviewed_at": row.reviewed_at,
        }
        for row in rows
    ]


@app.post("/attendance-candidates/{candidate_id}/review")
def review_candidate(
    candidate_id: int,
    payload: ReviewRequest,
    db: Session = Depends(get_db),
):
    candidate = db.get(Candidate, candidate_id)

    if candidate is None:
        raise HTTPException(
            status_code=404,
            detail="Candidate not found",
        )

    candidate.status = payload.status
    candidate.notes = (
        payload.notes or "Reviewed by an authorized operator."
    )
    candidate.reviewed_at = datetime.utcnow()

    db.commit()

    return {
        "id": candidate.id,
        "roll_number": candidate.roll_number,
        "status": candidate.status,
        "reviewed_at": candidate.reviewed_at,
    }


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.post("/process-video-three-checkpoints")
def process_video_three_checkpoints(
    payload: ProcessVideoThreeCheckpointsRequest,
    db: Session = Depends(get_db),
):
    if payload.start_time >= payload.end_time:
        raise HTTPException(
            status_code=422,
            detail="end_time must be later than start_time.",
        )

    try:
        datetime.strptime(payload.session_date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail="session_date must use YYYY-MM-DD format.",
        )

    checkpoints = payload.checkpoint_seconds

    if len(set(checkpoints)) != 3:
        raise HTTPException(
            status_code=422,
            detail="All three checkpoint timestamps must be different.",
        )

    if any(second < 0 for second in checkpoints):
        raise HTTPException(
            status_code=422,
            detail="Checkpoint timestamps cannot be negative.",
        )

    if checkpoints != sorted(checkpoints):
        raise HTTPException(
            status_code=422,
            detail="Checkpoints must be in chronological order.",
        )

    enrollments = get_enrollments(db)

    if not enrollments:
        raise HTTPException(
            status_code=409,
            detail="No students enrolled. Enroll students before processing.",
        )

    checkpoint_results = []
    all_recognized_rolls = set()

    try:
        for index, seconds in enumerate(checkpoints, start=1):
            frame = sample_video_at(payload.video_path, seconds)
            embeddings = frame_faces(frame)

            recognized_scores = {}
            recognized_face_count = 0

            for embedding in embeddings:
                roll, score = best_match(embedding, enrollments)

                if roll is None:
                    continue

                recognized_face_count += 1
                all_recognized_rolls.add(roll)

                recognized_scores[roll] = max(
                    recognized_scores.get(roll, 0.0),
                    float(score),
                )

            recognized_students = [
                {
                    "roll_number": roll,
                    "score": round(score, 4),
                }
                for roll, score in sorted(recognized_scores.items())
            ]

            checkpoint_results.append({
                "checkpoint": index,
                "timestamp_seconds": seconds,
                "faces_detected": len(embeddings),
                "recognized_faces": recognized_face_count,
                "unidentified_faces": len(embeddings) - recognized_face_count,
                "unique_recognized_students": len(recognized_students),
                "recognized_students": recognized_students,
            })

    except (ValueError, cv2.error, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    all_enrolled_rolls = {roll for roll, _ in enrollments}

    report_data = {
        "checkpoints": checkpoint_results,
        "all_recognized_roll_numbers": sorted(all_recognized_rolls),
        "recognized_unique_student_count": len(all_recognized_rolls),
        "enrolled_students_not_recognized": sorted(
            all_enrolled_rolls - all_recognized_rolls
        ),
        "enrollment_count": len(all_enrolled_rolls),
        "match_threshold": MATCH_THRESHOLD,
    }

    report = ThreeCheckpointReport(
        class_name=payload.class_name,
        subject=payload.subject,
        session_date=payload.session_date,
        start_time=payload.start_time,
        end_time=payload.end_time,
        report_json=json.dumps(report_data),
    )

    db.add(report)
    db.commit()
    db.refresh(report)

    return {
        "message": "Three-checkpoint video analysis completed.",
        "report_id": report.id,
        "class_name": report.class_name,
        "subject": report.subject,
        "session_date": report.session_date,
        "checkpoints": checkpoint_results,
        "all_recognized_roll_numbers": sorted(all_recognized_rolls),
        "recognized_unique_student_count": len(all_recognized_rolls),
        "enrolled_students_not_recognized": report_data[
            "enrolled_students_not_recognized"
        ],
        "enrollment_count": len(all_enrolled_rolls),
        "threshold": MATCH_THRESHOLD,
        "note": (
            "AI observations only. Non-recognition does not establish absence. "
            "Verify results against the authorized attendance roster."
        ),
    }


@app.post("/process-video-three-checkpoints-upload")
async def process_video_three_checkpoints_upload(
    file: UploadFile = File(...),
    class_name: str = Form(...),
    subject: str = Form(...),
    session_date: str = Form(...),
    start_time: str = Form(...),
    end_time: str = Form(...),
    checkpoint1_seconds: float = Form(...),
    checkpoint2_seconds: float = Form(...),
    checkpoint3_seconds: float = Form(...),
    db: Session = Depends(get_db),
):
    """Process an uploaded video using the shared three-checkpoint engine."""
    allowed_extensions = {".mp4", ".mov", ".m4v", ".mkv", ".avi", ".webm"}
    max_file_size = 500 * 1024 * 1024
    temporary_path = None

    try:
        suffix = Path(file.filename or "").suffix.lower()
        if suffix not in allowed_extensions:
            raise HTTPException(
                status_code=415,
                detail="Unsupported format. Use MP4, MOV, M4V, MKV, AVI, or WEBM.",
            )

        total_bytes = 0

        with tempfile.NamedTemporaryFile(
            mode="wb",
            suffix=suffix,
            prefix="campusiq-upload-",
            delete=False,
        ) as temporary_file:
            temporary_path = temporary_file.name

            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break

                total_bytes += len(chunk)
                if total_bytes > max_file_size:
                    raise HTTPException(
                        status_code=413,
                        detail="Video exceeds the 500 MB upload limit.",
                    )

                temporary_file.write(chunk)

        if total_bytes == 0:
            raise HTTPException(
                status_code=400,
                detail="The uploaded video is empty.",
            )

        payload = ProcessVideoThreeCheckpointsRequest(
            video_path=temporary_path,
            class_name=class_name,
            subject=subject,
            session_date=session_date,
            start_time=start_time,
            end_time=end_time,
            checkpoint_seconds=[
                checkpoint1_seconds,
                checkpoint2_seconds,
                checkpoint3_seconds,
            ],
        )

        return await run_in_threadpool(
            process_video_three_checkpoints,
            payload,
            db,
        )

    except HTTPException:
        raise
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    finally:
        await file.close()
        if temporary_path:
            Path(temporary_path).unlink(missing_ok=True)


# --------------------------------------------------
# CAMPUSIQ: READ-ONLY SAVED AI REPORT LOOKUP
# Used by the main backend to verify comparison evidence.
# --------------------------------------------------

@app.get("/reports/{report_id}")
def get_saved_three_checkpoint_report(
    report_id: int,
    db: Session = Depends(get_db),
):
    report = (
        db.query(ThreeCheckpointReport)
        .filter(ThreeCheckpointReport.id == report_id)
        .first()
    )

    if report is None:
        raise HTTPException(
            status_code=404,
            detail="Saved AI report not found.",
        )

    try:
        report_data = json.loads(report.report_json)
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=500,
            detail="Saved AI report contains invalid JSON.",
        )

    checkpoints = report_data.get("checkpoints")
    if not isinstance(checkpoints, list) or len(checkpoints) != 3:
        raise HTTPException(
            status_code=500,
            detail="Saved AI report does not contain exactly three checkpoints.",
        )

    return {
        "report_id": report.id,
        "class_name": report.class_name,
        "subject": report.subject,
        "session_date": report.session_date,
        "start_time": report.start_time,
        "end_time": report.end_time,
        "created_at": report.created_at.isoformat() if report.created_at else None,
        "report": report_data,
    }


# --------------------------------------------------
# CAMPUSIQ: UNIFIED CAMERA FRAME RECOGNITION
# Used by webcam snapshots and CCTV snapshots.
# This endpoint does not modify official attendance.
# --------------------------------------------------

@app.post("/recognize-frame")
async def recognize_frame(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    max_file_size = 10 * 1024 * 1024

    try:
        if not file.content_type or not file.content_type.startswith("image/"):
            raise HTTPException(
                status_code=415,
                detail="Upload a valid classroom image.",
            )

        content = await file.read(max_file_size + 1)

        if not content:
            raise HTTPException(
                status_code=400,
                detail="The uploaded image is empty.",
            )

        if len(content) > max_file_size:
            raise HTTPException(
                status_code=413,
                detail="Image exceeds the 10 MB limit.",
            )

        image_array = np.frombuffer(content, dtype=np.uint8)
        frame = cv2.imdecode(image_array, cv2.IMREAD_COLOR)

        if frame is None:
            raise HTTPException(
                status_code=400,
                detail="Could not decode the uploaded image.",
            )

        enrollments = get_enrollments(db)

        if not enrollments:
            raise HTTPException(
                status_code=409,
                detail="No students are enrolled in the AI database.",
            )

        embeddings = frame_faces(frame)
        recognized_faces = []

        for index, embedding in enumerate(embeddings, start=1):
            roll_number, score = best_match(embedding, enrollments)

            if roll_number is not None:
                recognized_faces.append({
                    "face_number": index,
                    "roll_number": roll_number,
                    "similarity": round(float(score), 4),
                })

        return {
            "message": "Classroom frame processed successfully.",
            "faces_detected": len(embeddings),
            "recognized_faces": len(recognized_faces),
            "unidentified_faces": (
                len(embeddings) - len(recognized_faces)
            ),
            "recognized_students": recognized_faces,
            "enrollment_count": len(enrollments),
            "threshold": MATCH_THRESHOLD,
            "note": (
                "Similarity scores are not probabilities. "
                "AI observations require human review. "
                "This endpoint does not modify attendance."
            ),
        }

    except HTTPException:
        raise
    except (ValueError, cv2.error, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    finally:
        await file.close()


# --------------------------------------------------
# CAMPUSIQ: THREE-CHECKPOINT LIVE CAMERA PROCESSING
# Saves an AI report for the existing attendance comparison workflow.
# This endpoint NEVER modifies official attendance.
# --------------------------------------------------

@app.post("/process-camera-three-checkpoints")
async def process_camera_three_checkpoints(
    checkpoint1: UploadFile = File(...),
    checkpoint2: UploadFile = File(...),
    checkpoint3: UploadFile = File(...),
    class_name: str = Form(...),
    subject: str = Form(...),
    session_date: str = Form(...),
    start_time: str = Form(...),
    end_time: str = Form(...),
    checkpoint1_seconds: int = Form(...),
    checkpoint2_seconds: int = Form(...),
    checkpoint3_seconds: int = Form(...),
    db: Session = Depends(get_db),
):
    files = [checkpoint1, checkpoint2, checkpoint3]
    checkpoints = [
        checkpoint1_seconds,
        checkpoint2_seconds,
        checkpoint3_seconds,
    ]

    try:
        if not class_name.strip() or not subject.strip():
            raise HTTPException(
                status_code=422,
                detail="Class name and subject are required.",
            )

        try:
            datetime.strptime(session_date, "%Y-%m-%d")
            datetime.strptime(start_time, "%H:%M")
            datetime.strptime(end_time, "%H:%M")
        except ValueError:
            raise HTTPException(
                status_code=422,
                detail="Use YYYY-MM-DD for the date and HH:MM for session times.",
            )

        if start_time >= end_time:
            raise HTTPException(
                status_code=422,
                detail="end_time must be later than start_time.",
            )

        if len(set(checkpoints)) != 3 or any(s < 0 for s in checkpoints):
            raise HTTPException(
                status_code=422,
                detail="Three different, non-negative checkpoint timestamps are required.",
            )

        if checkpoints != sorted(checkpoints):
            raise HTTPException(
                status_code=422,
                detail="Checkpoints must be in chronological order.",
            )

        enrollments = get_enrollments(db)
        if not enrollments:
            raise HTTPException(
                status_code=409,
                detail="No students enrolled. Enroll students before processing.",
            )

        checkpoint_results = []
        all_recognized_rolls = set()

        for index, (upload, seconds) in enumerate(
            zip(files, checkpoints), start=1
        ):
            if not upload.content_type or not upload.content_type.startswith("image/"):
                raise HTTPException(
                    status_code=415,
                    detail=f"Checkpoint {index} must be an image.",
                )

            content = await upload.read(10 * 1024 * 1024 + 1)

            if not content:
                raise HTTPException(
                    status_code=400,
                    detail=f"Checkpoint {index} image is empty.",
                )

            if len(content) > 10 * 1024 * 1024:
                raise HTTPException(
                    status_code=413,
                    detail=f"Checkpoint {index} exceeds the 10 MB limit.",
                )

            frame = cv2.imdecode(
                np.frombuffer(content, dtype=np.uint8),
                cv2.IMREAD_COLOR,
            )

            if frame is None:
                raise HTTPException(
                    status_code=400,
                    detail=f"Could not decode checkpoint {index}.",
                )

            embeddings = frame_faces(frame)
            recognized_scores = {}
            recognized_face_count = 0

            for embedding in embeddings:
                roll, score = best_match(embedding, enrollments)

                if roll is None:
                    continue

                recognized_face_count += 1
                all_recognized_rolls.add(roll)
                recognized_scores[roll] = max(
                    recognized_scores.get(roll, 0.0),
                    float(score),
                )

            recognized_students = [
                {
                    "roll_number": roll,
                    "score": round(score, 4),
                }
                for roll, score in sorted(recognized_scores.items())
            ]

            checkpoint_results.append({
                "checkpoint": index,
                "timestamp_seconds": seconds,
                "faces_detected": len(embeddings),
                "recognized_faces": recognized_face_count,
                "unidentified_faces": len(embeddings) - recognized_face_count,
                "unique_recognized_students": len(recognized_students),
                "recognized_students": recognized_students,
            })

        all_enrolled_rolls = {roll for roll, _ in enrollments}

        report_data = {
            "capture_mode": "live_camera",
            "checkpoints": checkpoint_results,
            "all_recognized_roll_numbers": sorted(all_recognized_rolls),
            "recognized_unique_student_count": len(all_recognized_rolls),
            "enrolled_students_not_recognized": sorted(
                all_enrolled_rolls - all_recognized_rolls
            ),
            "enrollment_count": len(all_enrolled_rolls),
            "match_threshold": MATCH_THRESHOLD,
        }

        report = ThreeCheckpointReport(
            class_name=class_name.strip(),
            subject=subject.strip(),
            session_date=session_date,
            start_time=start_time,
            end_time=end_time,
            report_json=json.dumps(report_data),
        )

        db.add(report)
        db.commit()
        db.refresh(report)

        return {
            "message": "Three-checkpoint live camera analysis completed.",
            "report_id": report.id,
            "class_name": report.class_name,
            "subject": report.subject,
            "session_date": report.session_date,
            "checkpoints": checkpoint_results,
            "all_recognized_roll_numbers": sorted(all_recognized_rolls),
            "recognized_unique_student_count": len(all_recognized_rolls),
            "enrolled_students_not_recognized": report_data[
                "enrolled_students_not_recognized"
            ],
            "enrollment_count": len(all_enrolled_rolls),
            "threshold": MATCH_THRESHOLD,
            "note": (
                "AI observations only. Non-recognition does not establish absence. "
                "Faculty must review the comparison before finalizing attendance."
            ),
        }

    except HTTPException:
        raise
    except (ValueError, cv2.error, OSError) as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))
    finally:
        for upload in files:
            await upload.close()
