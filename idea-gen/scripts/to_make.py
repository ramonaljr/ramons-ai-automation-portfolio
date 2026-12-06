import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from catalog import load_catalog
from spec import branches, ai_prompt

STEP_X = 300
PARSE_JSON = "json:ParseJSON"


def to_make(spec):
    cat = load_catalog()
    steps = {s["id"]: s for s in spec.get("steps") or []}
    counter = [0]
    seen = set()

    def nid():
        counter[0] += 1
        return counter[0]

    def module(obj, x, y):
        m = cat[obj["kind"]]["make"]
        mapper = dict(obj.get("config") or {})
        if obj["kind"] == "ai" and mapper.get("json_keys"):
            mapper["prompt"] = ai_prompt(mapper)
        return {"id": nid(), "module": m["module"], "version": m.get("version", 1), "parameters": {},
                "mapper": mapper, "metadata": {"designer": {"x": x, "y": y}}}

    def parse_module(ai_obj, x, y):
        """Make has no JSON-key output on its AI module: a Parse JSON module right after it."""
        keys = list(ai_obj["config"]["json_keys"])
        return {"id": nid(), "module": PARSE_JSON, "version": 1, "parameters": {},
                "mapper": {"json": "{{fill_in:AI reply text}}"},
                "metadata": {"designer": {"x": x, "y": y},
                             "note": "Parses the AI reply into: " + ", ".join(keys)
                                     + ". Map the AI module's text output into 'json' and pick or create a data structure with these keys."}}

    def router(routes, x, y):
        return {"id": nid(), "module": "builtin:BasicRouter", "version": 1, "routes": routes,
                "metadata": {"designer": {"x": x, "y": y}}}

    def fan(targets, x, y, path_seen=None):
        """Flow for a list of branch targets: one target is a chain, several become a router."""
        path_seen = set(path_seen or ())
        targets = [t for t in targets if t in steps and t not in path_seen]
        if len(targets) == 1:
            return chain(targets[0], x, y, path_seen)
        if targets:
            return [router([{"flow": chain(t, x + STEP_X, y + 160 * i, path_seen)} for i, t in enumerate(targets)], x, y)]
        return []

    def chain(sid, x, y, path_seen=None):
        out = []
        path_seen = set(path_seen or ())
        while sid is not None and sid in steps and sid not in path_seen:
            path_seen.add(sid)
            seen.add(sid)
            s = steps[sid]
            if s["kind"] == "if":
                nxt = branches(s.get("next") or {})
                routes = []
                for i, lab in enumerate(("true", "false")):
                    op = "exist" if lab == "true" else "notexist"
                    r = fan(nxt.get(lab) or [], x + STEP_X * 2, y + 160 * i, path_seen)
                    if r:
                        r[0]["filter"] = {"name": lab, "conditions": [[{"a": s["config"].get("condition", ""), "o": op}]]}
                    routes.append({"flow": r})
                out.append(router(routes, x, y))
                return out
            out.append(module(s, x, y))
            if s["kind"] == "ai" and (s.get("config") or {}).get("json_keys"):
                x += STEP_X
                out.append(parse_module(s, x, y))
            nxt = [t for t in (s.get("next") or []) if t in steps and t not in path_seen]
            if len(nxt) > 1:
                out += fan(nxt, x + STEP_X, y, path_seen)
                return out
            sid = nxt[0] if nxt else None
            x += STEP_X
        return out

    trig = spec["trigger"]
    flow = [module(trig, 0, 0)]
    if spec.get("steps"):
        flow += chain(spec["steps"][0]["id"], STEP_X, 0)
    return {
        "name": spec["name"],
        "flow": flow,
        "metadata": {
            "instant": trig["kind"] == "webhook",
            "version": 1,
            "blueprint_status": "manual_guide_beta",
            "note": "Make blueprint guide (modules unverified; verify module schemas and mappings in Make before running).",
            "scenario": {"roundtrips": 1, "maxErrors": 3, "autoCommit": True, "autoCommitTriggerLast": True,
                         "sequential": False, "confidential": False, "dataloss": False, "dlq": False},
            "designer": {"orphans": []},
        },
    }


def _walk(flow):
    for m in flow or []:
        yield m
        for r in m.get("routes") or []:
            yield from _walk(r.get("flow"))


def validate_make(obj):
    errs = []
    cat = load_catalog()
    allowed = {m["make"]["module"] for m in cat.values() if "module" in m["make"]} | {"builtin:BasicRouter", PARSE_JSON}
    ids = []
    for m in _walk(obj.get("flow")):
        ids.append(m.get("id"))
        if m.get("module") not in allowed:
            errs.append(f"module {m.get('id')}: unknown module '{m.get('module')}'")
    if len(set(ids)) != len(ids):
        errs.append("duplicate module ids")
    if not obj.get("flow"):
        errs.append("flow is empty")
    return errs
