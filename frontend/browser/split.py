import json
import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from js import postMessage
from pgsplit.audit.engine import SchemaHealthAuditEngine
from pgsplit.core.config import SplitterConfig
from pgsplit.core.engine import DumpSplitterEngine
from pgsplit.writers.manifest_writer import ManifestWriter


class BrowserManifests(ManifestWriter):
    """Serialize once. Reuse these bytes for both the UI and the archive."""
    def __init__(self, config):
        super().__init__(config)
        self.content = {}

    def write_json(self, output_root, name, payload):
        path = output_root / self.config.manifest_dirname / name
        self.content[name] = json.dumps(payload, separators=(",", ":"))
        return path


def progress(percent, stage, step, processed, count):
    postMessage(json.dumps([int(percent), stage, step, processed, count]))


def process():
    source = Path("input.sql")
    content = source.read_bytes()
    if not content.strip() or b"\0" in content or content.startswith((b"PGDMP", b"\x1f\x8b")):
        raise ValueError()
    del content
    root = Path("output")
    if root.exists():
        shutil.rmtree(root)
    files = {}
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
    progress(96, "archiving", "Packaging split files", None, len(result.objects))
    restore = {}
    with ZipFile("split.zip", "w", ZIP_DEFLATED, compresslevel=1) as archive:
        for name, text in files.items():
            archive.writestr(name, text)
        for name, text in manifests.content.items():
            archive.writestr("manifest/" + name, text)
        for path in root.rglob("*"):
            if path.is_file():
                name = path.relative_to(root).as_posix()
                archive.write(path, name)
                if name.startswith("restore/"):
                    restore[name] = path.read_text()
    keys = ("objects", "output_tree", "navigator", "visualization", "schema_intelligence", "statistics", "manifest", "schema_index")
    fields = [json.dumps(key) + ":" + manifests.content[key + ".json"] for key in keys]
    fields.extend(['"audit":' + json.dumps(audit), '"restore":' + json.dumps(restore), '"files":' + json.dumps(files)])
    shutil.rmtree(root)
    return "{" + ",".join(fields) + "}"
