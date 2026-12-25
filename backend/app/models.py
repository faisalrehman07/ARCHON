import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, String, Text, DateTime, ForeignKey, JSON
from .database import Base

def _id(): return str(uuid.uuid4())
def _now(): return datetime.now(timezone.utc)

class User(Base):
    __tablename__ = "users"
    id = Column(String, primary_key=True, default=_id)
    name = Column(String(120), nullable=False)
    email = Column(String(254), unique=True, index=True, nullable=False)
    password_hash = Column(String(512), nullable=False)
    created_at = Column(DateTime(timezone=True), default=_now)

class Project(Base):
    __tablename__ = "projects"
    id = Column(String, primary_key=True, default=_id)
    owner_id = Column(String, ForeignKey("users.id"), index=True, nullable=False)
    name = Column(String(200), nullable=False)
    client_name = Column(String(200), default="")
    location = Column(String(200), default="")
    status = Column(String(60), default="Draft")
    spec = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=_now)
    updated_at = Column(DateTime(timezone=True), default=_now, onupdate=_now)

class Version(Base):
    __tablename__ = "project_versions"
    id = Column(String, primary_key=True, default=_id)
    project_id = Column(String, ForeignKey("projects.id"), index=True, nullable=False)
    label = Column(String(200), nullable=False)
    variant = Column(String(30), default="balanced")
    result = Column(JSON, nullable=False)
    summary = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=_now)

class Invite(Base):
    __tablename__ = "project_invites"
    id = Column(String, primary_key=True, default=_id)
    project_id = Column(String, ForeignKey("projects.id"), index=True, nullable=False)
    email = Column(String(254), index=True, nullable=False)
    role = Column(String(20), nullable=False)  # viewer | editor
    invited_by = Column(String, ForeignKey("users.id"))
    created_at = Column(DateTime(timezone=True), default=_now)

class Comment(Base):
    __tablename__ = "project_comments"
    id = Column(String, primary_key=True, default=_id)
    project_id = Column(String, ForeignKey("projects.id"), index=True, nullable=False)
    author_id = Column(String, ForeignKey("users.id"))
    author = Column(String(200), nullable=False)
    body = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=_now)

class AuditLog(Base):
    __tablename__ = "audit_logs"
    id = Column(String, primary_key=True, default=_id)
    project_id = Column(String, ForeignKey("projects.id"), index=True, nullable=False)
    actor_id = Column(String, nullable=True)
    actor_email = Column(String(254), default="")
    action = Column(String(60), nullable=False)
    detail = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=_now)
