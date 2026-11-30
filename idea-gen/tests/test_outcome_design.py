import copy, pathlib, shutil, sys
import yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from common import load_stage
from validate_stage import validate, cross_check

FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "outcome"


def _run(tmp_path):
    run = tmp_path / "run"
    if not run.exists():
        shutil.copytree(FIXTURE, run)
    return run


def _errs(run, mutate=lambda m: None):
    meta, _ = load_stage(run / "04-design.md")
    mutate(meta)
    p = run / "04-design.md"
    return validate(meta, p) or cross_check(meta, p)


def test_fixture_design_validates(tmp_path):
    assert _errs(_run(tmp_path)) == []


def test_unfixed_targeted_leak_fails(tmp_path):
    def drop(m): m["automations"] = [a for a in m["automations"] if a["id"] != "A3"]
    errs = _errs(_run(tmp_path), drop)
    assert any("L3" in e and "booked jobs per week" in e for e in errs)


def test_unlinked_leak_need_not_be_fixed(tmp_path):
    def drop(m): m["automations"] = [a for a in m["automations"] if a["id"] != "A2"]   # L2 has no kpi
    assert _errs(_run(tmp_path), drop) == []


def test_untargeted_kpi_leak_need_not_be_fixed(tmp_path):
    run = _run(tmp_path)
    meta, body = load_stage(run / "02-map.md")
    meta["targets"] = [t for t in meta["targets"] if t["kpi"] != "booked jobs per week"]
    (run / "02-map.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    def drop(m): m["automations"] = [a for a in m["automations"] if a["id"] != "A3"]
    # targets now miss an intake KPI, but design coverage only follows what targets lists
    errs = _errs(run, drop)
    assert not any("L3" in e for e in errs)


def test_design_needs_targets_in_the_map(tmp_path):
    run = _run(tmp_path)
    meta, body = load_stage(run / "02-map.md")
    del meta["targets"]
    (run / "02-map.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    assert any("targets" in e for e in _errs(run))


def test_fixes_must_name_a_leak_in_the_map(tmp_path):
    def bad(m): m["automations"][0]["fixes"] = ["L1", "L9"]
    assert any("L9" in e for e in _errs(_run(tmp_path), bad))


def test_fixes_shape(tmp_path):
    def bad(m): m["automations"][0]["fixes"] = []
    assert any("fixes" in e for e in _errs(_run(tmp_path), bad))


def test_moves_kpi_not_in_intake_fails(tmp_path):
    def bad(m): m["automations"][0]["moves"][0]["kpi"] = "customer happiness"
    assert any("customer happiness" in e for e in _errs(_run(tmp_path), bad))


def test_moves_shape(tmp_path):
    def inv(m): m["automations"][0]["moves"][0]["delta"] = {"low": 5, "high": 1, "unit": "pct"}
    assert any("low must be <= high" in e for e in _errs(_run(tmp_path), inv))
    def nounit(m): m["automations"][0]["moves"][0]["delta"].pop("unit")
    assert any("unit" in e for e in _errs(_run(tmp_path), nounit))
    def nobasis(m): m["automations"][0]["moves"][0]["basis"] = "because"
    assert any("basis" in e for e in _errs(_run(tmp_path), nobasis))
    def empty(m): m["automations"][0]["moves"] = []
    assert any("moves" in e for e in _errs(_run(tmp_path), empty))


def test_bad_spec_steps_ref_fails(tmp_path):
    def bad(m): m["automations"][0]["future_steps"][1]["spec_steps"] = ["s7"]
    assert any("s7" in e for e in _errs(_run(tmp_path), bad))


def test_automated_step_needs_spec_steps(tmp_path):
    def bad(m): del m["automations"][0]["future_steps"][1]["spec_steps"]
    assert any("spec_steps" in e for e in _errs(_run(tmp_path), bad))


def test_three_new_tools_fails(tmp_path):
    def bad(m): m["automations"][0]["new_tools"] = [{"name": n, "usd_month": 5} for n in "abc"]
    assert any("new_tools" in e for e in _errs(_run(tmp_path), bad))


def test_new_tools_shape(tmp_path):
    def bad(m): m["automations"][0]["new_tools"] = [{"name": "Twilio", "usd_month": -1}]
    assert any("usd_month" in e for e in _errs(_run(tmp_path), bad))
    def noname(m): m["automations"][0]["new_tools"] = [{"usd_month": 1}]
    assert any("name" in e for e in _errs(_run(tmp_path), noname))


def test_outcome_design_keeps_v2_spec_rules(tmp_path):
    def bad(m): m["automations"][0]["spec"]["steps"][0]["config"]["to"] = "someone@example.com"
    assert any("example.com" in e for e in _errs(_run(tmp_path), bad))


def test_moves_unit_must_match_the_baseline_unit(tmp_path):
    def bad(m): m["automations"][0]["moves"][0]["delta"]["unit"] = "jobs_week"
    errs = _errs(_run(tmp_path), bad)
    assert any("answered leads %" in e and "unit" in e and "pct" in e for e in errs)


def test_independent_move_references_its_own_leak_and_existing_evidence(tmp_path):
    run = _run(tmp_path)

    def add_evidence(design, leaks, basis):
        design["automations"][0]["moves"][0].update(leaks=leaks, independence_basis=basis)

    assert _errs(run, lambda meta: add_evidence(meta, ["L1"], "S1 describes phone leads only")) == []
    assert any("automation's fixes" in e for e in _errs(run, lambda meta: add_evidence(meta, ["L99"], "S1")))
    assert any("not a finding" in e for e in _errs(run, lambda meta: add_evidence(meta, ["L1"], "S999")))
    assert any("independence_basis" in e for e in _errs(run, lambda meta: add_evidence(meta, ["L1"], "assumption: split")))


def test_moves_follow_explicit_decrease_and_legacy_increase(tmp_path):
    run = _run(tmp_path)
    path = run / "02-map.md"
    meta, body = load_stage(path)

    def decrease(design):
        design["automations"][0]["moves"][0]["delta"] = {"low": -20, "high": -15, "unit": "pct"}

    assert any("direction (increase)" in e for e in _errs(run, decrease))
    meta["baseline"][0]["direction"] = "decrease"
    path.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    assert _errs(run, decrease) == []
    assert any("direction (decrease)" in e for e in _errs(run))


def test_pct_unit_aliases_count_as_the_same_unit(tmp_path):
    run = _run(tmp_path)
    meta, body = load_stage(run / "02-map.md")
    meta["baseline"][0]["value"]["unit"] = "%"   # the design's delta says "pct"
    (run / "02-map.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    assert _errs(run) == []
    def percent(m): m["automations"][0]["moves"][0]["delta"]["unit"] = "Percent"
    assert _errs(run, percent) == []
    def other(m): m["automations"][0]["moves"][0]["delta"]["unit"] = "jobs_week"
    assert any("answered leads %" in e and "unit" in e for e in _errs(run, other))


def test_future_step_lane_must_exist_in_the_map(tmp_path):
    def bad(m): m["automations"][0]["future_steps"][0]["lane"] = "Plumber"
    assert any("Plumber" in e for e in _errs(_run(tmp_path), bad))


def test_outcome_design_does_not_need_solves(tmp_path):
    meta, _ = load_stage(_run(tmp_path) / "04-design.md")
    assert all("solves" not in a for a in meta["automations"])


# ---- v2 (no flow) designs are unchanged ----
V2 = {"stage": "design", "automations": [{
    "id": "A1", "solves": ["P1"],
    "future_steps": [
        {"id": "M1", "lane": "Customer", "label": "Asks", "tool": "Form", "minutes": 1, "pain": False, "automated": False},
        {"id": "M2", "lane": "Office", "label": "Replies", "tool": "Gmail", "minutes": 0, "pain": False, "automated": True}],
    "human_steps": [], "tools": ["Gmail (already in intake)"],
    "spec": {"name": "Reply", "trigger": {"kind": "form", "name": "F", "config": {"title": "T"}},
             "steps": [{"id": "s1", "kind": "set", "name": "x", "config": {"fields": {}}}]}}]}


def test_v2_design_still_validates(tmp_path):
    assert validate(copy.deepcopy(V2)) == []
    run = tmp_path / "v2"
    run.mkdir()
    (run / "00-intake.md").write_text("---\nstage: intake\npipeline: automation\n---\n")
    assert validate(copy.deepcopy(V2), run / "04-design.md") == []


def test_v2_design_does_not_get_outcome_rules(tmp_path):
    run = tmp_path / "v2"
    run.mkdir()
    (run / "00-intake.md").write_text("---\nstage: intake\npipeline: automation\n---\n")
    bad = copy.deepcopy(V2); del bad["automations"][0]["solves"]
    assert any("solves" in e for e in validate(bad, run / "04-design.md"))
    assert not any("fixes" in e or "moves" in e for e in validate(copy.deepcopy(V2), run / "04-design.md"))
