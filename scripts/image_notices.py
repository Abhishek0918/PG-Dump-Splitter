"""Collect the actual installed components during the Linux image build."""
import importlib.metadata as metadata
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote


def collect():
    yield Path("THIRD_PARTY.md").read_text()
    yield Path("frontend/dist/THIRD-PARTY.txt").read_text()
    yield "CPython " + sys.version
    yield Path("/usr/local/lib/python3.12/LICENSE.txt").read_text()
    for package in sorted(metadata.distributions(), key=lambda d: d.name.lower()):
        if package.name == "pgsplit-enterprise":
            continue
        yield f"{package.name} {package.version} https://pypi.org/project/{package.name}/{package.version}/#files"
        files = [p for p in package.files or () if p.name.upper().startswith(("LICENCE", "LICENSE", "NOTICE", "COPYING"))]
        if not files:
            raise RuntimeError(f"Missing license for {package.name}")
        for path in files:
            yield path.locate().read_text(encoding="utf-8")
    yield "Debian packages, copyright files and corresponding source archives"
    fmt = "${Package} ${Version} ${source:Package} ${source:Version}\\n"
    records = subprocess.check_output(["dpkg-query", "-W", "-f", fmt], text=True)
    for line in records.splitlines():
        name, version, source, rev = line.split()
        notice = Path("/usr/share/doc") / name / "copyright"
        if not notice.is_file():
            raise RuntimeError(f"Missing copyright for {name}")
        yield f"{name} {version} {notice} https://snapshot.debian.org/package/{source}/{quote(rev)}/"


if __name__ == "__main__":
    Path("THIRD-PARTY.txt").write_text("\n\n".join(collect()), encoding="utf-8")
