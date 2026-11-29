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
