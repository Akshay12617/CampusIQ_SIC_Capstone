from pydantic import BaseModel, Field

class ResearchResponse(BaseModel):
    topic: str = Field(description="Topic discussed")
    explanation: str = Field(description="Simple explanation")
    key_points: list[str] = Field(description="Important learning points")
    conclusion: str = Field(description="Short conclusion")
    encouragement: str = Field(description="Motivational message")




