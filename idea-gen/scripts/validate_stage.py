# idea-gen/scripts/validate_stage.py
"""Validate an idea-gen stage file. Usage: validate_stage.py <file.md>  (exit 1 on errors)"""
import re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))

CRITERIA = ["demand", "competition", "effort", "money", "fit"]
IDEA_TYPES = {"startup", "automation", "content"}
ANGLES = {"market", "players", "complaints"}

def _nonempty_str(v): return isinstance(v, str) and v.strip() != ""
def _score(v): return isinstance(v, int) and 1 <= v <= 5

ITEM_RULES = {
    "check": {
        "id": lambda v: isinstance(v, str) and re.fullmatch(r"S\d+", v),
        "angle": lambda v: v in ANGLES,
        "finding": _nonempty_str,
        "source": lambda v: isinstance(v, str) and v.startswith("http"),
    },
    "diagnose": {
        "id": lambda v: isinstance(v, str) and re.fullmatch(r"P\d+", v),
        "pain": _nonempty_str,
        "evidence": lambda v: isinstance(v, list) and len(v) > 0,
        "severity": _score,
    },
    "ideas": {
        "id": lambda v: isinstance(v, str) and re.fullmatch(r"I\d+", v),
        "title": _nonempty_str,
        "solves": lambda v: isinstance(v, list) and len(v) > 0
                  and all(isinstance(p, str) and re.fullmatch(r"P\d+", p) for p in v),
        "pitch": _nonempty_str,
    },
    "judge": {"id": lambda v: isinstance(v, str) and re.fullmatch(r"I\d+", v)},
    "briefs": {
        "id": _nonempty_str, "problem": _nonempty_str, "solution": _nonempty_str,
        "mvp": _nonempty_str, "first_customers": _nonempty_str, "risks": _nonempty_str,
        "next_steps": lambda v: isinstance(v, list) and len(v) == 3,
    },
}

def _validate_intake(meta):
    errs = []
    for k in ("industry", "region", "constraints"):
        if not _nonempty_str(meta.get(k)):
            errs.append(f"intake: '{k}' is required")
    if meta.get("idea_type") not in IDEA_TYPES:
        errs.append(f"intake: idea_type must be one of {sorted(IDEA_TYPES)}")
    return errs

def _validate_judge_item(i, item):
    errs = []
    for field in ("scores", "reasons"):
        d = item.get(field) or {}
        for c in CRITERIA:
            ok = _score(d.get(c)) if field == "scores" else _nonempty_str(d.get(c))
            if not ok:
                errs.append(f"judge item {i}: {field}.{c} missing or invalid")
    return errs

def validate(meta):
    stage = meta.get("stage")
    if stage == "intake":
        return _validate_intake(meta)
    if stage not in ITEM_RULES:
        return [f"unknown stage: {stage!r}"]
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return [f"{stage}: 'items' must be a non-empty list"]
    errs = []
    for i, item in enumerate(items):
        for field, rule in ITEM_RULES[stage].items():
            if not rule(item.get(field)):
                errs.append(f"{stage} item {i} ({item.get('id', '?')}): '{field}' missing or invalid")
        if stage == "judge":
            errs += _validate_judge_item(i, item)
    return errs

def main(argv):
    sys.path.insert(0, str(Path(__file__).parent))
    from common import load_stage
    path = Path(argv[1])
    meta, _ = load_stage(path)
    errs = validate(meta) + cross_check(meta, path)
    for e in errs:
        print(f"ERROR: {e}")
    print("OK" if not errs else f"{len(errs)} error(s)")
    return 1 if errs else 0

def cross_check(meta, path):
    """Check references against sibling stage files in the same run folder."""
    from common import load_stage
    run = Path(path).parent
    errs = []
    if meta.get("stage") == "ideas" and (run / "02-diagnose.md").exists():
        diag, _ = load_stage(run / "02-diagnose.md")
        allowed = set(diag.get("selected") or [i["id"] for i in diag.get("items", [])])
        for item in meta.get("items", []):
            for p in item.get("solves", []):
                if p not in allowed:
                    errs.append(f"idea {item.get('id')}: solves {p}, which was not selected at Gate 1")
    if meta.get("stage") == "judge" and (run / "03-ideas.md").exists():
        ideas, _ = load_stage(run / "03-ideas.md")
        known = {i["id"] for i in ideas.get("items", [])}
        for item in meta.get("items", []):
            if item.get("id") not in known:
                errs.append(f"judge: {item.get('id')} is not an idea in 03-ideas.md")
    return errs

if __name__ == "__main__":
    sys.exit(main(sys.argv))
