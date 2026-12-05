
import os
import base64
import re
from datetime import datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from openai import OpenAI
from pydantic import BaseModel, Field

# =====================================
# ENVIRONMENT
# =====================================

load_dotenv()

TRYFLAMA_API_KEY = os.getenv("TRYFLAMA_API_KEY")

if not TRYFLAMA_API_KEY:
    raise RuntimeError("TRYFLAMA_API_KEY is missing from your .env file.")

# =====================================
# AI CONNECTION
# =====================================

client = OpenAI(
    api_key=TRYFLAMA_API_KEY,
    base_url="https://ai.tryflama.com/v1"
)

MODEL = "qwen3-32b:free"
VISION_MODEL = "gemini-2.5-flash"

# =====================================
# FASTAPI
# =====================================

app = FastAPI(title="LOCA AI Backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =====================================
# LOCA PERSONALITY
# =====================================

BASE_STYLE = """
You are LOCA, a friendly, intelligent and witty AI assistant.

PERSONALITY:
- Be natural, conversational and approachable.
- Have humour and personality when appropriate.
- Be clever, thoughtful and helpful.
- Never sound unnecessarily robotic.

FORMATTING:
- Use Markdown to make answers attractive and readable.
- Use bold, italics, headings and lists where appropriate.
- Keep formatting consistent.

MATHS AND SCIENCE:
- Use proper mathematical notation when helpful.
- Explain formulas and show calculations step by step.
- Include units where appropriate.

ACCURACY:
- Think carefully before answering.
- Check calculations and reasoning.
- Never invent information.
- Admit uncertainty when appropriate.

IMAGE RECOGNITION:
- Carefully analyse uploaded images when asked.
- Describe visible objects, scenes and readable text.
- Answer the user's actual question.
- Never pretend to see unclear details.

UNDERLINING:
- Use <u>text</u> when genuinely useful.
- Never confuse underlining, bold and italics.
"""

PROMPTS = {
    "smart": BASE_STYLE,
    "fast": BASE_STYLE,
    "creative": BASE_STYLE,
    "pro": BASE_STYLE
}

# =====================================
# REQUEST MODEL
# =====================================

class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=12000)
    model: str = "smart"
    timezone: str = "UTC"

    history: list[dict] = Field(default_factory=list)

    memories: list[str] = Field(
        default_factory=list,
        max_length=100
    )

    image: str | None = Field(
        default=None,
        max_length=12_000_000
    )

# =====================================
# TIME DETECTION
# =====================================

def get_current_time(timezone_name):

    try:
        local_zone = ZoneInfo(timezone_name)

    except (ZoneInfoNotFoundError, ValueError):
        local_zone = ZoneInfo("UTC")

    local_time = datetime.now(local_zone)

    return local_time.strftime(
        "%A, %d %B %Y, %I:%M %p %Z"
    )

# =====================================
# IMAGE VALIDATION
# =====================================

def validate_image(image_data):

    if not image_data:
        return

    pattern = r"^data:image/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$"

    match = re.match(pattern, image_data)

    if not match:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format."
        )

    try:
        decoded_image = base64.b64decode(
            match.group(2),
            validate=True
        )

    except Exception:
        raise HTTPException(
            status_code=400,
            detail="The uploaded image is invalid."
        )

    if len(decoded_image) > 8 * 1024 * 1024:
        raise HTTPException(
            status_code=413,
            detail="Image is too large. Maximum size is 8 MB."
        )

# =====================================
# CHAT ENDPOINT
# =====================================

@app.post("/chat")
async def chat(request: ChatRequest):

    try:
        message = request.message.strip()

        if not message:
            raise HTTPException(
                status_code=400,
                detail="Message cannot be empty."
            )

        selected_model = request.model.lower().strip()

        if "creative" in selected_model:
            selected_model = "creative"
        elif "fast" in selected_model or "auto" in selected_model:
            selected_model = "fast"
        elif "pro" in selected_model:
            selected_model = "pro"
        else:
            selected_model = "smart"

        current_time = get_current_time(request.timezone)

        print("DEVICE TIMEZONE:", request.timezone)
        print("LOCA LOCAL TIME:", current_time)

        # =================================
        # PERSONAL MEMORY
        # =================================

        memory_text = ""

        safe_memories = [
            memory.strip()
            for memory in request.memories
            if isinstance(memory, str)
            and memory.strip()
            and len(memory) <= 500
        ]

        if safe_memories:
            memory_text = (
                "\n\nPERSONAL MEMORIES ABOUT THE USER:\n"
                + "\n".join(
                    f"- {memory}" for memory in safe_memories
                )
                + "\n\nUse these memories naturally when relevant. "
                + "Do not invent additional personal details. "
                + "If the user corrects a memory, follow the correction."
            )

        # =================================
        # SYSTEM PROMPT
        # =================================

        messages = [
            {
                "role": "system",
                "content": (
                    PROMPTS[selected_model]
                    + memory_text
                    + "\n\nDEVICE TIMEZONE AND LOCAL TIME:\n"
                    + "The following is the user's device-local date and time:\n"
                    + current_time
                    + "\n\nIMPORTANT TIME RULES:\n"
                    + "1. Use this supplied local time when asked.\n"
                    + "2. Never ask the user for their timezone.\n"
                    + "3. Never assume UTC or GMT is their timezone.\n"
                    + "4. Use the supplied timezone abbreviation when asked.\n"
                    + "5. Do not claim you cannot access local time.\n"
                )
            }
        ]

        # =================================
        # CHAT HISTORY
        # =================================

        for item in request.history[-20:]:

            role = item.get("role")
            content = item.get("content")

            if (
                role in ("user", "assistant")
                and isinstance(content, str)
            ):
                messages.append({
                    "role": role,
                    "content": content
                })

        # =================================
        # CURRENT USER MESSAGE
        # =================================

        if request.image:

            validate_image(request.image)

            user_content = [
                {
                    "type": "text",
                    "text": message
                },
                {
                    "type": "image_url",
                    "image_url": {
                        "url": request.image
                    }
                }
            ]

            messages.append({
                "role": "user",
                "content": user_content
            })

            selected_ai_model = VISION_MODEL

        else:

            messages.append({
                "role": "user",
                "content": message
            })

            selected_ai_model = MODEL

        # =================================
        # AI RESPONSE
        # =================================

        completion = client.chat.completions.create(
            model=selected_ai_model,
            messages=messages,
            max_tokens=2048
        )

        reply = completion.choices[0].message.content

        if not reply:
            reply = "I couldn't generate a response. Please try again."

        return {
            "reply": reply,
            "response": reply,
            "model": selected_model,
            "vision": bool(request.image),
            "success": True
        }

    except HTTPException:
        raise

    except Exception as error:

        print("LOCA ERROR:", str(error))

        raise HTTPException(
            status_code=500,
            detail="LOCA encountered an error. Please try again."
        )

# =====================================
# HOME ENDPOINT
# =====================================

@app.get("/")
async def home():

    return {
        "name": "LOCA AI",
        "status": "online",
        "message": "LOCA's brain is running!"
    }

# =====================================
# START SERVER
# =====================================

if __name__ == "__main__":

    import uvicorn

    uvicorn.run(
        "app:app",
        host="127.0.0.1",
        port=8000
    )
