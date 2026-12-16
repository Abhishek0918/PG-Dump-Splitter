"""Run against a fresh, isolated localhost Compose deployment only."""
import os
import io
import zipfile
import secrets
import ssl
import subprocess
import time
from pathlib import Path

import httpx

PRIVATE = os.getenv("PGSPLIT_TEST_SQL")
HOST = "localhost:9444" if PRIVATE else "localhost:9443"
ORIGIN = "https://" + HOST


def compose(*args, stdin=None):
    return subprocess.run(["docker", "compose", *args], input=stdin.encode() if stdin else None,
                          capture_output=True, check=True, timeout=90).stdout.decode()


def main():
    project = "pgsplit-private-check" if PRIVATE else "pgsplit-phase3-check"
    if os.getenv("COMPOSE_PROJECT_NAME") != project or os.getenv("PGSPLIT_HOST") != HOST:
        raise SystemExit(f"Expected disposable {project} at {HOST}")
    ca = compose("exec", "-T", "proxy", "cat", "/data/caddy/pki/authorities/local/root.crt")
    context = ssl.create_default_context(cadata=ca)
    password = secrets.token_urlsafe(30)
    email = secrets.token_hex(8) + "@example.test"
    compose("exec", "-T", "app", "python", "-m", "pgsplit.admin", "create", email,
            stdin=password + "\n" + password + "\n")
    with httpx.Client(base_url=ORIGIN, verify=context, trust_env=False,
                      headers={"Origin": ORIGIN}, timeout=120) as client:
        assert client.get("/health").json()["status"] == "ok"
        assert client.get("/ready").status_code == 404
        assert client.get("/api/capabilities").json()["registration"] is False
        assert client.post("/api/auth/register", json={}).status_code == 404
        response = client.post("/api/auth/login", json={"email":email, "password":password})
        assert response.raise_for_status().json()["access_token"] == ""
        assert "strict-transport-security" in response.headers
        assert "httponly" in response.headers["set-cookie"].lower()
        assert client.get("/api/auth/me").json()["email"] == email
        source = Path(PRIVATE or "tests/fixtures/restore.sql")
        res = client.post("/api/jobs/upload", files={"file":("sample.sql", source.read_bytes())})
        url = "/api/jobs/" + res.raise_for_status().json()["job_id"]
        for _ in range(300):
            status = client.get(url).raise_for_status().json()["status"]
            if status == "completed":
                break
            assert status != "failed", "Split failed"
            time.sleep(1)
        else:
            raise TimeoutError("Split did not finish")
        objects = client.get(url + "/objects").raise_for_status().json()
        print("Objects", objects["count"], flush=True)
        assert objects["count"] == len(objects["items"]) > 0
        for endpoint in ("events", "search", "tree", "manifest", "visualization",
                         "schema-intelligence", "audit", "restore-plan", "restore-script"):
            assert client.get(url + "/" + endpoint).raise_for_status().json(), endpoint
            print("Verified", endpoint, flush=True)
        for endpoint in ("object", "source"):
            response = client.get(url + "/" + endpoint, params={"object_id": objects["items"][0]["object_id"]})
            assert response.status_code == 200 and response.content, endpoint
        job_id = objects["job_id"]
        diff = client.post("/api/diff", json={"base_job_id": job_id, "target_job_id": job_id})
        assert diff.raise_for_status().json()["summary"]["tables_modified"] == 0
        for endpoint in ("download", "restore-download"):
            data = client.get(url + "/" + endpoint).raise_for_status().content
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                assert archive.namelist() and archive.testzip() is None
                print(endpoint, len(archive.namelist()), "verified entries")
        assert client.delete(url, headers={"Origin":"https://other.test"}).status_code == 403
        client.delete(url).raise_for_status()
        client.post("/api/auth/logout").raise_for_status()
        assert client.get("/api/auth/me").status_code == 401
    print("Verified TLS, provisioning, login, upload, download, origin enforcement, deletion and logout")


if __name__ == "__main__":
    main()
