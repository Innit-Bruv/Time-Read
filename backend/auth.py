"""Auth middleware — validates INTERNAL_API_SECRET on all backend routes."""
import os
from secrets import compare_digest
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Security
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

load_dotenv()

security = HTTPBearer()

INTERNAL_API_SECRET = (os.getenv("INTERNAL_API_SECRET") or "dev-secret-change-me").strip()


async def verify_api_key(
    credentials: HTTPAuthorizationCredentials = Security(security),
) -> str:
    """Dependency that validates the Bearer token matches INTERNAL_API_SECRET."""
    if not compare_digest(credentials.credentials.encode(), INTERNAL_API_SECRET.encode()):
        raise HTTPException(status_code=401, detail="Invalid API key")
    return credentials.credentials
