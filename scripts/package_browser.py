"""Stage an allowlisted browser runtime. Never package uploads or local settings."""
from pathlib import Path
from shutil import copyfile
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
ui = root / "frontend"
dest = ui / "dist-browser"
for name in ("pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"):
    copyfile(ui / "node_modules" / "pyodide" / name, dest / name)
copyfile(root / "LICENSE", dest / "LICENSE.txt")
copyfile(ui / "browser" / "worker.js", dest / "worker.js")
with (dest / "THIRD-PARTY.txt").open("a", encoding="utf8") as out:
    out.write("""
Pyodide 314.0.8 (unmodified runtime), Mozilla Public License 2.0
Source and notices: https://github.com/pyodide/pyodide/tree/314.0.8
License: https://mozilla.org/MPL/2.0/
CPython 3.14.2 and standard library: https://github.com/python/cpython/tree/v3.14.2
""")
    for notice in ("MPL-2.0.txt", "PYTHON-LICENSE.txt"):
        out.write((ui / "browser" / notice).read_text(encoding="utf8"))

pkg = root / "backend" / "pgsplit"
with ZipFile(dest / "engine.zip", "w", ZIP_DEFLATED) as archive:
    archive.write(pkg / "__init__.py", "pgsplit/__init__.py")
    for group in ("audit", "dependency", "extractor", "models", "parser", "restore", "visualization", "writers", "core"):
        for path in (pkg / group).glob("*.py"):
            if path.stem not in {"service", "job_runner", "validator"}:
                archive.write(path, path.relative_to(pkg.parent).as_posix())
    archive.write(ui / "browser" / "split.py", "split.py")
