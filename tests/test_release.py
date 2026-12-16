"""Offline checks for the release guard and downloadable installation file."""
from pathlib import Path

import pytest
import yaml

from scripts.release import metadata, package

ROOT = Path(__file__).resolve().parents[1]
IMAGE = "ghcr.io/owner/pg-dump-splitter"
DIGEST = f"{IMAGE}@sha256:" + "a" * 64


def test_license_and_version_guard(tmp_path):
    (tmp_path / "pyproject.toml").write_text('[project]\nversion = "2.2.0"')
    license_file = tmp_path / "LICENSE"
    approved = (ROOT / "LICENSE").read_text()
    for content in (None, " ", "fixture", approved):
        if content is not None:
            license_file.write_text(content)
        if content == approved:
            assert metadata(tmp_path, "v2.2.0", "Owner/PG-Dump-Splitter") == (IMAGE, "2.2.0")
        else:
            with pytest.raises(ValueError, match="LICENSE"):
                metadata(tmp_path, "v2.2.0", "Owner/PG-Dump-Splitter")
    for tag in ("v2.2.1", "2.2.0", "v2.2.0-rc1", "v2.2.0\nBAD=true"):
        with pytest.raises(ValueError, match="stable"):
            metadata(tmp_path, tag, "Owner/PG-Dump-Splitter")


def test_compose_preserves_local_settings():
    source = (ROOT / "compose.yaml").read_text()
    expected = yaml.safe_load(source)
    service = expected["services"]["pgsplit"]
    del service["build"]
    service["image"] = DIGEST
    assert yaml.safe_load(package(source, IMAGE, DIGEST)) == expected
    for bad in (IMAGE + ":latest", DIGEST[:-1], DIGEST.replace("owner", "another")):
        with pytest.raises(ValueError, match="digest"):
            package(source, IMAGE, bad)
    with pytest.raises(ValueError, match="compose"):
        package("", IMAGE, DIGEST)
