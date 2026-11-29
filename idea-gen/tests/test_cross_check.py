# idea-gen/tests/test_cross_check.py
import sys, pathlib, subprocess
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from validate_stage import cross_check

def write(p, text): p.write_text(text); return p

DIAG = """---
stage: diagnose
selected: [P1]
items:
  - {id: P1, pain: a, evidence: [u], severity: 3}
  - {id: P2, pain: b, evidence: [u], severity: 3}
---
"""

def test_idea_solving_unselected_pain_is_error(tmp_path):
    write(tmp_path / "02-diagnose.md", DIAG)
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P2"]}]}
    errs = cross_check(meta, tmp_path / "03-ideas.md")
    assert any("P2" in e for e in errs)

def test_idea_solving_selected_pain_ok(tmp_path):
    write(tmp_path / "02-diagnose.md", DIAG)
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P1"]}]}
    assert cross_check(meta, tmp_path / "03-ideas.md") == []

def test_judge_unknown_idea_id_is_error(tmp_path):
    write(tmp_path / "03-ideas.md", "---\nstage: ideas\nitems:\n  - {id: I1}\n---\n")
    meta = {"stage": "judge", "items": [{"id": "I9"}]}
    assert any("I9" in e for e in cross_check(meta, tmp_path / "04-judge.md"))

def test_cli_exit_code(tmp_path):
    f = write(tmp_path / "02-diagnose.md", "---\nstage: diagnose\nitems: []\n---\n")
    script = pathlib.Path(__file__).parents[1] / "scripts" / "validate_stage.py"
    r = subprocess.run([sys.executable, str(script), str(f)], capture_output=True, text=True)
    assert r.returncode == 1 and "ERROR" in r.stdout
