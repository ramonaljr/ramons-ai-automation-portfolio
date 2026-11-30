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


FILL_IN = "FILL_IN"


def _val(v, fills, key):
    """Placeholders become FILL_IN (recorded in fills); anything with {{ becomes an n8n expression."""
    if not isinstance(v, str):
        return v
    if FILL in v:
        fills.append(key)
        v = v.replace(FILL, FILL_IN)
    if "{{" in v:
        return "=" + v
    return v


def _rl(value, mode="id"):
    return {"__rl": True, "mode": mode, "value": value}


def _assignments(fields):
    items = fields.items() if isinstance(fields, dict) else [("fields", fields)]
    return {"assignments": [{"id": str(uuid.uuid4()), "name": str(k), "value": v, "type": "string"} for k, v in items]}


# Per-kind mappers: spec config (already placeholder/expression-processed) -> n8n parameters.
MAPPERS = {
    "webhook": lambda c: {"path": c["path"], "httpMethod": "POST", "responseMode": "onReceived", "options": {}},
    "schedule": lambda c: {"rule": {"interval": [{"field": "cronExpression", "expression": c["cron"]}]}},
    "form": lambda c: {"formTitle": c["title"], "formFields": {"values": [{"fieldLabel": "Name"}]}, "options": {}},
    "email_in": lambda c: {"mailbox": c["mailbox"], "postProcessAction": "read", "options": {}},
    "sms_in": lambda c: {"updates": ["com.twilio.messaging.inbound-message.received"]},
    "http": lambda c: {"method": c["method"], "url": c["url"], "options": {}},
    "if": lambda c: {
        "conditions": {
            "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose", "version": 3},
            "conditions": [{"id": str(uuid.uuid4()), "leftValue": c["condition"], "rightValue": "",
                            "operator": {"type": "boolean", "operation": "true", "singleValue": True}}],
            "combinator": "and",
        },
        "options": {},
    },
    "set": lambda c: {"mode": "manual", "assignments": _assignments(c["fields"]), "options": {}},
    "ai": lambda c: {"resource": "text", "operation": "message",
                     "modelId": _rl("claude-sonnet-4-5"),
                     "messages": {"values": [{"content": c["prompt"]}]}, "options": {}},
    "email_send": lambda c: {"resource": "message", "operation": "send", "sendTo": c["to"],
                             "subject": c["subject"], "message": c["body"], "options": {}},
    "sheets_append": lambda c: {"resource": "sheet", "operation": "append",
                                "documentId": _rl(FILL_IN), "sheetName": _rl(c["sheet"], "name"),
                                "columns": {"mappingMode": "autoMapInputData", "value": None},
                                "options": {"valueInputMode": "USER_ENTERED"}},
    "sms_send": lambda c: {"resource": "sms", "operation": "send", "from": c["from"], "to": c["to"],
                           "message": c["body"]},
    "slack_post": lambda c: {"select": "channel", "channelId": _rl(c["channel"], "name"), "text": c["text"],
                             "otherOptions": {}},
    "wait_approval": lambda c: {"resume": "webhook", "options": {}},
    "crm_upsert": lambda c: {"resource": "contact", "operation": "upsert", "email": c["email"],
                             "authentication": "appToken", "additionalFields": {}},
}


def _params(obj):
    """Returns (parameters, placeholder_keys). Notes never go inside parameters."""
    fills = []
    cfg = {k: _val(v, fills, k) for k, v in (obj.get("config") or {}).items()}
    return MAPPERS[obj["kind"]](cfg), fills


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
        params, fills = _params(obj)
        node = {
            "id": str(uuid.uuid4()),
            "name": names[key],
            "type": meta["type"],
            "typeVersion": meta["v"],
            "position": [GRID * depth[key], ypos[key]],
            "parameters": params,
        }
        if fills:
            node["notes"] = "Fill in before activating: " + ", ".join(dict.fromkeys(fills))
            node["notesInFlow"] = True
        nodes.append(node)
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
    required = {m["n8n"]["type"]: m["n8n"].get("required", []) for m in cat.values()}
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
        for key in required.get(n.get("type"), []):
            v = (n.get("parameters") or {}).get(key)
            if v is None or v == "" or v == {} or v == []:
                errs.append(f"node '{n.get('name')}': required parameter '{key}' missing or empty")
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
