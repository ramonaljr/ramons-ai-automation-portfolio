# idea-gen/scripts/build_run_json.py
"""Write <run>/run.json for the dashboard's Ideas tab. Usage: build_run_json.py <run> [--partial]
--partial builds from whatever stage files exist (live feed); missing stages become empty."""
import datetime, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

FORMAT = "idea-gen/run@1"

def _strkeys(o):
    if isinstance(o, dict):
        return {(k if isinstance(k, str) else str(k)): _strkeys(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_strkeys(v) for v in o]
    return o

def build(run, partial=False):
    run = Path(run)

    def meta(name):
        if partial and not (run / name).exists():
            return {}
        try:
            return load_stage(run / name)[0]
        except ValueError:
            if partial:  # present but half-written or unparseable: treat as not there yet
                return {}
            raise

    def items(m):
        return m.get("items", []) if partial else m["items"]

    intake = meta("00-intake.md")
    check = meta("01-check.md")
    diag = meta("02-diagnose.md")
    ideas = meta("03-ideas.md")
    judge = meta("04-judge.md")
    briefs = meta("05-briefs.md")
    data = {
        "format": FORMAT,
        "run": run.name,
        "date": datetime.date.today().isoformat(),
        "partial": partial,
        "intake": {**{k: intake.get(k) for k in ("industry", "idea_type", "region", "constraints", "seed")},
                   "mode": intake.get("mode", "industry")},
        "findings": items(check),
        "pains": items(diag),
        "selected_pains": diag.get("selected") or [],
        "ideas": items(ideas),
        "ranking": [{k: i.get(k) for k in ("id", "total", "scores", "reasons")} for i in items(judge)],
        "selected_ideas": judge.get("selected") or [],
        "briefs": items(briefs),
    }
    for k in ("findings", "pains", "ideas", "ranking", "briefs"):
        if not isinstance(data[k], list):
            raise ValueError(f"{k}: expected a list of items")
    return data

def main(argv):
    args = argv[1:]
    partial = "--partial" in args
    args = [a for a in args if a != "--partial"]
    if len(args) != 1:
        print("usage: build_run_json.py <run> [--partial]")
        return 1
    path = Path(args[0]) / "run.json"
    try:
        data = _strkeys(build(args[0], partial=partial))
        path.write_text(json.dumps(data, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
        print(f"ERROR: {type(e).__name__}: {e}")
        return 1
    print(path)
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
