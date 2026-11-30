import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from next_stage import next_stage

def _w(run, name, front):
    (run / name).write_text("---\n" + front + "---\n# x\n")

def test_order(tmp_path):
    r = tmp_path
    assert next_stage(r) == "intake"
    _w(r, "00-intake.md", "stage: intake\n"); assert next_stage(r) == "check"
    _w(r, "01-check.md", "stage: check\n"); assert next_stage(r) == "diagnose"
    _w(r, "02-diagnose.md", "stage: diagnose\nitems: []\n"); assert next_stage(r) == "gate1"
    _w(r, "02-diagnose.md", "stage: diagnose\nitems: []\nselected: [P1]\n"); assert next_stage(r) == "ideate"
    _w(r, "03-ideas.md", "stage: ideas\n"); assert next_stage(r) == "judge"
    _w(r, "04-judge.md", "stage: judge\n"); assert next_stage(r) == "gate2"
    _w(r, "04-judge.md", "stage: judge\nselected: [I1]\n"); assert next_stage(r) == "refine"
    _w(r, "05-briefs.md", "stage: briefs\n"); assert next_stage(r) == "report"

def test_unreadable_diagnose_waits_at_gate1(tmp_path):
    (tmp_path / "00-intake.md").write_text("x"); (tmp_path / "01-check.md").write_text("x")
    (tmp_path / "02-diagnose.md").write_text("not front matter")
    assert next_stage(tmp_path) == "gate1"

def test_empty_selected_keeps_waiting_at_gates(tmp_path):
    r = tmp_path
    _w(r, "00-intake.md", "stage: intake\n"); _w(r, "01-check.md", "stage: check\n")
    _w(r, "02-diagnose.md", "stage: diagnose\nselected: []\n"); assert next_stage(r) == "gate1"
    _w(r, "02-diagnose.md", "stage: diagnose\nselected: [P1]\n")
    _w(r, "03-ideas.md", "stage: ideas\n")
    _w(r, "04-judge.md", "stage: judge\nselected: []\n"); assert next_stage(r) == "gate2"
