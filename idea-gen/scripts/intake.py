"""Write 00-intake.md safely.
Usage: intake.py <run-folder> <industry> <idea_type> <region> <constraints> [industry|idea]
   or: intake.py <run-folder> --json   (JSON object on stdin: pipeline, industry, idea_type, region,
       constraints, mode, seed, process, tools)
Values are YAML-quoted by safe_dump, so free text like 'budget: $500' is fine. Empty region/constraints/tools become 'none'."""
import json, sys
from pathlib import Path
import yaml

PIPELINES = ("business", "automation")

def write_intake(run, industry, idea_type, region, constraints, mode="industry",
                 pipeline="business", seed="", process="", tools=""):
    mode = (mode or "industry").strip()
    meta = {"stage": "intake", "pipeline": pipeline, "industry": industry.strip(),
            "idea_type": idea_type.strip(), "region": region.strip() or "none",
            "constraints": constraints.strip() or "none", "mode": mode}
    if mode == "idea":
        meta["seed"] = seed.strip() or industry.strip()
    if pipeline == "automation":
        meta["process"] = process.strip()
        meta["tools"] = tools.strip() or "none"
    run = Path(run); run.mkdir(parents=True, exist_ok=True)
    out = run / "00-intake.md"
    out.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True)
                   + f"---\n# Intake — {meta['industry']}\n", encoding="utf-8")
    return out

def _from_json(run, text):
    try:
        d = json.loads(text)
    except ValueError as e:
        raise ValueError(f"bad JSON: {e}")
    if not isinstance(d, dict):
        raise ValueError("JSON must be an object")
    pipeline = d.get("pipeline") or "business"
    if pipeline not in PIPELINES:
        raise ValueError(f"pipeline must be one of {list(PIPELINES)}")
    for k, v in d.items():
        if v is not None and not isinstance(v, str):
            raise ValueError(f"'{k}' must be a string")
    s = lambda k: d.get(k) or ""
    mode = s("mode") or "industry"
    if mode not in ("industry", "idea"):
        raise ValueError("mode must be industry or idea")
    if mode == "idea" and not s("seed").strip():
        raise ValueError("mode idea needs a seed")
    if pipeline == "automation" and not s("process").strip():
        raise ValueError("automation needs a process")
    idea_type = s("idea_type") or ("automation" if pipeline == "automation" else "startup")
    return write_intake(run, s("industry"), idea_type, s("region"), s("constraints"),
                        mode, pipeline, s("seed"), s("process"), s("tools"))

if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[2] == "--json":
        try:
            print(_from_json(sys.argv[1], sys.stdin.read()))
        except ValueError as e:
            print(f"ERROR: {e}"); sys.exit(1)
    elif len(sys.argv) in (6, 7):
        print(write_intake(*sys.argv[1:]))
    else:
        print("usage: intake.py <run-folder> <industry-or-idea> <idea_type> <region> <constraints> [industry|idea]\n"
              "   or: intake.py <run-folder> --json  (JSON on stdin)"); sys.exit(1)
