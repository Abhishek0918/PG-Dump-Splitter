"""Run against a fresh, isolated localhost Compose deployment only."""
import os
import secrets
import ssl
import subprocess
import time
from pathlib import Path

import httpx

ORIGIN = "https://localhost:9443"


def compose(*args, stdin=None):
    return subprocess.run(["docker", "compose", *args], input=stdin.encode() if stdin else None,
                          capture_output=True, check=True, timeout=90).stdout.decode()


def main():
    if os.getenv("COMPOSE_PROJECT_NAME") != "pgsplit-phase3-check" or os.getenv("PGSPLIT_HOST") != "localhost:9443":
        raise SystemExit("Expected the disposable pgsplit-phase3-check project")
    ca = compose("exec", "-T", "proxy", "cat", "/data/caddy/pki/authorities/local/root.crt")
    context = ssl.create_default_context(cadata=ca)
    password = secrets.token_urlsafe(30)
    email = secrets.token_hex(8) + "@example.test"
    compose("exec", "-T", "app", "python", "-m", "pgsplit.admin", "create", email,
            stdin=password + "\n" + password + "\n")
    with httpx.Client(base_url=ORIGIN, verify=context, trust_env=False,
                      headers={"Origin": ORIGIN}, timeout=20) as client:
        assert client.get("/health").json()["status"] == "ok"
        assert client.get("/ready").status_code == 404
        assert client.get("/api/capabilities").json()["registration"] is False
        assert client.post("/api/auth/register", json={}).status_code == 404
        response = client.post("/api/auth/login", json={"email":email, "password":password})
        assert response.raise_for_status().json()["access_token"] == ""
        assert "strict-transport-security" in response.headers
        assert "httponly" in response.headers["set-cookie"].lower()
        assert client.get("/api/auth/me").json()["email"] == email
        res = client.post("/api/jobs/upload", files={"file":("sample.sql",Path("tests/fixtures/restore.sql").read_bytes())})
        url = "/api/jobs/" + res.raise_for_status().json()["job_id"]
        for _ in range(100):
            if client.get(url).json()["status"] == "completed":
                break
            time.sleep(.2)
        assert client.get(url + "/download").raise_for_status().content.startswith(b"PK")
        assert client.delete(url, headers={"Origin":"https://other.test"}).status_code == 403
        client.delete(url).raise_for_status()
        client.post("/api/auth/logout").raise_for_status()
        assert client.get("/api/auth/me").status_code == 401
    print("Verified TLS, provisioning, login, upload, download, origin enforcement, deletion and logout")


if __name__ == "__main__":
    main()
