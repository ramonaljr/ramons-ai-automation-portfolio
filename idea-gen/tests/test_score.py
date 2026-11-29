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
