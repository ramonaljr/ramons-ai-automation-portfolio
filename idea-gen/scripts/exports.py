import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import load_stage
from spec import validate_spec
from to_n8n import to_n8n, validate_n8n, n8n_checklist
from to_make import to_make, validate_make
from to_zapier import to_zapier, validate_zapier

CONVERTERS = [("n8n", to_n8n, validate_n8n), ("make", to_make, validate_make), ("zapier", to_zapier, validate_zapier)]


def export_run(run):
    run = Path(run)
    impact, _ = load_stage(run / "05-impact.md")
    design, _ = load_stage(run / "04-design.md")
    selected = impact.get("selected") or []
    autos = {a.get("id"): a for a in design.get("automations") or [] if isinstance(a, dict)}
    out = run / "exports"
    out.mkdir(exist_ok=True)
    for aid in selected:
        for old in list(out.glob(f"{aid}.*.json")) + list(out.glob(f"{aid}.*.error")) + list(out.glob(f"{aid}.checklist.md")):
            old.unlink()
        spec = (autos.get(aid) or {}).get("spec")
        if spec is None:
            for name, _c, _v in CONVERTERS:
                (out / f"{aid}.{name}.error").write_text(f"no spec found for {aid} in 04-design.md\n")
            continue
        errs = validate_spec(spec)
        if errs:
            for name, _c, _v in CONVERTERS:
                (out / f"{aid}.{name}.error").write_text("\n".join(errs) + "\n")
            continue
        for name, conv, val in CONVERTERS:
            try:
                obj = conv(spec)
                verrs = val(obj)
                if verrs:
                    raise ValueError("; ".join(verrs))
                (out / f"{aid}.{name}.json").write_text(json.dumps(obj, indent=2) + "\n")
            except Exception as e:
                (out / f"{aid}.{name}.error").write_text(f"{type(e).__name__}: {e}\n")
        try:
            (out / f"{aid}.checklist.md").write_text(n8n_checklist(spec, aid) + "\n")
        except Exception as e:
            (out / f"{aid}.checklist.error").write_text(f"{type(e).__name__}: {e}\n")
    (out / ".done").write_text("")
    return out


def main(argv):
    if len(argv) != 2:
        print("usage: exports.py <run>")
        return 1
    try:
        export_run(argv[1])
    except (OSError, ValueError) as e:
        print(f"ERROR: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
