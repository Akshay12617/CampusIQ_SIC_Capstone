
from datetime import date as DateValue, time as TimeValue
import json
from urllib.error import HTTPError, URLError
from urllib.request import urlopen
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, ConfigDict, EmailStr, Field
from sqlalchemy.orm import Session

from .database import Base, engine, get_db
from .models import Student, AttendanceSession, AttendanceRecord, ManualAttendanceRecord, CampusClass, TimetableEntry, AttendanceFinalization, AttendanceAuditLog

# Create database tables if they do not already exist.
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="CampusIQ API",
    description="Backend API for the AI-Based Smart Campus Management System",
    version="0.3.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:3001"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------
# STUDENT MANAGEMENT
# --------------------------------------------------

class StudentCreate(BaseModel):
    roll_number: str = Field(min_length=1, max_length=30)
    full_name: str = Field(min_length=1, max_length=120)
    email: EmailStr | None = None
    department: str = Field(min_length=1, max_length=100)
    class_name: str = Field(min_length=1, max_length=50)


class StudentUpdate(StudentCreate):
    pass


class StudentResponse(StudentCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


@app.get("/")
def root():
    return {
        "message": "CampusIQ API is running",
        "version": "0.3.0",
        "status": "online",
    }


@app.get("/health")
def health_check():
    return {"status": "healthy"}


@app.get("/api/roles")
def get_roles():
    return {
        "roles": [
            "Administrator",
            "Faculty",
            "Student",
        ]
    }


@app.post(
    "/api/students",
    response_model=StudentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_student(student: StudentCreate, db: Session = Depends(get_db)):
    existing_roll = (
        db.query(Student)
        .filter(Student.roll_number == student.roll_number)
        .first()
    )
    if existing_roll:
        raise HTTPException(status_code=409, detail="Roll number already exists")

    if student.email:
        existing_email = (
            db.query(Student)
            .filter(Student.email == student.email)
            .first()
        )
        if existing_email:
            raise HTTPException(status_code=409, detail="Email already exists")

    new_student = Student(**student.model_dump())
    db.add(new_student)
    db.commit()
    db.refresh(new_student)
    return new_student


@app.get("/api/students", response_model=list[StudentResponse])
def list_students(db: Session = Depends(get_db)):
    return db.query(Student).order_by(Student.roll_number).all()


@app.get("/api/students/{student_id}", response_model=StudentResponse)
def get_student(student_id: int, db: Session = Depends(get_db)):
    student = db.query(Student).filter(Student.id == student_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")
    return student


@app.put("/api/students/{student_id}", response_model=StudentResponse)
def update_student(
    student_id: int,
    details: StudentUpdate,
    db: Session = Depends(get_db),
):
    student = db.query(Student).filter(Student.id == student_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    normalized_roll = details.roll_number.strip().upper()
    if not normalized_roll:
        raise HTTPException(status_code=422, detail="Roll number cannot be empty")
    if normalized_roll != student.roll_number.strip().upper():
        raise HTTPException(
            status_code=409,
            detail="Roll number changes require a dedicated identity-migration process.",
        )

    duplicate_roll = (
        db.query(Student)
        .filter(
            Student.roll_number == details.roll_number,
            Student.id != student_id,
        )
        .first()
    )
    if duplicate_roll:
        raise HTTPException(status_code=409, detail="Roll number already exists")

    if details.email:
        duplicate_email = (
            db.query(Student)
            .filter(
                Student.email == details.email,
                Student.id != student_id,
            )
            .first()
        )
        if duplicate_email:
            raise HTTPException(status_code=409, detail="Email already exists")

    student_data = details.model_dump()
    student_data["roll_number"] = normalized_roll
    for key, value in student_data.items():
        setattr(student, key, value)

    db.commit()
    db.refresh(student)
    return student


@app.delete("/api/students/{student_id}")
def delete_student(student_id: int, db: Session = Depends(get_db)):
    student = db.query(Student).filter(Student.id == student_id).first()
    if not student:
        raise HTTPException(status_code=404, detail="Student not found")

    # Prevent deletion if attendance records refer to this student.
    attendance_exists = (
        db.query(AttendanceRecord)
        .filter(AttendanceRecord.student_id == student_id)
        .first()
    )
    if attendance_exists:
        raise HTTPException(
            status_code=409,
            detail="This student has attendance records and cannot be deleted.",
        )

    db.delete(student)
    db.commit()
    return {"message": "Student deleted successfully"}


# --------------------------------------------------
# ATTENDANCE MANAGEMENT
# --------------------------------------------------

class AttendanceSessionCreate(BaseModel):
    class_name: str = Field(min_length=1, max_length=50)
    subject: str = Field(min_length=1, max_length=120)
    session_date: DateValue
    start_time: TimeValue
    end_time: TimeValue


class AttendanceSessionResponse(AttendanceSessionCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


class AttendanceRecordUpdate(BaseModel):
    status: Literal["Present", "Absent", "Pending Review"]
    notes: str | None = Field(default=None, max_length=500)


@app.post(
    "/api/attendance/sessions",
    response_model=AttendanceSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_attendance_session(
    details: AttendanceSessionCreate,
    db: Session = Depends(get_db),
):
    if details.end_time <= details.start_time:
        raise HTTPException(
            status_code=422,
            detail="End time must be after start time",
        )

    students = (
        db.query(Student)
        .filter(Student.class_name == details.class_name)
        .all()
    )
    if not students:
        raise HTTPException(
            status_code=404,
            detail="No students found for this class. Add students first.",
        )

    existing = (
        db.query(AttendanceSession)
        .filter(
            AttendanceSession.class_name == details.class_name,
            AttendanceSession.session_date == details.session_date,
            AttendanceSession.subject == details.subject,
            AttendanceSession.start_time == details.start_time,
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail="An attendance session already exists for this class, date, subject, and start time",
        )

    attendance_session = AttendanceSession(**details.model_dump())
    db.add(attendance_session)
    # Official attendance is created only after explicit final confirmation.
    db.commit()
    db.refresh(attendance_session)
    return attendance_session


@app.get(
    "/api/attendance/sessions",
    response_model=list[AttendanceSessionResponse],
)
def list_attendance_sessions(db: Session = Depends(get_db)):
    return (
        db.query(AttendanceSession)
        .order_by(
            AttendanceSession.session_date.desc(),
            AttendanceSession.start_time.desc(),
        )
        .all()
    )


@app.get("/api/attendance/records")
def list_attendance_records(
    session_id: int | None = None,
    class_name: str | None = None,
    session_date: DateValue | None = None,
    db: Session = Depends(get_db),
):
    query = (
        db.query(AttendanceRecord, Student, AttendanceSession)
        .join(Student, AttendanceRecord.student_id == Student.id)
        .join(
            AttendanceSession,
            AttendanceRecord.session_id == AttendanceSession.id,
        )
    )

    if session_id is not None:
        query = query.filter(AttendanceRecord.session_id == session_id)

    if class_name:
        query = query.filter(AttendanceSession.class_name == class_name)

    if session_date:
        query = query.filter(AttendanceSession.session_date == session_date)

    results = query.order_by(
        AttendanceSession.session_date.desc(),
        Student.roll_number,
    ).all()

    return [
        {
            "id": record.id,
            "session_id": record.session_id,
            "student_id": student.id,
            "roll_number": student.roll_number,
            "full_name": student.full_name,
            "class_name": attendance_session.class_name,
            "subject": attendance_session.subject,
            "session_date": attendance_session.session_date,
            "start_time": attendance_session.start_time,
            "end_time": attendance_session.end_time,
            "status": record.status,
            "source": record.source,
            "notes": record.notes,
        }
        for record, student, attendance_session in results
    ]


@app.put("/api/attendance/records/{record_id}")
def update_attendance_record(
    record_id: int,
    details: AttendanceRecordUpdate,
    db: Session = Depends(get_db),
):
    raise HTTPException(
        status_code=409,
        detail="Direct official attendance edits are disabled. Use the controlled review and finalization workflow.",
    )


@app.get("/api/attendance/summary")
def attendance_summary(
    session_id: int | None = None,
    db: Session = Depends(get_db),
):
    query = db.query(AttendanceRecord)

    if session_id is not None:
        query = query.filter(AttendanceRecord.session_id == session_id)

    records = query.all()

    return {
        "total": len(records),
        "present": sum(record.status == "Present" for record in records),
        "absent": sum(record.status == "Absent" for record in records),
        "pending_review": sum(
            record.status == "Pending Review" for record in records
        ),
    }

# --------------------------------------------------
# CLASS MANAGEMENT
# --------------------------------------------------

class CampusClassCreate(BaseModel):
    class_name: str = Field(min_length=1, max_length=50)
    department: str = Field(min_length=1, max_length=100)
    section: str = Field(min_length=1, max_length=30)
    academic_year: str = Field(min_length=1, max_length=20)


class CampusClassResponse(CampusClassCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


@app.post(
    "/api/classes",
    response_model=CampusClassResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_campus_class(
    details: CampusClassCreate,
    db: Session = Depends(get_db),
):
    class_name = details.class_name.strip()
    if db.query(CampusClass).filter(CampusClass.class_name == class_name).first():
        raise HTTPException(status_code=409, detail="This class already exists.")

    data = details.model_dump()
    data["class_name"] = class_name
    data["department"] = data["department"].strip()
    data["section"] = data["section"].strip()
    data["academic_year"] = data["academic_year"].strip()

    item = CampusClass(**data)
    db.add(item)
    try:
        db.commit()
        db.refresh(item)
    except Exception:
        db.rollback()
        raise HTTPException(status_code=409, detail="Could not create this class.")
    return item


@app.get("/api/classes", response_model=list[CampusClassResponse])
def list_campus_classes(db: Session = Depends(get_db)):
    return db.query(CampusClass).order_by(CampusClass.class_name).all()


# --------------------------------------------------
# WEEKLY TIMETABLE MANAGEMENT
# --------------------------------------------------

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class TimetableEntryCreate(BaseModel):
    class_name: str = Field(min_length=1, max_length=50)
    subject: str = Field(min_length=1, max_length=120)
    faculty_name: str = Field(min_length=1, max_length=120)
    room: str = Field(min_length=1, max_length=50)
    day_of_week: Literal[
        "Monday", "Tuesday", "Wednesday", "Thursday",
        "Friday", "Saturday", "Sunday"
    ]
    start_time: TimeValue
    end_time: TimeValue


class TimetableEntryResponse(TimetableEntryCreate):
    id: int
    model_config = ConfigDict(from_attributes=True)


@app.post(
    "/api/timetable",
    response_model=TimetableEntryResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_timetable_entry(
    details: TimetableEntryCreate,
    db: Session = Depends(get_db),
):
    if details.end_time <= details.start_time:
        raise HTTPException(status_code=422, detail="End time must be after start time.")

    if not db.query(CampusClass).filter(
        CampusClass.class_name == details.class_name
    ).first():
        raise HTTPException(
            status_code=404,
            detail="Class not found. Create the class first.",
        )

    # Do not schedule two sessions for the same class at overlapping times.
    entries = db.query(TimetableEntry).filter(
        TimetableEntry.class_name == details.class_name,
        TimetableEntry.day_of_week == details.day_of_week,
    ).all()

    for entry in entries:
        overlaps = (
            details.start_time < entry.end_time
            and details.end_time > entry.start_time
        )
        if overlaps:
            raise HTTPException(
                status_code=409,
                detail=f"Schedule conflicts with {entry.subject} "
                       f"({entry.start_time.strftime('%H:%M')}-"
                       f"{entry.end_time.strftime('%H:%M')}).",
            )

    # A faculty member or room cannot be assigned to two overlapping classes.
    all_entries = db.query(TimetableEntry).filter(
        TimetableEntry.day_of_week == details.day_of_week
    ).all()

    for entry in all_entries:
        overlaps = (
            details.start_time < entry.end_time
            and details.end_time > entry.start_time
        )
        same_faculty = entry.faculty_name.casefold() == details.faculty_name.strip().casefold()
        same_room = entry.room.casefold() == details.room.strip().casefold()

        if overlaps and (same_faculty or same_room):
            conflict = "faculty member" if same_faculty else "room"
            raise HTTPException(
                status_code=409,
                detail=f"Schedule conflict: this {conflict} is already assigned "
                       f"to {entry.class_name} ({entry.subject}).",
            )

    item = TimetableEntry(
        **{
            **details.model_dump(),
            "class_name": details.class_name.strip(),
            "subject": details.subject.strip(),
            "faculty_name": details.faculty_name.strip(),
            "room": details.room.strip(),
        }
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


@app.get("/api/timetable", response_model=list[TimetableEntryResponse])
def list_timetable_entries(
    class_name: str | None = None,
    day_of_week: str | None = None,
    db: Session = Depends(get_db),
):
    query = db.query(TimetableEntry)

    if class_name:
        query = query.filter(TimetableEntry.class_name == class_name)

    if day_of_week:
        if day_of_week not in WEEKDAYS:
            raise HTTPException(
                status_code=422,
                detail="day_of_week must be a valid weekday name.",
            )
        query = query.filter(TimetableEntry.day_of_week == day_of_week)

    return query.order_by(
        TimetableEntry.day_of_week,
        TimetableEntry.start_time,
    ).all()


@app.delete("/api/timetable/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_timetable_entry(
    entry_id: int,
    db: Session = Depends(get_db),
):
    item = db.query(TimetableEntry).filter(TimetableEntry.id == entry_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Timetable entry not found.")
    db.delete(item)
    db.commit()


# --------------------------------------------------
# CAMPUSIQ: MANUAL ATTENDANCE vs AI COMPARISON
# --------------------------------------------------

class AIComparisonRequest(BaseModel):
    session_id: int
    ai_report_id: int = Field(gt=0)


class ManualAttendanceItem(BaseModel):
    student_id: int
    status: Literal["Present", "Absent"]
    notes: str | None = Field(default=None, max_length=500)


class ManualAttendanceSave(BaseModel):
    records: list[ManualAttendanceItem] = Field(min_length=1)


class AttendanceFinalizeRequest(BaseModel):
    confirm: bool
    notes: str | None = Field(default=None, max_length=500)


@app.get("/api/attendance/sessions/{session_id}/manual-attendance")
def get_manual_attendance(session_id: int, db: Session = Depends(get_db)):
    attendance_session = (
        db.query(AttendanceSession)
        .filter(AttendanceSession.id == session_id)
        .first()
    )
    if not attendance_session:
        raise HTTPException(status_code=404, detail="Attendance session not found")

    students = (
        db.query(Student)
        .filter(Student.class_name == attendance_session.class_name)
        .order_by(Student.roll_number)
        .all()
    )

    existing = {
        item.student_id: item
        for item in db.query(ManualAttendanceRecord)
        .filter(ManualAttendanceRecord.session_id == session_id)
        .all()
    }

    changed = False
    for student in students:
        if student.id not in existing:
            item = ManualAttendanceRecord(
                session_id=session_id,
                student_id=student.id,
                status="Pending Review",
            )
            db.add(item)
            existing[student.id] = item
            changed = True

    if changed:
        db.commit()

    return [
        {
            "id": existing[student.id].id,
            "session_id": session_id,
            "student_id": student.id,
            "roll_number": student.roll_number,
            "full_name": student.full_name,
            "class_name": student.class_name,
            "status": existing[student.id].status,
            "notes": existing[student.id].notes,
        }
        for student in students
    ]


@app.put("/api/attendance/sessions/{session_id}/manual-attendance")
def save_manual_attendance(
    session_id: int,
    details: ManualAttendanceSave,
    db: Session = Depends(get_db),
):
    attendance_session = (
        db.query(AttendanceSession)
        .filter(AttendanceSession.id == session_id)
        .first()
    )
    if not attendance_session:
        raise HTTPException(status_code=404, detail="Attendance session not found")

    if db.query(AttendanceFinalization).filter(
        AttendanceFinalization.session_id == session_id
    ).first():
        raise HTTPException(
            status_code=409,
            detail="This session is finalized. Manual attendance is locked.",
        )

    students = (
        db.query(Student)
        .filter(Student.class_name == attendance_session.class_name)
        .all()
    )
    roster_ids = {student.id for student in students}
    submitted_ids = [item.student_id for item in details.records]

    if len(submitted_ids) != len(set(submitted_ids)):
        raise HTTPException(status_code=422, detail="Duplicate student IDs were submitted")

    if set(submitted_ids) != roster_ids:
        raise HTTPException(
            status_code=422,
            detail="Submit exactly one attendance status for every student in this class.",
        )

    existing = {
        item.student_id: item
        for item in db.query(ManualAttendanceRecord)
        .filter(ManualAttendanceRecord.session_id == session_id)
        .all()
    }

    for item in details.records:
        record = existing.get(item.student_id)
        if record is None:
            record = ManualAttendanceRecord(
                session_id=session_id,
                student_id=item.student_id,
            )
            db.add(record)

        record.status = item.status
        record.notes = item.notes

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(status_code=500, detail="Could not save faculty attendance")

    return {
        "message": "Faculty attendance saved successfully",
        "session_id": session_id,
        "students_saved": len(details.records),
        "official_attendance_changed": False,
    }



@app.get("/api/attendance/sessions/{session_id}/finalization-preview")
def attendance_finalization_preview(
    session_id: int,
    db: Session = Depends(get_db),
):
    attendance_session = db.query(AttendanceSession).filter(
        AttendanceSession.id == session_id
    ).first()
    if not attendance_session:
        raise HTTPException(status_code=404, detail="Attendance session not found")

    students = db.query(Student).filter(
        Student.class_name == attendance_session.class_name
    ).order_by(Student.roll_number).all()

    manual = {
        row.student_id: row
        for row in db.query(ManualAttendanceRecord).filter(
            ManualAttendanceRecord.session_id == session_id
        ).all()
    }
    official = {
        row.student_id: row
        for row in db.query(AttendanceRecord).filter(
            AttendanceRecord.session_id == session_id
        ).all()
    }

    pending = []
    missing = []
    discrepancies = []
    present = 0
    absent = 0

    for student in students:
        faculty_record = manual.get(student.id)
        official_record = official.get(student.id)

        if faculty_record is None:
            missing.append(student.roll_number)
            continue

        if faculty_record.status == "Present":
            present += 1
        elif faculty_record.status == "Absent":
            absent += 1
        else:
            pending.append(student.roll_number)

        if official_record and faculty_record.status != official_record.status:
            discrepancies.append({
                "roll_number": student.roll_number,
                "official_status": official_record.status,
                "faculty_status": faculty_record.status,
            })

    finalization = db.query(AttendanceFinalization).filter(
        AttendanceFinalization.session_id == session_id
    ).first()

    return {
        "session_id": session_id,
        "class_name": attendance_session.class_name,
        "subject": attendance_session.subject,
        "session_date": attendance_session.session_date,
        "roster_count": len(students),
        "present_count": present,
        "absent_count": absent,
        "pending_roll_numbers": pending,
        "missing_manual_roll_numbers": missing,
        "existing_official_records": len(official),
        "official_discrepancies": discrepancies,
        "ready_to_finalize": (
            bool(students) and not pending and not missing and finalization is None
        ),
        "already_finalized": finalization is not None,
        "finalized_at": finalization.confirmed_at if finalization else None,
        "important_note": "Faculty attendance is the source for finalization. AI observations are supporting evidence only.",
    }


@app.post("/api/attendance/sessions/{session_id}/finalize")
def finalize_attendance(
    session_id: int,
    details: AttendanceFinalizeRequest,
    db: Session = Depends(get_db),
):
    if not details.confirm:
        raise HTTPException(
            status_code=400,
            detail="Explicit confirmation is required to finalize attendance.",
        )

    attendance_session = db.query(AttendanceSession).filter(
        AttendanceSession.id == session_id
    ).first()
    if not attendance_session:
        raise HTTPException(status_code=404, detail="Attendance session not found")

    if db.query(AttendanceFinalization).filter(
        AttendanceFinalization.session_id == session_id
    ).first():
        raise HTTPException(
            status_code=409,
            detail="Attendance has already been finalized for this session.",
        )

    students = db.query(Student).filter(
        Student.class_name == attendance_session.class_name
    ).all()
    if not students:
        raise HTTPException(status_code=422, detail="The class roster is empty.")

    manual = {
        row.student_id: row
        for row in db.query(ManualAttendanceRecord).filter(
            ManualAttendanceRecord.session_id == session_id
        ).all()
    }

    roster_ids = {student.id for student in students}
    if set(manual) != roster_ids:
        raise HTTPException(
            status_code=422,
            detail="Faculty attendance must contain exactly one record for every student.",
        )

    if any(manual[student.id].status not in ("Present", "Absent") for student in students):
        raise HTTPException(
            status_code=422,
            detail="Resolve every Pending Review status before finalization.",
        )

    official = {
        row.student_id: row
        for row in db.query(AttendanceRecord).filter(
            AttendanceRecord.session_id == session_id
        ).all()
    }

    present_count = sum(manual[student.id].status == "Present" for student in students)
    absent_count = len(students) - present_count

    try:
        finalization = AttendanceFinalization(
            session_id=session_id,
            confirmed_by="Unverified prototype user",
            roster_count=len(students),
            present_count=present_count,
            absent_count=absent_count,
        )
        db.add(finalization)
        db.flush()

        for student in students:
            faculty_record = manual[student.id]
            official_record = official.get(student.id)
            old_status = official_record.status if official_record else None

            if official_record is None:
                official_record = AttendanceRecord(
                    session_id=session_id,
                    student_id=student.id,
                )
                db.add(official_record)

            official_record.status = faculty_record.status
            official_record.source = "Faculty Manual"
            official_record.notes = faculty_record.notes

            db.add(AttendanceAuditLog(
                finalization_id=finalization.id,
                session_id=session_id,
                student_id=student.id,
                old_status=old_status,
                new_status=faculty_record.status,
                action="FINALIZED",
                source="Faculty Manual",
                actor_label="Unverified prototype user",
            ))

        db.commit()
        db.refresh(finalization)

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Finalization failed. The transaction was rolled back.",
        )

    return {
        "message": "Official attendance finalized successfully.",
        "session_id": session_id,
        "finalization_id": finalization.id,
        "roster_count": len(students),
        "present_count": present_count,
        "absent_count": absent_count,
        "confirmed_at": finalization.confirmed_at,
        "confirmed_by": finalization.confirmed_by,
        "note": "The prototype does not yet verify faculty identity.",
    }


@app.get("/api/attendance/sessions/{session_id}/audit")
def get_attendance_audit(
    session_id: int,
    db: Session = Depends(get_db),
):
    finalization = db.query(AttendanceFinalization).filter(
        AttendanceFinalization.session_id == session_id
    ).first()
    if not finalization:
        raise HTTPException(
            status_code=404,
            detail="No finalization audit exists for this session.",
        )

    rows = db.query(AttendanceAuditLog, Student).join(
        Student, AttendanceAuditLog.student_id == Student.id
    ).filter(
        AttendanceAuditLog.session_id == session_id
    ).order_by(Student.roll_number).all()

    return {
        "session_id": session_id,
        "finalization_id": finalization.id,
        "confirmed_at": finalization.confirmed_at,
        "confirmed_by": finalization.confirmed_by,
        "roster_count": finalization.roster_count,
        "present_count": finalization.present_count,
        "absent_count": finalization.absent_count,
        "records": [
            {
                "roll_number": student.roll_number,
                "full_name": student.full_name,
                "old_status": audit.old_status,
                "new_status": audit.new_status,
                "action": audit.action,
                "source": audit.source,
                "actor": audit.actor_label,
                "created_at": audit.created_at,
            }
            for audit, student in rows
        ],
    }


@app.post("/api/attendance/compare-ai")
def compare_manual_attendance_with_ai(
    details: AIComparisonRequest,
    db: Session = Depends(get_db),
):
    attendance_session = (
        db.query(AttendanceSession)
        .filter(AttendanceSession.id == details.session_id)
        .first()
    )

    if not attendance_session:
        raise HTTPException(status_code=404, detail="Attendance session not found")

    # Retrieve saved AI evidence directly from the AI service.
    report_url = "http://" + "127.0.0.1:8002" + f"/reports/{details.ai_report_id}"

    try:
        with urlopen(report_url, timeout=8) as response:
            saved_report = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        if exc.code == 404:
            raise HTTPException(
                status_code=404,
                detail="The requested saved AI report was not found.",
            )
        raise HTTPException(
            status_code=502,
            detail="The AI service could not retrieve the saved report.",
        )
    except (URLError, TimeoutError, json.JSONDecodeError, UnicodeDecodeError):
        raise HTTPException(
            status_code=503,
            detail="The AI service is unavailable or returned an invalid response.",
        )

    if not isinstance(saved_report, dict):
        raise HTTPException(status_code=502, detail="Invalid AI report response.")

    if saved_report.get("report_id") != details.ai_report_id:
        raise HTTPException(
            status_code=502,
            detail="The AI service returned a different report than requested.",
        )

    if (
        saved_report.get("class_name") != attendance_session.class_name
        or saved_report.get("subject") != attendance_session.subject
        or saved_report.get("session_date") != attendance_session.session_date.isoformat()
        or saved_report.get("start_time") != attendance_session.start_time.strftime("%H:%M")
        or saved_report.get("end_time") != attendance_session.end_time.strftime("%H:%M")
    ):
        raise HTTPException(
            status_code=409,
            detail="Saved AI report details do not match the selected attendance session.",
        )

    report_data = saved_report.get("report")
    checkpoints = report_data.get("checkpoints") if isinstance(report_data, dict) else None

    if not isinstance(checkpoints, list) or len(checkpoints) != 3:
        raise HTTPException(
            status_code=502,
            detail="The saved AI report does not contain exactly three checkpoints.",
        )

    validated_checkpoints = []
    previous_seconds = -1.0

    try:
        for checkpoint in checkpoints:
            if not isinstance(checkpoint, dict):
                raise ValueError("Invalid checkpoint.")

            seconds = float(checkpoint["timestamp_seconds"])
            faces_detected = int(checkpoint["faces_detected"])
            unidentified_faces = int(checkpoint["unidentified_faces"])
            recognized_students = checkpoint["recognized_students"]

            if (
                seconds < 0
                or seconds != seconds
                or seconds == float("inf")
                or seconds <= previous_seconds
                or faces_detected < 0
                or unidentified_faces < 0
                or unidentified_faces > faces_detected
                or not isinstance(recognized_students, list)
            ):
                raise ValueError("Invalid checkpoint values.")

            recognized_rolls = set()

            for student in recognized_students:
                if not isinstance(student, dict):
                    raise ValueError("Invalid recognized student.")

                roll_number = student.get("roll_number")

                if not isinstance(roll_number, str) or not roll_number.strip():
                    raise ValueError("Invalid recognized student identity.")

                recognized_rolls.add(roll_number.strip())

            validated_checkpoints.append({
                "seconds": seconds,
                "faces_detected": faces_detected,
                "unidentified_faces": unidentified_faces,
                "recognized_roll_numbers": recognized_rolls,
            })

            previous_seconds = seconds

    except (KeyError, TypeError, ValueError, OverflowError):
        raise HTTPException(
            status_code=502,
            detail="The saved AI report contains invalid checkpoint evidence.",
        )

    records = (
        db.query(ManualAttendanceRecord, Student)
        .join(Student, ManualAttendanceRecord.student_id == Student.id)
        .filter(ManualAttendanceRecord.session_id == attendance_session.id)
        .all()
    )

    students = (
        db.query(Student)
        .filter(Student.class_name == attendance_session.class_name)
        .all()
    )

    if not students:
        raise HTTPException(status_code=404, detail="No students found for this class")

    roster = {student.roll_number for student in students}

    manual_by_roll = {
        student.roll_number: record.status
        for record, student in records
    }

    manual_present = {
        roll for roll, value in manual_by_roll.items() if value == "Present"
    }

    manual_absent = {
        roll for roll, value in manual_by_roll.items() if value == "Absent"
    }

    pending = roster - manual_present - manual_absent

    checkpoint_results = []
    all_recognized = set()

    for checkpoint in validated_checkpoints:
        recognized = checkpoint["recognized_roll_numbers"]
        recognized_in_roster = recognized & roster
        unknown_roll_numbers = recognized - roster

        all_recognized.update(recognized_in_roster)

        checkpoint_results.append({
            "seconds": checkpoint["seconds"],
            "faces_detected": checkpoint["faces_detected"],
            "unidentified_faces": checkpoint["unidentified_faces"],
            "recognized_students": len(recognized_in_roster),
            "manual_present_confirmed_by_ai": sorted(
                manual_present & recognized_in_roster
            ),
            "manual_present_not_recognized": sorted(
                manual_present - recognized_in_roster
            ),
            "manual_absent_but_recognized_review": sorted(
                manual_absent & recognized_in_roster
            ),
            "pending_students_recognized": sorted(
                pending & recognized_in_roster
            ),
            "recognized_roll_numbers_outside_class": sorted(
                unknown_roll_numbers
            ),
        })

    return {
        "session_id": attendance_session.id,
        "ai_report_id": saved_report["report_id"],
        "ai_report_created_at": saved_report.get("created_at"),
        "class_name": attendance_session.class_name,
        "subject": attendance_session.subject,
        "session_date": attendance_session.session_date.isoformat(),
        "roster_size": len(roster),
        "manual_attendance": {
            "present": len(manual_present),
            "absent": len(manual_absent),
            "pending_review": len(pending),
        },
        "unique_roster_students_recognized_across_checkpoints": len(all_recognized),
        "roster_students_not_recognized_across_checkpoints": sorted(
            roster - all_recognized
        ),
        "checkpoints": checkpoint_results,
        "important_note": (
            "AI non-recognition is not proof of absence. "
            "Discrepancies require human review. No attendance records were changed."
        ),
    }
