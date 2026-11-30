# idea-gen/scripts/next_stage.py
"""Print the next stage for a run folder. Usage: next_stage.py <run> [--pipeline]
business/legacy: intake · check · diagnose · gate1 · ideate · judge · gate2 · refine · report
automation:      intake · check · map · problems · gate1 · design · impact · gate2 · briefs · exports · report
--pipeline prints business | automation | legacy."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

def _selected(path):
    try:
        return bool(load_stage(path)[0].get("selected"))
    except (OSError, ValueError):
        return False

BUSINESS = [("check", "01-check.md"), ("diagnose", "02-diagnose.md"), ("gate1", "02-diagnose.md"),
            ("ideate", "03-ideas.md"), ("judge", "04-judge.md"), ("gate2", "04-judge.md"),
            ("refine", "05-briefs.md")]
AUTO = [("check", "01-check.md"), ("map", "02-map.md"), ("problems", "03-problems.md"), ("gate1", None),
        ("design", "04-design.md"), ("impact", "05-impact.md"), ("gate2", None), ("briefs", "06-briefs.md"),
        ("exports", "exports/.done")]
# A gate is pending while the stage file before it lacks a truthy `selected`.
_GATE_FILE = {"business": {"gate1": "02-diagnose.md", "gate2": "04-judge.md"},
              "automation": {"gate1": "03-problems.md", "gate2": "05-impact.md"}}

def pipeline_of(run):
    """'business' | 'automation' | 'legacy' (intake missing, unreadable or without a pipeline key)."""
    try:
        p = load_stage(Path(run) / "00-intake.md")[0].get("pipeline")
    except (OSError, ValueError):
        return "legacy"
    return p if p in ("business", "automation") else "legacy"

def next_stage(run):
    run = Path(run)
    if not (run / "00-intake.md").exists(): return "intake"
    kind = pipeline_of(run)
    order = AUTO if kind == "automation" else BUSINESS
    gates = _GATE_FILE["automation" if kind == "automation" else "business"]
    for name, fname in order:
        if name in gates:
            if not _selected(run / gates[name]): return name
        elif not (run / fname).exists():
            return name
    return "report"

def main(argv):
    if len(argv) == 3 and argv[2] == "--pipeline":
        print(pipeline_of(argv[1]))
        return 0
    if len(argv) != 2:
        print("usage: next_stage.py <run> [--pipeline]")
        return 1
    print(next_stage(argv[1]))
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
