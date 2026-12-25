import os, re
from datetime import datetime, timedelta, timezone
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from fastapi import Depends, HTTPException, Header
from sqlalchemy.orm import Session
from .config import secret_key
from .database import get_db
from .models import User

_hasher = PasswordHasher()
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

def hash_password(pw: str) -> str:
    return _hasher.hash(pw)

def verify_password(pw: str, hashed: str) -> bool:
    try:
        return _hasher.verify(hashed, pw)
    except (VerifyMismatchError, InvalidHashError):
        return False

def make_token(user: User) -> str:
    exp = datetime.now(timezone.utc) + timedelta(days=int(os.getenv("JWT_EXPIRE_DAYS", "7")))
    return jwt.encode({"sub": user.id, "email": user.email, "exp": exp},
                      secret_key(), algorithm="HS256")

def current_user(authorization: str | None = Header(default=None),
                 db: Session = Depends(get_db)) -> User:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "Missing or invalid Authorization header")
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, secret_key(), algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "Invalid or expired token")
    user = db.get(User, payload.get("sub", ""))
    if not user:
        raise HTTPException(401, "User no longer exists")
    return user

def user_out(u: User) -> dict:
    return {"id": u.id, "name": u.name, "email": u.email}
