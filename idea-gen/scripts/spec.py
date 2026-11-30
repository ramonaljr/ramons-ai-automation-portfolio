import re, sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).resolve().parent))
from catalog import load_catalog

FILL = "{{fill_in}}"
MAX_STEPS = 15
SECRET_RE = re.compile(r"\bsk-[A-Za-z0-9_-]{20,}|xox[abpr]-|AKIA[0-9A-Z]{12}|-----BEGIN|[A-Fa-f0-9]{32,}")
B64_RUN = re.compile(r"[A-Za-z0-9+=]{40,}")


def looks_like_secret(text):
    if SECRET_RE.search(text):
        return True
    # long base64-ish run (no "/", so URL paths do not match) mixing letters and digits
    return any(re.search(r"[A-Za-z]", m) and re.search(r"\d", m) for m in B64_RUN.findall(text))


def _strings(v):
    if isinstance(v, str):
        yield v
    elif isinstance(v, dict):
        for x in v.values():
            yield from _strings(x)
    elif isinstance(v, list):
        for x in v:
            yield from _strings(x)


def branches(nxt):
    """Normalize an if-step's next mapping: YAML parses bare true/false keys as booleans."""
    return {str(k).lower(): v for k, v in nxt.items()}


def _targets(step):
    nxt = step.get("next")
    if nxt is None:
        return []
    if isinstance(nxt, dict):
        b = branches(nxt)
        return [t for k in ("true", "false") for t in (b.get(k) or [])]
    return list(nxt)


def validate_spec(spec):
    cat = load_catalog()
    errs = []
    if not isinstance(spec, dict):
        return ["spec must be a mapping"]
    if not str(spec.get("name") or "").strip():
        errs.append("name is empty")
    trig = spec.get("trigger")
    if not isinstance(trig, dict):
        errs.append("trigger missing")
        trig = {}
    else:
        k = trig.get("kind")
        if k not in cat or not cat[k].get("trigger"):
            errs.append(f"trigger kind '{k}' is not a trigger kind")
        else:
            errs += _config_errs("trigger", k, trig, cat)
    steps = spec.get("steps") or []
    if not isinstance(steps, list):
        return errs + ["steps must be a list"]
    if len(steps) > MAX_STEPS:
        errs.append(f"too many steps ({len(steps)} > {MAX_STEPS})")
    ids, graph = set(), {}
    for s in steps:
        if not isinstance(s, dict):
            errs.append("step must be a mapping")
            continue
        sid = s.get("id")
        if not isinstance(sid, str) or not re.fullmatch(r"s\d+", sid):
            errs.append(f"bad step id '{sid}' (want s1, s2, ...)")
        if sid in ids:
            errs.append(f"duplicate step id '{sid}'")
        ids.add(sid)
        k = s.get("kind")
        if k not in cat or cat[k].get("trigger"):
            errs.append(f"step {sid}: kind '{k}' is not a step kind")
        else:
            errs += _config_errs(f"step {sid}", k, s, cat)
            nxt = s.get("next")
            if k == "if":
                if nxt is not None and not (isinstance(nxt, dict) and set(branches(nxt)) <= {"true", "false"}):
                    errs.append(f"step {sid}: if next must be {{true: [...], false: [...]}}")
            elif nxt is not None and not isinstance(nxt, list):
                errs.append(f"step {sid}: next must be a list of ids")
        graph[sid] = s
    for sid, s in graph.items():
        nxt = s.get("next")
        if not isinstance(nxt, (list, dict)) and nxt is not None:
            continue
        if isinstance(nxt, dict) and not set(branches(nxt)) <= {"true", "false"}:
            continue
        try:
            tg = _targets(s)
        except TypeError:
            continue
        for t in tg:
            if t not in ids:
                errs.append(f"step {sid}: next target '{t}' does not exist")
    if _has_cycle(graph, ids):
        errs.append("cycle detected in step graph")
    errs += _unreachable(steps, graph, ids)
    for text in _strings(spec):
        if looks_like_secret(text):
            errs.append("a value looks like a secret (use placeholders, never real credentials)")
            break
    return errs


def _config_errs(where, kind, obj, cat):
    cfg = obj.get("config")
    cfg = cfg if isinstance(cfg, dict) else {}
    return [f"{where}: missing config key '{key}' for {kind}" for key in cat[kind].get("config", []) if key not in cfg]


def _unreachable(steps, graph, ids):
    """The trigger implicitly links to steps[0]; every other step must be reachable from it."""
    first = next((s.get("id") for s in steps if isinstance(s, dict)), None)
    if first not in graph:
        return []
    seen, todo = set(), [first]
    while todo:
        n = todo.pop()
        if n in seen or n not in graph:
            continue
        seen.add(n)
        try:
            todo += _targets(graph[n])
        except TypeError:
            pass
    return [f"step {sid} is unreachable" for sid in graph if sid not in seen and isinstance(sid, str)]


def _has_cycle(graph, ids):
    state = {}

    def visit(n):
        state[n] = 1
        s = graph.get(n) or {}
        try:
            tg = _targets(s)
        except TypeError:
            tg = []
        for t in tg:
            if t not in ids or not isinstance(t, str):
                continue
            if state.get(t) == 1:
                return True
            if t not in state and visit(t):
                return True
        state[n] = 2
        return False

    return any(n not in state and visit(n) for n in list(graph) if isinstance(n, str))


def main(argv):
    if len(argv) != 3 or argv[1] != "validate":
        print("usage: spec.py validate <file.yaml>")
        return 1
    try:
        spec = yaml.safe_load(Path(argv[2]).read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as e:
        print(f"ERROR: cannot read spec: {e}")
        return 1
    errs = validate_spec(spec)
    for e in errs:
        print(f"ERROR: {e}")
    if errs:
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
