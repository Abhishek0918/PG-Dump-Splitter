import json
import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

from js import postMessage, sendField
from pgsplit.audit.engine import SchemaHealthAuditEngine
from pgsplit.core.config import SplitterConfig
from pgsplit.core.engine import DumpSplitterEngine
from pgsplit.writers.manifest_writer import ManifestWriter


class BrowserManifests(ManifestWriter):
    """Deliver individual views as built, reusing the same JSON for the ZIP."""
    def __init__(self, config):
        super().__init__(config)
        self.content = {}

    def write_json(self, output_root, name, payload):
        path = output_root / self.config.manifest_dirname / name
        text = json.dumps(payload, separators=(",", ":"))
        self.content[name] = text
        if name not in {"foreign_keys.json", "dependency_graph.json", "restore_order.json"}:
            sendField(path.stem, text)
        return path


def progress(percent, stage, step, processed, count):
    postMessage(json.dumps([int(percent), stage, step, processed, count]))


def process():
    source = Path("input.sql")
    root = Path("output")
    files = {}
    try:
        engine = DumpSplitterEngine(SplitterConfig())
        manifests = BrowserManifests(engine.config)
        engine.manifest_writer = manifests
        result = engine.split_dump(source, root, progress_callback=progress, files=files)
        if not result.objects:
            raise ValueError()
        source.unlink()
        for obj in result.objects:
            if obj.object_type.value != "data":
                obj.statement = files[obj.path]
        audit = SchemaHealthAuditEngine().audit(result.objects).to_dict()
        sendField("audit", json.dumps(audit))
        restore = {p.relative_to(root).as_posix(): p.read_text()
                   for p in (root / "restore").rglob("*") if p.is_file()}
        sendField("restore", json.dumps(restore))
        # Bound JSON encoding and message sizes. Large COPY bodies pass
        # directly as strings instead of being escaped and parsed again.
        batch = {}
        for name, text in files.items():
            if len(text) > 65536:
                sendField("source", text, name)
            else:
                batch[name] = text
                if len(batch) == 512:
                    sendField("files", json.dumps(batch))
                    batch.clear()
        sendField("files", json.dumps(batch))
        sendField("complete", "")
        with ZipFile("split.zip", "w", ZIP_DEFLATED, compresslevel=1) as archive:
            for name, text in files.items():
                archive.writestr(name, text, compress_type=ZIP_STORED if len(text) < 4096 else ZIP_DEFLATED)
            for name, text in manifests.content.items():
                archive.writestr("manifest/" + name, text)
            for path in root.rglob("*"):
                if path.is_file():
                    archive.write(path, path.relative_to(root).as_posix())
    finally:
        source.unlink(missing_ok=True)
        shutil.rmtree(root, ignore_errors=True)
