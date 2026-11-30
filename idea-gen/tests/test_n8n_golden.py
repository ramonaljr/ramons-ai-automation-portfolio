import sys, json, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import yaml, pytest
from to_n8n import to_n8n, validate_n8n

FIX = pathlib.Path(__file__).parent / "fixtures" / "n8n"
NAMES = sorted(p.name[: -len(".spec.yaml")] for p in FIX.glob("*.spec.yaml"))


def norm(o):
    """Replace uuids (every 'id' value) so output is comparable."""
    if isinstance(o, dict):
        return {k: ("<id>" if k == "id" else norm(v)) for k, v in o.items()}
    if isinstance(o, list):
        return [norm(v) for v in o]
    return o


def test_fixtures_exist():
    assert len(NAMES) >= 4


@pytest.mark.parametrize("name", NAMES)
def test_converter_matches_golden(name):
    spec = yaml.safe_load((FIX / f"{name}.spec.yaml").read_text())
    out = to_n8n(spec)
    assert validate_n8n(out) == []
    assert norm(out) == json.loads((FIX / f"{name}.n8n.json").read_text())


def test_validate_n8n_flags_missing_required_params():
    spec = yaml.safe_load((FIX / "A.spec.yaml").read_text())
    out = to_n8n(spec)
    sms = next(n for n in out["nodes"] if n["type"] == "n8n-nodes-base.twilio")
    del sms["parameters"]["from"]
    assert any("'from'" in e for e in validate_n8n(out))
