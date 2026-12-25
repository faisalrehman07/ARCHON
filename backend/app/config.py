import os, logging, json, sys

class JsonFormatter(logging.Formatter):
    def format(self, record):
        payload = {"level": record.levelname, "logger": record.name,
                   "message": record.getMessage(), "time": self.formatTime(record)}
        if hasattr(record, "extra_fields"):
            payload.update(record.extra_fields)
        return json.dumps(payload)

def setup_logging():
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger("archon")
    root.handlers = [handler]
    root.setLevel(os.getenv("LOG_LEVEL", "INFO"))
    root.propagate = False
    return root

logger = setup_logging()

def secret_key() -> str:
    key = os.getenv("SECRET_KEY", "")
    if not key or key == "change-me-in-production":
        logger.warning("SECRET_KEY not set to a secure value; using dev fallback. Set SECRET_KEY in production.")
        return key or "archon-dev-only-secret-change-in-production"
    return key

def cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000")
    return [o.strip() for o in raw.split(",") if o.strip()]
