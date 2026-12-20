from __future__ import annotations

from collections.abc import Callable
from graphlib import CycleError, TopologicalSorter
from pathlib import Path
from io import StringIO
from tempfile import TemporaryFile

from pgsplit.core.catalog import build_catalog_payload
from pgsplit.core.config import SplitterConfig
from pgsplit.dependency.fk_mapper import map_foreign_keys
from pgsplit.dependency.graph_builder import DependencyGraph
from pgsplit.dependency.restore_order import grouped_restore_order
from pgsplit.models.metadata import DumpObject, SplitResult
from pgsplit.models.object_types import ObjectType
from pgsplit.core.output_tree import build_augmented_output_tree
from pgsplit.parser.pg_dump_parser import PgDumpParser
from pgsplit.restore.generator import RestoreScriptGenerator
from pgsplit.core.schema_intelligence import build_schema_intelligence_payload
from pgsplit.visualization.builder import build_visualization_payload
from pgsplit.writers.file_writer import SplitFileWriter
from pgsplit.writers.folder_builder import FolderBuilder
from pgsplit.writers.manifest_writer import ManifestWriter

ProgressCallback = Callable[[float, str, str, int | None, int | None], None]


class DumpSplitterEngine:
    def __init__(self, config: SplitterConfig) -> None:
        self.config = config
        self.parser = PgDumpParser(encoding=config.default_encoding)
        self.folder_builder = FolderBuilder(config)
        self.manifest_writer = ManifestWriter(config)
        self.restore_generator = RestoreScriptGenerator(config)

    def split_dump(
        self,
        dump_path: Path,
        output_root: Path | None = None,
        progress_callback: ProgressCallback | None = None,
        check=None,
        files: dict[str, str] | None = None,
    ) -> SplitResult:
        output_root = output_root or self.config.output_dir
        self._emit_progress(progress_callback, 3, "preparing", "Preparing output folders")
        self.folder_builder.build(output_root)

        graph = DependencyGraph()
        file_writer = SplitFileWriter(self.config, files)
        result = SplitResult(output_root=output_root)
        file_size = max(dump_path.stat().st_size, 1)
        processed_bytes = 0
        last_percent = -1
        self._emit_progress(progress_callback, 5, "parsing", "Reading dump stream", 0)

        def statements():
            stream = StringIO(newline="") if files is not None else TemporaryFile(mode="w+", encoding="utf-8", newline="")
            with stream as payload:
                yield from self.parser.parse(dump_path, payload, check)

        for index, parsed in enumerate(statements(), start=1):
            obj = parsed.dump_object
            processed_bytes += len(parsed.raw_text.encode(self.config.default_encoding, errors="replace"))
            written = file_writer.write(output_root, obj)
            if parsed.payload and files is not None:
                parsed.payload.seek(0)
                data = parsed.payload.read()
                files[obj.path] += data
                processed_bytes += len(data.encode("utf-8"))
            elif parsed.payload:
                parsed.payload.seek(0)
                with written.open("a", encoding="utf-8", newline="") as dest:
                    while chunk := parsed.payload.read(65536):
                        if check:
                            check()
                        dest.write(chunk)
                        processed_bytes += len(chunk.encode("utf-8"))
            graph.add_object(obj)
            obj.statement = ""
            result.objects.append(obj)
            percent = min(75, 5 + (processed_bytes / file_size) * 70)
            rounded_percent = int(percent)
            if rounded_percent != last_percent or index % 100 == 0:
                last_percent = rounded_percent
                self._emit_progress(
                    progress_callback,
                    percent,
                    "parsing",
                    f"Parsed {index:,} SQL blocks",
                    min(processed_bytes, file_size),
                    index,
                )

        self._emit_progress(progress_callback, 78, "analyzing", "Building dependency graph", min(processed_bytes, file_size), len(result.objects))
        _apply_table_keys(result.objects)
        topo_order = graph.topological_order()
        restore_plan = grouped_restore_order(result.objects, topo_order)
        fk_map = map_foreign_keys(result.objects)
        graph_payload = graph.to_dict()
        catalog_payload = build_catalog_payload(result.objects, dump_path.stem)
        visualization_payload = build_visualization_payload(result.objects)
        schema_intelligence_payload = build_schema_intelligence_payload(result.objects)

        self._emit_progress(progress_callback, 86, "writing", "Writing manifest files", min(processed_bytes, file_size), len(result.objects))
        self.manifest_writer.write_objects(output_root, result.objects)
        self.manifest_writer.write_json(output_root, "dependency_graph.json", graph_payload)
        self.manifest_writer.write_json(output_root, "foreign_keys.json", fk_map)
        self.manifest_writer.write_json(output_root, "restore_order.json", restore_plan)
        self.manifest_writer.write_json(output_root, "navigator.json", catalog_payload["navigator"])
        self.manifest_writer.write_json(output_root, "schema_index.json", catalog_payload["schema_index"])
        self.manifest_writer.write_json(output_root, "visualization.json", visualization_payload)
        self.manifest_writer.write_json(output_root, "schema_intelligence.json", schema_intelligence_payload)
        self.manifest_writer.write_statistics(output_root, result.objects, result.warnings)
        self._emit_progress(progress_callback, 89, "writing", "Generating restore scripts", min(processed_bytes, file_size), len(result.objects))
        restore_manifest = self.restore_generator.generate(output_root, result.objects, restore_plan)
        self.manifest_writer.write_json(output_root, "output_tree.json", build_augmented_output_tree(output_root, result.objects, (self.config.restore_dirname,)))
        self.manifest_writer.write_summary(output_root, result.objects, graph.edge_count(), len(restore_plan))
        if self.config.write_combined_restore:
            self._emit_progress(progress_callback, 91, "writing", "Writing combined restore file", min(processed_bytes, file_size), len(result.objects))
            self._write_combined_restore(output_root, restore_plan, result.objects, check, files)

        self._emit_progress(progress_callback, 94, "writing", "Split output written", min(processed_bytes, file_size), len(result.objects))
        result.statistics = {
            "objects": len(result.objects),
            "dependencies": graph.edge_count(),
            "restore_items": len(restore_plan),
            "restore_scripts": len(restore_manifest.get("scripts", [])),
        }
        return result

    def _write_combined_restore(
        self,
        output_root: Path,
        restore_plan: list[dict[str, object]],
        objects: list[DumpObject],
        check=None,
        files: dict[str, str] | None = None,
    ) -> None:
        object_by_path = {obj.path: obj for obj in objects if obj.path}
        object_by_id = {obj.object_id: obj for obj in objects}
        target = output_root / self.config.combined_restore_filename
        with target.open("w", encoding="utf-8", newline="\n") as handle:
            for item in restore_plan:
                object_id = str(item["object_id"])
                path = str(item.get("path") or "")
                obj = object_by_path.get(path) or object_by_id.get(object_id)
                if obj is None:
                    continue
                if files is not None:
                    handle.write(f"-- {obj.object_type.value}: {obj.object_id}\n")
                    handle.write(files[path].replace("\r\n", "\n").replace("\r", "\n"))
                    handle.write("\n")
                    continue
                source_path = output_root / path if path else None
                if source_path is not None and source_path.exists():
                    handle.write(f"-- {obj.object_type.value}: {obj.object_id}\n")
                    with source_path.open(encoding="utf-8") as src:
                        while chunk := src.read(65536):
                            if check:
                                check()
                            handle.write(chunk)
                    handle.write("\n")
                    continue
                else:
                    statement = obj.statement.rstrip()
                if not statement:
                    continue
                handle.write(f"-- {obj.object_type.value}: {obj.object_id}\n")
                handle.write(statement)
                handle.write("\n\n")

    @staticmethod
    def _emit_progress(
        progress_callback: ProgressCallback | None,
        percent: float,
        stage: str,
        current_step: str,
        processed_bytes: int | None = None,
        objects_processed: int | None = None,
    ) -> None:
        if progress_callback is None:
            return
        progress_callback(percent, stage, current_step, processed_bytes, objects_processed)


def _apply_table_keys(objects: list[DumpObject]) -> None:
    """pg_dump normally emits key constraints after the table definitions."""
    tables = {o.object_id: o.attributes for o in objects if o.object_type == ObjectType.TABLE}
    # An inherited column is present on a child, but its parent's PK/FK
    # constraints do not transfer. Resolve parents before applying ALTERs.
    order = TopologicalSorter()
    for name, table in tables.items():
        order.add(name, *table.get("inherits", []))
    try:
        order.prepare()
    except CycleError:
        # Malformed dumps can still contain independent, valid hierarchies.
        pass
    while order.is_active():
        for name in order.get_ready():
            table = tables.get(name)
            if table and table.get("inherits"):
                columns = {}
                for parent in table["inherits"]:
                    for col in tables.get(parent, {}).get("columns", []):
                        columns.setdefault(col["name"], dict(col, primary_key=False, foreign_key=False))
                columns.update((col["name"], col) for col in table["columns"])
                table["columns"] = list(columns.values())
            order.done(name)
    for obj in objects:
        if obj.object_type != ObjectType.CONSTRAINT:
            continue
        attrs = obj.attributes
        fk = attrs.get("foreign_key", {})
        table = tables.get(attrs.get("pk_table") or fk.get("source_table"))
        if table is None:
            continue
        primary = attrs.get("pk_columns", [])
        if primary:
            table["primary_key"] = primary
        for column in table.get("columns", []):
            if column["name"] in primary:
                column.update(primary_key=True, not_null=True)
            if column["name"] in fk.get("source_columns", []):
                column["foreign_key"] = True
