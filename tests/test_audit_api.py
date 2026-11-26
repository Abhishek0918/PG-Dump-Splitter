from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from pgsplit.api.routes import create_api
from pgsplit.core.config import SplitterConfig
from pgsplit.models.metadata import DumpObject
from pgsplit.models.object_types import ObjectType
from pgsplit.storage import SQLiteStore


def _register(client: TestClient, email: str) -> tuple[str, str]:
    response = client.post(
        "/api/auth/register",
        json={"name": "Audit User", "email": email, "password": "Password123"},
    )
    assert response.status_code == 200
    payload = response.json()
    return payload["access_token"], payload["user"]["user_id"]


def _completed_job(store: SQLiteStore, runtime_dir: Path, job_id: str, user_id: str) -> None:
    output_dir = runtime_dir / "jobs" / job_id / "output"
    table_path = output_dir / "schemas" / "public" / "tables" / "events.sql"
    table_path.parent.mkdir(parents=True, exist_ok=True)
    table_path.write_text("CREATE TABLE public.events (event_name text);", encoding="utf-8")
    store.create_job(job_id, f"{job_id}.sql", user_id=user_id)
    store.replace_objects(
        job_id,
        [
            DumpObject(
                object_id="public.events",
                object_type=ObjectType.TABLE,
                schema="public",
                name="events",
                statement="CREATE TABLE public.events (event_name text);",
                path="schemas/public/tables/events.sql",
                attributes={"columns": [{"name": "event_name", "data_type": "text", "primary_key": False}]},
            )
        ],
    )
    store.mark_completed(job_id, output_dir, output_dir.parent / "archive.zip", 1, 0)


def test_audit_api_returns_report_for_completed_owned_job(tmp_path: Path) -> None:
    cfg = SplitterConfig(runtime_dir=tmp_path / "runtime")
    client = TestClient(create_api(cfg))
    token, user_id = _register(client, "audit@example.com")
    _completed_job(SQLiteStore(cfg.sqlite_path), cfg.runtime_dir, "audit-job", user_id)

    response = client.get("/api/jobs/audit-job/audit", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    assert response.json()["summary"]["critical_count"] == 1
    assert response.json()["issues"][0]["rule_id"] == "missing_primary_key"


def test_audit_api_rejects_other_users_job(tmp_path: Path) -> None:
    cfg = SplitterConfig(runtime_dir=tmp_path / "runtime")
    client = TestClient(create_api(cfg))
    _, owner_id = _register(client, "owner@example.com")
    other_token, _ = _register(client, "other@example.com")
    _completed_job(SQLiteStore(cfg.sqlite_path), cfg.runtime_dir, "private-job", owner_id)

    response = client.get("/api/jobs/private-job/audit", headers={"Authorization": f"Bearer {other_token}"})

    assert response.status_code == 404
