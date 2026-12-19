"""
backend/core/deps.py
Shared FastAPI dependencies across all API routers.
"""
from fastapi import Request, HTTPException

def get_user_id(request: Request = None) -> str:
    """Extract authenticated user_id set by auth middleware, falling back to 'default_user'."""
    if not request:
        return "default_user"
    return getattr(request.state, "user_id", None) or "default_user"

def require_user_id(request: Request = None) -> str:
    """Return the authenticated user_id, rejecting anonymous requests with 401."""
    user_id = getattr(request.state, "user_id", None) if request else None
    if not user_id:
        raise HTTPException(status_code=401, detail="Not authenticated")
    return user_id

def get_optional_user_id(request: Request = None) -> str:
    """Extract user_id if present, falling back to 'default_user'."""
    if not request:
        return "default_user"
    return getattr(request.state, "user_id", None) or "default_user"
