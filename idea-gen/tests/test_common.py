# idea-gen/tests/test_common.py
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import pytest
from common import load_stage

def test_load_stage_splits_front_matter_and_body(tmp_path):
    f = tmp_path / "02-diagnose.md"
    f.write_text("---\nstage: diagnose\nitems: []\n---\n# Body\ntext\n")
    meta, body = load_stage(f)
    assert meta == {"stage": "diagnose", "items": []}
    assert body.startswith("# Body")

def test_load_stage_without_front_matter_raises(tmp_path):
    f = tmp_path / "x.md"
    f.write_text("# no front matter")
    with pytest.raises(ValueError, match="front matter"):
        load_stage(f)

def test_load_stage_bad_yaml_raises_valueerror(tmp_path):
    f = tmp_path / "x.md"
    f.write_text("---\nstage: [unclosed\n---\nbody\n")
    with pytest.raises(ValueError, match="invalid YAML front matter"):
        load_stage(f)

def test_load_stage_non_mapping_raises(tmp_path):
    f = tmp_path / "x.md"
    f.write_text("---\n- a\n- b\n---\nbody\n")
    with pytest.raises(ValueError, match="must be a mapping"):
        load_stage(f)

def test_load_stage_empty_front_matter_is_empty_dict(tmp_path):
    f = tmp_path / "x.md"
    f.write_text("---\n---\nbody\n")
    assert load_stage(f)[0] == {}

def test_load_stage_reads_utf8(tmp_path):
    f = tmp_path / "x.md"
    f.write_bytes("---\ntitle: café ✓\n---\nbody\n".encode("utf-8"))
    assert load_stage(f)[0]["title"] == "café ✓"
