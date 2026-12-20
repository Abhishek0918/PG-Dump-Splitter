from __future__ import annotations

import hashlib
import re
from pathlib import Path

from pgsplit.core.config import SplitterConfig
from pgsplit.models.metadata import DumpObject
from pgsplit.models.object_types import ObjectType, SCHEMA_SCOPED_TYPES

MAX_FILE_STEM_LENGTH = 96
WINDOWS_RESERVED_NAMES = {
    "CON",
    "PRN",
    "AUX",
    "NUL",
    *(f"COM{index}" for index in range(1, 10)),
    *(f"LPT{index}" for index in range(1, 10)),
}


def _safe_name(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_.-]+", "_", value).strip("._")
    return cleaned or "unnamed"


def _short_hash(value: str) -> str:
    return hashlib.blake2s(value.encode("utf-8"), digest_size=6).hexdigest()


def _safe_file_stem(value: str, max_length: int = MAX_FILE_STEM_LENGTH) -> str:
    cleaned = _safe_name(value)
    if cleaned.upper() in WINDOWS_RESERVED_NAMES:
        cleaned = f"_{cleaned}"
    if len(cleaned) <= max_length:
        return cleaned

    digest = _short_hash(cleaned)
    prefix_length = max(16, max_length - len(digest) - 2)
    prefix = cleaned[:prefix_length].rstrip("._-") or "object"
    return f"{prefix}__{digest}"


def _safe_object_name(obj: DumpObject) -> str:
    if obj.object_type in {ObjectType.FUNCTION, ObjectType.PROCEDURE} and obj.attributes.get("signature"):
        signature = str(obj.attributes["signature"]).strip()
        signature_token = signature[1:-1] if signature.startswith("(") and signature.endswith(")") else signature
        return _safe_file_stem(f"{obj.name}_{signature_token or 'noargs'}")
    return _safe_file_stem(obj.name)


class SplitFileWriter:
    def __init__(self, config: SplitterConfig, files: dict[str, str] | None = None) -> None:
        self.config = config
        self.files = files
        self._next_suffix: dict[Path, int] = {}

    def write(self, output_root: Path, obj: DumpObject) -> Path:
        target = self._resolve_target(output_root, obj)
        # A split only adds files. Resume at the first untried suffix, but
        # reserve each path exclusively in case another name maps to it.
        index = self._next_suffix.get(target, 0)
        created_parent = False
        while True:
            candidate = target if not index else target.with_name(f"{target.stem}__{index:03d}{target.suffix}")
            if self.files is not None:
                name = candidate.relative_to(output_root).as_posix()
                if name in self.files:
                    index += 1
                    continue
                self.files[name] = obj.statement.rstrip() + "\n"
                obj.path = name
                self._next_suffix[target] = index + 1
                return candidate
            try:
                handle = candidate.open("x", encoding="utf-8")
            except FileNotFoundError:
                if created_parent:
                    raise
                target.parent.mkdir(parents=True, exist_ok=True)
                created_parent = True
                continue
            except FileExistsError:
                index += 1
                continue
            with handle:
                handle.write(obj.statement.rstrip() + "\n")
            if index:
                self._next_suffix[target] = index + 1
            obj.path = candidate.relative_to(output_root).as_posix()
            return candidate

    def _resolve_target(self, output_root: Path, obj: DumpObject) -> Path:
        object_name = _safe_object_name(obj)

        if obj.object_type == ObjectType.DATA:
            base_name = _safe_file_stem(obj.object_id.replace("#data", ""))
            return output_root / self.config.data_dirname / f"{base_name}.copy.sql"

        if obj.object_type == ObjectType.SCHEMA:
            schema_name = _safe_name(obj.name)
            return output_root / self.config.schema_dirname / schema_name / "schema.sql"

        if obj.object_type in SCHEMA_SCOPED_TYPES and obj.schema:
            schema_name = _safe_name(obj.schema)
            return output_root / self.config.schema_dirname / schema_name / obj.object_type.value / f"{object_name}.sql"

        return output_root / self.config.global_dirname / obj.object_type.value / f"{object_name}.sql"
