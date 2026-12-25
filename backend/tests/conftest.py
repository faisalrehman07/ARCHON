import os, tempfile
os.environ["DATABASE_URL"] = f"sqlite:///{tempfile.mkdtemp()}/test.db"
os.environ["SECRET_KEY"] = "test-secret-key-at-least-32-bytes-long!!"
os.environ["SEED_DEMO"] = "false"
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.ratelimit import clear_rate_limits

@pytest.fixture(scope="session")
def client():
    with TestClient(app) as c:
        yield c

@pytest.fixture(autouse=True)
def _reset_limits():
    clear_rate_limits()
    yield
    clear_rate_limits()

_counter = [0]
def make_user(client, password="Password123"):
    _counter[0] += 1
    email = f"user{_counter[0]}@example.com"
    r = client.post("/auth/register", json={"name": f"User {_counter[0]}", "email": email, "password": password})
    assert r.status_code == 201, r.text
    data = r.json()
    return {"email": email, "password": password, "token": data["token"],
            "headers": {"Authorization": f"Bearer {data['token']}"}, "user": data["user"]}
