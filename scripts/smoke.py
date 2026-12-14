"""Exercise the packaged UI and API on a fresh local test instance."""
import re
import os
import subprocess
import time
from io import BytesIO
from pathlib import Path
from uuid import uuid4
from zipfile import ZipFile

import httpx

with httpx.Client(base_url="http://127.0.0.1:8091", timeout=15) as client:
    index = client.get("/").raise_for_status().text
    assert client.get("/splitter").text == index
    for extension, mime in [("js", "javascript"), ("css", "text/css")]:
        asset = re.search(r'"/assets/[^"]+\.' + extension + '"', index)
        assert asset and mime in client.get(asset[0].strip('"')).raise_for_status().headers["content-type"]
    assert not client.get("/api/capabilities").json()["path_jobs"]
    token = client.post("/api/auth/register", json={
        "name": "Smoke Test", "email": f"{uuid4().hex}@example.org", "password": uuid4().hex
    }).raise_for_status().json()["access_token"]
    client.headers["Authorization"] = "Bearer " + token
    response = client.post("/api/jobs/upload", files={"file": ("demo.sql", Path("tests/fixtures/restore.sql").read_bytes())})
    url = "/api/jobs/" + response.raise_for_status().json()["job_id"]
    for _ in range(100):
        status = client.get(url).raise_for_status().json()["status"]
        if status in ("completed", "failed"):
            break
        time.sleep(.2)
    assert status == "completed"
    audit = client.get(url + "/audit").raise_for_status().json()
    archive = client.get(url + "/download").raise_for_status().content
    with ZipFile(BytesIO(archive)) as bundle:
        assert bundle.testzip() is None
        assert {"combined_restore.sql", "restore/full_restore.sql"} <= set(bundle.namelist())
    project = os.getenv("PGSPLIT_TEST_PROJECT")
    if project:
        if not re.fullmatch(r"pgsplit-test-[a-f0-9]{32}", project):
            raise ValueError("Only recreate a disposable test project")
        compose = ["docker", "compose", "-p", project]
        before = subprocess.check_output([*compose, "ps", "-q", "pgsplit"]).strip()
        assert before
        subprocess.run([*compose, "up", "-d", "--wait", "--wait-timeout", "90",
                        "--no-build", "--force-recreate"], check=True)
        after = subprocess.check_output([*compose, "ps", "-q", "pgsplit"]).strip()
        assert after and after != before
        assert client.get(url).raise_for_status().json()["status"] == "completed"
        assert client.get(url + "/audit").raise_for_status().json() == audit
        assert client.get(url + "/download").raise_for_status().content == archive
        print("Session, job, audit and ZIP survived container recreation")
    client.delete(url).raise_for_status()
    assert client.get(url).status_code == 404
    assert client.get(url + "/download").status_code == 404
    print("UI, upload, audit, ZIP integrity and deletion checks passed")
