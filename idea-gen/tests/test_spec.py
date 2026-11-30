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
  - {id: s3, kind: sms_send, name: "Page plumber", config: {to: "{{fill_in}}", body: "Urgent call"}}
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
    for v in ["sk-abcdef123", "xoxb-123", "AKIA" + "A" * 12, "-----BEGIN KEY", "a" * 32, "Ab1/" * 10]:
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
    assert "notes" in next(n for n in n8n["nodes"] if n["name"] == "Page plumber")["parameters"]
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
