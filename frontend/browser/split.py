import json
import shutil
from pathlib import Path
from js import postMessage
from pgsplit.core.config import SplitterConfig
from pgsplit.core.engine import DumpSplitterEngine
from pgsplit.audit.engine import SchemaHealthAuditEngine

root = Path("output")
paths = []


def process():
    source = Path("input.sql")
    content = source.read_bytes()
    if not content.strip() or b"\0" in content or content.startswith((b"PGDMP", b"\x1f\x8b")):
        raise ValueError()
    del content
    result = DumpSplitterEngine(SplitterConfig()).split_dump(
        source, root, progress_callback=lambda percent, *_: postMessage(int(percent)))
    if not result.objects:
        raise ValueError()
    source.unlink()
    paths.extend(o.path for o in result.objects)
    for obj in result.objects:
        if obj.object_type.value != "data":
            obj.statement = (root / obj.path).read_text(encoding="utf8")
    audit = SchemaHealthAuditEngine().audit(result.objects).to_dict()
    postMessage(96)
    shutil.make_archive("split", "zip", root)
    return json.dumps({
        "objects": [o.object_id for o in result.objects],
        "viz": json.loads((root / "manifest/visualization.json").read_text()),
        "audit": audit,
        "summary": json.loads((root / "manifest/schema_intelligence.json").read_text())["summary"],
    })


def preview(index):
    path = "restore/full_restore.sql" if index == -1 else paths[index]
    with (root / path).open(encoding="utf8") as handle:
        return handle.read(65536)
