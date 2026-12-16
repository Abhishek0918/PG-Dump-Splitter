"""Offline snapshot and restore. Stop the app first and use a private backup mount."""
import argparse
import hashlib
import json
import shutil
import sqlite3
from pathlib import Path


def inventory(root):
    files = {}
    for path in root.rglob("*"):
        if path.is_symlink():
            raise ValueError("Links are not supported in snapshots")
        if path.is_file():
            with path.open("rb") as stream:
                files[path.relative_to(root).as_posix()] = hashlib.file_digest(stream, "sha256").hexdigest()
    return files


def verify(root):
    database = root / "pgsplit.db"
    if not database.is_file():
        raise ValueError("Database missing")
    db = sqlite3.connect(database)
    try:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite integrity check failed")
        if db.execute("SELECT 1 FROM jobs WHERE status IN ('queued','running')").fetchone():
            raise ValueError("Drain jobs before backup")
        for job_id, in db.execute("SELECT job_id FROM jobs WHERE status='completed'"):
            if not list((root / "jobs" / job_id).glob("*.zip")):
                raise ValueError("Missing completed job archive")
    finally:
        db.close()


def snapshot(root, destination):
    verify(root)
    destination.mkdir(mode=0o700, parents=True, exist_ok=False)
    copy = destination / "runtime"
    shutil.copytree(root, copy, symlinks=True)
    files = inventory(copy)
    if files != inventory(root):
        raise ValueError("Runtime changed during copy")
    (destination / "checksums.json").write_text(json.dumps(files), encoding="utf8")


def restore(root, source):
    copy = source / "runtime"
    if inventory(copy) != json.loads((source / "checksums.json").read_text(encoding="utf8")):
        raise ValueError("Snapshot checksum mismatch")
    if root.exists() and (root.is_symlink() or any(root.iterdir())):
        raise ValueError("Restore requires an empty runtime")
    stage = root.with_name("restore-staging")
    shutil.copytree(copy, stage)
    verify(stage)
    db = sqlite3.connect(stage / "pgsplit.db")
    try:
        db.execute("DELETE FROM sessions")
        db.commit()
    finally:
        db.close()
    if root.exists():
        root.rmdir()
    stage.rename(root)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["snapshot", "restore"])
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    action = snapshot if args.action == "snapshot" else restore
    action(Path("/app/var/runtime"), args.directory)
    print("Completed", args.action)
