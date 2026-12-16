"""Operator-only commands, available inside the application container."""
import argparse
from getpass import getpass
from pathlib import Path
from uuid import uuid4

from pgsplit.api.auth import _clean_email, hash_password
from pgsplit.core.config import SplitterConfig
from pgsplit.storage import SQLiteStore


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("action", choices=["create", "reset"])
    parser.add_argument("email")
    parser.add_argument("--config", type=Path, default=Path("/app/hosted.yaml"))
    args = parser.parse_args()
    cfg = SplitterConfig.load(args.config)
    store = SQLiteStore(cfg.sqlite_path)
    email = _clean_email(args.email)
    user = store.get_user_by_email(email)
    if bool(user) != (args.action == "reset"):
        parser.error("Account already exists or reset target missing")
    password = getpass("Password (15 to 256 characters): ")
    if not 15 <= len(password) <= 256 or password != getpass("Confirm password: "):
        parser.error("Passwords must match and contain 15 to 256 characters")
    if user:
        store.reset_password(user.user_id, hash_password(password))
    else:
        store.create_user(uuid4().hex, email.split("@")[0], email, hash_password(password))
    print("Account updated")


if __name__ == "__main__":
    main()
