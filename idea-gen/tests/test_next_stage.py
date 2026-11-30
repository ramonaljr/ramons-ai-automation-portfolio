import pytest
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from next_stage import next_stage, pipeline_of, main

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


def test_automation_order(tmp_path):
    r = tmp_path
    _w(r, "00-intake.md", "stage: intake\npipeline: automation\n"); assert next_stage(r) == "check"
    _w(r, "01-check.md", "stage: check\n"); assert next_stage(r) == "map"
    _w(r, "02-map.md", "stage: map\n"); assert next_stage(r) == "problems"
    _w(r, "03-problems.md", "stage: problems\nitems: []\n"); assert next_stage(r) == "gate1"
    _w(r, "03-problems.md", "stage: problems\nselected: []\n"); assert next_stage(r) == "gate1"
    _w(r, "03-problems.md", "stage: problems\nselected: [P1]\n"); assert next_stage(r) == "design"
    _w(r, "04-design.md", "stage: design\n"); assert next_stage(r) == "impact"
    _w(r, "05-impact.md", "stage: impact\n"); assert next_stage(r) == "gate2"
    _w(r, "05-impact.md", "stage: impact\nselected: [A1]\n"); assert next_stage(r) == "briefs"
    _w(r, "06-briefs.md", "stage: briefs\n"); assert next_stage(r) == "exports"
    (r / "exports").mkdir(); (r / "exports" / ".done").write_text("")
    assert next_stage(r) == "report"

def test_legacy_intake_without_pipeline_uses_business_order(tmp_path):
    _w(tmp_path, "00-intake.md", "stage: intake\n")
    _w(tmp_path, "01-check.md", "stage: check\n")
    assert next_stage(tmp_path) == "diagnose"
    assert pipeline_of(tmp_path) == "legacy"

def test_pipeline_cli(tmp_path, capsys):
    assert pipeline_of(tmp_path) == "legacy"
    for val in ("automation", "business"):
        _w(tmp_path, "00-intake.md", f"stage: intake\npipeline: {val}\n")
        assert main(["next_stage.py", str(tmp_path), "--pipeline"]) == 0
        assert capsys.readouterr().out.strip() == val
    _w(tmp_path, "00-intake.md", "stage: intake\n")
    main(["next_stage.py", str(tmp_path), "--pipeline"])
    assert capsys.readouterr().out.strip() == "legacy"

@pytest.mark.parametrize("text", ["not front matter", "---\n: : [bad\n---\n"])
def test_unreadable_intake_is_legacy(tmp_path, text):
    (tmp_path / "00-intake.md").write_text(text)
    assert pipeline_of(tmp_path) == "legacy"


def test_outcome_order(tmp_path):
    r = tmp_path
    _w(r, "00-intake.md", "stage: intake\npipeline: automation\nflow: outcome\n"); assert next_stage(r) == "research"
    _w(r, "01-research.md", "stage: research\n"); assert next_stage(r) == "map"
    _w(r, "02-map.md", "stage: map\n"); assert next_stage(r) == "targets"
    _w(r, "02-map.md", "stage: map\ntargets: []\n"); assert next_stage(r) == "targets"
    _w(r, "02-map.md", "stage: map\ntargets: [M2]\n"); assert next_stage(r) == "design"
    _w(r, "04-design.md", "stage: design\n"); assert next_stage(r) == "impact"
    _w(r, "05-impact.md", "stage: impact\n"); assert next_stage(r) == "build"
    _w(r, "05-impact.md", "stage: impact\nselected: []\n"); assert next_stage(r) == "build"
    _w(r, "05-impact.md", "stage: impact\nselected: [A1]\n"); assert next_stage(r) == "briefs"
    _w(r, "06-briefs.md", "stage: briefs\n"); assert next_stage(r) == "exports"
    (r / "exports").mkdir(); (r / "exports" / ".done").write_text("")
    assert next_stage(r) == "report"

def test_outcome_pipeline_of(tmp_path):
    _w(tmp_path, "00-intake.md", "stage: intake\npipeline: automation\nflow: outcome\n")
    assert pipeline_of(tmp_path) == "outcome"
    _w(tmp_path, "00-intake.md", "stage: intake\npipeline: automation\n")
    assert pipeline_of(tmp_path) == "automation"
    _w(tmp_path, "00-intake.md", "stage: intake\npipeline: business\nflow: outcome\n")
    assert pipeline_of(tmp_path) == "business"
    _w(tmp_path, "00-intake.md", "stage: intake\npipeline: automation\nflow: other\n")
    assert pipeline_of(tmp_path) == "automation"

def test_outcome_pipeline_cli(tmp_path, capsys):
    _w(tmp_path, "00-intake.md", "stage: intake\npipeline: automation\nflow: outcome\n")
    assert main(["next_stage.py", str(tmp_path), "--pipeline"]) == 0
    assert capsys.readouterr().out.strip() == "outcome"
