from pathlib import Path
import time
import pytest
from fastapi.testclient import TestClient

from pgsplit.api.auth import hash_password
from pgsplit.api.routes import create_api
from pgsplit.backup import snapshot, restore
from pgsplit.core.config import SplitterConfig
from pgsplit.storage import SQLiteStore

ORIGIN = "https://example.test"
HEADERS = {"Origin": ORIGIN, "X-Forwarded-Proto": "https"}
LOGIN = {"email": "owner@example.test", "password": "synthetic-password-123"}


@pytest.fixture
def production(tmp_path, monkeypatch):
    cfg = SplitterConfig.load(Path("config/hosted.yaml"))
    cfg.runtime_dir = tmp_path / "runtime"
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("ui")
    monkeypatch.setenv("PGSPLIT_MODE", "production")
    monkeypatch.setenv("PGSPLIT_DIST", str(tmp_path))
    monkeypatch.setenv("PGSPLIT_ORIGIN", ORIGIN)
    app = create_api(cfg)
    store = SQLiteStore(cfg.sqlite_path)
    store.create_user("owner", "Owner", LOGIN["email"], hash_password(LOGIN["password"]))
    with TestClient(app, base_url=ORIGIN, headers=HEADERS) as client:
        yield client, store, cfg


def test_secure_session(production):
    client, store, cfg = production
    assert client.get("/ready").json()["status"] == "ready"
    assert client.post("/api/auth/register", json=LOGIN).status_code == 404
    assert client.post("/api/auth/login", json=LOGIN, headers={"origin":"https://other.test"}).status_code == 403
    response = client.post("/api/auth/login", json=LOGIN)
    assert response.json()["access_token"] == ""
    assert all(s in response.headers["set-cookie"].lower() for s in ("httponly", "secure", "samesite=strict"))
    assert client.get("/api/auth/me").status_code == 200
    assert client.post("/api/jobs/path", json={"dump_path":"a.sql"}).status_code == 403
    assert client.post("/api/auth/logout").status_code == 200
    assert client.get("/api/auth/me").status_code == 401
    client.post("/api/auth/login", json=LOGIN)
    store.reset_password("owner", hash_password("replacement password"))
    assert client.get("/api/auth/me").status_code == 401


def test_limits(production):
    client, store, cfg = production
    assert client.post("/api/jobs/upload", files={"file":("a.sql",b"a")}).status_code == 401
    client.post("/api/auth/login", json=LOGIN)
    assert client.post("/api/jobs/upload", files={"file":("a.sql",bytes(10))}).status_code == 400
    for i in range(10):
        store.create_job(str(i), "input.sql", user_id="owner")
    assert client.post("/api/jobs/upload", files={"file":("a.sql",b"a")}).status_code == 400
    for _ in range(9):
        client.post("/api/auth/login", json={})
    assert client.post("/api/auth/login", json=LOGIN).status_code == 429


def test_isolation_and_recovery(production, tmp_path):
    client, store, cfg = production
    client.post("/api/auth/login", json=LOGIN)
    key = client.post("/api/jobs/upload", files={"file":("a.sql",Path("tests/fixtures/restore.sql").read_bytes())}).json()["job_id"]
    url = "/api/jobs/" + key
    for _ in range(300):
        if client.get(url).json()["status"] == "completed":
            break
        time.sleep(.05)
    archive = client.get(url + "/download").raise_for_status().content
    other = dict(LOGIN, email="other@example.test")
    store.create_user("other", "Other", other["email"], hash_password(other["password"]))
    client.post("/api/auth/login", json=other)
    for suffix in ("", "/download", "/audit", "/restore-download", "/events", "/objects", "/tree", "/manifest"):
        assert client.get(url + suffix).status_code == 404
    assert client.delete(url).status_code == 404
    saved = tmp_path / "backup"
    snapshot(cfg.runtime_dir, saved)
    target = tmp_path / "recovered"
    restore(target, saved)
    assert next((target / "jobs" / key).glob("*.zip")).read_bytes() == archive
    with SQLiteStore(target / "pgsplit.db")._connect() as db:
        assert db.execute("SELECT COUNT(*) FROM sessions").fetchone()[0] == 0
    with pytest.raises(ValueError, match="empty"):
        restore(target, saved)
    (saved / "runtime" / "extra").write_text("tampered")
    with pytest.raises(ValueError, match="checksum"):
        restore(tmp_path / "other", saved)
