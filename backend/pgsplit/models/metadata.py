from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pgsplit.models.object_types import ObjectType


@dataclass(slots=True)
class DumpObject:
    object_id: str
    object_type: ObjectType
    schema: str | None
    name: str
    statement: str
    path: str | None = None
    dependencies: list[str] = field(default_factory=list)
    owner: str | None = None
    attributes: dict[str, Any] = field(default_factory=dict)
    line_start: int | None = None
    line_end: int | None = None

    def to_dict(self) -> dict[str, Any]:
        # Manifest serialization only needs metadata, never a copy of the SQL.
        return {
            "object_id": self.object_id, "object_type": self.object_type.value,
            "schema": self.schema, "name": self.name, "path": self.path,
            "dependencies": list(self.dependencies), "owner": self.owner,
            "attributes": dict(self.attributes),
            "line_start": self.line_start, "line_end": self.line_end,
        }


@dataclass(slots=True)
class SplitResult:
    objects: list[DumpObject] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    output_root: Path | None = None
    statistics: dict[str, Any] = field(default_factory=dict)
