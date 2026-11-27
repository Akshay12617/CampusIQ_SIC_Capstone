
from sqlalchemy import (
    Column,
    Integer,
    String,
    Date,
    Time,
    DateTime,
    ForeignKey,
    UniqueConstraint,
    func,
)
from .database import Base


class Student(Base):
    __tablename__ = "students"

    id = Column(Integer, primary_key=True, index=True)
    roll_number = Column(String(30), unique=True, index=True, nullable=False)
    full_name = Column(String(120), nullable=False)
    email = Column(String(150), unique=True, index=True, nullable=True)
    department = Column(String(100), nullable=False)
    class_name = Column(String(50), nullable=False)


class AttendanceSession(Base):
    __tablename__ = "attendance_sessions"

    __table_args__ = (
        UniqueConstraint(
            "class_name",
            "session_date",
            "subject",
            "start_time",
            name="uq_attendance_session",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    class_name = Column(String(50), index=True, nullable=False)
    subject = Column(String(120), nullable=False)
    session_date = Column(Date, index=True, nullable=False)
    start_time = Column(Time, nullable=False)
    end_time = Column(Time, nullable=False)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)


class AttendanceRecord(Base):
    __tablename__ = "attendance_records"

    __table_args__ = (
        UniqueConstraint(
            "session_id",
            "student_id",
            name="uq_attendance_student_session",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(
        Integer,
        ForeignKey("attendance_sessions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    student_id = Column(
        Integer,
        ForeignKey("students.id"),
        index=True,
        nullable=False,
    )
    status = Column(String(20), default="Pending Review", nullable=False)
    source = Column(String(30), default="Manual", nullable=False)
    notes = Column(String(500), nullable=True)
    updated_at = Column(
        DateTime,
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


# --------------------------------------------------
# CLASS AND TIMETABLE MANAGEMENT
# --------------------------------------------------

class CampusClass(Base):
    __tablename__ = "campus_classes"

    id = Column(Integer, primary_key=True, index=True)
    class_name = Column(String(50), unique=True, index=True, nullable=False)
    department = Column(String(100), nullable=False)
    section = Column(String(30), nullable=False)
    academic_year = Column(String(20), nullable=False)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)


class TimetableEntry(Base):
    __tablename__ = "timetable_entries"

    id = Column(Integer, primary_key=True, index=True)
    class_name = Column(
        String(50),
        ForeignKey("campus_classes.class_name", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    subject = Column(String(120), nullable=False)
    faculty_name = Column(String(120), nullable=False)
    room = Column(String(50), nullable=False)
    day_of_week = Column(String(10), nullable=False)
    start_time = Column(Time, nullable=False)
    end_time = Column(Time, nullable=False)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)


class ManualAttendanceRecord(Base):
    __tablename__ = "manual_attendance_records"
    __table_args__ = (
        UniqueConstraint(
            "session_id",
            "student_id",
            name="uq_manual_attendance_student_session",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(
        Integer,
        ForeignKey("attendance_sessions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    student_id = Column(
        Integer,
        ForeignKey("students.id"),
        index=True,
        nullable=False,
    )
    status = Column(String(20), default="Pending Review", nullable=False)
    notes = Column(String(500), nullable=True)
    updated_at = Column(
        DateTime,
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class AttendanceFinalization(Base):
    __tablename__ = "attendance_finalizations"
    __table_args__ = (
        UniqueConstraint("session_id", name="uq_attendance_finalization_session"),
    )

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(
        Integer,
        ForeignKey("attendance_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    confirmed_at = Column(DateTime, server_default=func.now(), nullable=False)
    confirmed_by = Column(String(120), nullable=False)
    roster_count = Column(Integer, nullable=False)
    present_count = Column(Integer, nullable=False)
    absent_count = Column(Integer, nullable=False)


class AttendanceAuditLog(Base):
    __tablename__ = "attendance_audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    finalization_id = Column(
        Integer,
        ForeignKey("attendance_finalizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    session_id = Column(Integer, ForeignKey("attendance_sessions.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("students.id"), nullable=False)
    old_status = Column(String(20), nullable=True)
    new_status = Column(String(20), nullable=False)
    action = Column(String(40), nullable=False)
    source = Column(String(40), nullable=False)
    actor_label = Column(String(120), nullable=False)
    created_at = Column(DateTime, server_default=func.now(), nullable=False)
