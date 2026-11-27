from pydantic import BaseModel, Field
from typing import Literal

class EnrollRequest(BaseModel):
    roll_number: str = Field(min_length=1, max_length=30)
    image_paths: list[str] = Field(min_length=1, max_length=20)

class ProcessVideoRequest(BaseModel):
    video_path: str
    class_name: str
    subject: str
    session_date: str
    start_time: str
    end_time: str
    first_check_seconds: float = Field(ge=0)
    second_check_seconds: float = Field(ge=0)

class ReviewRequest(BaseModel):
    status: Literal["Present", "Absent", "Pending Review"]
    notes: str | None = Field(default=None, max_length=500)


class ProcessVideoThreeCheckpointsRequest(BaseModel):
    video_path: str = Field(min_length=1)
    class_name: str = Field(min_length=1, max_length=50)
    subject: str = Field(min_length=1, max_length=120)
    session_date: str = Field(min_length=10, max_length=10)
    start_time: str = Field(min_length=5, max_length=5)
    end_time: str = Field(min_length=5, max_length=5)
    checkpoint_seconds: list[float] = Field(
        min_length=3,
        max_length=3,
    )
