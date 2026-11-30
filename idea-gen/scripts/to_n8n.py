import sys, uuid
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from catalog import load_catalog
from spec import FILL, _strings, branches

GRID = 220
BRANCH = 160


def _succ(step):
    nxt = step.get("next")
    if isinstance(nxt, dict):
        b = branches(nxt)
        return [("true", t) for t in b.get("true") or []] + [("false", t) for t in b.get("false") or []]
    return [(None, t) for t in nxt or []]


def _params(obj):
    cfg = dict(obj.get("config") or {})
    p = dict(cfg)
    if any(FILL in s for s in _strings(cfg)):
        p["notes"] = "Fill in the {{fill_in}} placeholders and attach your own credentials after import."
    return p


def to_n8n(spec):
    cat = load_catalog()
    steps = {s["id"]: s for s in spec.get("steps") or []}
    trig = spec["trigger"]
    items = [("trigger", trig)] + [(sid, s) for sid, s in steps.items()]
    names, used = {}, set()
    for key, obj in items:
        base = obj.get("name") or obj["kind"]
        n, i = base, 2
        while n in used:
            n, i = f"{base} {i}", i + 1
        used.add(n)
        names[key] = n
    edges = {"trigger": [(None, spec["steps"][0]["id"])] if spec.get("steps") else []}
    for sid, s in steps.items():
        edges[sid] = _succ(s)
    # depth = longest path from trigger; y from first-visit branch offsets
    depth, ypos = {"trigger": 0}, {"trigger": 0}
    order = ["trigger"]
    for _ in range(len(items) + 1):
        for src in list(depth):
            for label, t in edges.get(src, []):
                if t in steps and depth.get(t, -1) < depth[src] + 1:
                    depth[t] = depth[src] + 1
                    if t not in ypos:
                        ypos[t] = ypos[src] + (BRANCH if label == "false" else 0)
    for key, _o in items:
        depth.setdefault(key, 0)
        ypos.setdefault(key, 0)
    nodes = []
    for key, obj in items:
        meta = cat[obj["kind"]]["n8n"]
        nodes.append({
            "id": str(uuid.uuid4()),
            "name": names[key],
            "type": meta["type"],
            "typeVersion": meta["v"],
            "position": [GRID * depth[key], ypos[key]],
            "parameters": _params(obj),
        })
    connections = {}
    for key, obj in items:
        out = edges.get(key, [])
        if not out:
            continue
        if obj["kind"] == "if":
            arrays = [[], []]
            for label, t in out:
                arrays[0 if label == "true" else 1].append({"node": names[t], "type": "main", "index": 0})
            connections[names[key]] = {"main": arrays}
        else:
            connections[names[key]] = {"main": [[{"node": names[t], "type": "main", "index": 0} for _l, t in out]]}
    return {"name": spec["name"], "nodes": nodes, "connections": connections,
            "settings": {"executionOrder": "v1"}, "pinData": {}}


def validate_n8n(obj):
    errs = []
    cat = load_catalog()
    types = {m["n8n"]["type"] for m in cat.values()}
    nodes = obj.get("nodes") or []
    names = [n.get("name") for n in nodes]
    if len(set(names)) != len(names):
        errs.append("duplicate node names")
    for n in nodes:
        if n.get("type") not in types:
            errs.append(f"node '{n.get('name')}': unknown type '{n.get('type')}'")
        pos = n.get("position")
        if not (isinstance(pos, list) and len(pos) == 2 and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in pos)):
            errs.append(f"node '{n.get('name')}': position must be two numbers")
        if "credentials" in n:
            errs.append(f"node '{n.get('name')}': credentials must not be present")
    for src, conn in (obj.get("connections") or {}).items():
        if src not in names:
            errs.append(f"connection source '{src}' does not exist")
        for arr in (conn.get("main") or []):
            for c in arr:
                if c.get("node") not in names:
                    errs.append(f"connection target '{c.get('node')}' does not exist")
    return errs
