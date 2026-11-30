# idea-gen/tests/test_validate_stage.py
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from validate_stage import validate

CRIT = ["demand", "competition", "effort", "money", "fit"]

def test_valid_diagnose_has_no_errors():
    meta = {"stage": "diagnose", "items": [
        {"id": "P1", "pain": "Missed calls", "evidence": ["https://x.com/a"], "severity": 4}]}
    assert validate(meta) == []

def test_diagnose_missing_evidence_and_bad_severity():
    meta = {"stage": "diagnose", "items": [{"id": "P1", "pain": "x", "evidence": [], "severity": 9}]}
    errs = validate(meta)
    assert any("evidence" in e for e in errs)
    assert any("severity" in e for e in errs)

def test_unknown_stage():
    assert validate({"stage": "nope"}) == ["unknown stage: 'nope'"]

def test_intake_rejects_bad_idea_type():
    meta = {"stage": "intake", "industry": "dental", "idea_type": "crypto",
            "region": "US", "constraints": "solo"}
    assert any("idea_type" in e for e in validate(meta))

def test_check_requires_http_source():
    meta = {"stage": "check", "items": [
        {"id": "S1", "angle": "market", "finding": "f", "source": "my head"}]}
    assert any("source" in e for e in validate(meta))

def test_judge_requires_all_criteria():
    meta = {"stage": "judge", "items": [{"id": "I1",
            "scores": {"demand": 4}, "reasons": {c: "r" for c in CRIT}}]}
    errs = validate(meta)
    assert any("competition" in e for e in errs)

def test_briefs_need_three_next_steps():
    item = {"id": "I1", "problem": "p", "solution": "s", "mvp": "m",
            "first_customers": "f", "risks": "r", "next_steps": ["a", "b"]}
    assert any("next_steps" in e for e in validate({"stage": "briefs", "items": [item]}))

def test_empty_items_is_error():
    assert any("items" in e for e in validate({"stage": "ideas", "items": []}))

import subprocess
SCRIPT = pathlib.Path(__file__).parents[1] / "scripts" / "validate_stage.py"

def run_cli(*args):
    return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)],
                          capture_output=True, text=True)

def assert_clean_failure(r):
    assert r.returncode == 1
    assert "ERROR" in r.stdout or "usage" in r.stdout.lower()
    assert "Traceback" not in r.stderr

def test_cli_bad_yaml(tmp_path):
    f = tmp_path / "x.md"; f.write_text("---\nstage: [oops\n---\n")
    assert_clean_failure(run_cli(f))

def test_cli_missing_file(tmp_path):
    assert_clean_failure(run_cli(tmp_path / "nope.md"))

def test_cli_no_front_matter(tmp_path):
    f = tmp_path / "x.md"; f.write_text("# hi\n")
    assert_clean_failure(run_cli(f))

def test_cli_list_front_matter(tmp_path):
    f = tmp_path / "x.md"; f.write_text("---\n- a\n---\n")
    assert_clean_failure(run_cli(f))

def test_cli_string_item(tmp_path):
    f = tmp_path / "03-ideas.md"; f.write_text("---\nstage: ideas\nitems: [oops]\n---\n")
    r = run_cli(f)
    assert_clean_failure(r)
    assert "must be a mapping" in r.stdout

def test_cli_judge_scores_string(tmp_path):
    f = tmp_path / "04-judge.md"
    f.write_text("---\nstage: judge\nitems:\n  - {id: I1, scores: x, reasons: {}}\n---\n")
    r = run_cli(f)
    assert_clean_failure(r)
    assert "'scores' must be a mapping" in r.stdout

def test_cli_wrong_argc():
    assert_clean_failure(run_cli())

def test_cli_ok(tmp_path):
    f = tmp_path / "02-diagnose.md"
    f.write_text("---\nstage: diagnose\nitems:\n  - {id: P1, pain: a, evidence: [u], severity: 3}\n---\n")
    r = run_cli(f)
    assert r.returncode == 0 and r.stdout.strip() == "OK"

def test_cli_cross_check_skipped_when_validate_fails(tmp_path):
    (tmp_path / "02-diagnose.md").write_text("---\n- broken\n---\n")
    f = tmp_path / "03-ideas.md"
    f.write_text("---\nstage: ideas\nitems:\n  - {id: I1, title: t, solves: [], pitch: p}\n---\n")
    r = run_cli(f)
    assert_clean_failure(r)
    assert "sibling" not in r.stdout

def test_bool_score_rejected():
    meta = {"stage": "diagnose", "items": [
        {"id": "P1", "pain": "x", "evidence": ["u"], "severity": True}]}
    assert any("severity" in e for e in validate(meta))

def test_duplicate_ids_reported():
    item = {"id": "P1", "pain": "x", "evidence": ["u"], "severity": 3}
    errs = validate({"stage": "diagnose", "items": [item, dict(item)]})
    assert "diagnose: duplicate id P1" in errs

def test_non_dict_item_reported_and_validation_continues():
    good = {"id": "P1", "pain": "x", "evidence": ["u"], "severity": 3}
    bad = {"id": "P2", "pain": "", "evidence": ["u"], "severity": 3}
    errs = validate({"stage": "diagnose", "items": ["oops", good, bad]})
    assert "diagnose item 0: must be a mapping" in errs
    assert any("item 2" in e and "pain" in e for e in errs)

def test_judge_scores_and_reasons_must_be_mappings():
    errs = validate({"stage": "judge", "items": [{"id": "I1", "scores": "x", "reasons": [1]}]})
    assert "judge item 0: 'scores' must be a mapping" in errs
    assert "judge item 0: 'reasons' must be a mapping" in errs


def test_unhashable_stage_is_reported_not_raised():
    assert validate({"stage": ["a"]}) == ["unknown stage: ['a']"]


def test_unhashable_idea_type_and_angle_are_reported_not_raised():
    intake = {"stage": "intake", "industry": "d", "region": "US", "constraints": "c", "idea_type": ["x"]}
    assert any("idea_type" in e for e in validate(intake))
    check = {"stage": "check", "items": [{"id": "S1", "angle": {"a": 1}, "finding": "f", "source": "https://x"}]}
    assert any("angle" in e for e in validate(check))

_INTAKE = {"stage": "intake", "industry": "x", "idea_type": "startup", "region": "none", "constraints": "none"}

def test_intake_without_mode_is_valid():
    assert validate(dict(_INTAKE)) == []

def test_intake_idea_mode_needs_seed():
    errs = validate({**_INTAKE, "mode": "idea"})
    assert any("seed" in e for e in errs)

def test_intake_null_mode_rejected():
    assert any("mode" in e for e in validate({**_INTAKE, "mode": None}))

def test_intake_pipeline_must_be_known():
    assert validate({**_INTAKE, "pipeline": "business"}) == []
    assert any("pipeline" in e for e in validate({**_INTAKE, "pipeline": "foo"}))

def test_intake_automation_needs_process_and_tools():
    ok = {**_INTAKE, "pipeline": "automation", "process": "quoting", "tools": "none"}
    assert validate(ok) == []
    assert any("process" in e for e in validate({k: v for k, v in ok.items() if k != "process"}))
    assert any("tools" in e for e in validate({**ok, "tools": ""}))
