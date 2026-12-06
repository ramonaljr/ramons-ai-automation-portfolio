import copy, json, pathlib, shutil, subprocess, sys
import pytest, yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "score_auto.py"
FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "outcome"
sys.path.insert(0, str(ROOT / "scripts"))
from common import load_stage
from validate_stage import validate, cross_check
import score_auto

COMPUTED = score_auto.COMPUTED

# Hand-computed from the fixture numbers. Build price = effort_hours x builder_hour_usd (default $125-$150/hr);
# net per month = usd_month - run_cost; payback weeks = price / (net / 4.33).
#   A1: price 8x125=1000 .. 14x150=2100; net 3440-30=3410 .. 7525-20=7505
#       worst 2100 x 4.33 / 3410 = 2.6666 -> 2.67; best 1000 x 4.33 / 7505 = 0.5769 -> 0.58; value/hr 5457.5 / 11 = 496.14
#   A2: price 16x125=2000 .. 28x150=4200; net 206-15=191 .. 697-10=687
#       worst 4200 x 4.33 / 191 = 95.2147 -> 95.21; best 2000 x 4.33 / 687 = 12.6055 -> 12.61; value/hr 439 / 22 = 19.95
#   A3: price 10x125=1250 .. 16x150=2400; net 430-10=420 .. 1290-5=1285
#       worst 2400 x 4.33 / 420 = 24.7429 -> 24.74; best 1250 x 4.33 / 1285 = 4.2121 -> 4.21; value/hr 852.5 / 13 = 65.58
EXPECTED = {
    "A1": {"payback_weeks": {"low": 0.58, "high": 2.67}, "outcome_per_hour": 496.14, "net_usd_month": {"low": 3410, "high": 7505}, "rank": 1},
    "A2": {"payback_weeks": {"low": 12.61, "high": 95.21}, "outcome_per_hour": 19.95, "net_usd_month": {"low": 191, "high": 687}, "rank": 3},
    "A3": {"payback_weeks": {"low": 4.21, "high": 24.74}, "outcome_per_hour": 65.58, "net_usd_month": {"low": 420, "high": 1285}, "rank": 2},
}


def _run(tmp_path, strip=True):
    run = tmp_path / "run"
    shutil.copytree(FIXTURE, run)
    if strip:
        meta, body = load_stage(run / "05-impact.md")
        for it in meta["items"]:
            for k in COMPUTED:
                it.pop(k, None)
        meta.pop("selected", None)
        body = body.split("<!-- ranking -->")[0].rstrip() + "\n"
        (run / "05-impact.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    return run


def _cli(*args):
    r = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, text=True)
    return r.returncode, r.stdout.strip()


def _items(run):
    return {it["id"]: it for it in load_stage(run / "05-impact.md")[0]["items"]}


def test_maths_matches_hand_computed_values(tmp_path):
    run = _run(tmp_path)
    code, out = _cli(run)
    assert code == 0 and "A1" in out
    got = _items(run)
    for aid, want in EXPECTED.items():
        for k, v in want.items():
            assert got[aid][k] == pytest.approx(v, abs=1e-9), (aid, k)
        assert "payback_note" not in got[aid]


def test_fixture_is_the_script_output_and_validates(tmp_path):
    run = _run(tmp_path, strip=False)
    before = (run / "05-impact.md").read_text()
    assert _cli(run)[0] == 0
    assert (run / "05-impact.md").read_text() == before     # the committed fixture is already scored
    meta, _ = load_stage(run / "05-impact.md")
    p = run / "05-impact.md"
    assert validate(meta, p) == [] and cross_check(meta, p) == []
    assert meta["selected"] == ["A1", "A3"]


def test_idempotent_and_keeps_other_keys_and_body(tmp_path):
    run = _run(tmp_path, strip=False)
    meta, body = load_stage(run / "05-impact.md")
    meta["selected"] = ["A3"]
    meta["items"][0]["extra"] = "keep me"
    (run / "05-impact.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body.split("<!-- ranking -->")[0] + "café\n")
    _cli(run)
    first = (run / "05-impact.md").read_text(encoding="utf-8")
    _cli(run)
    assert (run / "05-impact.md").read_text(encoding="utf-8") == first
    m, b = load_stage(run / "05-impact.md")
    assert m["selected"] == ["A3"] and m["items"][0]["extra"] == "keep me"
    assert m["items"][0]["challenge"] == meta["items"][0]["challenge"]
    assert "café" in b and b.count("<!-- ranking -->") == 1
    assert [it["id"] for it in m["items"]] == ["A1", "A2", "A3"]      # file order is kept, rank is a field


def test_ranking_table_in_the_body(tmp_path):
    run = _run(tmp_path)
    code, out = _cli(run)
    rows = [l for l in out.splitlines() if l.startswith("|")]
    assert rows[0].startswith("| Rank | Automation") and [r.split("|")[2].strip() for r in rows[2:]] == ["A1", "A3", "A2"]
    assert out in (run / "05-impact.md").read_text()


def test_ranking_uses_net_value_and_preserves_unknowns(tmp_path):
    run = _run(tmp_path)
    meta, _ = load_stage(run / "05-impact.md")
    map_meta, _ = load_stage(run / "02-map.md")
    expensive, no_quote, lower_cost = meta["items"]
    expensive["run_cost_usd_month"] = {"low": 3100, "high": 3400}
    lower_cost["usd_month"] = {"low": 5000, "high": 5500, "calc": "5 × 1000", "basis": "intake: test"}
    no_quote["usd_month"] = None
    no_quote["value_unavailable_reason"] = "Average job value is unavailable."

    ranked = score_auto.score(meta, map_meta["economics"])
    assert [item["id"] for item in ranked] == ["A3", "A1", "A2"]
    assert expensive["net_usd_month"] == {"low": 40, "high": 4425}
    assert no_quote["net_usd_month"] is None and no_quote["outcome_per_hour"] is None
    assert "Average job value" in no_quote["payback_note"]
    assert validate(meta, run / "05-impact.md") == []

    no_quote["run_cost_usd_month"] = None
    assert any("cost_unavailable_reason" in err for err in validate(meta, run / "05-impact.md"))
    no_quote["cost_unavailable_reason"] = "The subscription price is unavailable."
    score_auto.score(meta, map_meta["economics"])
    assert "subscription price" in no_quote["payback_note"]
    assert validate(meta, run / "05-impact.md") == []


def test_net_value_not_positive_gives_null_payback_with_reason(tmp_path):
    run = _run(tmp_path)
    meta, body = load_stage(run / "05-impact.md")
    meta["items"][1]["run_cost_usd_month"] = {"low": 300, "high": 700}      # A2: worst net 206-700 < 0, best 697-300 > 0
    meta["items"][2]["run_cost_usd_month"] = {"low": 2000, "high": 3000}    # A3: never positive
    (run / "05-impact.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    assert _cli(run)[0] == 0
    got = _items(run)
    assert got["A2"]["payback_weeks"] is None and "worst case" in got["A2"]["payback_note"]
    assert got["A3"]["payback_weeks"] is None and "never" in got["A3"]["payback_note"]
    assert got["A1"]["payback_weeks"] == EXPECTED["A1"]["payback_weeks"] and "payback_note" not in got["A1"]
    # A3 cannot pay back even in the best case: it ranks last whatever its value per hour
    assert [got[a]["rank"] for a in ("A1", "A2", "A3")] == [1, 2, 3]
    p = run / "05-impact.md"
    m, _ = load_stage(p)
    assert validate(m, p) == []


def test_rescoring_clears_a_stale_note(tmp_path):
    run = _run(tmp_path)
    meta, body = load_stage(run / "05-impact.md")
    meta["items"][2]["run_cost_usd_month"] = {"low": 2000, "high": 3000}
    p = run / "05-impact.md"
    p.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    _cli(run)
    assert _items(run)["A3"]["payback_weeks"] is None
    meta, body = load_stage(p)
    meta["items"][2]["run_cost_usd_month"] = {"low": 5, "high": 10}
    p.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    _cli(run)
    got = _items(run)["A3"]
    assert got["payback_weeks"] == EXPECTED["A3"]["payback_weeks"] and "payback_note" not in got


def test_rank_ties_break_on_id(tmp_path):
    run = _run(tmp_path)
    meta, body = load_stage(run / "05-impact.md")
    meta["items"][2] = {**copy.deepcopy(meta["items"][0]), "id": "A3"}
    (run / "05-impact.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    _cli(run)
    got = _items(run)
    assert got["A1"]["rank"] == 1 and got["A3"]["rank"] == 2 and got["A2"]["rank"] == 3


def test_builder_rate_defaults_to_agency_rate_and_respects_override(tmp_path):
    run = _run(tmp_path)
    meta, body = load_stage(run / "02-map.md")
    del meta["economics"]["owner_hour_usd"]
    (run / "02-map.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    assert _cli(run)[0] == 0
    got = _items(run)
    assert got["A1"]["payback_weeks"] == EXPECTED["A1"]["payback_weeks"]
    meta["economics"]["builder_hour_usd"] = {"low": 100, "high": 100}
    (run / "02-map.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    assert _cli(run)[0] == 0
    assert _items(run)["A1"]["payback_weeks"] == {"low": 0.46, "high": 1.78}


def test_negative_expected_value_ranks_below_unknown_returns(tmp_path):
    run = _run(tmp_path)
    meta, _ = load_stage(run / "05-impact.md")
    map_meta, _ = load_stage(run / "02-map.md")
    meta["items"][1]["usd_month"] = {"low": 10, "high": 200, "calc": "10-200", "basis": "intake: test"}
    meta["items"][1]["run_cost_usd_month"] = {"low": 190, "high": 500}  # best_net=+10, worst_net=-490, mid=-240 <= 0
    meta["items"][2]["usd_month"] = None
    meta["items"][2]["value_unavailable_reason"] = "Unknown job value."
    ranked = score_auto.score(meta, map_meta["economics"])
    assert [it["id"] for it in ranked] == ["A1", "A3", "A2"]


@pytest.mark.parametrize("edit,frag", [
    (lambda m: m["items"][0].pop("usd_month"), "usd_month"),
    (lambda m: m["items"][0]["effort_hours"].update(low=0, high=0), "effort_hours"),
    (lambda m: m["items"][0].pop("run_cost_usd_month"), "run_cost_usd_month"),
])
def test_bad_input_exits_1_without_writing(tmp_path, edit, frag):
    run = _run(tmp_path)
    meta, body = load_stage(run / "05-impact.md")
    edit(meta)
    p = run / "05-impact.md"
    p.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    before = p.read_text()
    code, out = _cli(run)
    assert code == 1 and out.startswith("ERROR:") and frag in out
    assert p.read_text() == before


def test_usage_and_missing_file(tmp_path):
    code, out = _cli()
    assert code == 1 and out.startswith("ERROR: usage:")
    code, out = _cli(tmp_path)
    assert code == 1 and out.startswith("ERROR:")


# ---- the outcome impact validator ----
def _errs(run, mutate):
    p = run / "05-impact.md"
    meta, _ = load_stage(p)
    mutate(meta)
    return validate(meta, p) + cross_check(meta, p)


def _has(errs, *parts):
    assert any(all(x in e for x in parts) for e in errs), (parts, errs)


def test_impact_challenge_is_required_and_exclusive(tmp_path):
    run = _run(tmp_path)
    _has(_errs(run, lambda m: m["items"][0].pop("challenge")), "A1", "challenge")
    _has(_errs(run, lambda m: m["items"][0].update(challenge={})), "challenge")
    _has(_errs(run, lambda m: m["items"][0].update(challenge={"changes": ["x"], "no_change_reason": "y"})), "exactly one")
    _has(_errs(run, lambda m: m["items"][0].update(challenge={"changes": []})), "changes")
    _has(_errs(run, lambda m: m["items"][0].update(challenge={"no_change_reason": " "})), "no_change_reason")


def test_impact_field_errors(tmp_path):
    run = _run(tmp_path)
    _has(_errs(run, lambda m: m["items"][0]["usd_month"].update(low=9000)), "usd_month", "low must be <= high")
    _has(_errs(run, lambda m: m["items"][0]["usd_month"].update(calc="a lot")), "calc")
    _has(_errs(run, lambda m: m["items"][0]["usd_month"].update(basis="my gut")), "basis")
    _has(_errs(run, lambda m: m["items"][0]["usd_month"].update(basis="S98")), "S98", "01-research.md")
    _has(_errs(run, lambda m: m["items"][0]["usd_month"].update(basis="S13")), "S13", "digit")
    _has(_errs(run, lambda m: m["items"][0]["effort_hours"].update(low=0, high=0)), "effort_hours", "above 0")
    _has(_errs(run, lambda m: m["items"][0]["run_cost_usd_month"].update(low=-1)), "run_cost_usd_month")
    _has(_errs(run, lambda m: m["items"][0].pop("effort_hours")), "effort_hours")


def test_impact_ids_must_match_the_design(tmp_path):
    run = _run(tmp_path)
    _has(_errs(run, lambda m: m["items"].pop(1)), "A2", "no impact entry")
    _has(_errs(run, lambda m: m["items"][1].update(id="A9")), "A9", "04-design.md")
    _has(_errs(run, lambda m: m.update(selected=["A7"])), "A7")


def test_impact_computed_fields_are_checked_when_present(tmp_path):
    run = _run(tmp_path, strip=False)
    _has(_errs(run, lambda m: m["items"][0].update(payback_weeks=None, payback_note="")), "payback_note")
    _has(_errs(run, lambda m: m["items"][0].update(rank=0)), "rank")
    _has(_errs(run, lambda m: m["items"][0].update(outcome_per_hour="lots")), "outcome_per_hour")


def test_v2_impact_unchanged(tmp_path):
    v2 = {"stage": "impact", "items": [{"id": "A1", "metrics": [{"name": "t", "low": 1, "high": 2, "unit": "hours_week", "basis": "assumption"}],
                                         "effort_hours": {"low": 1, "high": 2}, "payback_weeks": {"low": 1, "high": 2}, "impact": 3, "effort": 2}]}
    assert validate(copy.deepcopy(v2)) == []
    run = tmp_path / "v2"
    run.mkdir()
    (run / "00-intake.md").write_text("---\nstage: intake\npipeline: automation\n---\n")
    assert validate(copy.deepcopy(v2), run / "05-impact.md") == []
    del v2["items"][0]["metrics"]
    assert any("metrics" in e for e in validate(v2, run / "05-impact.md"))


def _impact_with(tmp_path, mutate):
    run = _run(tmp_path)
    meta, body = load_stage(run / "05-impact.md")
    mutate(meta)
    (run / "05-impact.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    return run


def test_duplicate_ids_error_not_collapse(tmp_path):
    run = _impact_with(tmp_path, lambda m: m["items"][1].update(id="A1"))
    code, out = _cli(run)
    assert code == 1 and out.startswith("ERROR:") and "duplicate" in out and "A1" in out


def test_non_string_id_errors_not_traceback(tmp_path):
    for bad in (7, None, ["A1"]):
        sub = tmp_path / type(bad).__name__
        sub.mkdir()
        run = _impact_with(sub, lambda m, b=bad: m["items"][0].update(id=b))
        code, out = _cli(run)
        assert code == 1 and out.startswith("ERROR:") and "Traceback" not in out
