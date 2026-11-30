# idea-gen/scripts/next_stage.py
"""Print the next stage for a run folder. Usage: next_stage.py <run> [--pipeline]
business/legacy: intake · check · diagnose · gate1 · ideate · judge · gate2 · refine · report
automation:      intake · check · map · problems · gate1 · design · impact · gate2 · briefs · exports · report
outcome:         intake · research · map · targets · design · impact · build · briefs · exports · report
                 (automation pipeline with `flow: outcome` in the intake)
--pipeline prints business | automation | outcome | legacy."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

def _selected(path, key="selected"):
    try:
        return bool(load_stage(path)[0].get(key))
    except (OSError, ValueError):
        return False

BUSINESS = [("check", "01-check.md"), ("diagnose", "02-diagnose.md"), ("gate1", None),
            ("ideate", "03-ideas.md"), ("judge", "04-judge.md"), ("gate2", None),
            ("refine", "05-briefs.md")]
AUTO = [("check", "01-check.md"), ("map", "02-map.md"), ("problems", "03-problems.md"), ("gate1", None),
        ("design", "04-design.md"), ("impact", "05-impact.md"), ("gate2", None), ("briefs", "06-briefs.md"),
        ("exports", "exports/.done")]
OUTCOME = [("research", "01-research.md"), ("map", "02-map.md"), ("targets", None),
           ("design", "04-design.md"), ("impact", "05-impact.md"), ("build", None),
           ("briefs", "06-briefs.md"), ("exports", "exports/.done")]
# A gate (file None above) is pending while its stage file lacks a truthy front-matter key
# (`selected` unless named otherwise): gate -> (stage file, key).
_GATE_FILE = {"business": {"gate1": ("02-diagnose.md", "selected"), "gate2": ("04-judge.md", "selected")},
              "automation": {"gate1": ("03-problems.md", "selected"), "gate2": ("05-impact.md", "selected")},
              "outcome": {"targets": ("02-map.md", "targets"), "build": ("05-impact.md", "selected")}}
_ORDER = {"business": BUSINESS, "automation": AUTO, "outcome": OUTCOME}

def pipeline_of(run):
    """'business' | 'automation' | 'outcome' | 'legacy' (intake missing, unreadable or without a pipeline key).
    'outcome' is an automation intake with `flow: outcome`."""
    try:
        meta = load_stage(Path(run) / "00-intake.md")[0]
    except (OSError, ValueError):
        return "legacy"
    p = meta.get("pipeline")
    if p == "automation" and meta.get("flow") == "outcome":
        return "outcome"
    return p if p in ("business", "automation") else "legacy"

def next_stage(run):
    run = Path(run)
    if not (run / "00-intake.md").exists(): return "intake"
    kind = pipeline_of(run)
    kind = kind if kind in _ORDER else "business"
    order, gates = _ORDER[kind], _GATE_FILE[kind]
    for name, fname in order:
        if name in gates:
            gfile, key = gates[name]
            if not _selected(run / gfile, key): return name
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
