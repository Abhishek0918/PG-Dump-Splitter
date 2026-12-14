from __future__ import annotations

from fastapi.testclient import TestClient

from pgsplit.api.routes import create_api
from pgsplit.core.config import SplitterConfig


def _client(tmp_path):
    return TestClient(create_api(SplitterConfig(runtime_dir=tmp_path / "runtime")))


def test_auth_register_login_me_and_logout(tmp_path) -> None:
    client = _client(tmp_path)

    register = client.post(
        "/api/auth/register",
        json={"name": "Abhishek", "email": "ab@example.com", "password": "StrongPass123"},
    )
    assert register.status_code == 200
    token = register.json()["access_token"]
    assert register.json()["user"]["email"] == "ab@example.com"

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["name"] == "Abhishek"

    client.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401

    login = client.post(
        "/api/auth/login",
        json={"email": "ab@example.com", "password": "StrongPass123", "remember_me": True},
    )
    assert login.status_code == 200
    assert login.json()["token_type"] == "bearer"


def test_auth_rejects_duplicate_email_and_bad_password(tmp_path) -> None:
    client = _client(tmp_path)
    payload = {"name": "User", "email": "dupe@example.com", "password": "StrongPass123"}

    assert client.post("/api/auth/register", json=payload).status_code == 200
    assert client.post("/api/auth/register", json=payload).status_code == 409
    assert client.post("/api/auth/login", json={"email": payload["email"], "password": "wrong"}).status_code == 401


def test_jobs_api_requires_authentication(tmp_path) -> None:
    client = _client(tmp_path)

    response = client.get("/api/jobs")

    assert response.status_code == 401


def test_jobs_are_scoped_by_user(tmp_path) -> None:
    from pgsplit.storage import SQLiteStore

    store = SQLiteStore(tmp_path / "runtime" / "pgsplit.sqlite3")
    user_one = store.create_user("u1", "One", "one@example.com", "hash")
    user_two = store.create_user("u2", "Two", "two@example.com", "hash")
    store.create_job("job-one", "one.sql", user_id=user_one.user_id)
    store.create_job("job-two", "two.sql", user_id=user_two.user_id)

    assert [job.job_id for job in store.list_jobs(user_id=user_one.user_id)] == ["job-one"]
    assert store.get_job("job-two", user_id=user_one.user_id) is None
    assert store.get_job("job-two", user_id=user_two.user_id) is not None


def test_delete_job_and_user_scoping(tmp_path) -> None:
    from pgsplit.storage import SQLiteStore

    store = SQLiteStore(tmp_path / "runtime" / "pgsplit.sqlite3")
    user_one = store.create_user("u1", "One", "one@example.com", "hash")
    user_two = store.create_user("u2", "Two", "two@example.com", "hash")

    store.create_job("job-1", "one.sql", user_id=user_one.user_id)
    store.create_job("job-2", "two.sql", user_id=user_two.user_id)

    # User two cannot delete User one's job
    assert not store.delete_job("job-1", user_id=user_two.user_id)
    assert store.get_job("job-1", user_id=user_one.user_id) is not None

    # User one can delete their own job
    assert store.delete_job("job-1", user_id=user_one.user_id)
    assert store.get_job("job-1", user_id=user_one.user_id) is None

    # Deleting non-existent job returns False
    assert not store.delete_job("non-existent", user_id=user_one.user_id)


def test_delete_job_api_endpoint(tmp_path) -> None:
    client = _client(tmp_path)

    # Register users
    reg1 = client.post("/api/auth/register", json={"name": "Alice", "email": "alice@example.com", "password": "PassWord123"})
    token1 = reg1.json()["access_token"]

    reg2 = client.post("/api/auth/register", json={"name": "Bob", "email": "bob@example.com", "password": "PassWord123"})
    token2 = reg2.json()["access_token"]

    # Submit job for Alice
    sql_file = tmp_path / "sample.sql"
    sql_file.write_text("CREATE TABLE t1 (id int);", encoding="utf-8")
    job_res = client.post("/api/jobs/path", json={"dump_path": str(sql_file)}, headers={"Authorization": f"Bearer {token1}"})
    job_id = job_res.json()["job_id"]

    # Unauthenticated delete fails with 401
    assert client.delete(f"/api/jobs/{job_id}").status_code == 401

    # Bob cannot delete Alice's job -> 404
    assert client.delete(f"/api/jobs/{job_id}", headers={"Authorization": f"Bearer {token2}"}).status_code == 404

    # A real worker runs concurrently. Delete only after it has finished.
    import time
    for _ in range(250):
        state = client.get(f"/api/jobs/{job_id}", headers={"Authorization": f"Bearer {token1}"}).json()
        if state["status"] == "completed":
            break
        time.sleep(0.02)
    assert state["status"] == "completed"
    # Alice deletes her own job -> 204
    del_res = client.delete(f"/api/jobs/{job_id}", headers={"Authorization": f"Bearer {token1}"})
    assert del_res.status_code == 204
    assert sql_file.exists()

    # Deleting again -> 404
    assert client.delete(f"/api/jobs/{job_id}", headers={"Authorization": f"Bearer {token1}"}).status_code == 404


def test_sqlite_indexes_created(tmp_path) -> None:
    from pgsplit.storage import SQLiteStore
    import sqlite3

    db_path = tmp_path / "runtime" / "pgsplit.sqlite3"
    _ = SQLiteStore(db_path)

    with sqlite3.connect(db_path) as conn:
        indexes = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='index'").fetchall()}
        assert "idx_jobs_user_id" in indexes
        assert "idx_jobs_status" in indexes
        assert "idx_jobs_created_at" in indexes
        assert "idx_jobs_user_created" in indexes
