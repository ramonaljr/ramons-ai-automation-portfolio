import pathlib, subprocess, sys
import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "strip_key.py"
sys.path.insert(0, str(ROOT / "scripts"))
from common import load_stage


def _cli(*args):
    r = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, text=True)
    return r.returncode, r.stdout.strip()


def _write(p, meta, body="Body text\n"):
    p.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body, encoding="utf-8")


def test_removes_the_key_and_keeps_everything_else(tmp_path):
    f = tmp_path / "02-map.md"
    _write(f, {"stage": "map", "targets": [{"kpi": "x"}], "items": [1, 2]}, "Hello\n\nWorld\n")
    code, out = _cli(f, "targets")
    assert code == 0 and out == "stripped"
    meta, body = load_stage(f)
    assert "targets" not in meta and meta["items"] == [1, 2] and meta["stage"] == "map"
    assert body == "Hello\n\nWorld\n"


def test_absent_key_leaves_the_file_byte_for_byte(tmp_path):
    f = tmp_path / "05-impact.md"
    f.write_text("---\nstage:   impact\nitems: [1,   2]\n---\nBody\n", encoding="utf-8")
    before = f.read_bytes()
    code, out = _cli(f, "selected")
    assert code == 0 and out == "clean"
    assert f.read_bytes() == before


def test_missing_or_broken_file_is_left_alone(tmp_path):
    assert _cli(tmp_path / "nope.md", "selected") == (0, "clean")
    f = tmp_path / "bad.md"
    f.write_text("no front matter", encoding="utf-8")
    assert _cli(f, "selected") == (0, "clean")
    assert f.read_text() == "no front matter"


def test_only_gate_keys_may_be_stripped(tmp_path):
    f = tmp_path / "x.md"
    _write(f, {"items": [1]})
    code, out = _cli(f, "items")
    assert code == 1 and out.startswith("ERROR")
    assert "items" in load_stage(f)[0]
