import datetime, json, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import pytest, yaml
from build_run_json import build, main, FORMAT

SCORES = {"demand": 4, "competition": 3, "effort": 5, "money": 2, "fit": 4}
REASONS = {c: "ok" for c in SCORES}

def _write(run, name, meta, body="# body\n"):
    (run / name).write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)

@pytest.fixture
def run(tmp_path):
    r = tmp_path / "run"; r.mkdir()
    _write(r, "00-intake.md", {"stage": "intake", "industry": "Pets & <Vets>", "idea_type": "automation",
                                "region": "US", "constraints": "none"})
    _write(r, "01-check.md", {"stage": "check", "industry": "x", "items": [
        {"id": "S1", "angle": "market", "finding": "a <b> finding", "source": "https://ex.com/a?x=1&y=2"},
        {"id": "S2", "angle": "complaints", "finding": "f2", "source": "https://ex.com/b"}]})
    _write(r, "02-diagnose.md", {"stage": "diagnose", "items": [
        {"id": "P1", "pain": "slow", "evidence": ["S1"], "severity": 3},
        {"id": "P2", "pain": "pricey", "evidence": ["S2", "https://ex.com/c"], "severity": 5}],
        "selected": ["P2"]})
    _write(r, "03-ideas.md", {"stage": "ideas", "items": [
        {"id": "I1", "title": "Low one", "solves": ["P2"], "pitch": "p"},
        {"id": "I2", "title": "Top <one>", "solves": ["P2"], "pitch": "p"}]})
    _write(r, "04-judge.md", {"stage": "judge", "items": [
        {"id": "I2", "scores": SCORES, "reasons": REASONS, "total": 3.9},
        {"id": "I1", "scores": SCORES, "reasons": REASONS, "total": 2.1}], "selected": ["I1", "I2"]})
    _write(r, "05-briefs.md", {"stage": "briefs", "items": [
        {"id": "I1", "problem": "p1", "solution": "s", "mvp": "m", "first_customers": "f",
         "risks": "r", "next_steps": ["a", "b", "c"]},
        {"id": "I2", "problem": "See S1 and https://ex.com/z. <script>x</script>", "solution": "s",
         "mvp": "m", "first_customers": "f", "risks": "1. first risk\n2. second risk", "next_steps": ["a", "b", "c"]}]})
    return r

def test_shape_and_order(run):
    d = build(run)
    assert d["format"] == FORMAT == "idea-gen/run@1"
    assert d["run"] == "run" and d["intake"]["industry"] == "Pets & <Vets>"
    assert [f["id"] for f in d["findings"]] == ["S1", "S2"]
    assert [p["id"] for p in d["pains"]] == ["P1", "P2"] and d["selected_pains"] == ["P2"]
    assert [r["id"] for r in d["ranking"]] == ["I2", "I1"]          # judge order = rank
    assert d["ranking"][0]["total"] == 3.9 and set(d["ranking"][0]["scores"]) == set(SCORES)
    assert {i["id"]: i["title"] for i in d["ideas"]}["I2"] == "Top <one>"   # raw text, not escaped
    assert d["selected_ideas"] == ["I1", "I2"] and len(d["briefs"]) == 2

def test_main_writes_json(run, capsys):
    assert main(["build_run_json.py", str(run)]) == 0
    data = json.loads((run / "run.json").read_text(encoding="utf-8"))
    assert data["format"] == "idea-gen/run@1"

def test_ranking_keeps_validation_questions_when_present(run):
    question = "Will groomers pay to fill cancelled slots?"
    _write(run, "04-judge.md", {"stage": "judge", "items": [
        {"id": "I2", "scores": SCORES, "reasons": REASONS, "total": 3.9, "validation_question": question},
        {"id": "I1", "scores": SCORES, "reasons": REASONS, "total": 2.1},
    ]})
    ranking = build(run)["ranking"]
    assert ranking[0]["validation_question"] == question
    assert "validation_question" not in ranking[1]

def test_main_error(run, capsys):
    (run / "05-briefs.md").unlink()
    assert main(["build_run_json.py", str(run)]) == 1
    assert capsys.readouterr().out.strip().splitlines()[-1].startswith("ERROR:")

@pytest.mark.parametrize("name", ["2026-11-30-dental-clinics", "2026-11-30-indie-coffee-roasters"])
def test_real_runs(name):
    real = pathlib.Path(__file__).parents[2] / "runs" / name
    if not real.exists():
        pytest.skip("real runs are local only")
    d = build(real)
    assert d["ranking"] and d["briefs"] and all(b["id"] in d["selected_ideas"] for b in d["briefs"])

def test_date_keys_serialise(run):
    _write(run, "05-briefs.md", {"stage": "briefs", "items": [
        {"id": "I1", "problem": "p", "timeline": {datetime.date(2026, 1, 2): "kickoff"}}]})
    assert main(["build_run_json.py", str(run)]) == 0
    data = json.loads((run / "run.json").read_text(encoding="utf-8"))
    assert data["briefs"][0]["timeline"] == {"2026-01-02": "kickoff"}

def test_items_null_is_error(run, capsys):
    _write(run, "01-check.md", {"stage": "check", "industry": "x", "items": None})
    assert main(["build_run_json.py", str(run)]) == 1
    assert capsys.readouterr().out.strip().splitlines()[-1].startswith("ERROR:")

def test_partial_builds_from_early_stages(run):
    for n in ("03-ideas.md", "04-judge.md", "05-briefs.md"):
        (run / n).unlink()
    d = build(run, partial=True)
    assert d["partial"] is True and d["ideas"] == [] and d["briefs"] == [] and d["ranking"] == []
    assert d["findings"] and d["pains"] and d["selected_ideas"] == []
    assert d["intake"]["mode"] == "industry"

def test_partial_with_only_intake(tmp_path):
    _write(tmp_path, "00-intake.md", {"stage": "intake", "industry": "My idea", "idea_type": "startup",
                                       "region": "none", "constraints": "none", "mode": "idea", "seed": "My idea"})
    d = build(tmp_path, partial=True)
    assert d["findings"] == [] and d["ranking"] == []
    assert d["intake"]["mode"] == "idea" and d["intake"]["seed"] == "My idea"

def test_full_build_still_requires_all_stages(run, capsys):
    (run / "05-briefs.md").unlink()
    assert main(["build_run_json.py", str(run)]) == 1
    assert main(["build_run_json.py", str(run), "--partial"]) == 0
    data = json.loads((run / "run.json").read_text(encoding="utf-8"))
    assert data["partial"] is True and data["briefs"] == []

def test_full_build_is_not_partial(run):
    assert build(run)["partial"] is False

def test_partial_still_rejects_non_list_items(run):
    _write(run, "01-check.md", {"stage": "check", "industry": "x", "items": None})
    assert main(["build_run_json.py", str(run), "--partial"]) == 1

def test_partial_tolerates_half_written_stage_file(run, capsys):
    (run / "01-check.md").write_text("---\nstage: check\nitems: [")
    assert main(["build_run_json.py", str(run), "--partial"]) == 0
    data = json.loads((run / "run.json").read_text(encoding="utf-8"))
    assert data["findings"] == []
    assert main(["build_run_json.py", str(run)]) == 1

# ---- automation pipeline (auto@1) ----
import shutil
from exports import main as exports_main

AUTO_FIX = pathlib.Path(__file__).parent / "fixtures" / "auto"

@pytest.fixture
def auto_run(tmp_path):
    r = tmp_path / "auto-run"
    shutil.copytree(AUTO_FIX, r)
    return r

def test_auto_full(auto_run):
    assert exports_main(["exports.py", str(auto_run)]) == 0
    d = build(auto_run)
    assert d["format"] == "idea-gen/auto@1" and d["pipeline"] == "automation"
    assert d["run"] == "auto-run" and d["partial"] is False and d["models"] == {}
    assert d["intake"]["industry"] == "Plumbing contractors"
    assert len(d["findings"]) == 4 and len(d["problems"]) == 3
    assert d["selected_problems"] == ["P1", "P2"] and d["selected_automations"] == ["A1"]
    assert set(d["map"]) == {"lanes", "steps", "edges"} and len(d["map"]["steps"]) == 5
    assert [a["id"] for a in d["automations"]][:2] == ["A1", "A2"] and "spec" in d["automations"][0]
    assert [i["id"] for i in d["impact"]][:2] == ["A1", "A2"] and d["briefs"][0]["id"] == "A1"
    assert "A1" in d["exports"] and "A2" not in d["exports"]
    a1 = d["exports"]["A1"]
    assert set(a1) == {"n8n", "make", "zapier", "errors"}
    assert all(a1[k] is not None for k in ("n8n", "make", "zapier")) or a1["errors"]

def test_auto_exports_errors_and_bad_json(auto_run):
    ex = auto_run / "exports"; ex.mkdir()
    (ex / "A1.n8n.json").write_text('{"nodes": []}')
    (ex / "A1.make.error").write_text("boom\n")
    (ex / "A1.zapier.json").write_text("{not json")
    a1 = build(auto_run)["exports"]["A1"]
    assert a1["n8n"] == {"nodes": []} and a1["make"] is None and a1["zapier"] is None
    assert a1["errors"]["make"] == "boom" and "zapier" in a1["errors"]

def test_auto_partial_early_stages(auto_run):
    for n in ("03-problems.md", "04-design.md", "05-impact.md", "06-briefs.md"):
        (auto_run / n).unlink()
    (auto_run / "02-map.md").write_text("---\nstage: map\nlanes: [A\n---\n")  # unparseable
    d = build(auto_run, partial=True)
    assert d["format"] == "idea-gen/auto@1" and d["partial"] is True
    assert d["findings"] and d["map"] == {} and d["problems"] == [] and d["automations"] == []
    assert d["impact"] == [] and d["briefs"] == [] and d["exports"] == {}

def test_auto_partial_only_00_to_02(auto_run):
    for n in ("03-problems.md", "04-design.md", "05-impact.md", "06-briefs.md"):
        (auto_run / n).unlink()
    d = build(auto_run, partial=True)
    assert len(d["map"]["steps"]) == 5 and d["selected_problems"] == [] and d["briefs"] == []

def test_auto_full_requires_all(auto_run, capsys):
    (auto_run / "06-briefs.md").unlink()
    assert main(["build_run_json.py", str(auto_run)]) == 1
    assert capsys.readouterr().out.strip().splitlines()[-1].startswith("ERROR:")

def test_business_keeps_run1_with_pipeline(run):
    d = build(run)
    assert d["format"] == "idea-gen/run@1" and d["pipeline"] == "legacy" and d["models"] == {}
    (run / "00-intake.md").write_text(
        "---\nstage: intake\npipeline: business\nindustry: x\nidea_type: startup\nregion: US\nconstraints: none\n---\n")
    assert build(run)["pipeline"] == "business"

def test_models_yaml_picked_up(run, auto_run):
    for r in (run, auto_run):
        (r / "models.yaml").write_text("research: sonnet\njudge: opus\nwriter: haiku\n")
        assert build(r)["models"] == {"research": "sonnet", "judge": "opus", "writer": "haiku"}

# ---- golden: auto@1 and run@1 output stays byte-identical (date normalised) ----
import os, re
GOLDEN = pathlib.Path(__file__).parent / "fixtures" / "golden"

def _golden_text(run, partial=False):
    args = ["build_run_json.py", str(run)] + (["--partial"] if partial else [])
    assert main(args) == 0
    text = (run / "run.json").read_text(encoding="utf-8")
    text = re.sub(r'"date": "\d{4}-\d{2}-\d{2}"', '"date": "DATE"', text)
    text = re.sub(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "UUID", text)  # n8n node ids are random
    return text.replace(run.name, "RUN")

def _check_golden(name, text):
    path = GOLDEN / name
    if os.environ.get("GOLDEN_UPDATE"):
        GOLDEN.mkdir(exist_ok=True)
        path.write_text(text, encoding="utf-8")
    assert text == path.read_text(encoding="utf-8")

def test_golden_auto1_full(auto_run):
    assert exports_main(["exports.py", str(auto_run)]) == 0
    _check_golden("auto1-full.run.json", _golden_text(auto_run))

def test_golden_auto1_partial(auto_run):
    for n in ("03-problems.md", "04-design.md", "05-impact.md", "06-briefs.md"):
        (auto_run / n).unlink()
    _check_golden("auto1-partial.run.json", _golden_text(auto_run, partial=True))

def test_golden_business_full(run):
    _check_golden("business-full.run.json", _golden_text(run))

# ---- outcome flow (auto@2) ----
OUT_FIX = pathlib.Path(__file__).parent / "fixtures" / "outcome"

@pytest.fixture
def out_run(tmp_path):
    r = tmp_path / "out-run"
    shutil.copytree(OUT_FIX, r)
    return r

def test_outcome_full(out_run):
    assert exports_main(["exports.py", str(out_run)]) == 0
    d = build(out_run)
    assert d["format"] == "idea-gen/auto@2" and d["pipeline"] == "automation" and d["partial"] is False
    assert set(d) == {"format", "run", "date", "partial", "pipeline", "flow", "models", "intake", "findings",
                      "map", "automations", "impact", "selected_automations", "briefs", "exports"}
    assert d["intake"]["business"] == "Hollis Plumbing & Drain" and d["intake"]["industry"] == "Hollis Plumbing & Drain"
    assert d["findings"][0]["quote"] and {"kind", "size"} <= set(d["findings"][0])
    assert set(d["map"]) == {"lanes", "steps", "edges", "baseline", "leaks", "economics", "targets", "proposed_targets"}
    assert [t["kpi"] for t in d["map"]["targets"]] == ["answered leads %", "booked jobs per week"]
    assert [a["id"] for a in d["automations"]] == ["A1", "A2", "A3"]
    assert [i["id"] for i in d["impact"]] == ["A1", "A2", "A3"]
    assert {i["id"]: i["rank"] for i in d["impact"]} == {"A1": 1, "A2": 3, "A3": 2}
    assert all("payback_weeks" in i and "outcome_per_hour" in i for i in d["impact"])
    assert d["selected_automations"] == ["A1", "A3"]
    assert [b["id"] for b in d["briefs"]] == ["A1", "A3"]
    assert set(d["briefs"][0]["kpis"][0]["check_at"]) == {"week1", "week4", "week12"}
    assert set(d["exports"]) == {"A1", "A3"}
    a1 = d["exports"]["A1"]
    assert a1["n8n"] and a1["checklist"].startswith("# n8n setup checklist: A1")

def test_outcome_intake_without_industry_falls_back_to_business(out_run):
    assert "industry" not in load_stage_meta(out_run / "00-intake.md")
    assert build(out_run)["intake"]["industry"] == "Hollis Plumbing & Drain"

def load_stage_meta(p):
    return yaml.safe_load(p.read_text().split("---")[1])

def test_outcome_checklist_absent_is_null(out_run):
    ex = out_run / "exports"; ex.mkdir()
    (ex / "A1.n8n.json").write_text('{"nodes": []}')
    a1 = build(out_run)["exports"]["A1"]
    assert a1["checklist"] is None and a1["n8n"] == {"nodes": []}
    (ex / "A1.checklist.md").write_text("# list\n\nstep\n")
    assert build(out_run)["exports"]["A1"]["checklist"] == "# list\n\nstep"

def test_outcome_proposed_targets_optional(out_run):
    text = (out_run / "02-map.md").read_text()
    meta = load_stage_meta(out_run / "02-map.md")
    meta.pop("proposed_targets")
    body = text.split("---", 2)[2]
    _write(out_run, "02-map.md", meta, body)
    assert "proposed_targets" not in build(out_run)["map"]

# partial at every stage: files present up to and including the stage
OUT_STAGE_FILES = {
    "research": ["01-research.md"],
    "map": ["01-research.md", "02-map.md"],
    "design": ["01-research.md", "02-map.md", "04-design.md"],
    "impact": ["01-research.md", "02-map.md", "04-design.md", "05-impact.md"],
    "briefs": ["01-research.md", "02-map.md", "04-design.md", "05-impact.md", "06-briefs.md"],
}

@pytest.mark.parametrize("stage", list(OUT_STAGE_FILES))
def test_outcome_partial_by_stage(out_run, stage):
    keep = set(OUT_STAGE_FILES[stage]) | {"00-intake.md"}
    for f in out_run.glob("0*.md"):
        if f.name not in keep:
            f.unlink()
    assert main(["build_run_json.py", str(out_run), "--partial"]) == 0
    d = json.loads((out_run / "run.json").read_text(encoding="utf-8"))
    assert d["format"] == "idea-gen/auto@2" and d["partial"] is True and d["intake"]["business"]
    assert bool(d["findings"]) == ("01-research.md" in keep)
    assert bool(d["map"]) == ("02-map.md" in keep)
    assert bool(d["automations"]) == ("04-design.md" in keep)
    assert bool(d["impact"]) == ("05-impact.md" in keep) and bool(d["selected_automations"]) == ("05-impact.md" in keep)
    assert bool(d["briefs"]) == ("06-briefs.md" in keep)
    assert d["exports"] == {}

def test_outcome_partial_targets_stage_has_no_targets_yet(out_run):
    meta = load_stage_meta(out_run / "02-map.md")
    meta.pop("targets")
    _write(out_run, "02-map.md", meta)
    for n in ("04-design.md", "05-impact.md", "06-briefs.md"):
        (out_run / n).unlink()
    d = build(out_run, partial=True)
    assert d["map"]["targets"] is None and d["map"]["proposed_targets"] and d["map"]["baseline"]
    assert main(["build_run_json.py", str(out_run)]) == 1  # a full build needs targets

def test_outcome_partial_build_stage_has_impact_selected_empty(out_run):
    meta = load_stage_meta(out_run / "05-impact.md")
    meta.pop("selected")
    _write(out_run, "05-impact.md", meta)
    (out_run / "06-briefs.md").unlink()
    d = build(out_run, partial=True)
    assert d["selected_automations"] == [] and len(d["impact"]) == 3 and d["briefs"] == []

def test_outcome_partial_exports_stage(out_run):
    assert exports_main(["exports.py", str(out_run)]) == 0
    d = build(out_run, partial=True)
    assert set(d["exports"]) == {"A1", "A3"} and d["exports"]["A3"]["checklist"]

def test_outcome_full_requires_all(out_run, capsys):
    (out_run / "06-briefs.md").unlink()
    assert main(["build_run_json.py", str(out_run)]) == 1
    assert capsys.readouterr().out.strip().splitlines()[-1].startswith("ERROR:")

def test_outcome_full_rejects_null_targets(out_run, capsys):
    p = out_run / "02-map.md"
    text = p.read_text(encoding="utf-8")
    meta = load_stage_meta(p)
    meta["targets"] = None
    import yaml
    body = text.split("\n---\n", 1)[1]
    p.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True) + "---\n" + body, encoding="utf-8")
    assert main(["build_run_json.py", str(out_run)]) == 1
    assert capsys.readouterr().out.strip().splitlines()[-1].startswith("ERROR:")
    assert build(out_run, partial=True)["map"]["targets"] is None

def test_usage_line_is_an_error(capsys):
    assert main(["build_run_json.py"]) == 1
    assert capsys.readouterr().out.strip().startswith("ERROR: usage:")
