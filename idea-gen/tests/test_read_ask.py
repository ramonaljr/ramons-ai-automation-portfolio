import json, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import pytest
from read_ask import main

GOOD = 'question: "Which process?"\noptions: ["Quoting", "Dispatch"]\ndefault: "Quoting"\nwhy: "It scopes the map."\n'


def run(tmp_path, text):
    f = tmp_path / "ask.yaml"
    f.write_text(text)
    return main(["read_ask.py", str(f)])


def test_valid_prints_json(tmp_path, capsys):
    assert run(tmp_path, GOOD) == 0
    out = json.loads(capsys.readouterr().out)
    assert out == {"question": "Which process?", "options": ["Quoting", "Dispatch"], "default": "Quoting", "why": "It scopes the map."}


def test_why_is_optional(tmp_path, capsys):
    assert run(tmp_path, GOOD.replace('why: "It scopes the map."\n', "")) == 0
    assert json.loads(capsys.readouterr().out)["why"] == ""


@pytest.mark.parametrize("text,frag", [
    ('question: ""\noptions: [a, b]\ndefault: a\n', "question"),
    ("question: q\noptions: [a]\ndefault: a\n", "options"),
    ("question: q\noptions: [a, 2]\ndefault: a\n", "options"),
    ("question: q\noptions: [a, b]\ndefault: 3\n", "default"),
    ("- not a mapping\n", "mapping"),
    ("question: [unclosed\n", "cannot read"),
])
def test_invalid(tmp_path, capsys, text, frag):
    assert run(tmp_path, text) == 1
    out = capsys.readouterr().out
    assert out.startswith("ERROR:") and frag in out


def test_missing_file(tmp_path, capsys):
    assert main(["read_ask.py", str(tmp_path / "nope.yaml")]) == 1
    assert "ERROR:" in capsys.readouterr().out


def test_caps_lengths_and_option_count(tmp_path, capsys):
    opts = ", ".join(f'"{c * 200}"' for c in "abcdefgh")   # 8 options of 200 chars
    text = f'question: "{"q" * 900}"\noptions: [{opts}]\ndefault: "{"a" * 200}"\n'
    assert run(tmp_path, text) == 0
    out = json.loads(capsys.readouterr().out)
    assert len(out["question"]) == 500
    assert len(out["options"]) == 6 and all(len(o) == 120 for o in out["options"])
    assert out["default"] == "a" * 120 and out["default"] in out["options"]


def test_default_not_in_options_falls_back_to_first(tmp_path, capsys):
    assert run(tmp_path, "question: q\noptions: [alpha, beta]\ndefault: gamma\n") == 0
    assert json.loads(capsys.readouterr().out)["default"] == "alpha"


def test_rejects_files_over_20kb_before_parsing(tmp_path, capsys):
    assert run(tmp_path, GOOD + "# " + "x" * 21000 + "\n") == 1
    out = capsys.readouterr().out
    assert out.startswith("ERROR:") and "20 KB" in out
