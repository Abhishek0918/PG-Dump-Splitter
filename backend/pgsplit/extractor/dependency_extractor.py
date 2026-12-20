from __future__ import annotations

import re

from pgsplit.parser.object_detector import _extract_parenthesized, _normalize_function_signature

IDENT = r'"(?:""|[^"])+"|[A-Za-z_][A-Za-z0-9_$]*'
QUALIFIED_IDENT = rf"(?:{IDENT})\s*\.\s*(?:{IDENT})"

REFERENCES_RE = re.compile(rf"\bREFERENCES\s+(?P<target>{QUALIFIED_IDENT})", re.IGNORECASE)
USING_RE = re.compile(rf"\bUSING\s+(?P<target>{QUALIFIED_IDENT})", re.IGNORECASE)
PARTITION_OF_RE = re.compile(rf"\bPARTITION\s+OF\s+(?P<target>{QUALIFIED_IDENT})", re.IGNORECASE)
INHERITS_RE = re.compile(rf"\bINHERITS\s*\(\s*(?P<target>{QUALIFIED_IDENT})\s*\)", re.IGNORECASE)
OWNED_BY_RE = re.compile(rf"\bOWNED\s+BY\s+(?P<target>{QUALIFIED_IDENT})", re.IGNORECASE)
EXECUTE_ROUTINE_RE = re.compile(rf"\bEXECUTE\s+(?:FUNCTION|PROCEDURE)\s+(?P<target>{QUALIFIED_IDENT})", re.IGNORECASE)
FROM_JOIN_RE = re.compile(rf"\b(?:FROM|JOIN|UPDATE|INTO)\s+(?P<target>{QUALIFIED_IDENT})", re.IGNORECASE)
ALTER_TABLE_RE = re.compile(rf"\bALTER\s+TABLE\s+(?:ONLY\s+)?(?P<target>{QUALIFIED_IDENT})", re.IGNORECASE)


def _normalize_identifier(value: str) -> str:
    parts = [part.strip().strip('"').replace('""', '"') for part in value.split(".", 1)]
    return f"{parts[0]}.{parts[1]}" if len(parts) == 2 else parts[0]


def detect_dependencies(statement: str, object_id: str) -> list[str]:
    dependencies: set[str] = set()
    upper = statement.upper() if statement.isascii() else None
    if upper is not None and "." not in upper:
        return []
    routines = EXECUTE_ROUTINE_RE.finditer(statement) if upper is None or "EXECUTE" in upper else ()
    for match in routines:
        target = _normalize_identifier(match.group("target"))
        open_index = statement.find("(", match.end("target"))
        signature = _normalize_function_signature(_extract_parenthesized(statement, open_index))
        if signature:
            target = f"{target}{signature}"
        if target != object_id:
            dependencies.add(target)

    patterns = (
        ("REFERENCES", REFERENCES_RE),
        ("USING", USING_RE),
        ("PARTITION", PARTITION_OF_RE),
        ("INHERITS", INHERITS_RE),
        ("OWNED", OWNED_BY_RE),
        ("ALTER", ALTER_TABLE_RE),
    )
    for keyword, pattern in patterns:
        if upper is not None and keyword not in upper:
            continue
        for match in pattern.finditer(statement):
            target = _normalize_identifier(match.group("target"))
            if target != object_id:
                dependencies.add(target)
    if upper is None or any(word in upper for word in ("FROM", "JOIN", "UPDATE", "INTO")):
        pattern = FROM_JOIN_RE
        for match in pattern.finditer(statement):
            target = _normalize_identifier(match.group("target"))
            if target != object_id:
                dependencies.add(target)
    return sorted(dependencies)
