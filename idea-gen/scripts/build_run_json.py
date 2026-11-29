# idea-gen/scripts/build_run_json.py
"""Write <run>/run.json for the dashboard's Ideas tab. Usage: build_run_json.py <run>"""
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

def build(run):
    run = Path(run)
    intake = load_stage(run / "00-intake.md")[0]
    check = load_stage(run / "01-check.md")[0]
    diag = load_stage(run / "02-diagnose.md")[0]
    ideas = load_stage(run / "03-ideas.md")[0]
    judge = load_stage(run / "04-judge.md")[0]
    briefs = load_stage(run / "05-briefs.md")[0]
    data = {
        "format": FORMAT,
        "run": run.name,
        "date": datetime.date.today().isoformat(),
        "intake": {k: intake.get(k) for k in ("industry", "idea_type", "region", "constraints")},
        "findings": check["items"],
        "pains": diag["items"],
        "selected_pains": diag.get("selected") or [],
        "ideas": ideas["items"],
        "ranking": [{k: i.get(k) for k in ("id", "total", "scores", "reasons")} for i in judge["items"]],
        "selected_ideas": judge.get("selected") or [],
        "briefs": briefs["items"],
    }
    for k in ("findings", "pains", "ideas", "ranking", "briefs"):
        if not isinstance(data[k], list):
            raise ValueError(f"{k}: expected a list of items")
    return data

def main(argv):
    if len(argv) != 2:
        print("usage: build_run_json.py <run>")
        return 1
    path = Path(argv[1]) / "run.json"
    try:
        data = _strkeys(build(argv[1]))
        path.write_text(json.dumps(data, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
        print(f"ERROR: {type(e).__name__}: {e}")
        return 1
    print(path)
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
