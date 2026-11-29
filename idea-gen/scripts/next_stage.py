# idea-gen/scripts/next_stage.py
"""Print the next stage for a run folder. Usage: next_stage.py <run>
intake · check · diagnose · gate1 · ideate · judge · gate2 · refine · report"""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

def _selected(path):
    try:
        return bool(load_stage(path)[0].get("selected"))
    except (OSError, ValueError):
        return False

def next_stage(run):
    run = Path(run)
    has = lambda n: (run / n).exists()
    if not has("00-intake.md"): return "intake"
    if not has("01-check.md"): return "check"
    if not has("02-diagnose.md"): return "diagnose"
    if not _selected(run / "02-diagnose.md"): return "gate1"
    if not has("03-ideas.md"): return "ideate"
    if not has("04-judge.md"): return "judge"
    if not _selected(run / "04-judge.md"): return "gate2"
    if not has("05-briefs.md"): return "refine"
    return "report"

def main(argv):
    if len(argv) != 2:
        print("usage: next_stage.py <run>")
        return 1
    print(next_stage(argv[1]))
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
