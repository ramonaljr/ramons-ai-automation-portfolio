import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import pytest, yaml
from build_report import build, main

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

def test_no_placeholders_left_and_text_escaped(run):
    out = build(run)
    assert "{{" not in out
    assert "<script>x" not in out and "&lt;script&gt;" in out
    assert out.count("Pets &amp; &lt;Vets&gt;") == 2

def test_briefs_in_rank_order_with_links(run):
    out = build(run)
    assert out.index("Top &lt;one&gt;") < out.index("Low one")
    assert '<a href="https://ex.com/a?x=1&amp;y=2">S1</a>' in out
    assert '<a href="https://ex.com/z">https://ex.com/z</a>.' in out
    assert "<ol><li>first risk</li><li>second risk</li></ol>" in out

def test_tables_and_sources(run):
    out = build(run)
    assert out.count('<article class="card">') == 2
    assert "P2 ✓" in out and "P1 ✓" not in out
    assert out.count("<li><strong>S") == 2

def test_main_writes_file_and_reports_errors(run, capsys):
    assert main(["build_report.py", str(run)]) == 0
    assert (run / "report.html").exists()
    (run / "05-briefs.md").unlink()
    assert main(["build_report.py", str(run)]) == 1
    assert capsys.readouterr().out.strip().splitlines()[-1].startswith("ERROR:")
