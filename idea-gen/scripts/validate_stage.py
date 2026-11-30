# idea-gen/scripts/validate_stage.py
"""Validate an idea-gen stage file. Usage: validate_stage.py <file.md>  (exit 1 on errors)"""
import re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage, CRITERIA

IDEA_TYPES = {"startup", "automation", "content"}
ANGLES = {"market", "players", "complaints"}

def _nonempty_str(v): return isinstance(v, str) and v.strip() != ""
def _score(v): return isinstance(v, int) and not isinstance(v, bool) and 1 <= v <= 5

ITEM_RULES = {
    "check": {
        "id": lambda v: isinstance(v, str) and re.fullmatch(r"S\d+", v),
        "angle": lambda v: isinstance(v, str) and v in ANGLES,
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
    if not isinstance(meta.get("idea_type"), str) or meta["idea_type"] not in IDEA_TYPES:
        errs.append(f"intake: idea_type must be one of {sorted(IDEA_TYPES)}")
    if meta.get("mode", "industry") not in ("industry", "idea"):
        errs.append("intake: mode must be industry or idea")
    if meta.get("mode") == "idea" and not (isinstance(meta.get("seed"), str) and meta["seed"].strip()):
        errs.append("intake: mode idea needs a non-empty seed")
    if "pipeline" in meta:
        if meta["pipeline"] not in ("business", "automation"):
            errs.append("intake: pipeline must be business or automation")
        elif meta["pipeline"] == "automation":
            for k in ("process", "tools"):
                if not _nonempty_str(meta.get(k)):
                    errs.append(f"intake: '{k}' is required for the automation pipeline")
    return errs

def _validate_judge_item(i, item):
    errs = []
    for field in ("scores", "reasons"):
        d = item.get(field)
        if not isinstance(d, dict):
            errs.append(f"judge item {i}: '{field}' must be a mapping")
            continue
        for c in CRITERIA:
            ok = _score(d.get(c)) if field == "scores" else _nonempty_str(d.get(c))
            if not ok:
                errs.append(f"judge item {i}: {field}.{c} missing or invalid")
    return errs

def validate(meta):
    stage = meta.get("stage")
    if stage == "intake":
        return _validate_intake(meta)
    if not isinstance(stage, str) or stage not in ITEM_RULES:
        return [f"unknown stage: {stage!r}"]
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return [f"{stage}: 'items' must be a non-empty list"]
    errs = []
    seen = set()
    for i, item in enumerate(items):
        if not isinstance(item, dict):
            errs.append(f"{stage} item {i}: must be a mapping")
            continue
        for field, rule in ITEM_RULES[stage].items():
            if not rule(item.get(field)):
                errs.append(f"{stage} item {i} ({item.get('id', '?')}): '{field}' missing or invalid")
        if stage == "judge":
            errs += _validate_judge_item(i, item)
        iid = item.get("id")
        if isinstance(iid, str):
            if iid in seen:
                errs.append(f"{stage}: duplicate id {iid}")
            seen.add(iid)
    return errs

def _load_sibling(run, name, errs):
    try:
        return load_stage(run / name)[0]
    except (OSError, ValueError) as e:
        errs.append(f"sibling file {name} is invalid (not your file): {e}")
        return None

def _dict_items(meta):
    items = meta.get("items")
    return [i for i in items if isinstance(i, dict)] if isinstance(items, list) else []

def cross_check(meta, path):
    """Check references against sibling stage files in the same run folder."""
    run = Path(path).parent
    errs = []
    if meta.get("stage") == "ideas" and (run / "02-diagnose.md").exists():
        diag = _load_sibling(run, "02-diagnose.md", errs)
        if diag is not None:
            selected = diag.get("selected")
            if not isinstance(selected, list) or not selected:
                errs.append("sibling file 02-diagnose.md has no 'selected' (Gate 1 not done; not your file)")
            else:
                allowed = {s for s in selected if isinstance(s, str)}
                for item in _dict_items(meta):
                    solves = item.get("solves")
                    for p in solves if isinstance(solves, list) else []:
                        if not isinstance(p, str) or p not in allowed:
                            errs.append(f"idea {item.get('id')}: solves {p}, which was not selected at Gate 1")
    if meta.get("stage") == "diagnose" and (run / "01-check.md").exists():
        check = _load_sibling(run, "01-check.md", errs)
        if check is not None:
            found = {i.get("id") for i in _dict_items(check) if isinstance(i.get("id"), str)}
            for item in _dict_items(meta):
                evidence = item.get("evidence")
                for x in evidence if isinstance(evidence, list) else []:
                    if isinstance(x, str) and x.startswith("http"):
                        continue
                    if not isinstance(x, str) or x not in found:
                        errs.append(f"diagnose {item.get('id')}: evidence {x} is not a finding in 01-check.md")
    if meta.get("stage") == "briefs" and (run / "04-judge.md").exists():
        judge = _load_sibling(run, "04-judge.md", errs)
        if judge is not None:
            selected = judge.get("selected")
            if not isinstance(selected, list):
                errs.append("sibling file 04-judge.md has no 'selected' (Gate 2 not done; not your file)")
            else:
                chosen = [s for s in selected if isinstance(s, str)]
                have = [i.get("id") for i in _dict_items(meta) if isinstance(i.get("id"), str)]
                for sid in chosen:
                    if sid not in have:
                        errs.append(f"briefs: selected idea {sid} has no brief")
                for bid in have:
                    if bid not in chosen:
                        errs.append(f"briefs: {bid} was not selected at Gate 2")
    if meta.get("stage") == "judge" and (run / "03-ideas.md").exists():
        ideas = _load_sibling(run, "03-ideas.md", errs)
        if ideas is not None:
            known = [i.get("id") for i in _dict_items(ideas)]
            judged = [i.get("id") for i in _dict_items(meta)]
            for jid in judged:
                if jid not in known:
                    errs.append(f"judge: {jid} is not an idea in 03-ideas.md")
            for kid in known:
                if kid not in judged:
                    errs.append(f"judge: idea {kid} was not scored")
    return errs

def main(argv):
    if len(argv) != 2:
        print("usage: validate_stage.py <file.md>")
        return 1
    path = Path(argv[1])
    try:
        meta, _ = load_stage(path)
    except (OSError, ValueError) as e:
        print(f"ERROR: {e}")
        return 1
    errs = validate(meta)
    if not errs:
        errs = cross_check(meta, path)
    for e in errs:
        print(f"ERROR: {e}")
    print("OK" if not errs else f"{len(errs)} error(s)")
    return 1 if errs else 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
