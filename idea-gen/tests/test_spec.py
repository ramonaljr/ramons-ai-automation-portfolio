import sys, copy, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import yaml
from spec import validate_spec, main as spec_main
from to_n8n import to_n8n, validate_n8n
from to_make import to_make, validate_make
from to_zapier import to_zapier, validate_zapier

SPEC_YAML = """
name: "After-hours AI intake"
trigger: {kind: webhook, name: "Missed call", config: {path: missed-call}}
steps:
  - {id: s1, kind: ai, name: "Triage", config: {prompt: "Classify the call"}, next: [s2]}
  - {id: s2, kind: if, name: "Emergency?", config: {condition: "{{ $json.urgent }}"}, next: {true: [s3], false: [s4]}}
  - {id: s3, kind: sms_send, name: "Page plumber", config: {from: "{{fill_in}}", to: "{{fill_in}}", body: "Urgent call"}}
  - {id: s4, kind: slack_post, name: "Queue", config: {channel: "#leads", text: "New lead"}}
"""

def spec():
    return yaml.safe_load(SPEC_YAML)

def test_example_validates():
    assert validate_spec(spec()) == []

def _has(errs, text):
    assert any(text in e for e in errs), errs

def test_bad_kind():
    s = spec(); s["steps"][0]["kind"] = "teleport"
    _has(validate_spec(s), "teleport")

def test_non_trigger_as_trigger():
    s = spec(); s["trigger"]["kind"] = "ai"
    _has(validate_spec(s), "not a trigger")

def test_trigger_as_step():
    s = spec(); s["steps"][0]["kind"] = "webhook"
    _has(validate_spec(s), "not a step kind")

def test_missing_config_key():
    s = spec(); del s["steps"][2]["config"]["body"]
    _has(validate_spec(s), "missing config key 'body'")

def test_unknown_next():
    s = spec(); s["steps"][0]["next"] = ["s9"]
    _has(validate_spec(s), "s9")

def test_cycle():
    s = spec(); s["steps"][2]["next"] = ["s1"]
    _has(validate_spec(s), "cycle")

def test_duplicate_and_bad_id():
    s = spec(); s["steps"][3]["id"] = "s3"
    _has(validate_spec(s), "duplicate")
    s = spec(); s["steps"][3]["id"] = "x4"
    _has(validate_spec(s), "bad step id")

def test_secret_value():
    for v in ["sk-ant-api03-" + "aB3dE" * 6, "sk-" + "x1" * 15, "xoxb-123", "AKIA" + "A" * 12, "-----BEGIN KEY", "a" * 32, "Ab1Cd2Ef3Gh4" * 5]:
        s = spec(); s["steps"][3]["config"]["text"] = v
        _has(validate_spec(s), "secret")

def test_empty_name_and_too_many_steps():
    s = spec(); s["name"] = " "
    _has(validate_spec(s), "name")
    s = spec(); s["steps"] = [{"id": f"s{i}", "kind": "set", "config": {"fields": "x"}} for i in range(1, 17)]
    _has(validate_spec(s), "too many")

def test_conversions_pass_validators():
    s = spec()
    n8n = to_n8n(s)
    assert validate_n8n(n8n) == []
    assert all("credentials" not in n for n in n8n["nodes"])
    iff = next(n for n in n8n["nodes"] if n["name"] == "Emergency?")
    assert len(n8n["connections"]["Emergency?"]["main"]) == 2
    assert n8n["connections"]["Emergency?"]["main"][0][0]["node"] == "Page plumber"
    assert n8n["connections"]["Missed call"]["main"][0][0]["node"] == "Triage"
    plumber = next(n for n in n8n["nodes"] if n["name"] == "Page plumber")
    assert "notes" not in plumber["parameters"] and plumber["notesInFlow"] is True and "to" in plumber["notes"]
    assert plumber["parameters"]["to"] == "FILL_IN" and plumber["parameters"]["message"] == "Urgent call"
    assert iff["position"][0] % 220 == 0
    mk = to_make(s)
    assert validate_make(mk) == [] and mk["metadata"]["instant"] is True
    router = next(m for m in mk["flow"] if m["module"] == "builtin:BasicRouter")
    assert len(router["routes"]) == 2
    assert router["routes"][0]["flow"][0]["filter"]["name"] == "true"
    z = to_zapier(s)
    assert validate_zapier(z) == [] and z["format"] == "zapier-steps@1" and z["paths"]

def test_duplicate_names_deduped():
    s = spec(); s["steps"][3]["name"] = "Page plumber"
    names = [n["name"] for n in to_n8n(s)["nodes"]]
    assert len(set(names)) == len(names)

def test_validators_catch_problems():
    n = to_n8n(spec()); n["connections"]["Nope"] = {"main": [[]]}
    assert validate_n8n(n)
    m = to_make(spec()); m["flow"][1]["id"] = 1
    assert validate_make(m)

def test_cli(tmp_path, capsys):
    f = tmp_path / "s.yaml"; f.write_text(SPEC_YAML)
    assert spec_main(["spec.py", "validate", str(f)]) == 0 and "OK" in capsys.readouterr().out
    f.write_text(SPEC_YAML.replace("kind: ai", "kind: nope"))
    assert spec_main(["spec.py", "validate", str(f)]) == 1 and "ERROR:" in capsys.readouterr().out


def test_secret_check_has_no_false_positives():
    for v in ["task-force", "risk-based", "disk-space", "Use the disk-space and risk-based task-force",
              "https://example.com/a/very/long/path/segment/that/keeps/going/and/going/and/going/on/and/on/forever/x1",
              "ThisIsAVeryLongPlainWordWithoutAnyDigitsAtAllInIt" * 2]:
        s = spec(); s["steps"][3]["config"]["text"] = v
        assert validate_spec(s) == [], v

def test_unreachable_step():
    s = spec(); s["steps"].append({"id": "s5", "kind": "set", "config": {"fields": "x"}})
    assert "step s5 is unreachable" in validate_spec(s)

def test_make_router_branch_keeps_sequential_steps_and_all_targets():
    s = spec()
    s["steps"][2]["next"] = ["s5"]
    s["steps"].append({"id": "s5", "kind": "set", "config": {"fields": "x"}, "next": ["s6"]})
    s["steps"].append({"id": "s6", "kind": "set", "config": {"fields": "y"}})
    assert validate_spec(s) == []
    mk = to_make(s)
    assert validate_make(mk) == []
    router = next(m for m in mk["flow"] if m["module"] == "builtin:BasicRouter")
    assert [len(r["flow"]) for r in router["routes"]] == [3, 1]
    # every step reached: trigger + 6 steps (s2 is the router itself)
    assert len(list(__import__("to_make")._walk(mk["flow"]))) == 7
    # a branch with 2 targets nests a router instead of dropping one
    s2 = spec(); s2["steps"][1]["next"]["true"] = ["s3", "s4"]; s2["steps"][1]["next"]["false"] = []
    mk2 = to_make(s2)
    assert validate_make(mk2) == []
    assert len(list(__import__("to_make")._walk(mk2["flow"]))) == 6
