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
