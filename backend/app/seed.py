"""Seed/demo account: demo@archon.app / Demo@1234 (documented in README).
Creates a fully generated 30x40 ft 3BHK duplex demo project with a saved
blueprint version. Idempotent."""
import copy
from sqlalchemy.orm import Session
from .auth import hash_password
from .engines import run_all
from .models import User, Project, Version, AuditLog
from .schemas import default_spec

DEMO_EMAIL, DEMO_PASSWORD = "demo@archon.app", "Demo@1234"

def seed_demo(db: Session) -> dict:
    user = db.query(User).filter(User.email == DEMO_EMAIL).first()
    if not user:
        user = User(name="Demo Architect", email=DEMO_EMAIL,
                    password_hash=hash_password(DEMO_PASSWORD))
        db.add(user); db.commit(); db.refresh(user)
    project = db.query(Project).filter(Project.owner_id == user.id,
                                       Project.name == "Demo — 30x40 Modern Duplex").first()
    if not project:
        spec = default_spec()
        project = Project(owner_id=user.id, name="Demo — 30x40 Modern Duplex",
                          client_name="Demo Client", location="Bengaluru",
                          status="Blueprint Generated", spec=copy.deepcopy(spec))
        db.add(project); db.commit(); db.refresh(project)
        result = run_all(spec, "balanced")
        db.add(Version(project_id=project.id, label="v1 · balanced", variant="balanced",
                       result=result,
                       summary={"total_area_sqft": result["plan"]["total_builtup_sqft"],
                                "est_cost": result["cost"]["grand_total"],
                                "room_count": sum(len(f["rooms"]) for f in result["plan"]["floors"])}))
        db.add(AuditLog(project_id=project.id, actor_id=user.id, actor_email=DEMO_EMAIL,
                        action="seed", detail="Demo project seeded with generated blueprint"))
        db.commit()
    return {"email": DEMO_EMAIL, "project_id": project.id}
