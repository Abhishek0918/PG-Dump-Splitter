from pgsplit.core.config import SplitterConfig
from pgsplit.core.engine import DumpSplitterEngine
from pgsplit.extractor.dependency_extractor import detect_dependencies
from pgsplit.models.object_types import ObjectType
from pgsplit.parser.object_detector import detect_object


def test_memory_and_disk_split_agree(tmp_path):
    source = tmp_path / "example.sql"
    source.write_bytes(
        b'-- CREATE marker\r\nCREATE TABLE public."a b" (v text);\r\n'
        b'CREATE TABLE public."a/b" (v text);\r\n'
        b'COPY public."a b" (v) FROM stdin;\r\n--not a comment\r\n\\.\r\n'
        b'COPY public."a/b" (v) FROM stdin;\r\nhello\r\n\\.\r\n'
        b"CREATE FUNCTION public.f() RETURNS text AS $$\n-- test\nSELECT ';'\n$$ LANGUAGE sql;\n"
    )
    files = {}
    engine = DumpSplitterEngine(SplitterConfig())
    disk = engine.split_dump(source, tmp_path / "disk")
    memory = engine.split_dump(source, tmp_path / "memory", files=files)
    assert len(files) == len(disk.objects) == 5
    assert [obj.to_dict() for obj in memory.objects] == [obj.to_dict() for obj in disk.objects]
    for path, text in files.items():
        assert text.encode() == (tmp_path / "disk" / path).read_bytes()
    assert (tmp_path / "memory/combined_restore.sql").read_bytes() == (tmp_path / "disk/combined_restore.sql").read_bytes()


def test_keyword_filters_preserve_case_positions_and_pattern_priority():
    sql = "-- recreate a view\nCrEaTe OR REPLACE VIEW shop.v AS SELECT * FROM shop.items JOIN shop.users USING (id);"
    assert detect_object(sql).object_type == ObjectType.VIEW
    assert detect_dependencies(sql, "shop.v") == ["shop.items", "shop.users"]
    assert detect_object("-- café\nCREATE TABLE t(id int);").name == "t"
    nested = "CREATE FUNCTION a() RETURNS void AS $$ CREATE TABLE t(id int); $$ LANGUAGE sql;"
    assert detect_object(nested).object_type == ObjectType.TABLE
