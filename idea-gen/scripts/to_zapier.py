import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from catalog import load_catalog
from spec import FILL, branches


def _note(obj, base):
    cfg = obj.get("config") or {}
    notes = [base] if base else []
    if any(v == FILL or (isinstance(v, str) and FILL in v) for v in cfg.values()):
        notes.append("Fill in the {{fill_in}} values yourself; connect your own account.")
    return " ".join(notes)


def to_zapier(spec):
    cat = load_catalog()
    steps = {s["id"]: s for s in spec.get("steps") or []}
    trig = spec["trigger"]
    z = cat[trig["kind"]]["zapier"]
    out = [{"n": 1, "app": z["app"], "event": z["event"], "fields": dict(trig.get("config") or {}),
            "note": _note(trig, f"Trigger: {trig.get('name', trig['kind'])}")}]
    num = {}
    order = []

    def visit(sid):
        if sid in num or sid not in steps:
            return
        num[sid] = len(num) + 2
        order.append(sid)
        nxt = steps[sid].get("next")
        targets = [t for k in ("true", "false") for t in (branches(nxt).get(k) or [])] if isinstance(nxt, dict) else list(nxt or [])
        for t in targets:
            visit(t)

    if spec.get("steps"):
        visit(spec["steps"][0]["id"])
    paths = []
    for sid in order:
        s = steps[sid]
        z = cat[s["kind"]]["zapier"]
        out.append({"n": num[sid], "app": z["app"], "event": z["event"], "fields": dict(s.get("config") or {}),
                    "note": _note(s, s.get("name", ""))})
        if s["kind"] == "if":
            nxt = branches(s.get("next") or {})
            paths.append({"after": num[sid], "condition": (s.get("config") or {}).get("condition", ""),
                          "branches": {k: [num[t] for t in nxt.get(k) or [] if t in num] for k in ("true", "false")}})
    res = {"format": "zapier-steps@1", "title": spec["name"], "steps": out}
    if paths:
        res["paths"] = paths
    return res


def validate_zapier(obj):
    errs = []
    if obj.get("format") != "zapier-steps@1":
        errs.append("bad format")
    steps = obj.get("steps") or []
    if not steps:
        errs.append("no steps")
    ns = [s.get("n") for s in steps]
    if ns != list(range(1, len(ns) + 1)):
        errs.append("step numbers must be 1..N in order")
    for s in steps:
        if not s.get("app") or not s.get("event"):
            errs.append(f"step {s.get('n')}: missing app or event")
    for p in obj.get("paths") or []:
        for lst in (p.get("branches") or {}).values():
            for n in lst:
                if n not in ns:
                    errs.append(f"path references missing step {n}")
    return errs
