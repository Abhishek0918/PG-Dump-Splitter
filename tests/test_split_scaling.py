from io import StringIO

from pgsplit.core.config import SplitterConfig
from pgsplit.dependency.graph_builder import DependencyGraph
from pgsplit.dependency.restore_order import grouped_restore_order
from pgsplit.models.metadata import DumpObject
from pgsplit.models.object_types import ObjectType
from pgsplit.parser.lexer import stream_sql_statements
from pgsplit.writers.file_writer import SplitFileWriter


def test_collision_sequence_skips_existing_and_interleaved_files(tmp_path):
    writer = SplitFileWriter(SplitterConfig())

    def write(name, value):
        obj = DumpObject(name, ObjectType.TABLE, "shop", name, value)
        return writer.write(tmp_path, obj)

    original = write("a b", "original")
    existing = original.with_name("a_b__002.sql")
    existing.write_text("keep")
    assert write("a/b", "one").name == "a_b__001.sql"
    assert write("a b", "three").name == "a_b__003.sql"
    interleaved = write("a_b__004", "other")
    assert write("a/b", "five").name == "a_b__005.sql"
    assert original.read_text() == "original\n"
    assert existing.read_text() == "keep"
    assert interleaved.read_text() == "other\n"


def test_restore_priority_when_new_work_becomes_ready_and_cycles_remain():
    def obj(name, deps, kind=ObjectType.TABLE):
        return DumpObject(name, kind, None, name, "", dependencies=deps)

    objects = [
        obj("view", [], ObjectType.VIEW),
        obj("b", ["a", "a", "external"]),
        obj("a", []),
        obj("y", ["x"]),
        obj("x", ["y"]),
    ]
    graph = DependencyGraph()
    for item in objects:
        graph.add_object(item)
    plan = grouped_restore_order(objects, graph.topological_order())
    assert [item["object_id"] for item in plan] == ["a", "b", "view", "x", "y"]


def test_lexer_keeps_exact_multiline_bodies_quotes_and_comments():
    chunks = [
        "-- leading ;\nDO $tag$\nBEGIN\n  PERFORM 'semi;'; -- $$\nEND;\n$tag$;",
        """SELECT 'a'';b', "a"";b", '/*;*/';""",
        "/* outer /* ; */ */ SELECT 1;",
    ]
    statements = list(stream_sql_statements(StringIO("".join(chunks))))
    assert [s.text for s in statements] == chunks
    assert [(s.line_start, s.line_end) for s in statements] == [(1, 6), (6, 6), (6, 6)]


def test_pg_dump_header_inheritance_and_late_keys(tmp_path):
    from pgsplit.core.engine import DumpSplitterEngine

    dump = tmp_path / "sample.sql"
    dump.write_text("""
-- Section (pg_dump)
CREATE TABLE shop.base (id integer PRIMARY KEY, code text);
CREATE TABLE shop.child (extra text, CHECK (extra <> '')) INHERITS (shop.base);
CREATE TABLE shop.leaf () INHERITS (shop.child);
ALTER TABLE ONLY shop.child ADD CONSTRAINT child_key PRIMARY KEY (code);
ALTER TABLE ONLY shop.child ADD CONSTRAINT child_ref FOREIGN KEY (id) REFERENCES shop.base(id);
""")
    result = DumpSplitterEngine(SplitterConfig()).split_dump(dump, tmp_path / "out")
    attrs = {o.object_id: o.attributes for o in result.objects}
    child = attrs["shop.child"]["columns"]
    assert [c["name"] for c in child] == ["id", "code", "extra"]
    assert child[0]["foreign_key"] and not child[0]["primary_key"]
    assert child[1]["primary_key"] and child[1]["not_null"]
    assert attrs["shop.base"]["columns"][0]["primary_key"]
    leaf = attrs["shop.leaf"]["columns"]
    assert len(leaf) == 3
    assert not any(c["primary_key"] or c["foreign_key"] for c in leaf)
