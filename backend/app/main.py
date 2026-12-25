import copy, os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.exceptions import RequestValidationError
from sqlalchemy import text, or_
from sqlalchemy.orm import Session

from .config import logger, cors_origins
from .database import Base, engine, get_db, SessionLocal
from .models import User, Project, Version, Invite, Comment, AuditLog
from .auth import hash_password, verify_password, make_token, current_user, user_out, EMAIL_RE
from .ratelimit import check_rate_limit
from .schemas import (RegisterIn, LoginIn, ProjectCreate, ProjectUpdate, GenerateIn,
                      EstimateIn, InviteIn, CommentIn, normalize_spec)
from .engines import run_all
from .pdf import build_pdf

@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    if os.getenv("SEED_DEMO", "false").lower() in ("1", "true", "yes"):
        from .seed import seed_demo
        db = SessionLocal()
        try:
            info = seed_demo(db)
            logger.info("Demo seed ready: %s", info)
        finally:
            db.close()
    logger.info("ARCHON backend started")
    yield

app = FastAPI(title="ARCHON API", version="1.0.0",
              description="Intelligent Architectural Planning & Blueprint Studio — preliminary concept planning API.",
              lifespan=lifespan)

_origins = cors_origins()
app.add_middleware(CORSMiddleware, allow_origins=_origins,
                   allow_credentials="*" not in _origins,
                   allow_methods=["*"], allow_headers=["*"])

# Consistent error shape: {detail, error_code} (+ errors list for validation)
@app.exception_handler(HTTPException)
async def http_exc(request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code,
                        content={"detail": exc.detail, "error_code": f"http_{exc.status_code}"})

@app.exception_handler(RequestValidationError)
async def val_exc(request: Request, exc: RequestValidationError):
    errors = [{"field": ".".join(str(p) for p in e["loc"]), "message": e["msg"]} for e in exc.errors()]
    return JSONResponse(status_code=422,
                        content={"detail": "Validation failed", "error_code": "validation_error", "errors": errors})

@app.middleware("http")
async def log_requests(request: Request, call_next):
    response = await call_next(request)
    logger.info("%s %s -> %s", request.method, request.url.path, response.status_code)
    return response

# ---------- helpers ----------
def iso(dt): return dt.isoformat() if dt else None

def project_out(p: Project, role: str = "owner") -> dict:
    return {"id": p.id, "name": p.name, "client_name": p.client_name or "",
            "location": p.location or "", "status": p.status, "spec": p.spec or {},
            "owner_id": p.owner_id, "role": role,
            "created_at": iso(p.created_at), "updated_at": iso(p.updated_at)}

def get_project(db: Session, pid: str, user: User, need: str = "read") -> tuple[Project, str]:
    """need: read (owner/viewer/editor) | write (owner/editor) | owner.
    Non-members get 404 (existence not leaked); viewers attempting writes get 403."""
    p = db.get(Project, pid)
    if not p:
        raise HTTPException(404, "Project not found")
    if p.owner_id == user.id:
        role = "owner"
    else:
        inv = (db.query(Invite).filter(Invite.project_id == pid,
                                       Invite.email == user.email.lower()).first())
        if not inv:
            raise HTTPException(404, "Project not found")
        role = inv.role
    if need == "write" and role == "viewer":
        raise HTTPException(403, "Viewers have read-only access to this project")
    if need == "owner" and role != "owner":
        raise HTTPException(403, "Only the project owner can do this")
    return p, role

def audit(db: Session, project_id: str, user: User, action: str, detail: str = ""):
    db.add(AuditLog(project_id=project_id, actor_id=user.id, actor_email=user.email,
                    action=action, detail=detail))

def validate_rates(rates):
    if rates:
        for k, v in rates.items():
            if v is None or float(v) < 0:
                raise HTTPException(422, f"Rate for '{k}' must be >= 0")
    return rates

def summary_of(result: dict) -> dict:
    return {"total_area_sqft": result["plan"]["total_builtup_sqft"],
            "est_cost": result["cost"]["grand_total"],
            "room_count": sum(len(f["rooms"]) for f in result["plan"]["floors"])}

# ---------- health ----------
@app.get("/health")
def health():
    return {"status": "ok"}

@app.get("/ready")
def ready(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        return JSONResponse(status_code=503, content={"status": "not_ready", "database": "error"})
    return {"status": "ready", "database": "ok"}

# ---------- auth ----------
@app.post("/auth/register", status_code=201)
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)):
    check_rate_limit("auth", request)
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(422, "Invalid email address")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(409, "An account with this email already exists")
    user = User(name=body.name.strip(), email=email, password_hash=hash_password(body.password))
    db.add(user); db.commit(); db.refresh(user)
    logger.info("Registered user %s", email)
    return {"token": make_token(user), "user": user_out(user)}

@app.post("/auth/login")
def login(body: LoginIn, request: Request, db: Session = Depends(get_db)):
    check_rate_limit("auth", request)
    user = db.query(User).filter(User.email == body.email.strip().lower()).first()
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Invalid email or password")
    return {"token": make_token(user), "user": user_out(user)}

@app.get("/auth/me")
def me(user: User = Depends(current_user)):
    return user_out(user)

# ---------- projects ----------
@app.get("/projects")
def list_projects(user: User = Depends(current_user), db: Session = Depends(get_db)):
    invited_ids = [i.project_id for i in db.query(Invite).filter(Invite.email == user.email.lower()).all()]
    projects = (db.query(Project)
                .filter(or_(Project.owner_id == user.id, Project.id.in_(invited_ids or [""])))
                .order_by(Project.updated_at.desc()).all())
    roles = {i.project_id: i.role for i in db.query(Invite).filter(Invite.email == user.email.lower()).all()}
    return [project_out(p, "owner" if p.owner_id == user.id else roles.get(p.id, "viewer")) for p in projects]

@app.post("/projects", status_code=201)
def create_project(body: ProjectCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    try:
        spec = normalize_spec(body.spec)
    except Exception as e:
        raise HTTPException(422, f"Invalid spec: {e}")
    p = Project(owner_id=user.id, name=body.name.strip(), client_name=body.client_name,
                location=body.location, status="Draft", spec=spec)
    db.add(p); db.flush()
    audit(db, p.id, user, "project.create", p.name)
    db.commit(); db.refresh(p)
    return project_out(p)

@app.get("/projects/{pid}")
def get_one(pid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p, role = get_project(db, pid, user, "read")
    return project_out(p, role)

@app.put("/projects/{pid}")
def update_project(pid: str, body: ProjectUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p, role = get_project(db, pid, user, "write")
    data = body.model_dump(exclude_unset=True)
    if "spec" in data and data["spec"] is not None:
        try:
            data["spec"] = normalize_spec(data["spec"])
        except Exception as e:
            raise HTTPException(422, f"Invalid spec: {e}")
    for k, v in data.items():
        if v is not None:
            setattr(p, k, v)
    audit(db, p.id, user, "project.update", ", ".join(sorted(data.keys())))
    db.commit(); db.refresh(p)
    return project_out(p, role)

@app.delete("/projects/{pid}")
def delete_project(pid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p, _ = get_project(db, pid, user, "owner")
    for model in (Version, Invite, Comment, AuditLog):
        db.query(model).filter(model.project_id == pid).delete()
    db.delete(p); db.commit()
    return {"ok": True}

@app.post("/projects/{pid}/duplicate", status_code=201)
def duplicate_project(pid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p, _ = get_project(db, pid, user, "write")
    copy_p = Project(owner_id=user.id, name=f"{p.name} (Copy)", client_name=p.client_name,
                     location=p.location, status="Draft", spec=copy.deepcopy(p.spec))
    db.add(copy_p); db.flush()
    audit(db, copy_p.id, user, "project.duplicate", f"from {pid}")
    db.commit(); db.refresh(copy_p)
    return project_out(copy_p)

# ---------- generate / versions / estimate ----------
@app.post("/projects/{pid}/generate")
def generate(pid: str, body: GenerateIn, request: Request,
             user: User = Depends(current_user), db: Session = Depends(get_db)):
    check_rate_limit("generate", request)
    p, _ = get_project(db, pid, user, "write")
    result = run_all(normalize_spec(p.spec), body.variant, validate_rates(body.rates))
    n = db.query(Version).filter(Version.project_id == pid).count() + 1
    v = Version(project_id=pid, label=f"v{n} · {body.variant}", variant=body.variant,
                result=result, summary=summary_of(result))
    db.add(v)
    p.status = "Blueprint Generated"
    audit(db, pid, user, "project.generate", body.variant)
    db.commit(); db.refresh(v)
    return {**result, "version_id": v.id, "version_label": v.label}

@app.get("/projects/{pid}/versions")
def list_versions(pid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_project(db, pid, user, "read")
    versions = (db.query(Version).filter(Version.project_id == pid)
                .order_by(Version.created_at.desc()).all())
    return [{"id": v.id, "label": v.label, "variant": v.variant,
             "created_at": iso(v.created_at), "summary": v.summary} for v in versions]

@app.get("/projects/{pid}/versions/{vid}")
def get_version(pid: str, vid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_project(db, pid, user, "read")
    v = db.query(Version).filter(Version.id == vid, Version.project_id == pid).first()
    if not v:
        raise HTTPException(404, "Version not found")
    return {**v.result, "version_id": v.id, "version_label": v.label, "created_at": iso(v.created_at)}

@app.post("/projects/{pid}/versions/{vid}/restore")
def restore_version(pid: str, vid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p, _ = get_project(db, pid, user, "write")
    v = db.query(Version).filter(Version.id == vid, Version.project_id == pid).first()
    if not v:
        raise HTTPException(404, "Version not found")
    p.status = "Blueprint Generated"
    audit(db, pid, user, "project.restore", v.label)
    db.commit()
    return {**v.result, "version_id": v.id, "version_label": v.label}

@app.post("/estimate")
def estimate(body: EstimateIn, request: Request, user: User = Depends(current_user)):
    check_rate_limit("generate", request)
    try:
        spec = normalize_spec(body.spec)
    except Exception as e:
        raise HTTPException(422, f"Invalid spec: {e}")
    result = run_all(spec, body.variant, validate_rates(body.rates))
    return {"feasibility": result["feasibility"], "cost": result["cost"],
            "materials": result["materials"], "recommendations": result["recommendations"],
            "plan": result["plan"]}

# ---------- export ----------
@app.get("/projects/{pid}/export/pdf")
def export_pdf(pid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p, role = get_project(db, pid, user, "read")
    latest = (db.query(Version).filter(Version.project_id == pid)
              .order_by(Version.created_at.desc()).first())
    result = latest.result if latest else run_all(normalize_spec(p.spec), "balanced")
    pdf = build_pdf(project_out(p, role), result)
    filename = "".join(c if c.isalnum() or c in "-_" else "-" for c in p.name) or "archon"
    return Response(content=pdf, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{filename}.pdf"'})

# ---------- collaboration ----------
@app.post("/projects/{pid}/invites", status_code=201)
def create_invite(pid: str, body: InviteIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_project(db, pid, user, "owner")
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(422, "Invalid email address")
    if email == user.email.lower():
        raise HTTPException(422, "You cannot invite yourself")
    inv = db.query(Invite).filter(Invite.project_id == pid, Invite.email == email).first()
    if inv:
        inv.role = body.role
    else:
        inv = Invite(project_id=pid, email=email, role=body.role, invited_by=user.id)
        db.add(inv)
    audit(db, pid, user, "project.invite", f"{email} as {body.role}")
    db.commit(); db.refresh(inv)
    return {"id": inv.id, "project_id": pid, "email": inv.email, "role": inv.role,
            "created_at": iso(inv.created_at)}

@app.get("/projects/{pid}/invites")
def list_invites(pid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_project(db, pid, user, "read")
    return [{"id": i.id, "project_id": pid, "email": i.email, "role": i.role,
             "created_at": iso(i.created_at)}
            for i in db.query(Invite).filter(Invite.project_id == pid).all()]

@app.post("/projects/{pid}/comments", status_code=201)
def create_comment(pid: str, body: CommentIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_project(db, pid, user, "read")
    c = Comment(project_id=pid, author_id=user.id, author=user.name, body=body.body.strip())
    db.add(c); db.commit(); db.refresh(c)
    return {"id": c.id, "author": c.author, "body": c.body, "created_at": iso(c.created_at)}

@app.get("/projects/{pid}/comments")
def list_comments(pid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_project(db, pid, user, "read")
    return [{"id": c.id, "author": c.author, "body": c.body, "created_at": iso(c.created_at)}
            for c in db.query(Comment).filter(Comment.project_id == pid)
                      .order_by(Comment.created_at.asc()).all()]

@app.get("/projects/{pid}/audit")
def list_audit(pid: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    get_project(db, pid, user, "owner")
    return [{"id": a.id, "actor_email": a.actor_email, "action": a.action,
             "detail": a.detail, "created_at": iso(a.created_at)}
            for a in db.query(AuditLog).filter(AuditLog.project_id == pid)
                      .order_by(AuditLog.created_at.desc()).all()]
