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
