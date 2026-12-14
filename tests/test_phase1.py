import time
import zipfile
from io import BytesIO
from pathlib import Path
from threading import Event

import pytest
from fastapi import UploadFile
from fastapi.testclient import TestClient

from pgsplit.api.routes import create_api
from pgsplit.core.config import SplitterConfig
from pgsplit.core.engine import DumpSplitterEngine
from pgsplit.core.service import SplitterService
from pgsplit.storage import SQLiteStore


def test_hosted_upload_and_cleanup(tmp_path, monkeypatch):
    cfg = SplitterConfig.load(Path("config/hosted.yaml"))
    cfg.runtime_dir = tmp_path / "var"
    monkeypatch.setenv("PGSPLIT_DIST", str(tmp_path))
    with pytest.raises(RuntimeError):
        create_api(cfg)
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("frontend")
    with TestClient(create_api(cfg)) as client:
        assert client.get("/splitter").text == "frontend"
        assert not client.get("/api/capabilities").json()["path_jobs"]
        auth = client.post("/api/auth/register", json={
            "name": "Tester", "password": "Password123", "email": "test@example.org"
        }).json()
        client.headers["Authorization"] = "Bearer " + auth["access_token"]
        assert client.post("/api/jobs/upload", files={"file": ("empty.sql", b"")}).status_code == 400
        cfg.max_upload_bytes = 4
        assert client.post("/api/jobs/upload", files={"file": ("large.sql", b"12345")}).status_code == 413
        assert not list(cfg.uploads_dir.iterdir())
        cfg.max_upload_bytes = 26214400
        assert client.post("/api/jobs/path", json={"dump_path": "sample.sql"}).status_code == 403
        sql = b"CREATE TABLE public.a (id int PRIMARY KEY);\nCREATE TABLE public.b (id int);\n"
        job = client.post("/api/jobs/upload", files={"file": ("sample.sql", sql)}).json()
        key = job["job_id"]
        url = "/api/jobs/" + key
        for _ in range(500):
            job = client.get(url).json()
            if job["status"] == "completed":
                break
            time.sleep(.02)
        assert job["status"] == "completed", job
        assert not job["source_path"] and not job["archive_path"]
        report = client.get(url + "/audit").json()
        assert len([i for i in report["issues"] if i["rule_id"] == "missing_primary_key"]) == 1
        assert client.get(url + "/audit").json() == report
        with zipfile.ZipFile(BytesIO(client.get(url + "/download").content)) as archive:
            assert archive.testzip() is None
        assert client.delete(url).status_code == 204
        assert not (cfg.jobs_dir / key).exists()
        assert not (cfg.uploads_dir / key).exists()


def test_restart_cancel_retry_and_expiry(tmp_path):
    cfg = SplitterConfig(runtime_dir=tmp_path)
    cfg.ensure_runtime_dirs()
    SQLiteStore(cfg.sqlite_path).create_job("interrupted", "sample.sql")
    service = SplitterService(cfg)
    assert service.get_job("interrupted").status == "failed"
    gate = Event()
    service.executor.submit(gate.wait, 5)
    job = service.submit_job_from_upload(UploadFile(BytesIO(b"CREATE TABLE t(id int);"), filename="a.sql"), "alice")
    with pytest.raises(FileNotFoundError):
        service.control(job.job_id, "cancel", "bob")
    with pytest.raises(ValueError):
        service.delete_job(job.job_id, "alice")
    service.control(job.job_id, "cancel", "alice")
    assert service.get_job(job.job_id).status == "cancelled"
    gate.set()
    service.executor.submit(lambda: None).result(timeout=10)
    assert service.get_job(job.job_id).status == "cancelled"
    retry = service.control(job.job_id, "retry", "alice")
    service.executor.shutdown()
    assert service.get_job(retry.job_id).status == "completed"
    assert retry.job_id != job.job_id
    cfg.extras["retention_hours"] = 1e-10
    time.sleep(.01)
    service.cleanup_expired()
    assert not service.list_jobs()
    assert not list(cfg.uploads_dir.iterdir())


def test_running_cancellation(tmp_path, monkeypatch):
    started, proceed = Event(), Event()
    original = DumpSplitterEngine.split_dump

    def pause(engine, *args, **kwargs):
        started.set()
        assert proceed.wait(10)
        return original(engine, *args, **kwargs)

    monkeypatch.setattr(DumpSplitterEngine, "split_dump", pause)
    cfg = SplitterConfig(runtime_dir=tmp_path)
    service = SplitterService(cfg)
    job = service.submit_job_from_upload(UploadFile(BytesIO(b"CREATE TABLE t(id int);"), filename="a.sql"), "alice")
    assert started.wait(10)
    service.control(job.job_id, "cancel", "alice")
    proceed.set()
    service.executor.shutdown()
    assert service.get_job(job.job_id).status == "cancelled"
    assert not (cfg.jobs_dir / job.job_id).exists()


def test_copy_spool_and_truncation(tmp_path):
    dump = tmp_path / "dump.sql"
    rows = "1\tvalue;--\n" * 30000
    dump.write_text("CREATE TABLE public.t(id int, val text);\n-- Data\nCOPY public.t FROM stdin;\n"
                    + rows + "\\.\nCOPY public.t FROM stdin;\n2\tlast\n\\.\n")
    engine = DumpSplitterEngine(SplitterConfig())
    engine.split_dump(dump, tmp_path / "out")
    combined = (tmp_path / "out/combined_restore.sql").read_text()
    assert combined.count(rows) == 1
    assert combined.count("\\.\n") == 2
    assert combined.count("2\tlast") == 1
    dump.write_text("COPY public.t FROM stdin;\n1\n")
    with pytest.raises(ValueError, match="Unterminated"):
        engine.split_dump(dump, tmp_path / "bad")
