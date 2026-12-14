"""Test only the trusted, synthetic restore fixture using local PostgreSQL tools."""
import os
import secrets
import socket
import subprocess
import sys
import tempfile
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[1]
    fixture = root / "tests/fixtures/restore.sql"
    with tempfile.TemporaryDirectory(dir=root) as work:
        base = Path(work)
        output = base / "split"
        data = base / "db"
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = str(sock.getsockname()[1])
        password = secrets.token_hex(24)
        auth = base / "password"
        auth.write_text(password + "\n", encoding="ascii")
        env = dict(os.environ, PGHOST="127.0.0.1", PGPORT=port, PGUSER="postgres",
                   PGPASSWORD=password, PGDATABASE="postgres")

        def run(*args):
            return subprocess.run(args, env=env, check=True, cwd=root, stdout=subprocess.PIPE,
                                  text=True, errors="replace").stdout.strip()

        print(run("psql", "--version"))
        print(run(sys.executable, "-m", "pgsplit", "split", fixture, "-o", output))
        run("initdb", "-D", data, "-U", "postgres", "-A", "scram-sha-256",
            "--pwfile", auth, "--locale=C", "-E", "UTF8")
        auth.unlink()
        # A long-lived Windows server can inherit a captured stdout pipe and
        # prevent communicate() from returning until after server shutdown.
        subprocess.run(["pg_ctl", "-D", data, "-l", base / "postgres.log", "-o",
                        f"-h 127.0.0.1 -p {port}", "-w", "start"],
                       env=env, check=True, stdout=subprocess.DEVNULL)
        try:
            query = """SELECT demo.increment(o.id), i.label, nextval('demo.counter'),
                (SELECT count(*) FROM demo.labels),
                (SELECT count(*) FROM pg_constraint WHERE conname='order_item')
                FROM demo.orders o JOIN demo.items i ON o.item=i.id"""
            for i, script in enumerate((fixture, output / "combined_restore.sql",
                                        output / "restore/full_restore.sql")):
                name = f"check_{i}"
                run("createdb", name)
                run("psql", "-X", "-d", name, "-v", "ON_ERROR_STOP=1", "-f", script)
                result = run("psql", "-XAt", "-d", name, "-c", query)
                if result != "11|banana|42|2|1":
                    raise ValueError(f"{script.name} produced {result!r}")
                print(script.name, result)
        finally:
            run("pg_ctl", "-D", data, "-m", "fast", "-w", "stop")


if __name__ == "__main__":
    main()
