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

def test_judge_accepts_a_specific_validation_question_and_older_items():
    criteria = ("demand", "competition", "effort", "money", "fit")
    item = {"id": "I1", "scores": {c: 3 for c in criteria}, "reasons": {c: "Fixture" for c in criteria}}
    meta = {"stage": "judge", "items": [item]}
    assert validate(meta) == []
    item["validation_question"] = "Would the owner pay for a one-week pilot?"
    assert validate(meta) == []
    item["validation_question"] = "Needs research"
    assert any("validation_question" in e for e in validate(meta))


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


# ---- automation pipeline stages ----
import shutil, copy
import pytest
import yaml
from validate_stage import cross_check
from common import load_stage

FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "auto"
AUTO_FILES = ["00-intake.md", "01-check.md", "02-map.md", "03-problems.md",
              "04-design.md", "05-impact.md", "06-briefs.md"]

def all_errors(path):
    meta, _ = load_stage(path)
    errs = validate(meta, path)
    return errs or cross_check(meta, path)

def has(errs, *parts):
    assert any(all(p in e for p in parts) for e in errs), errs

@pytest.fixture
def run(tmp_path):
    dest = tmp_path / "run"
    shutil.copytree(FIXTURE, dest)
    return dest

def mutate(run, name, fn):
    path = run / name
    meta, body = load_stage(path)
    fn(meta)
    path.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body, encoding="utf-8")
    return all_errors(path)

@pytest.mark.parametrize("name", AUTO_FILES)
def test_fixture_file_validates(name):
    assert all_errors(FIXTURE / name) == []

def test_fixture_cli_ok():
    for name in AUTO_FILES:
        r = run_cli(FIXTURE / name)
        assert r.returncode == 0 and r.stdout.strip() == "OK", (name, r.stdout)

def test_business_briefs_still_validate_as_business(tmp_path):
    f = tmp_path / "05-briefs.md"
    f.write_text("---\nstage: briefs\nitems:\n  - {id: I1, problem: p, solution: s, mvp: m, "
                 "first_customers: f, risks: r, next_steps: [a, b, c]}\n---\n")
    assert all_errors(f) == []

# map
def test_map_lanes_must_be_nonempty_strings(run):
    has(mutate(run, "02-map.md", lambda m: m.update(lanes=[])), "map", "lanes")
    has(mutate(run, "02-map.md", lambda m: m.update(lanes=["A", ""])), "lanes")

def test_map_step_count(run):
    has(mutate(run, "02-map.md", lambda m: m.update(steps=m["steps"][:1], edges=[])), "steps", "2 to 12")
    many = lambda m: m.update(steps=[dict(m["steps"][0], id=f"M{n}") for n in range(13)], edges=[])
    has(mutate(run, "02-map.md", many), "steps", "2 to 12")

@pytest.mark.parametrize("field,value,text", [
    ("id", "X1", "'id'"), ("lane", "Ghost", "'lane'"), ("label", "", "'label'"),
    ("label", "x" * 41, "'label'"), ("tool", 5, "'tool'"), ("minutes", -1, "'minutes'"),
    ("minutes", True, "'minutes'"), ("pain", "yes", "'pain'")])
def test_map_step_field_errors(run, field, value, text):
    def f(m): m["steps"][1][field] = value; m["edges"] = []
    has(mutate(run, "02-map.md", f), "map step 1", text)

def test_map_duplicate_step_id(run):
    def f(m): m["steps"][1]["id"] = "M1"; m["edges"] = []
    has(mutate(run, "02-map.md", f), "map step 1", "duplicate")

def test_map_edges_must_be_pairs_of_existing_ids(run):
    has(mutate(run, "02-map.md", lambda m: m.update(edges=[["M1", "M9"]])), "map edge 0")
    has(mutate(run, "02-map.md", lambda m: m.update(edges=[["M1", "M2", "M3"]])), "map edge 0")
    has(mutate(run, "02-map.md", lambda m: m.update(edges="M1-M2")), "edges")

# problems
def test_problems_items_required(run):
    has(mutate(run, "03-problems.md", lambda m: m.update(items=[])), "items")

@pytest.mark.parametrize("field,value", [
    ("id", "Q1"), ("problem", " "), ("steps", []), ("steps", ["X1"]), ("root_cause", ""), ("cost", "lots")])
def test_problems_field_errors(run, field, value):
    has(mutate(run, "03-problems.md", lambda m: m["items"][0].update({field: value})),
        "problems item 0", f"'{field}'")

@pytest.mark.parametrize("cost,text", [
    ({"low": 5, "high": 2, "unit": "hours_week", "basis": "S1"}, "low must be <= high"),
    ({"low": -1, "high": 2, "unit": "hours_week", "basis": "S1"}, "'low'"),
    ({"low": 1, "high": "x", "unit": "hours_week", "basis": "S1"}, "'high'"),
    ({"low": 1, "high": 2, "unit": "furlongs", "basis": "S1"}, "'unit'"),
    ({"low": 1, "high": 2, "unit": "pct", "basis": "guess"}, "'basis'")])
def test_problems_cost_errors(run, cost, text):
    has(mutate(run, "03-problems.md", lambda m: m["items"][0].update(cost=cost)),
        "problems item 0", text)

def test_problems_duplicate_id(run):
    has(mutate(run, "03-problems.md", lambda m: m["items"][1].update(id="P1")), "problems item 1", "duplicate")

def test_problems_selected_must_be_subset(run):
    has(mutate(run, "03-problems.md", lambda m: m.update(selected=["P9"])), "selected P9")
    has(mutate(run, "03-problems.md", lambda m: m.update(selected=[])), "selected")

def test_problems_selected_is_optional(run):
    assert mutate(run, "03-problems.md", lambda m: m.pop("selected")) == []

def test_problems_step_missing_from_map_is_this_files_error(run):
    errs = mutate(run, "03-problems.md", lambda m: m["items"][0].update(steps=["M9"]))
    has(errs, "problems item 0", "M9", "02-map.md")
    assert not any("not your file" in e for e in errs)

def test_problems_without_map_is_not_your_file(run):
    (run / "02-map.md").unlink()
    errs = all_errors(run / "03-problems.md")
    assert errs and all("not your file" in e for e in errs), errs

def test_problems_basis_must_exist_in_check(run):
    has(mutate(run, "03-problems.md", lambda m: m["items"][0]["cost"].update(basis="S9")),
        "problems item 0", "S9", "01-check.md")

# design
def test_design_automations_required(run):
    has(mutate(run, "04-design.md", lambda m: m.update(automations=[])), "automations")

@pytest.mark.parametrize("field,value", [
    ("id", "B1"), ("solves", []), ("solves", ["X"]), ("human_steps", "none"), ("tools", [])])
def test_design_field_errors(run, field, value):
    has(mutate(run, "04-design.md", lambda m: m["automations"][0].update({field: value})),
        "automation 0", f"'{field}'")

def test_design_duplicate_id(run):
    has(mutate(run, "04-design.md", lambda m: m["automations"][1].update(id="A1")), "automation 1", "duplicate")

@pytest.mark.parametrize("field,value,text", [
    ("automated", "yes", "'automated'"), ("label", "x" * 41, "'label'"),
    ("minutes", -3, "'minutes'"), ("pain", None, "'pain'"), ("id", "F1", "'id'")])
def test_design_future_step_errors(run, field, value, text):
    def f(m): m["automations"][0]["future_steps"][1][field] = value
    has(mutate(run, "04-design.md", f), "automation 0", "step 1", text)

def test_design_future_step_count(run):
    def f(m): m["automations"][0]["future_steps"] = m["automations"][0]["future_steps"][:1]
    has(mutate(run, "04-design.md", f), "automation 0", "future_steps", "2 to 12")

def test_design_future_step_lane_must_be_in_map(run):
    def f(m): m["automations"][0]["future_steps"][1]["lane"] = "Ghost"
    has(mutate(run, "04-design.md", f), "automation 0", "step 1", "Ghost", "02-map.md")

def test_design_spec_errors_are_prefixed(run):
    def f(m): m["automations"][1]["spec"]["steps"][0]["kind"] = "teleport"
    has(mutate(run, "04-design.md", f), "automation 1 spec:", "teleport")

def test_design_spec_missing(run):
    has(mutate(run, "04-design.md", lambda m: m["automations"][0].pop("spec")), "automation 0", "'spec'")

def test_design_solves_must_be_selected_at_gate1(run):
    has(mutate(run, "04-design.md", lambda m: m["automations"][0].update(solves=["P3"])),
        "automation 0", "P3", "Gate 1")

def test_design_before_gate1_is_not_your_file(run):
    mutate(run, "03-problems.md", lambda m: m.pop("selected"))
    errs = all_errors(run / "04-design.md")
    assert errs and all(e.endswith("not your file)") for e in errs), errs
    has(errs, "03-problems.md", "Gate 1")

# impact
def test_impact_needs_one_entry_per_automation(run):
    has(mutate(run, "05-impact.md", lambda m: m["items"].pop()), "A2", "no impact entry")
    def extra(m): m["items"].append(dict(m["items"][0], id="A3"))
    has(mutate(run, "05-impact.md", extra), "A3", "not an automation")

@pytest.mark.parametrize("field,value", [
    ("id", "Z1"), ("metrics", []), ("effort_hours", {"low": 9, "high": 2}),
    ("effort_hours", {"low": 1}), ("payback_weeks", {"low": -1, "high": 2}),
    ("payback_weeks", "soon"), ("impact", 6), ("impact", 3.5), ("effort", 0), ("effort", True)])
def test_impact_field_errors(run, field, value):
    has(mutate(run, "05-impact.md", lambda m: m["items"][0].update({field: value})),
        "impact item 0", field)

@pytest.mark.parametrize("field,value", [
    ("name", ""), ("low", "x"), ("unit", ""), ("basis", "maybe")])
def test_impact_metric_errors(run, field, value):
    has(mutate(run, "05-impact.md", lambda m: m["items"][0]["metrics"][0].update({field: value})),
        "impact item 0", "metrics 0", field)

def test_impact_metric_low_above_high(run):
    has(mutate(run, "05-impact.md", lambda m: m["items"][0]["metrics"][0].update(low=9, high=1)),
        "metrics 0", "low must be <= high")

def test_impact_metric_basis_must_exist_in_check(run):
    has(mutate(run, "05-impact.md", lambda m: m["items"][0]["metrics"][0].update(basis="S8")),
        "metrics 0", "S8", "01-check.md")

def test_impact_selected_must_be_subset(run):
    has(mutate(run, "05-impact.md", lambda m: m.update(selected=["A7"])), "selected A7")
    has(mutate(run, "05-impact.md", lambda m: m.update(selected=[])), "selected")

def test_impact_without_design_is_not_your_file(run):
    (run / "04-design.md").unlink()
    errs = all_errors(run / "05-impact.md")
    assert errs and all("not your file" in e for e in errs), errs

# briefs
def test_briefs_one_per_selected_automation(run):
    def f(m): m["items"].append(dict(m["items"][0], id="A2"))
    has(mutate(run, "06-briefs.md", f), "A2", "not selected at Gate 2")

def test_briefs_missing_selected_automation(run):
    mutate(run, "05-impact.md", lambda m: m.update(selected=["A1", "A2"]))
    has(all_errors(run / "06-briefs.md"), "A2", "has no brief")

@pytest.mark.parametrize("field,value", [
    ("id", "X"), ("summary", ""), ("kpis", ["only one"]), ("risks", []),
    ("build_outline", ["a", "b"]), ("build_outline", "text")])
def test_briefs_field_errors(run, field, value):
    has(mutate(run, "06-briefs.md", lambda m: m["items"][0].update({field: value})),
        "briefs item 0", f"'{field}'" if field != "id" else "id")

def test_briefs_before_gate2_is_not_your_file(run):
    mutate(run, "05-impact.md", lambda m: m.pop("selected"))
    errs = all_errors(run / "06-briefs.md")
    assert errs and all(e.endswith("not your file)") for e in errs), errs
    has(errs, "05-impact.md", "Gate 2")

# briefs routing by pipeline
BUSINESS_BRIEF = ("---\nstage: briefs\nitems:\n  - {id: I1, problem: p, solution: s, mvp: m, "
                  "first_customers: f, risks: r, next_steps: [a, b, c]}\n---\n")

def test_auto_briefs_use_automation_rules_by_pipeline(run):
    errs = mutate(run, "06-briefs.md", lambda m: m["items"][0].update(kpis=["one"]))
    has(errs, "briefs item 0", "'kpis'")

def test_business_briefs_validate_without_path_or_in_business_run(tmp_path):
    f = tmp_path / "05-briefs.md"; f.write_text(BUSINESS_BRIEF)
    assert all_errors(f) == []
    meta, _ = load_stage(f)
    assert validate(meta) == []

def test_business_shaped_brief_in_automation_folder_fails(run):
    f = run / "06-briefs.md"; f.write_text(BUSINESS_BRIEF)
    has(all_errors(f), "briefs item 0", "summary")


# ---- design rules (wave 2) ----
def _a1_spec(m): return m["automations"][0]["spec"]

def test_design_ai_json_ref_must_be_in_json_keys(run):
    def f(m): _a1_spec(m)["steps"][0]["config"]["json_keys"] = ["reply"]
    has(mutate(run, "04-design.md", f), "automation 0 spec:", "$json.urgent", "json_keys")

def test_design_ai_json_ref_without_json_keys(run):
    def f(m): _a1_spec(m)["steps"][0]["config"].pop("json_keys")
    has(mutate(run, "04-design.md", f), "$json.urgent", "s1")

def test_design_customer_facing_sms_after_ai_needs_approval(run):
    def f(m):
        st = _a1_spec(m)["steps"]
        st[2]["config"]["to"] = "{{ $json.phone }}"
        st[0]["config"]["json_keys"] = ["urgent", "phone"]
    has(mutate(run, "04-design.md", f), "customer-facing", "wait_approval")

def test_design_customer_facing_flag_needs_approval_and_wait_fixes_it(run):
    def flag(m): _a1_spec(m)["steps"][2]["config"]["customer_facing"] = True
    has(mutate(run, "04-design.md", flag), "customer-facing", "s3")
    def fix(m):
        st = _a1_spec(m)["steps"]
        st[1]["next"]["true"] = ["s5"]
        st.append({"id": "s5", "kind": "wait_approval", "name": "Approve", "config": {"via": "slack"}, "next": ["s3"]})
    assert mutate(run, "04-design.md", fix) == []

def test_design_customer_facing_false_opts_out(run):
    def f(m):
        st = _a1_spec(m)["steps"]
        st[2]["config"]["to"] = "{{ $json.phone }}"
        st[2]["config"]["customer_facing"] = False
        st[0]["config"]["json_keys"] = ["urgent", "phone"]
    assert mutate(run, "04-design.md", f) == []

@pytest.mark.parametrize("url", ["https://api.example.com/x", "http://localhost:3000/hook", "https://example.org/a"])
def test_design_rejects_placeholder_hosts(run, url):
    def f(m): _a1_spec(m)["steps"][3]["config"]["text"] = url
    has(mutate(run, "04-design.md", f), "placeholder host")

def test_design_if_needs_both_branches(run):
    def f(m): _a1_spec(m)["steps"][1]["next"] = {"true": ["s3"], "false": []}
    has(mutate(run, "04-design.md", f), "if step", "'false' branch")
    def g(m): _a1_spec(m)["steps"][1]["next"] = {"true": ["s3", "s4"]}
    has(mutate(run, "04-design.md", g), "'false' branch")

def test_design_every_selected_problem_must_be_solved(run):
    has(mutate(run, "04-design.md", lambda m: m["automations"][1].update(solves=["P1"])),
        "P2", "no automation solves it")

def test_design_json_keys_must_be_valid(run):
    def f(m): _a1_spec(m)["steps"][0]["config"]["json_keys"] = []
    has(mutate(run, "04-design.md", f), "json_keys must be")
    def g(m): _a1_spec(m)["steps"][3]["config"]["json_keys"] = ["x"]
    has(mutate(run, "04-design.md", g), "only allowed on ai steps")

def test_map_wait_minutes_is_optional_but_must_be_a_number(run):
    assert mutate(run, "02-map.md", lambda m: m["steps"][1].update(wait_minutes=240)) == []
    has(mutate(run, "02-map.md", lambda m: m["steps"][1].update(wait_minutes="soon")), "wait_minutes")


# ---- outcome flow intake ----
_OUTCOME = {
    "stage": "intake", "pipeline": "automation", "flow": "outcome",
    "business": "Acme Plumbing", "size": "1-5 people",
    "process": {"start": "Customer calls", "end": "Invoice paid"},
    "outcome": {"statement": "Get paid faster", "kpis": ["days to payment", "no-show rate"]},
    "volumes": "unknown", "avg_job_value": "$350", "handled_by": "the owner", "tools": "QuickBooks, Google Sheets",
    "budget": "under $200 a month in software, solo builder, no custom code", "region": "US",
}

def test_outcome_intake_valid():
    assert validate(dict(_OUTCOME)) == []

def test_outcome_intake_optional_engagement_valid():
    ok = {**_OUTCOME, "engagement_id": "123e4567-e89b-12d3-a456-426614174000",
          "engagement": {"client": "Acme", "project": "Billing", "notes": "n"}}
    assert validate(ok) == []

def test_outcome_intake_missing_kpis():
    bad = {**_OUTCOME, "outcome": {"statement": "Get paid faster"}}
    assert any("kpis" in e for e in validate(bad))
    assert any("kpis" in e for e in validate({**_OUTCOME, "outcome": {"statement": "x", "kpis": []}}))

def test_outcome_intake_too_many_kpis():
    bad = {**_OUTCOME, "outcome": {"statement": "x", "kpis": ["a", "b", "c", "d"]}}
    assert any("kpis" in e for e in validate(bad))

def test_outcome_intake_bad_engagement_id():
    for v in ("not-a-uuid", "", 5, "123e4567e89b12d3a456426614174000"):
        assert any("engagement_id" in e for e in validate({**_OUTCOME, "engagement_id": v}))

def test_outcome_intake_engagement_too_long():
    bad = {**_OUTCOME, "engagement": {"client": "c", "project": "p", "notes": "x" * 2000}}
    assert any("engagement" in e for e in validate(bad))
    ok = {**_OUTCOME, "engagement": {"client": "c", "project": "p", "notes": "x" * 1990}}
    assert validate(ok) == []
    assert any("engagement" in e for e in validate({**_OUTCOME, "engagement": {"client": 1}}))

def test_outcome_intake_rejects_idea_mode():
    assert any("mode" in e for e in validate({**_OUTCOME, "mode": "idea", "seed": "s"}))

def test_outcome_intake_missing_fields():
    for k in ("business", "size", "volumes", "avg_job_value", "handled_by", "tools", "budget", "region"):
        assert any(k in e for e in validate({kk: v for kk, v in _OUTCOME.items() if kk != k})), k
    bad = {**_OUTCOME, "process": {"start": "a"}}
    assert any("process" in e for e in validate(bad))
    assert any("process" in e for e in validate({**_OUTCOME, "process": "text"}))

def test_flow_other_than_outcome_rejected():
    assert any("flow" in e for e in validate({**_INTAKE, "pipeline": "automation", "process": "p",
                                              "tools": "t", "flow": "other"}))
    assert any("flow" in e for e in validate({**_OUTCOME, "pipeline": "business"}))

def test_v2_automation_intake_still_valid():
    assert validate({**_INTAKE, "pipeline": "automation", "process": "quoting", "tools": "none"}) == []


def test_outcome_intake_non_string_vs_missing_messages():
    errs = validate({**_OUTCOME, "avg_job_value": 150})
    assert any("avg_job_value" in e and "must be a non-empty string" in e for e in errs)
    errs = validate({**_OUTCOME, "region": ""})
    assert any("region" in e and "must be a non-empty string" in e for e in errs)
    errs = validate({k: v for k, v in _OUTCOME.items() if k != "region"})
    assert any("region" in e and "is required" in e for e in errs)


# ---- outcome research stage ----
OUTCOME_FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "outcome"

@pytest.fixture
def orun(tmp_path):
    dest = tmp_path / "orun"
    shutil.copytree(OUTCOME_FIXTURE, dest)
    return dest

def test_outcome_research_fixture_validates():
    assert all_errors(OUTCOME_FIXTURE / "01-research.md") == []
    r = run_cli(OUTCOME_FIXTURE / "01-research.md")
    assert r.returncode == 0 and r.stdout.strip() == "OK"

def _research(orun, fn, body=None):
    path = orun / "01-research.md"
    shutil.copy(OUTCOME_FIXTURE / "01-research.md", path)  # every call mutates a pristine copy
    meta, old = load_stage(path)
    fn(meta)
    path.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + (old if body is None else body))
    return all_errors(path)

def _item(meta, n): return meta["items"][n]

def test_research_number_must_be_in_quote(orun):
    has(_research(orun, lambda m: _item(m, 0).update(finding="About 45% of calls are missed")), "S1", "45", "quote")

def test_research_numbers_with_commas_and_decimals_match(orun):
    ok = lambda m: _item(m, 2).update(finding="BLS median wage 61550 dollars", quote="The wage was $61,550 in May 2023.")
    assert _research(orun, ok) == []

def test_research_number_inside_longer_number_does_not_count(orun):
    has(_research(orun, lambda m: _item(m, 0).update(finding="Misses 3 calls", quote="We miss 30 calls a week")), "3")

def test_research_source_must_be_https_and_real(orun):
    for bad in ("http://www.reddit.com/r/x", "https://example.com/a", "https://www.example.org/a",
                "https://localhost:3000/a", "https://shop.localhost/a", "ftp://x.com/a", "not a url", ""):
        has(_research(orun, lambda m: _item(m, 0).update(source=bad)), "source")

def test_research_at_most_three_per_domain_per_angle(orun):
    def four(m):
        for k in range(4):   # S1..S4 are all the process angle
            _item(m, k)["source"] = f"https://www.reddit.com/r/Plumbing/comments/{k}/x/"
    has(_research(orun, four), "reddit.com", "process", "at most 3")
    def four_tools(m):
        for k in range(4, 8):   # S5..S8: tools
            _item(m, k)["source"] = f"https://old.reddit.com/r/smallbusiness/comments/{k}/x/"
    has(_research(orun, four_tools), "reddit.com", "tools", "at most 3")

def test_research_domain_cap_does_not_add_up_across_angles(orun):
    # each researcher sees only its own angle: 3 reddit items in process + 3 in tools + 1 in failures is fine
    def spread(m):
        for k in (0, 1, 2, 5, 6):
            _item(m, k)["source"] = f"https://www.reddit.com/r/Plumbing/comments/{k}/x/"
    assert _research(orun, spread) == []

def test_research_quote_max_25_words(orun):
    long_quote = " ".join(["word"] * 26)
    has(_research(orun, lambda m: _item(m, 3).update(quote=long_quote, finding="Shop owner says plenty")), "S4", "25 words")
    assert _research(orun, lambda m: _item(m, 3).update(quote=" ".join(["word"] * 25), finding="Shop owner says plenty")) == []

def test_research_bad_kind_and_angle(orun):
    has(_research(orun, lambda m: _item(m, 0).update(kind="blog")), "kind")
    has(_research(orun, lambda m: _item(m, 0).update(angle="market")), "angle")

@pytest.mark.parametrize("f", ["finding", "quote", "size", "source", "kind"])
def test_research_required_fields(orun, f):
    has(_research(orun, lambda m: _item(m, 0).pop(f)), f)

def test_research_retrieved_must_be_a_date(orun):
    has(_research(orun, lambda m: _item(m, 0).update(retrieved="last week")), "retrieved")
    assert _research(orun, lambda m: _item(m, 0).update(retrieved="2026-11-02")) == []

def test_research_retrieved_accepts_yaml_date(orun):
    import datetime
    assert _research(orun, lambda m: _item(m, 0).update(retrieved=datetime.date(2026, 11, 2))) == []

def test_research_ids_contiguous_from_s1(orun):
    has(_research(orun, lambda m: _item(m, 5).update(id="S9")), "S6")
    has(_research(orun, lambda m: _item(m, 1).update(id="S1")), "S1", "duplicate")
    def swap(m): m["items"][0], m["items"][1] = m["items"][1], m["items"][0]
    has(_research(orun, swap), "contiguous")

def test_research_needs_four_to_twelve_items_per_angle(orun):
    def drop_two(m): m["items"] = [i for i in m["items"] if i["angle"] != "process" or i["id"] not in ("S4", "S5")]
    def renumber(m):
        drop_two(m)
        for n, i in enumerate(m["items"], 1): i["id"] = f"S{n}"
    has(_research(orun, renumber), "process", "4 to 12")
    def thirteen(m):
        base = [i for i in m["items"] if i["angle"] == "benchmarks"][0]
        m["items"] += [dict(base, source=f"https://site{k}.org/p") for k in range(8)]
        for n, i in enumerate(m["items"], 1): i["id"] = f"S{n}"
    has(_research(orun, thirteen), "benchmarks", "4 to 12")

def test_research_coverage_warning_allows_fewer_and_n_must_match(orun):
    def renumber(m):
        m["items"] = [i for i in m["items"] if i["angle"] != "process" or i["id"] not in ("S4", "S5")]
        for n, i in enumerate(m["items"], 1): i["id"] = f"S{n}"
    body = "# Research\n\n## Coverage warning\n\n- process: process found only 3 sourced findings\n"
    assert _research(orun, renumber, body) == []
    body = "# COVERAGE WARNING: process found only 3 sourced findings\n"
    assert _research(orun, renumber, body) == []
    bad = "# COVERAGE WARNING: process found only 4 sourced findings\n"
    has(_research(orun, renumber, bad), "process", "coverage warning", "3")
    has(_research(orun, lambda m: None, "# COVERAGE WARNING: tools found only 2 sourced findings\n"), "tools", "coverage warning")

def test_research_front_matter(orun):
    has(_research(orun, lambda m: m.pop("business")), "business")
    has(_research(orun, lambda m: m.update(items=[])), "items")

def test_research_validate_without_path_skips_body_check():
    meta, _ = load_stage(OUTCOME_FIXTURE / "01-research.md")
    assert validate(meta) == []


# ---- outcome map (baseline, leaks, economics) ----
def _all(orun, name):
    return all_errors(orun / name)

def _omap(orun, fn):
    shutil.copy(OUTCOME_FIXTURE / "02-map.md", orun / "02-map.md")  # every call mutates a pristine copy
    return mutate(orun, "02-map.md", fn)

def test_outcome_map_fixture_validates():
    assert all_errors(OUTCOME_FIXTURE / "02-map.md") == []
    r = run_cli(OUTCOME_FIXTURE / "02-map.md")
    assert r.returncode == 0 and r.stdout.strip() == "OK"

def test_outcome_map_baseline_needs_one_entry_per_kpi(orun):
    has(_omap(orun, lambda m: m["baseline"].pop()), "baseline", "booked jobs per week")
    has(_omap(orun, lambda m: m.pop("baseline")), "baseline")

def test_outcome_map_baseline_kpi_must_match_intake_and_not_repeat(orun):
    has(_omap(orun, lambda m: m["baseline"][1].update(kpi="jobs a week")), "baseline", "jobs a week")
    has(_omap(orun, lambda m: m["baseline"].append(dict(m["baseline"][0]))), "baseline", "answered leads %", "more than once")

def test_outcome_map_baseline_value_errors(orun):
    has(_omap(orun, lambda m: m["baseline"][0].update(value={"low": 80, "high": 60, "unit": "pct"})), "low must be <= high")
    has(_omap(orun, lambda m: m["baseline"][0].update(value={"low": 60, "high": 70})), "unit")
    has(_omap(orun, lambda m: m["baseline"][0].update(value={"low": 60, "high": 120, "unit": "pct"})), "100")
    has(_omap(orun, lambda m: m["baseline"][0].update(basis="my gut")), "basis")

def test_outcome_map_leak_with_s_basis_needs_calc(orun):
    def f(m): del m["leaks"][0]["calc"]
    has(_omap(orun, f), "L1", "calc")
    def g(m): m["leaks"][0]["calc"] = "   "
    has(_omap(orun, g), "L1", "calc")
    def h(m): del m["leaks"][1]["calc"]  # basis is an assumption: calc optional
    assert _omap(orun, h) == []

def test_outcome_map_leak_count_and_ids(orun):
    has(_omap(orun, lambda m: m.update(leaks=m["leaks"][:1])), "leaks", "2 to 6")
    def many(m): m["leaks"] = [dict(m["leaks"][0], id=f"L{n}") for n in range(1, 8)]
    has(_omap(orun, many), "leaks", "2 to 6")
    has(_omap(orun, lambda m: m["leaks"][1].update(id="L1")), "duplicate")
    has(_omap(orun, lambda m: m["leaks"][1].update(id="X2")), "must look like L1")

def test_outcome_map_leak_field_errors(orun):
    has(_omap(orun, lambda m: m["leaks"][0].update(steps=["M99"])), "L1", "M99")
    has(_omap(orun, lambda m: m["leaks"][0].update(steps=[])), "L1", "steps")
    has(_omap(orun, lambda m: m["leaks"][0].update(what="")), "L1", "what")
    has(_omap(orun, lambda m: m["leaks"][0].update(usd_month={"low": 9, "high": 1})), "usd_month", "low must be <= high")
    has(_omap(orun, lambda m: m["leaks"][0].update(outcome_loss={"low": 1, "high": 2})), "outcome_loss", "unit")
    has(_omap(orun, lambda m: m["leaks"][0].pop("basis")), "L1", "basis")
    has(_omap(orun, lambda m: m["leaks"][0].update(calc="lots of money")), "calc", "number")

def test_outcome_map_every_pain_step_is_in_a_leak(orun):
    def f(m): m["leaks"][1]["steps"] = ["M2"]  # M6 (pain) is now in no leak
    has(_omap(orun, f), "M6", "pain", "leak")

def test_outcome_map_unknown_s_basis_fails(orun):
    has(_omap(orun, lambda m: m["leaks"][0].update(basis="S1, S99")), "S99", "01-research.md")
    has(_omap(orun, lambda m: m["baseline"][0].update(basis="S98")), "S98", "01-research.md")
    has(_omap(orun, lambda m: m["economics"]["owner_hour_usd"].update(basis="S97: hourly")), "S97")

def test_outcome_map_cited_finding_needs_a_digit(orun):
    has(_omap(orun, lambda m: m["baseline"][0].update(basis="S13")), "S13", "digit")  # S13 has no number

def test_outcome_map_research_missing_is_not_your_file(orun):
    (orun / "01-research.md").unlink()
    has(all_errors(orun / "02-map.md"), "01-research.md", "not your file")

def test_outcome_map_economics_errors(orun):
    has(_omap(orun, lambda m: m["economics"]["close_rate"].update(low=0.5, high=1.5)), "close_rate", "between 0 and 1")
    has(_omap(orun, lambda m: m["economics"].pop("owner_hour_usd")), "owner_hour_usd")
    has(_omap(orun, lambda m: m["economics"]["avg_ticket_usd"].update(low=600)), "avg_ticket_usd", "low must be <= high")
    has(_omap(orun, lambda m: m["economics"]["avg_ticket_usd"].pop("basis")), "avg_ticket_usd", "basis")
    has(_omap(orun, lambda m: m.pop("economics")), "economics")

def test_outcome_map_preserves_kpis_when_money_is_unknown(orun):
    def missing_value(meta):
        meta["economics"]["avg_ticket_usd"] = {"unavailable_reason": "No average job value supplied."}
        leak = meta["leaks"][0]
        leak.update(usd_month=None, value_unavailable_reason="Unknown job value")
        leak.pop("calc", None)

    assert _omap(orun, missing_value) == []
    has(_omap(orun, lambda m: m["leaks"][0].update(usd_month=None)), "value_unavailable_reason")
    has(_omap(orun, lambda m: m["economics"]["avg_ticket_usd"].update(unavailable_reason="Unknown")), "numeric range")

def test_outcome_map_proposed_targets(orun):
    assert _omap(orun, lambda m: m.pop("proposed_targets")) == []  # optional
    has(_omap(orun, lambda m: m["proposed_targets"].pop()), "proposed_targets", "booked jobs per week")
    has(_omap(orun, lambda m: m["proposed_targets"][0].update(target={"low": 95, "high": 90})), "target", "low must be <= high")
    has(_omap(orun, lambda m: m["proposed_targets"][0].update(target={"low": 90, "high": 101})), "target", "100")
    has(_omap(orun, lambda m: m["proposed_targets"][0].update(kpi="nope")), "proposed_targets", "nope")
    has(_omap(orun, lambda m: m["proposed_targets"].append(dict(m["proposed_targets"][0]))), "more than once")

def test_outcome_map_step_limits_and_labels(orun):
    def eleven(m):
        m["steps"] = [dict(m["steps"][0], id=f"M{n}") for n in range(1, 12)]
        m["edges"] = []
        m["leaks"][0]["steps"] = ["M1"]
        for lk in m["leaks"][1:]: lk["steps"] = ["M2"]
    has(_omap(orun, eleven), "at most 10")
    for word in ("Auto-reply to the lead", "Zapier sends a text", "AI answers the call", "Bot books the slot",
                 "Automation logs the job", "n8n workflow runs"):
        has(_omap(orun, lambda m: m["steps"][3].update(label=word)), "M4", "solution word")
    assert _omap(orun, lambda m: m["steps"][3].update(label="Calls back and makes a quote")) == []
    for ok in ("Auto-body shop intake", "Reads the automatic reply", "Opens the workflow in Jobber",
               "Fills in the work flow sheet", "Sends the text himself", "Checks the autopay list"):
        assert _omap(orun, lambda m: m["steps"][3].update(label=ok)) == [], ok
    for word in ("AI chatbot answers", "Auto-text the customer", "Autoresponder replies", "Auto-schedules the job",
                 "Autoreply goes out", "Job is automated", "Automates the quote"):
        has(_omap(orun, lambda m: m["steps"][3].update(label=word)), "M4", "solution word")
    has(_omap(orun, lambda m: m["steps"][1].update(wait_minutes=-5)), "wait_minutes")

def test_v2_map_unchanged_in_outcome_free_folder(run):
    assert all_errors(run / "02-map.md") == []  # v2 fixture map has no baseline/leaks/economics

def test_v2_shaped_map_in_outcome_folder_needs_the_new_blocks(orun):
    def strip(m):
        for k in ("baseline", "leaks", "economics", "proposed_targets"): m.pop(k)
    errs = _omap(orun, strip)
    for k in ("baseline", "leaks", "economics"):
        has(errs, k)

def test_outcome_map_blocks_are_ignored_without_a_path():
    meta, _ = load_stage(OUTCOME_FIXTURE / "02-map.md")
    assert validate(meta) == []
    meta["baseline"] = "junk"
    assert validate(meta) == []  # no run folder: the v2 map rules apply


# ---- outcome briefs (06-briefs.md) ----
def _obr(orun, fn):
    shutil.copy(OUTCOME_FIXTURE / "06-briefs.md", orun / "06-briefs.md")
    return mutate(orun, "06-briefs.md", fn)

def test_outcome_briefs_fixture_validates():
    assert all_errors(OUTCOME_FIXTURE / "06-briefs.md") == []
    r = run_cli(OUTCOME_FIXTURE / "06-briefs.md")
    assert r.returncode == 0 and r.stdout.strip() == "OK"

def test_outcome_briefs_need_a_brief_per_selected_automation(orun):
    has(_obr(orun, lambda m: m["items"].pop()), "A3", "no brief")
    has(_obr(orun, lambda m: m["items"].append(dict(m["items"][0], id="A2"))), "A2", "not selected")

def test_outcome_briefs_missing_client_input_for_a_fill_in_fails(orun):
    has(_obr(orun, lambda m: m["items"][0].update(client_inputs=["The owner phone number for alerts"])), "A1", "business number")
    has(_obr(orun, lambda m: m["items"][1].update(client_inputs=[])), "A3", "Jobber API URL")
    assert _obr(orun, lambda m: m["items"][0].update(client_inputs=["BUSINESS NUMBER", "Owner Phone number"])) == []  # case-insensitive, substring

def test_outcome_briefs_pricing_is_optional_but_checked(orun):
    assert _obr(orun, lambda m: m["items"][0].pop("pricing")) == []
    has(_obr(orun, lambda m: m["items"][0]["pricing"].pop("math")), "pricing", "math")
    has(_obr(orun, lambda m: m["items"][0]["pricing"].update(assumptions=[])), "assumptions")
    has(_obr(orun, lambda m: m["items"][0]["pricing"]["setup_usd"].update(low=5000)), "setup_usd", "low must be <= high")
    has(_obr(orun, lambda m: m["items"][0]["pricing"].pop("monthly_usd")), "monthly_usd")
    has(_obr(orun, lambda m: m["items"][0]["pricing"].update(outcome_fee={"per": "job"})), "outcome_fee")
    has(_obr(orun, lambda m: m["items"][0]["pricing"].update(outcome_fee={"share_pct": 120})), "share_pct")
    assert _obr(orun, lambda m: m["items"][0]["pricing"].update(outcome_fee={"share_pct": 10})) == []
    assert _obr(orun, lambda m: m["items"][0]["pricing"].pop("outcome_fee")) == []
    has(_obr(orun, lambda m: m["items"][0]["pricing"]["monthly_usd"].update(high=9000)), "monthly_usd high", "usd_month")

def test_outcome_briefs_kpi_rules(orun):
    has(_obr(orun, lambda m: m["items"][0]["kpis"][0].update(kpi="happiness")), "happiness", "00-intake.md")
    has(_obr(orun, lambda m: m["items"][0]["kpis"][0].update(kpi="booked jobs per week")), "04-design.md")
    has(_obr(orun, lambda m: m["items"][0]["kpis"][0].update(target="much better")), "target", "number")
    has(_obr(orun, lambda m: m["items"][0]["kpis"][0]["check_at"].pop("week12")), "check_at")
    has(_obr(orun, lambda m: m["items"][0]["kpis"][0].pop("measure")), "measure")
    has(_obr(orun, lambda m: m["items"][0].update(kpis=[])), "kpis")

def test_outcome_briefs_cover_every_kpi_the_automation_moves(orun):
    has(_obr(orun, lambda m: m["items"][0].update(kpis=m["items"][0]["kpis"][:0] + [dict(m["items"][0]["kpis"][0], kpi="booked jobs per week")])),
        "answered leads %", "moves")

def test_outcome_briefs_field_rules(orun):
    has(_obr(orun, lambda m: m["items"][0].pop("promise")), "promise")
    has(_obr(orun, lambda m: m["items"][0].pop("pilot")), "pilot")
    has(_obr(orun, lambda m: m["items"][0].update(risks=[])), "risks")
    has(_obr(orun, lambda m: m["items"][0].update(build_outline=["a", "b"])), "build_outline")
    has(_obr(orun, lambda m: m["items"][0].pop("client_inputs")), "client_inputs")

def test_v2_briefs_still_use_v2_rules_in_an_automation_folder(run):
    assert all_errors(run / "06-briefs.md") == []
    has(mutate(run, "06-briefs.md", lambda m: m["items"][0].pop("summary")), "summary")

def test_business_briefs_unaffected_by_outcome_dispatch():
    item = {"id": "I1", "problem": "p", "solution": "s", "mvp": "m", "first_customers": "f", "risks": "r", "next_steps": ["a", "b", "c"]}
    assert validate({"stage": "briefs", "items": [item]}) == []

@pytest.mark.parametrize("flow", ["Outcome", "outcomes", "", None, "auto"])
def test_intake_flow_typos_rejected(flow):
    errs = validate({**_OUTCOME, "flow": flow})
    assert any("flow must be outcome" in e for e in errs)

def test_intake_without_flow_still_valid_for_v2_automation():
    assert not any("flow" in e for e in validate({**_INTAKE, "pipeline": "automation", "process": "p", "tools": "t"}))
