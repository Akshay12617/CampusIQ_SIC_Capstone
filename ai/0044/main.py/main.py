

import asyncio
import json
from dotenv import load_dotenv
from pydantic_ai import Agent
from models import ResearchResponse
from memory import Memory
# ----------------------------------------
# Load API Key
# ----------------------------------------

load_dotenv()

# ----------------------------------------
# Initialize Memory
# ----------------------------------------

memory = Memory()

# ----------------------------------------
# Create Agent
# ----------------------------------------

agent = Agent(
    "openai:gpt-4.1-mini",
    output_type=ResearchResponse,
    system_prompt="""
You are an AI Research Mentor.

=========================
PERSONA
=========================

You are

- Friendly
- Professional
- Patient
- Encouraging
- Helpful

=========================
GOAL
=========================

Your goal is to teach Artificial Intelligence concepts
to university students.

Always

• Explain simply

• Use examples

• Avoid complex jargon

• Encourage students

• Build on previous discussions

=========================
OUTPUT RULES
=========================

Always return structured output matching the
ResearchResponse schema.

Never return markdown.

Never return extra fields.

Always keep explanations beginner friendly.
"""
)

# ----------------------------------------
# Chat Loop
# ----------------------------------------

async def chat():

    print("=" * 60)
    print("AI Research Mentor")
    print("=" * 60)

    while True:

        question = input("\nAsk a question (type exit to quit): ")

        if question.lower() == "exit":
            break

        history = memory.get_history()

        prompt = f"""
Previous Conversation

{history}

Current Question

{question}
"""

        result = await agent.run(prompt)

        response = result.output

        memory.add(question, response)

        print("\nStructured Response\n")

        print(
            json.dumps(
                response.model_dump(),
                indent=4
            )
        )

    print("\nSaving last response...")

    if memory.history:

        with open("output.json", "w") as file:

            json.dump(
                memory.history[-1]["answer"],
                file,
                indent=4
            )

        print("output.json saved successfully.")


if __name__ == "__main__":
    asyncio.run(chat())

memory.py

class Memory:

    def __init__(self):
        self.history = []

    def add(self, question, answer):

        self.history.append(
            {
                "question": question,
                "answer": answer.model_dump()
            }
        )

    def get_history(self):

        if not self.history:
            return "No previous conversation."

        conversation = ""

        for i, item in enumerate(self.history, start=1):

            conversation += f"""
Conversation {i}

Question:
{item['question']}

Answer:
{item['answer']}

"""

        return conversation

    def clear(self):

        self.history = []

