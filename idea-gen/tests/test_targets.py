import json, pathlib, shutil, subprocess, sys
import pytest, yaml

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "targets.py"
FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "outcome"
sys.path.insert(0, str(ROOT / "scripts"))
from common import load_stage
from next_stage import next_stage
from targets import build, propose


def _run_dir(tmp_path, drop=()):
    run = tmp_path / "run"
    shutil.copytree(FIXTURE, run)
    (run / "04-design.md").unlink(missing_ok=True)   # a run sitting at the targets gate
    meta, body = load_stage(run / "02-map.md")
    for k in drop:
        meta.pop(k, None)
    (run / "02-map.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body, encoding="utf-8")
    return run


def _cli(*args):
    r = subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, text=True)
    return r.returncode, r.stdout.strip()


GOOD = [{"kpi": "answered leads %", "target": {"low": 85, "high": 92}},
        {"kpi": "booked jobs per week", "target": {"low": 14, "high": 18}}]


def test_propose_uses_proposed_targets(tmp_path):
    run = _run_dir(tmp_path, drop=("targets",))
    code, out = _cli("propose", run)
    assert code == 0
    got = {e["kpi"]: e for e in json.loads(out)}
    a = got["answered leads %"]
    assert a["unit"] == "pct" and a["baseline"] == {"low": 67, "high": 70} and a["target"] == {"low": 85, "high": 92}
    assert got["booked jobs per week"]["unit"] == "jobs_week"


def test_propose_fallback_closes_pct_gap_without_100_collapse(tmp_path):
    run = _run_dir(tmp_path, drop=("targets", "proposed_targets"))
    code, out = _cli("propose", run)
    assert code == 0
    got = {e["kpi"]: e for e in json.loads(out)}
    assert got["answered leads %"]["target"] == {"low": 83.5, "high": 90.1}
    assert got["booked jobs per week"]["target"] == {"low": 16.5, "high": 22.5}


def test_build_rejects_wrong_direction():
    meta = {"baseline": [
        {"kpi": "answered leads %", "direction": "increase", "value": {"low": 67, "high": 70, "unit": "pct"}},
        {"kpi": "response time", "direction": "decrease", "value": {"low": 20, "high": 30, "unit": "minutes"}},
    ]}
    with pytest.raises(ValueError, match="increase target"):
        build(meta, [{"kpi": "answered leads %", "target": {"low": 50, "high": 60}},
                     {"kpi": "response time", "target": {"low": 5, "high": 10}}])
    with pytest.raises(ValueError, match="decrease target"):
        build(meta, [{"kpi": "answered leads %", "target": {"low": 80, "high": 90}},
                     {"kpi": "response time", "target": {"low": 30, "high": 40}}])


def test_lower_is_better_targets_keep_their_direction():
    kpi = "response time"
    meta = {"baseline": [{"kpi": kpi, "direction": "decrease",
                          "value": {"low": 25, "high": 30, "unit": "minutes"}}]}
    card = propose(meta)[0]
    assert card["direction"] == "decrease"
    assert card["target"] == {"low": 16.67, "high": 20}
    selected = build(meta, [{"kpi": kpi, "target": {"low": 3, "high": 5}}])[0]
    assert selected["direction"] == "decrease"
    assert selected["target"] == {"low": 3, "high": 5}


def test_apply_writes_targets_and_passes_gate(tmp_path):
    run = _run_dir(tmp_path, drop=("targets",))
    assert next_stage(run) == "targets"
    before_meta, before_body = load_stage(run / "02-map.md")
    code, out = _cli("apply", run, json.dumps(GOOD))
    assert code == 0 and out == "OK"
    meta, body = load_stage(run / "02-map.md")
    assert body == before_body
    assert {k: v for k, v in meta.items() if k != "targets"} == before_meta
    t = {e["kpi"]: e for e in meta["targets"]}
    assert t["answered leads %"] == {"kpi": "answered leads %", "unit": "pct",
                                     "baseline": {"low": 67, "high": 70}, "direction": "increase",
                                     "target": {"low": 85, "high": 92}}
    assert next_stage(run) == "design"


def test_apply_accepts_object_form_and_is_idempotent(tmp_path):
    run = _run_dir(tmp_path, drop=("targets",))
    assert _cli("apply", run, json.dumps({"targets": GOOD}))[0] == 0
    first = (run / "02-map.md").read_text()
    other = [{"kpi": "answered leads %", "target": {"low": 80, "high": 90}}, GOOD[1]]
    assert _cli("apply", run, json.dumps(other))[0] == 0
    assert load_stage(run / "02-map.md")[0]["targets"][0]["target"] == {"low": 80, "high": 90}
    assert _cli("apply", run, json.dumps({"targets": GOOD}))[0] == 0
    assert (run / "02-map.md").read_text() == first


@pytest.mark.parametrize("bad,frag", [
    ([{"kpi": "answered leads %", "target": {"low": 92, "high": 85}}, GOOD[1]], "low"),
    ([GOOD[0]], "booked jobs per week"),
    ([GOOD[0], GOOD[1], {"kpi": "nope", "target": {"low": 1, "high": 2}}], "nope"),
    ([{"kpi": "answered leads %", "target": {"low": 90, "high": 101}}, GOOD[1]], "100"),
    ([{"kpi": "answered leads %", "target": {"low": -1, "high": 90}}, GOOD[1]], ">= 0"),
    ([{"kpi": "answered leads %", "target": {"low": True, "high": 90}}, GOOD[1]], "number"),
    ([GOOD[0], GOOD[0], GOOD[1]], "twice"),
])
def test_apply_rejects_and_leaves_file_unchanged(tmp_path, bad, frag):
    run = _run_dir(tmp_path, drop=("targets",))
    before = (run / "02-map.md").read_text()
    code, out = _cli("apply", run, json.dumps(bad))
    assert code == 1 and out.startswith("ERROR:") and frag in out
    assert (run / "02-map.md").read_text() == before


def test_apply_rejects_infinity_and_nan(tmp_path):
    run = _run_dir(tmp_path, drop=("targets",))
    before = (run / "02-map.md").read_text()
    for raw in ('[{"kpi": "booked jobs per week", "target": {"low": 14, "high": Infinity}}]',
                '[{"kpi": "booked jobs per week", "target": {"low": NaN, "high": 18}}]'):
        code, out = _cli("apply", run, raw)
        assert code == 1 and out.startswith("ERROR:")
    assert (run / "02-map.md").read_text() == before


def test_apply_rejects_bad_json(tmp_path):
    run = _run_dir(tmp_path, drop=("targets",))
    code, out = _cli("apply", run, "{not json")
    assert code == 1 and out.startswith("ERROR:")


def test_usage(tmp_path):
    code, out = _cli()
    assert code == 1 and out.startswith("ERROR: usage:")


# ---- the map validator knows `targets` and the optional leak `kpi` ----
def _map_errs(run, mutate):
    from validate_stage import validate, cross_check
    meta, _ = load_stage(run / "02-map.md")
    mutate(meta)
    p = run / "02-map.md"
    return validate(meta, p) + cross_check(meta, p)


def test_fixture_map_with_targets_validates(tmp_path):
    assert _map_errs(_run_dir(tmp_path), lambda m: None) == []


def test_map_targets_shape_errors(tmp_path):
    run = _run_dir(tmp_path)
    def bad(m): m["targets"][0]["target"] = {"low": 95, "high": 90}
    assert any("low must be <= high" in e for e in _map_errs(run, bad))
    def pct(m): m["targets"][0]["target"] = {"low": 90, "high": 120}
    assert any("100" in e for e in _map_errs(run, pct))
    def unknown(m): m["targets"][0]["kpi"] = "nope"
    assert any("nope" in e for e in _map_errs(run, unknown))
    def dup(m): m["targets"].pop()
    assert any("booked jobs per week" in e for e in _map_errs(run, dup))
    def empty(m): m["targets"] = []
    assert any("targets" in e for e in _map_errs(run, empty))


def test_map_leak_kpi_must_be_an_intake_kpi(tmp_path):
    run = _run_dir(tmp_path)
    def bad(m): m["leaks"][0]["kpi"] = "made up"
    assert any("made up" in e for e in _map_errs(run, bad))
    def notstr(m): m["leaks"][0]["kpi"] = 5
    assert any("kpi" in e for e in _map_errs(run, notstr))
