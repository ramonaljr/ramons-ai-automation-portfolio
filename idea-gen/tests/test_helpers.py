import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import pytest
from common import load_stage
from validate_stage import validate
from select_ids import select
from intake import write_intake

DIAG = "---\nstage: diagnose\nitems:\n- {id: P1, pain: a, evidence: [S1], severity: 3}\n- {id: P2, pain: b, evidence: [S1], severity: 2}\n---\n# Body stays\n"

def test_select_adds_selected_and_keeps_body(tmp_path):
    f = tmp_path / "02-diagnose.md"; f.write_text(DIAG)
    assert select(f, " P2, P1 ,P2") == ["P2", "P1"]
    meta, body = load_stage(f)
    assert meta["selected"] == ["P2", "P1"] and len(meta["items"]) == 2
    assert body.startswith("# Body stays")

@pytest.mark.parametrize("raw", ["", " , ", "P9", "P1,X"])
def test_select_rejects_empty_or_unknown(tmp_path, raw):
    f = tmp_path / "02-diagnose.md"; f.write_text(DIAG)
    with pytest.raises(ValueError):
        select(f, raw)
    assert "selected" not in load_stage(f)[0]

def test_intake_quotes_free_text_and_validates(tmp_path):
    out = write_intake(tmp_path / "run", "Pet care: grooming", "automation", "", "budget: $500, skills: n8n \\ claude")
    meta, _ = load_stage(out)
    assert meta["industry"] == "Pet care: grooming"
    assert meta["constraints"] == "budget: $500, skills: n8n \\ claude"
    assert meta["region"] == "none"
    assert validate(meta) == []

def test_intake_idea_mode_records_seed(tmp_path):
    out = write_intake(tmp_path, "AI receptionist for vets", "automation", "US", "", mode="idea")
    meta, _ = load_stage(out)
    assert meta["mode"] == "idea" and meta["seed"] == "AI receptionist for vets"
    assert meta["industry"] == "AI receptionist for vets" and validate(meta) == []

def test_intake_default_mode_is_industry(tmp_path):
    meta, _ = load_stage(write_intake(tmp_path, "Dental clinics", "startup", "", ""))
    assert meta["mode"] == "industry" and "seed" not in meta

def test_intake_rejects_bad_mode(tmp_path):
    meta, _ = load_stage(write_intake(tmp_path, "x", "startup", "", ""))
    meta["mode"] = "other"
    assert any("mode" in e for e in validate(meta))

def _run_json(tmp_path, payload):
    import subprocess, json
    script = pathlib.Path(__file__).parents[1] / "scripts" / "intake.py"
    return subprocess.run([sys.executable, str(script), str(tmp_path / "run"), "--json"],
                          input=payload if isinstance(payload, str) else json.dumps(payload),
                          capture_output=True, text=True)

def test_intake_positional_writes_business_pipeline(tmp_path):
    meta, _ = load_stage(write_intake(tmp_path, "Dental clinics", "startup", "", ""))
    assert meta["pipeline"] == "business" and validate(meta) == []

def test_intake_json_automation_round_trip(tmp_path):
    r = _run_json(tmp_path, {"pipeline": "automation", "industry": "Plumbing", "process": "Quote to invoice: manual",
                             "region": "", "constraints": "", "tools": ""})
    assert r.returncode == 0, r.stdout
    meta, _ = load_stage(tmp_path / "run" / "00-intake.md")
    assert meta["pipeline"] == "automation" and meta["idea_type"] == "automation"
    assert meta["process"] == "Quote to invoice: manual"
    assert meta["tools"] == "none" and meta["region"] == "none" and meta["constraints"] == "none"
    assert validate(meta) == []

def test_intake_json_business_defaults(tmp_path):
    r = _run_json(tmp_path, {"industry": "Dental clinics"})
    assert r.returncode == 0
    meta, _ = load_stage(tmp_path / "run" / "00-intake.md")
    assert meta["pipeline"] == "business" and meta["idea_type"] == "startup" and meta["mode"] == "industry"
    assert "process" not in meta and validate(meta) == []

def test_intake_json_idea_mode_seed(tmp_path):
    r = _run_json(tmp_path, {"industry": "Vets", "mode": "idea", "seed": "AI receptionist"})
    assert r.returncode == 0
    meta, _ = load_stage(tmp_path / "run" / "00-intake.md")
    assert meta["seed"] == "AI receptionist" and validate(meta) == []

@pytest.mark.parametrize("payload", ["{not json", '{"pipeline": "foo", "industry": "x"}', "[1]"])
def test_intake_json_errors(tmp_path, payload):
    r = _run_json(tmp_path, payload)
    assert r.returncode == 1 and r.stdout.startswith("ERROR:")
    assert not (tmp_path / "run" / "00-intake.md").exists()

@pytest.mark.parametrize("extra", [{}, {"seed": ""}, {"seed": "  "}])
def test_intake_json_idea_mode_needs_seed(tmp_path, extra):
    r = _run_json(tmp_path, {"industry": "Vets", "mode": "idea", **extra})
    assert r.returncode == 1 and r.stdout.strip() == "ERROR: mode idea needs a seed"
    assert not (tmp_path / "run" / "00-intake.md").exists()

@pytest.mark.parametrize("payload", [
    {"industry": ["a"]}, {"industry": "x", "constraints": {"a": 1}}, {"industry": "x", "region": 5},
    {"industry": "x", "mode": "other"},
    {"pipeline": "automation", "industry": "x", "process": "  "},
    {"pipeline": "automation", "industry": "x"}])
def test_intake_json_rejects_bad_values(tmp_path, payload):
    r = _run_json(tmp_path, payload)
    assert r.returncode == 1 and r.stdout.startswith("ERROR:")
    assert not (tmp_path / "run" / "00-intake.md").exists()

def test_intake_json_newline_round_trips(tmp_path):
    r = _run_json(tmp_path, {"industry": "x", "constraints": "line1\nline2: yes"})
    assert r.returncode == 0
    meta, _ = load_stage(tmp_path / "run" / "00-intake.md")
    assert meta["constraints"] == "line1\nline2: yes"

def test_intake_positional_cli_writes_business(tmp_path):
    import subprocess
    script = pathlib.Path(__file__).parents[1] / "scripts" / "intake.py"
    r = subprocess.run([sys.executable, str(script), str(tmp_path / "run"), "Dental", "startup", "", ""],
                       capture_output=True, text=True)
    assert r.returncode == 0
    assert load_stage(tmp_path / "run" / "00-intake.md")[0]["pipeline"] == "business"


def test_select_rejects_malformed_ids(tmp_path):
    f = tmp_path / "02-diagnose.md"
    f.write_text("---\nitems:\n- id: P1\n- id: P2\n---\nbody\n")
    for raw in ["p1", "P", "1", "-P1", "--flag", "P1;rm", "P 1", "PP1", "P1,-x"]:
        with pytest.raises(ValueError, match="invalid ids"):
            select(f, raw)
    assert "selected" not in load_stage(f)[0]


def test_select_main_accepts_separator_and_errors_on_bad_ids(tmp_path, capsys):
    from select_ids import main
    f = tmp_path / "02-diagnose.md"
    f.write_text("---\nitems:\n- id: P1\n- id: P2\n---\nbody\n")
    assert main(["select_ids.py", str(f), "--", "P2"]) == 0
    assert capsys.readouterr().out.strip() == "selected: P2"
    assert main(["select_ids.py", str(f), "--", "--evil"]) == 1
    assert capsys.readouterr().out.startswith("ERROR:")
    assert main(["select_ids.py", str(f), "--evil"]) == 1
    assert capsys.readouterr().out.startswith("ERROR:")


def _outcome_payload(**over):
    d = {"pipeline": "automation", "flow": "outcome", "business": "Acme Plumbing", "size": "1-5 people",
         "process": {"start": "Customer calls", "end": "Invoice paid"},
         "outcome": {"statement": "Get paid faster", "kpis": ["days to payment"]},
         "volumes": "unknown", "avg_job_value": "$350", "handled_by": "the owner",
         "tools": "QuickBooks", "region": "US"}
    d.update(over)
    return d

def test_intake_json_outcome_applies_budget_default(tmp_path):
    for extra in ({}, {"budget": ""}, {"budget": None}):
        r = _run_json(tmp_path, _outcome_payload(**extra))
        assert r.returncode == 0, r.stdout
        meta, _ = load_stage(tmp_path / "run" / "00-intake.md")
        assert meta["budget"] == "under $200 a month in software, solo builder, no custom code"
        assert meta["flow"] == "outcome" and meta["outcome"]["kpis"] == ["days to payment"]
        assert meta["process"] == {"start": "Customer calls", "end": "Invoice paid"}
        assert validate(meta) == []

def test_intake_json_outcome_keeps_given_budget(tmp_path):
    r = _run_json(tmp_path, _outcome_payload(budget="$50 a month"))
    assert r.returncode == 0
    assert load_stage(tmp_path / "run" / "00-intake.md")[0]["budget"] == "$50 a month"

def test_intake_json_outcome_invalid_is_rejected(tmp_path):
    r = _run_json(tmp_path, _outcome_payload(outcome={"statement": "x", "kpis": []}))
    assert r.returncode == 1 and r.stdout.startswith("ERROR:") and "kpis" in r.stdout
    assert not (tmp_path / "run" / "00-intake.md").exists()

def test_intake_json_unknown_flow_rejected(tmp_path):
    r = _run_json(tmp_path, {"pipeline": "automation", "flow": "other", "industry": "x", "process": "p"})
    assert r.returncode == 1 and "flow" in r.stdout


def test_intake_json_outcome_coerces_numbers_to_strings(tmp_path):
    r = _run_json(tmp_path, _outcome_payload(avg_job_value=150, volumes=12.5, region=1, budget=200,
                                             outcome={"statement": "x", "kpis": [95, "booked jobs"]}))
    assert r.returncode == 0, r.stdout
    meta, _ = load_stage(tmp_path / "run" / "00-intake.md")
    assert meta["avg_job_value"] == "150" and meta["volumes"] == "12.5" and meta["region"] == "1"
    assert meta["budget"] == "200" and meta["outcome"]["kpis"] == ["95", "booked jobs"]
    assert validate(meta) == []

def test_intake_json_outcome_does_not_coerce_bools_or_lists(tmp_path):
    r = _run_json(tmp_path, _outcome_payload(avg_job_value=True))
    assert r.returncode == 1 and "avg_job_value" in r.stdout
