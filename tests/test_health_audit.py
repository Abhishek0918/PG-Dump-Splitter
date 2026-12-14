from __future__ import annotations

from pgsplit.audit.engine import SchemaHealthAuditEngine
from pgsplit.models.metadata import DumpObject
from pgsplit.models.object_types import ObjectType


def test_audit_clean_schema_grade_a():
    engine = SchemaHealthAuditEngine()

    objects = [
        DumpObject(
            object_id="public.users",
            object_type=ObjectType.TABLE,
            schema="public",
            name="users",
            statement="CREATE TABLE public.users (id integer PRIMARY KEY, email text NOT NULL);",
            attributes={
                "columns": [
                    {"name": "id", "data_type": "integer", "primary_key": True, "not_null": True},
                    {"name": "email", "data_type": "text", "primary_key": False, "not_null": True},
                ]
            },
        )
    ]

    report = engine.audit(objects, job_id="test-clean")
    assert report.summary.score == 100
    assert report.summary.grade == "A"
    assert report.summary.total_issues == 0
    assert report.summary.critical_count == 0
    assert "missing_primary_keys" in report.passed_rules


def test_audit_detects_missing_primary_key():
    engine = SchemaHealthAuditEngine()

    objects = [
        DumpObject(
            object_id="public.logs",
            object_type=ObjectType.TABLE,
            schema="public",
            name="logs",
            statement="CREATE TABLE public.logs (message text, logged_at timestamp);",
            attributes={
                "columns": [
                    {"name": "message", "data_type": "text", "primary_key": False},
                    {"name": "logged_at", "data_type": "timestamp", "primary_key": False},
                ]
            },
        )
    ]

    report = engine.audit(objects, job_id="test-missing-pk")
    assert report.summary.critical_count == 1
    assert report.summary.score < 100
    assert any(i.rule_id == "missing_primary_key" for i in report.issues)
    pk_issue = next(i for i in report.issues if i.rule_id == "missing_primary_key")
    assert pk_issue.severity.value == "critical"
    assert "logs" in pk_issue.title
    assert "verify uniqueness" in pk_issue.remediation.lower()
    assert "PRIMARY KEY (id)" not in pk_issue.remediation


def test_audit_detects_unindexed_foreign_key():
    engine = SchemaHealthAuditEngine()

    objects = [
        DumpObject(
            object_id="public.orders",
            object_type=ObjectType.TABLE,
            schema="public",
            name="orders",
            statement="CREATE TABLE public.orders (id integer PRIMARY KEY, user_id integer);",
            attributes={
                "columns": [
                    {"name": "id", "data_type": "integer", "primary_key": True},
                    {"name": "user_id", "data_type": "integer", "foreign_key": True},
                ]
            },
        )
    ]

    report = engine.audit(objects, job_id="test-unindexed-fk")
    assert report.summary.warning_count >= 1
    unindexed = next((i for i in report.issues if i.rule_id == "unindexed_foreign_key"), None)
    assert unindexed is not None
    assert unindexed.details["column"] == "user_id"


def test_audit_recognizes_indexed_foreign_key():
    engine = SchemaHealthAuditEngine()

    objects = [
        DumpObject(
            object_id="public.orders",
            object_type=ObjectType.TABLE,
            schema="public",
            name="orders",
            statement="CREATE TABLE public.orders (id integer PRIMARY KEY, user_id integer);",
            attributes={
                "columns": [
                    {"name": "id", "data_type": "integer", "primary_key": True},
                    {"name": "user_id", "data_type": "integer", "foreign_key": True},
                ]
            },
        ),
        DumpObject(
            object_id="public.idx_orders_user_id",
            object_type=ObjectType.INDEX,
            schema="public",
            name="idx_orders_user_id",
            statement="CREATE INDEX idx_orders_user_id ON public.orders (user_id);",
            dependencies=["public.orders"],
        ),
    ]

    report = engine.audit(objects, job_id="test-indexed-fk")
    assert not any(i.rule_id == "unindexed_foreign_key" for i in report.issues)


def test_audit_detects_security_definer_without_search_path():
    engine = SchemaHealthAuditEngine()

    objects = [
        DumpObject(
            object_id="public.elevated_func",
            object_type=ObjectType.FUNCTION,
            schema="public",
            name="elevated_func",
            statement="CREATE FUNCTION public.elevated_func() RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN NULL; END; $$;",
        )
    ]

    report = engine.audit(objects, job_id="test-sec-definer")
    assert any(i.rule_id == "security_definer_no_search_path" for i in report.issues)
    sec_issue = next(i for i in report.issues if i.rule_id == "security_definer_no_search_path")
    assert sec_issue.severity.value == "critical"


def test_audit_detects_suboptimal_money_type():
    engine = SchemaHealthAuditEngine()

    objects = [
        DumpObject(
            object_id="public.prices",
            object_type=ObjectType.TABLE,
            schema="public",
            name="prices",
            statement="CREATE TABLE public.prices (id integer PRIMARY KEY, amount money);",
            attributes={
                "columns": [
                    {"name": "id", "data_type": "integer", "primary_key": True},
                    {"name": "amount", "data_type": "money"},
                ]
            },
        )
    ]

    report = engine.audit(objects, job_id="test-suboptimal-type")
    assert any(i.rule_id == "suboptimal_data_type_money" for i in report.issues)


def test_audit_detects_redundant_indexes():
    engine = SchemaHealthAuditEngine()

    objects = [
        DumpObject(
            object_id="public.users",
            object_type=ObjectType.TABLE,
            schema="public",
            name="users",
            statement="CREATE TABLE public.users (id integer PRIMARY KEY, email text);",
            attributes={
                "columns": [
                    {"name": "id", "data_type": "integer", "primary_key": True},
                    {"name": "email", "data_type": "text"},
                ]
            },
        ),
        DumpObject(
            object_id="public.users#indexes.idx_users_email_1",
            object_type=ObjectType.INDEX,
            schema="public",
            name="idx_users_email_1",
            statement="CREATE INDEX idx_users_email_1 ON public.users (email);",
        ),
        DumpObject(
            object_id="public.users#indexes.idx_users_email_2",
            object_type=ObjectType.INDEX,
            schema="public",
            name="idx_users_email_2",
            statement="CREATE INDEX idx_users_email_2 ON public.users USING btree (email);",
        ),
    ]

    report = engine.audit(objects, job_id="test-redundant-idx")
    dup_issue = next((i for i in report.issues if i.rule_id == "redundant_index"), None)
    assert dup_issue is not None
    assert dup_issue.severity.value == "warning"
    assert "DROP INDEX CONCURRENTLY IF EXISTS" in dup_issue.remediation


def test_audit_detects_view_select_star():
    engine = SchemaHealthAuditEngine()

    objects = [
        DumpObject(
            object_id="public.active_users",
            object_type=ObjectType.VIEW,
            schema="public",
            name="active_users",
            statement="CREATE VIEW public.active_users AS SELECT * FROM public.users WHERE active = true;",
        )
    ]

    report = engine.audit(objects, job_id="test-view-star")
    view_issue = next((i for i in report.issues if i.rule_id == "view_select_star"), None)
    assert view_issue is not None
    assert view_issue.severity.value == "optimization"