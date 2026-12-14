from __future__ import annotations

import re
from collections import defaultdict
from typing import Any

from pgsplit.audit.models import (
    AuditCategory,
    AuditIssue,
    AuditReport,
    AuditSeverity,
    AuditSummary,
)
from pgsplit.models.metadata import DumpObject
from pgsplit.models.object_types import ObjectType

# Regex for parsing index definitions to identify indexed columns
INDEX_COLUMNS_RE = re.compile(
    r"\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+.*?\bON\s+[^(]+\(\s*([^)]+)\s*\)",
    re.IGNORECASE | re.DOTALL,
)

SECURITY_DEFINER_RE = re.compile(r"\bSECURITY\s+DEFINER\b", re.IGNORECASE)
SEARCH_PATH_RE = re.compile(r"\bSET\s+search_path\b", re.IGNORECASE)
INDEX_TABLE_COLUMNS_RE = re.compile(
    r"\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+.*?\bON\s+(?:ONLY\s+)?(?P<table>[^\s(]+)\s*(?:USING\s+(?P<method>\w+)\s*)?\(\s*(?P<cols>[^)]+)\s*\)",
    re.IGNORECASE | re.DOTALL,
)
VIEW_SELECT_STAR_RE = re.compile(
    r"\bSELECT\s+(?:[A-Za-z_][A-Za-z0-9_$]*\s*\.\s*)?\*(?!\s*\))",
    re.IGNORECASE,
)


class SchemaHealthAuditEngine:
    """Enterprise PostgreSQL Schema Health and Risk Audit Engine."""

    def audit(self, objects: list[DumpObject], job_id: str = "") -> AuditReport:
        tables = [o for o in objects if o.object_type == ObjectType.TABLE]
        indexes = [o for o in objects if o.object_type == ObjectType.INDEX]
        constraints = [o for o in objects if o.object_type == ObjectType.CONSTRAINT]
        functions = [
            o for o in objects if o.object_type in (ObjectType.FUNCTION, ObjectType.PROCEDURE)
        ]
        views = [
            o for o in objects if o.object_type in (ObjectType.VIEW, ObjectType.MATERIALIZED_VIEW)
        ]

        issues: list[AuditIssue] = []
        rules = [
            "missing_primary_keys",
            "unindexed_foreign_keys",
            "redundant_indexes",
            "circular_foreign_keys",
            "security_definer_search_path",
            "suboptimal_data_types",
            "wide_tables",
            "view_select_star",
        ]
        passed_rules: list[str] = []

        # 1. Missing Primary Keys
        pk_issues = self._check_missing_primary_keys(tables, constraints)
        if not pk_issues:
            passed_rules.append("missing_primary_keys")
        issues.extend(pk_issues)

        # 2. Unindexed Foreign Keys
        fk_issues = self._check_unindexed_foreign_keys(tables, constraints, indexes)
        if not fk_issues:
            passed_rules.append("unindexed_foreign_keys")
        issues.extend(fk_issues)

        # 3. Redundant / Duplicate Indexes
        dup_idx_issues = self._check_redundant_indexes(indexes)
        if not dup_idx_issues:
            passed_rules.append("redundant_indexes")
        issues.extend(dup_idx_issues)

        # 3. Circular Foreign Keys
        circ_issues = self._check_circular_foreign_keys(tables, constraints)
        if not circ_issues:
            passed_rules.append("circular_foreign_keys")
        issues.extend(circ_issues)

        # 4. Security Definer without search_path
        sec_issues = self._check_security_definer_functions(functions)
        if not sec_issues:
            passed_rules.append("security_definer_search_path")
        issues.extend(sec_issues)

        # 5. Suboptimal Data Types
        type_issues = self._check_suboptimal_data_types(tables)
        if not type_issues:
            passed_rules.append("suboptimal_data_types")
        issues.extend(type_issues)

        # 6. Wide Tables (> 50 columns)
        wide_issues = self._check_wide_tables(tables)
        if not wide_issues:
            passed_rules.append("wide_tables")
        issues.extend(wide_issues)

        # 7. SELECT * in Views / Materialized Views
        view_issues = self._check_view_select_star(views)
        if not view_issues:
            passed_rules.append("view_select_star")
        issues.extend(view_issues)

        # Summary calculations
        crit_count = sum(1 for i in issues if i.severity == AuditSeverity.CRITICAL)
        warn_count = sum(1 for i in issues if i.severity == AuditSeverity.WARNING)
        opt_count = sum(1 for i in issues if i.severity == AuditSeverity.OPTIMIZATION)

        # Penalty deductions
        crit_penalty = min(50, crit_count * 15)
        warn_penalty = min(30, warn_count * 5)
        opt_penalty = min(15, opt_count * 2)

        score = max(0, 100 - (crit_penalty + warn_penalty + opt_penalty))

        if score >= 90:
            grade = "A"
        elif score >= 80:
            grade = "B"
        elif score >= 70:
            grade = "C"
        elif score >= 60:
            grade = "D"
        else:
            grade = "F"

        summary = AuditSummary(
            score=score,
            grade=grade,
            total_issues=len(issues),
            critical_count=crit_count,
            warning_count=warn_count,
            optimization_count=opt_count,
            passed_checks=len(passed_rules),
            total_checks=len(rules),
        )

        return AuditReport(
            job_id=job_id,
            summary=summary,
            issues=issues,
            passed_rules=passed_rules,
        )

    def _check_missing_primary_keys(
        self, tables: list[DumpObject], constraints: list[DumpObject]
    ) -> list[AuditIssue]:
        issues: list[AuditIssue] = []

        # Collect tables that have PK constraints defined separately
        tables_with_pk_constraint: set[str] = set()
        for c in constraints:
            stmt = c.statement.upper()
            if "PRIMARY KEY" in stmt:
                for dep in c.dependencies:
                    tables_with_pk_constraint.add(dep)
                # Also check schema.name
                if c.schema:
                    tables_with_pk_constraint.add(f"{c.schema}.{c.name}")

        for t in tables:
            columns = (t.attributes or {}).get("columns", [])
            has_pk_col = any(col.get("primary_key") for col in columns)
            has_pk_in_stmt = "PRIMARY KEY" in (t.statement or "").upper()
            has_separate_pk = t.object_id in tables_with_pk_constraint or t.name in tables_with_pk_constraint

            if not (has_pk_col or has_pk_in_stmt or has_separate_pk):
                table_display = f"{t.schema}.{t.name}" if t.schema else t.name
                issues.append(
                    AuditIssue(
                        id=f"pk-{t.object_id}",
                        rule_id="missing_primary_key",
                        severity=AuditSeverity.CRITICAL,
                        category=AuditCategory.INTEGRITY,
                        title=f"Table '{table_display}' has no Primary Key",
                        description=(
                            f"Table '{table_display}' lacks a declared primary key. "
                            "A primary key gives each row a stable identity for updates and references."
                        ),
                        object_id=t.object_id,
                        object_name=t.name,
                        object_type="table",
                        schema=t.schema,
                        remediation=(
                            f"Check {table_display} for a stable column or combination of columns. "
                            "Verify uniqueness and remove nulls before adding a primary key. "
                            "If no suitable key exists, consider a generated identity column."
                        ),
                    )
                )

        return issues

    def _check_unindexed_foreign_keys(
        self,
        tables: list[DumpObject],
        constraints: list[DumpObject],
        indexes: list[DumpObject],
    ) -> list[AuditIssue]:
        issues: list[AuditIssue] = []

        # Map each table to indexed first-columns
        # table_id -> list of first indexed column names (lowercase)
        indexed_cols: dict[str, set[str]] = defaultdict(set)
        for idx in indexes:
            # Match indexed column names from CREATE INDEX
            match = INDEX_COLUMNS_RE.search(idx.statement)
            if match:
                col_defs = match.group(1).split(",")
                if col_defs:
                    first_col = re.sub(r'["\s]', "", col_defs[0].split()[0]).lower()
                    for dep in idx.dependencies:
                        indexed_cols[dep].add(first_col)
                    if idx.schema:
                        indexed_cols[f"{idx.schema}.{idx.name}"].add(first_col)

        # Collect foreign keys from tables and constraints
        for t in tables:
            table_display = f"{t.schema}.{t.name}" if t.schema else t.name
            t_indexed = indexed_cols[t.object_id] | indexed_cols[t.name] | indexed_cols[table_display]

            # Check columns with foreign_key attribute
            columns = (t.attributes or {}).get("columns", [])
            for col in columns:
                if col.get("foreign_key"):
                    col_name = str(col.get("name") or "").lower()
                    if col_name and col_name not in t_indexed and not col.get("primary_key"):
                        issues.append(
                            AuditIssue(
                                id=f"unindexed-fk-{t.object_id}-{col_name}",
                                rule_id="unindexed_foreign_key",
                                severity=AuditSeverity.WARNING,
                                category=AuditCategory.PERFORMANCE,
                                title=f"Unindexed Foreign Key '{col_name}' on '{table_display}'",
                                description=(
                                    f"Column '{col_name}' references a parent table but is not indexed. "
                                    "When rows in the parent table are updated or deleted, PostgreSQL must execute "
                                    f"a sequential scan on '{table_display}' to enforce referential integrity."
                                ),
                                object_id=t.object_id,
                                object_name=t.name,
                                object_type="table",
                                schema=t.schema,
                                remediation=f"CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_{t.name}_{col_name} ON {table_display}({col_name});",
                                details={"column": col_name},
                            )
                        )

        return issues

    def _check_circular_foreign_keys(
        self, tables: list[DumpObject], constraints: list[DumpObject]
    ) -> list[AuditIssue]:
        issues: list[AuditIssue] = []

        # Build adjacency graph of foreign key dependencies: parent -> children
        graph: dict[str, set[str]] = defaultdict(set)
        for c in constraints:
            if "FOREIGN KEY" in c.statement.upper() and len(c.dependencies) >= 2:
                # First dependency is usually child, second is parent (or vice versa depending on parser)
                child = c.dependencies[0]
                parent = c.dependencies[1]
                if child != parent:
                    graph[child].add(parent)

        # Cycle detection via DFS
        visited: set[str] = set()
        rec_stack: set[str] = set()
        cycles: list[list[str]] = []

        def dfs(node: str, path: list[str]) -> None:
            visited.add(node)
            rec_stack.add(node)
            path.append(node)

            for neighbor in graph.get(node, set()):
                if neighbor not in visited:
                    dfs(neighbor, path)
                elif neighbor in rec_stack:
                    cycle_start = path.index(neighbor)
                    cycles.append(path[cycle_start:] + [neighbor])

            rec_stack.remove(node)
            path.pop()

        for node in list(graph.keys()):
            if node not in visited:
                dfs(node, [])

        seen_cycles: set[str] = set()
        for cycle in cycles:
            cycle_key = "-".join(sorted(set(cycle)))
            if cycle_key not in seen_cycles:
                seen_cycles.add(cycle_key)
                cycle_str = " -> ".join(cycle)
                issues.append(
                    AuditIssue(
                        id=f"circular-fk-{cycle_key}",
                        rule_id="circular_foreign_key",
                        severity=AuditSeverity.WARNING,
                        category=AuditCategory.INTEGRITY,
                        title=f"Circular Foreign Key dependency: {cycle_str}",
                        description=(
                            f"Tables {cycle_str} form a circular foreign key relationship. "
                            "Circular dependencies block atomic single-table truncation, complicate restore ordering, "
                            "and require deferrable constraint handling."
                        ),
                        object_id=cycle[0],
                        object_name=cycle[0],
                        object_type="table",
                        schema=None,
                        remediation="Consider declaring foreign keys as DEFERRABLE INITIALLY DEFERRED or introducing a junction table.",
                        details={"cycle": cycle},
                    )
                )

        return issues

    def _check_security_definer_functions(self, functions: list[DumpObject]) -> list[AuditIssue]:
        issues: list[AuditIssue] = []

        for fn in functions:
            stmt = fn.statement or ""
            if SECURITY_DEFINER_RE.search(stmt) and not SEARCH_PATH_RE.search(stmt):
                func_display = f"{fn.schema}.{fn.name}" if fn.schema else fn.name
                issues.append(
                    AuditIssue(
                        id=f"sec-definer-{fn.object_id}",
                        rule_id="security_definer_no_search_path",
                        severity=AuditSeverity.CRITICAL,
                        category=AuditCategory.SECURITY,
                        title=f"SECURITY DEFINER function '{func_display}' lacks fixed search_path",
                        description=(
                            f"Function '{func_display}' runs with superuser/owner privileges (SECURITY DEFINER) "
                            "but does not specify a safe `SET search_path`. A malicious user can exploit temporary schemas "
                            "or search path precedence to execute arbitrary SQL as the function owner (CWE-426)."
                        ),
                        object_id=fn.object_id,
                        object_name=fn.name,
                        object_type="function",
                        schema=fn.schema,
                        remediation=f"ALTER FUNCTION {func_display}() SET search_path = pg_catalog, pg_temp;",
                    )
                )

        return issues

    def _check_suboptimal_data_types(self, tables: list[DumpObject]) -> list[AuditIssue]:
        issues: list[AuditIssue] = []

        for t in tables:
            columns = (t.attributes or {}).get("columns", [])
            table_display = f"{t.schema}.{t.name}" if t.schema else t.name
            for col in columns:
                data_type = str(col.get("data_type") or "").lower()
                col_name = col.get("name") or "column"

                if data_type == "money":
                    issues.append(
                        AuditIssue(
                            id=f"type-money-{t.object_id}-{col_name}",
                            rule_id="suboptimal_data_type_money",
                            severity=AuditSeverity.OPTIMIZATION,
                            category=AuditCategory.STANDARDS,
                            title=f"Use of 'money' type in '{table_display}.{col_name}'",
                            description=(
                                f"Column '{col_name}' uses the PostgreSQL 'money' type, which relies on "
                                "client locale settings for currency formatting and rounding. "
                                "Modern applications should use 'numeric(p, s)' or integer cents."
                            ),
                            object_id=t.object_id,
                            object_name=t.name,
                            object_type="table",
                            schema=t.schema,
                            remediation=f"ALTER TABLE {table_display} ALTER COLUMN {col_name} TYPE numeric(12, 2);",
                            details={"column": col_name, "type": data_type},
                        )
                    )
                elif data_type in ("serial", "bigserial", "smallserial"):
                    issues.append(
                        AuditIssue(
                            id=f"type-serial-{t.object_id}-{col_name}",
                            rule_id="suboptimal_data_type_serial",
                            severity=AuditSeverity.OPTIMIZATION,
                            category=AuditCategory.STANDARDS,
                            title=f"Legacy 'serial' type in '{table_display}.{col_name}'",
                            description=(
                                f"Column '{col_name}' uses legacy '{data_type}'. PostgreSQL 10+ recommends standard SQL "
                                "'GENERATED BY DEFAULT AS IDENTITY' which provides better permission management and schema dump stability."
                            ),
                            object_id=t.object_id,
                            object_name=t.name,
                            object_type="table",
                            schema=t.schema,
                            remediation="Consider migrating to GENERATED BY DEFAULT AS IDENTITY for standard compliance.",
                            details={"column": col_name, "type": data_type},
                        )
                    )

        return issues

    def _check_wide_tables(self, tables: list[DumpObject]) -> list[AuditIssue]:
        issues: list[AuditIssue] = []

        for t in tables:
            columns = (t.attributes or {}).get("columns", [])
            col_count = len(columns)
            if col_count > 50:
                table_display = f"{t.schema}.{t.name}" if t.schema else t.name
                issues.append(
                    AuditIssue(
                        id=f"wide-table-{t.object_id}",
                        rule_id="wide_table",
                        severity=AuditSeverity.OPTIMIZATION,
                        category=AuditCategory.PERFORMANCE,
                        title=f"Wide Table '{table_display}' ({col_count} columns)",
                        description=(
                            f"Table '{table_display}' has {col_count} columns (> 50 threshold). "
                            "Very wide tables cause MVCC row bloat on updates and can exceed tuple width limits."
                        ),
                        object_id=t.object_id,
                        object_name=t.name,
                        object_type="table",
                        schema=t.schema,
                        remediation="Evaluate decomposing the table or moving optional/sparse attributes into JSONB or child tables.",
                        details={"column_count": col_count},
                    )
                )

        return issues

    def _check_redundant_indexes(self, indexes: list[DumpObject]) -> list[AuditIssue]:
        issues: list[AuditIssue] = []
        seen_signatures: dict[tuple[str, str, str], DumpObject] = {}

        for idx in indexes:
            match = INDEX_TABLE_COLUMNS_RE.search(idx.statement or "")
            if not match:
                continue
            table_name = match.group("table").strip().replace('"', "").lower()
            method = (match.group("method") or "btree").strip().lower()
            cols = re.sub(r"\s+", " ", match.group("cols").strip().replace('"', "").lower())
            sig = (table_name, method, cols)

            if sig in seen_signatures:
                primary = seen_signatures[sig]
                idx_display = f"{idx.schema}.{idx.name}" if idx.schema else idx.name
                primary_display = f"{primary.schema}.{primary.name}" if primary.schema else primary.name
                issues.append(
                    AuditIssue(
                        id=f"redundant-idx-{idx.object_id}",
                        rule_id="redundant_index",
                        severity=AuditSeverity.WARNING,
                        category=AuditCategory.PERFORMANCE,
                        title=f"Redundant index '{idx_display}' duplicates '{primary_display}'",
                        description=(
                            f"Index '{idx_display}' indexes the exact same columns ({cols}) with method '{method}' "
                            f"on '{table_name}' as '{primary_display}'. Duplicate indexes waste storage, "
                            "slow down INSERT/UPDATE/DELETE operations, and increase WAL volume."
                        ),
                        object_id=idx.object_id,
                        object_name=idx.name,
                        object_type="index",
                        schema=idx.schema,
                        remediation=f"DROP INDEX CONCURRENTLY IF EXISTS {idx_display};",
                        details={"duplicate_of": primary_display, "table": table_name, "columns": cols},
                    )
                )
            else:
                seen_signatures[sig] = idx

        return issues

    def _check_view_select_star(self, views: list[DumpObject]) -> list[AuditIssue]:
        issues: list[AuditIssue] = []
        for view in views:
            stmt = view.statement or ""
            if VIEW_SELECT_STAR_RE.search(stmt):
                view_display = f"{view.schema}.{view.name}" if view.schema else view.name
                issues.append(
                    AuditIssue(
                        id=f"view-select-star-{view.object_id}",
                        rule_id="view_select_star",
                        severity=AuditSeverity.OPTIMIZATION,
                        category=AuditCategory.STANDARDS,
                        title=f"View '{view_display}' uses SELECT *",
                        description=(
                            f"View '{view_display}' uses 'SELECT *'. In PostgreSQL, SELECT * in views is expanded "
                            "at creation time, which can break schema migrations and fetch unnecessary columns."
                        ),
                        object_id=view.object_id,
                        object_name=view.name,
                        object_type=view.object_type.value,
                        schema=view.schema,
                        remediation=f"-- Replace SELECT * in {view_display} with an explicit column list.",
                    )
                )
        return issues