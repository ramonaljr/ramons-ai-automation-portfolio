# idea-gen/tests/test_score.py
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from score import weighted_total, rank, load_weights

W = {"demand": 0.5, "competition": 0.5, "effort": 0, "money": 0, "fit": 0}

def test_weighted_total():
    s = {"demand": 4, "competition": 2, "effort": 1, "money": 1, "fit": 1}
    assert weighted_total(s, W) == 3.0

def test_rank_orders_desc_and_ties_by_demand():
    items = [
        {"id": "I1", "scores": {"demand": 2, "competition": 4, "effort": 1, "money": 1, "fit": 1}},
        {"id": "I2", "scores": {"demand": 4, "competition": 2, "effort": 1, "money": 1, "fit": 1}},
        {"id": "I3", "scores": {"demand": 5, "competition": 5, "effort": 1, "money": 1, "fit": 1}},
    ]
    ranked = rank(items, W)
    assert [i["id"] for i in ranked] == ["I3", "I2", "I1"]
    assert ranked[0]["total"] == 5.0 and ranked[0]["rank"] == 1

def test_weights_file_rows_sum_to_one():
    for t, row in load_weights().items():
        assert abs(sum(row.values()) - 1.0) < 1e-9, t

import yaml
from score import main as score_main

def _run_folder(tmp_path):
    (tmp_path / "00-intake.md").write_text(
        "---\nstage: intake\nidea_type: startup\nindustry: x\nregion: y\nconstraints: z\n---\n")
    (tmp_path / "04-judge.md").write_text(
        "---\nstage: judge\nitems:\n"
        "  - id: I1\n    scores: {fit: 5, money: 1, effort: 1, competition: 1, demand: 1}\n"
        "  - id: I2\n    scores: {demand: 5, competition: 4, effort: 3, money: 2, fit: 1}\n"
        "---\n# Judge\nnotes café\n")
    return tmp_path

def _table(text):
    return [l.split("|")[1:-1] for l in text.split("<!-- ranking -->")[1].strip().splitlines()]

def test_score_main_table_columns_follow_criteria_order(tmp_path, capsys):
    run = _run_folder(tmp_path)
    score_main(run)
    rows = [[c.strip() for c in r] for r in _table((run / "04-judge.md").read_text(encoding="utf-8"))]
    header = rows[0]
    assert header[3:] == ["demand", "competition", "effort", "money", "fit"]
    by_id = {r[1]: r for r in rows[2:]}
    assert by_id["I1"][3 + header[3:].index("fit")] == "5"
    assert by_id["I2"][3 + header[3:].index("fit")] == "1"
    assert by_id["I1"][3] == "1" and by_id["I2"][3] == "5"

def test_score_main_idempotent_and_utf8(tmp_path, capsys):
    run = _run_folder(tmp_path)
    score_main(run)
    first = (run / "04-judge.md").read_text(encoding="utf-8")
    score_main(run)
    assert (run / "04-judge.md").read_text(encoding="utf-8") == first
    assert "café" in first
    meta = yaml.safe_load(first.split("---\n")[1])
    assert list(meta["items"][0]) [:2] == ["id", "scores"]
