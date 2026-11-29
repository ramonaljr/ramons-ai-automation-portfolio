# idea-gen/scripts/build_run_json.py
"""Write <run>/run.json for the dashboard's Ideas tab. Usage: build_run_json.py <run>"""
import datetime, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

FORMAT = "idea-gen/run@1"

def build(run):
    run = Path(run)
    intake = load_stage(run / "00-intake.md")[0]
    check = load_stage(run / "01-check.md")[0]
    diag = load_stage(run / "02-diagnose.md")[0]
    ideas = load_stage(run / "03-ideas.md")[0]
    judge = load_stage(run / "04-judge.md")[0]
    briefs = load_stage(run / "05-briefs.md")[0]
    return {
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

def main(argv):
    if len(argv) != 2:
        print("usage: build_run_json.py <run>")
        return 1
    try:
        data = build(argv[1])
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"ERROR: {type(e).__name__}: {e}")
        return 1
    path = Path(argv[1]) / "run.json"
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    print(path)
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
