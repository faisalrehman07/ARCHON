"""Run: python seed.py  -> creates demo@archon.app / Demo@1234 + demo project."""
from app.database import Base, engine, SessionLocal
from app.seed import seed_demo

if __name__ == "__main__":
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        print(seed_demo(db))
    finally:
        db.close()
