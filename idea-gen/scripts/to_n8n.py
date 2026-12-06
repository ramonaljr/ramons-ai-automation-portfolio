import copy, json, re, sys, uuid
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from catalog import load_catalog
from spec import FILL_RE, ai_prompt, branches

GRID = 220
BRANCH = 160
FILL_IN = "FILL_IN"
CODE_TYPE = "n8n-nodes-base.code"
# Nodes this converter adds itself; they are not spec kinds, so they are not in the catalog.
INTERNAL = {"_parse": {"type": CODE_TYPE, "v": 2}}
DEFAULT_FORM_FIELDS = ["Name", "Phone", "Address", "Issue", "Urgency"]
HTTP_AUTH = {"bearer": ("httpBearerAuth", "Header Auth / Bearer"), "basic": ("httpBasicAuth", "Basic Auth"),
             "header": ("httpHeaderAuth", "Header Auth")}


def _succ(step):
    nxt = step.get("next")
    if isinstance(nxt, dict):
        b = branches(nxt)
        return [("true", t) for t in b.get("true") or []] + [("false", t) for t in b.get("false") or []]
    return [(None, t) for t in nxt or []]


def _fill(v, fills, key):
    """Replace {{fill_in}} / {{fill_in:label}} with FILL_IN, in strings at any depth; record (key, label)."""
    if isinstance(v, str):
        def sub(m):
            fills.append((key, (m.group(1) or "").strip() or None))
            return FILL_IN
        return FILL_RE.sub(sub, v)
    if isinstance(v, dict):
        return {k: _fill(x, fills, key) for k, x in v.items()}
    if isinstance(v, list):
        return [_fill(x, fills, key) for x in v]
    return v


def _expr(v):
    """A string with {{ }} is an n8n expression and needs the leading '='."""
    return "=" + v if isinstance(v, str) and "{{" in v else v


def _val(v, fills, key):
    return _expr(_fill(v, fills, key))


def _rl(value, mode="id"):
    return {"__rl": True, "mode": mode, "value": value}


def _assignments(fields):
    items = fields.items() if isinstance(fields, dict) else [("fields", fields)]
    return {"assignments": [{"id": str(uuid.uuid4()), "name": str(k), "value": _expr(v), "type": "string"}
                            for k, v in items]}


def _json_body(body):
    return _expr(body if isinstance(body, str) else json.dumps(body))


def _http(c):
    p = {"method": c["method"], "url": c["url"], "options": {}}
    if c.get("headers"):
        hdrs = c["headers"]
        pairs = hdrs.items() if isinstance(hdrs, dict) else [("headers", hdrs)]
        p["sendHeaders"] = True
        p["specifyHeaders"] = "keypair"
        p["headerParameters"] = {"parameters": [{"name": str(k), "value": _expr(v)} for k, v in pairs]}
    if c.get("body") is not None and c.get("body") != "":
        p["sendBody"] = True
        p["specifyBody"] = "json"
        p["jsonBody"] = _json_body(c["body"])
    auth = c.get("auth")
    if auth and str(auth).lower() not in ("none", "no"):
        ctype, _name = HTTP_AUTH.get(str(auth).lower(), HTTP_AUTH["header"])
        p["authentication"] = "genericCredentialType"
        p["genericAuthType"] = ctype
    return p


def _parse_code(keys):
    return (
        "// Turns the AI text reply into separate fields: " + ", ".join(keys) + "\n"
        "const keys = " + json.dumps(keys) + ";\n"
        "const j = $json || {};\n"
        "let raw = '';\n"
        "if (j.content && j.content[0] && typeof j.content[0].text === 'string') raw = j.content[0].text;\n"
        "else if (typeof j.text === 'string') raw = j.text;\n"
        "else if (typeof j.output === 'string') raw = j.output;\n"
        "else if (j.output && typeof j.output === 'object') raw = JSON.stringify(j.output);\n"
        "const out = {};\n"
        "for (const k of keys) out[k] = null;\n"
        "out.parse_error = null;\n"
        "try {\n"
        "  const m = raw.match(/\\{[\\s\\S]*\\}/);\n"
        "  const parsed = JSON.parse(m ? m[0] : raw);\n"
        "  for (const k of keys) if (parsed[k] !== undefined) out[k] = parsed[k];\n"
        "} catch (e) {\n"
        "  out.parse_error = 'Could not read the AI reply as JSON: ' + e.message;\n"
        "}\n"
        "return { json: out };\n"
    )


# Per-kind mappers: spec config (placeholder/expression-processed) -> n8n parameters.
MAPPERS = {
    "webhook": lambda c: {"path": c["path"], "httpMethod": "POST", "responseMode": "onReceived", "options": {}},
    "schedule": lambda c: {"rule": {"interval": [{"field": "cronExpression", "expression": c["cron"]}]}},
    "form": lambda c: {"formTitle": c["title"], "formFields": {"values": [
        {"fieldLabel": str(n)} for n in (c["fields"] if isinstance(c.get("fields"), list) and c["fields"]
                                         else DEFAULT_FORM_FIELDS)]}, "options": {}},
    "email_in": lambda c: {"mailbox": (c.get("folder") or (c.get("mailbox") if c.get("mailbox") and c.get("mailbox") != "FILL_IN" and "@" not in str(c.get("mailbox")) else None) or "INBOX"), "postProcessAction": "read", "options": {}},
    "sms_in": lambda c: {"updates": ["com.twilio.messaging.inbound-message.received"]},
    "http": _http,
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
    # The model is chosen in n8n (FILL_IN); no model id is hard-coded here.
    "ai": lambda c: {"resource": "text", "operation": "message",
                     "modelId": _rl(c.get("model") or FILL_IN),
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
    "wait_approval": lambda c: {
        "resume": "form",
        "formTitle": "Approval required",
        "formFields": {"values": [{"fieldLabel": "Decision", "fieldType": "dropdown",
                                   "fieldOptions": {"values": [{"option": "Approve"}, {"option": "Reject"}]},
                                   "requiredField": True}]},
        "options": {},
    },
    "crm_upsert": lambda c: {"resource": "contact", "operation": "upsert", "email": c["email"],
                             "authentication": "appToken", "additionalFields": {}},
    "_parse": lambda c: {"mode": "runOnceForEachItem", "jsCode": _parse_code(c["keys"])},
}


def _meta(kind, cat):
    return INTERNAL[kind] if kind in INTERNAL else cat[kind]["n8n"]


def _params(obj):
    """Returns (parameters, fills, cfg). fills = [(parameter key, label)]. Notes never go inside parameters."""
    fills = []
    raw = dict(obj.get("config") or {})
    if obj["kind"] == "ai":
        raw["prompt"] = ai_prompt(raw)
    if obj["kind"] == "http":  # nested body/headers/auth keep their shape; only top-level strings become expressions
        cfg = {k: (_fill(v, fills, k) if k in ("body", "headers") else _val(v, fills, k)) for k, v in raw.items()}
    else:
        cfg = {k: _val(v, fills, k) for k, v in raw.items()}
    params = MAPPERS[obj["kind"]](cfg)
    if obj["kind"] == "ai" and params["modelId"]["value"] == FILL_IN:
        fills.append(("modelId", "Claude model to use"))
    if obj["kind"] == "sheets_append":
        fills.append(("documentId", "Google spreadsheet to append to"))
    return params, fills, cfg


def _credential(obj, cat, cfg):
    """The credential a node needs (name + n8n type), or None."""
    if obj["kind"] == "http":
        auth = str(cfg.get("auth") or "").lower()
        if auth and auth not in ("none", "no"):
            ctype, name = HTTP_AUTH.get(auth, HTTP_AUTH["header"])
            return f"{name} ({ctype})"
        return None
    if obj["kind"] in INTERNAL:
        return None
    return cat[obj["kind"]]["n8n"].get("credential")


def _extra_notes(obj, cfg):
    """Kind-specific hints that are not placeholders."""
    kind, notes = obj["kind"], []
    if kind == "webhook":
        notes.append(f"Webhook URL: https://<your-n8n-host>/webhook/{cfg.get('path')} (POST). Test URL uses /webhook-test/.")
    elif kind == "sms_in":
        notes.append(f"Twilio number from the spec: {cfg.get('number')}. Point that number's incoming-message webhook at this trigger.")
    elif kind == "email_in":
        notes.append(f"n8n reads one IMAP folder, not an address: set the folder (default INBOX) and use the IMAP login for {cfg.get('mailbox')}.")
    elif kind == "form":
        notes.append("Form URL is shown in this node once the workflow is saved.")
    elif kind == "sheets_append":
        notes.append("Make sure the sheet has a header row matching the incoming fields.")
    elif kind == "ai":
        if cfg.get("json_keys"):
            notes.append("The reply is JSON; the next node splits it into: " + ", ".join(cfg["json_keys"]) + ".")
    elif kind == "wait_approval":
        notes.append("Resumes when the approver submits the approval form link sent by 'Send approval link'.")
    elif kind == "_parse":
        notes.append("Splits the AI reply into fields. If the reply is not valid JSON, parse_error is set and the keys are null.")
    if obj.get("_after_side_effect") and kind == "sheets_append":
        notes.append("Preceded by a notification/approval step; map columns from the trigger or Parse node instead of $json.")
    return notes


_JSON_FIELD_RE = re.compile(r"\{\{\s*\$json\.([A-Za-z0-9_.\-]+)\s*\}\}")


def _rewrite_json_refs(v, field_to_node):
    if isinstance(v, str):
        def sub(m):
            fld = m.group(1)
            root = fld.split(".", 1)[0]
            node_name = field_to_node.get(fld) or field_to_node.get(root)
            if not node_name:
                return m.group(0)
            return "{{ $('" + node_name.replace("'", "\\'") + "').item.json." + fld + " }}"
        return _JSON_FIELD_RE.sub(sub, v)
    if isinstance(v, dict):
        return {k: _rewrite_json_refs(x, field_to_node) for k, x in v.items()}
    if isinstance(v, list):
        return [_rewrite_json_refs(x, field_to_node) for x in v]
    return v


def _prepare(spec):
    """Copy of the spec with converter-added steps: a JSON parse step after each ai step that
    declares json_keys, and a notify step (carrying the resume form URL) before each wait_approval."""
    spec = copy.deepcopy(spec)
    steps = [s for s in spec.get("steps") or [] if isinstance(s, dict)]
    has_slack = any(s.get("kind") == "slack_post" for s in steps)
    out = []
    for s in steps:
        if s.get("kind") == "wait_approval":
            nid = f"{s['id']}_notify"
            via = str((s.get("config") or {}).get("via") or "").lower()
            use_slack = ("slack" in via) if via and ("slack" in via or "email" in via or "mail" in via) else has_slack
            if use_slack:
                notify = {"id": nid, "kind": "slack_post", "name": "Send approval link",
                          "config": {"channel": "{{fill_in:approval channel}}",
                                     "text": "Approval needed: " + str(spec.get("name", "")) + ". Approve here: {{$execution.resumeUrl}}"},
                          "next": [s["id"]]}
            else:
                notify = {"id": nid, "kind": "email_send", "name": "Send approval link",
                          "config": {"to": "{{fill_in:approver email}}", "subject": "Approval needed: " + str(spec.get("name", "")),
                                     "body": "Approve here: {{$execution.resumeUrl}}"},
                          "next": [s["id"]]}
            for o in steps:
                nxt = o.get("next")
                if isinstance(nxt, list):
                    o["next"] = [nid if t == s["id"] else t for t in nxt]
                elif isinstance(nxt, dict):
                    o["next"] = {k: [nid if t == s["id"] else t for t in (v or [])] for k, v in nxt.items()}
            out.append(notify)
        out.append(s)
    steps, out = out, []
    for s in steps:
        out.append(s)
        keys = (s.get("config") or {}).get("json_keys") if s.get("kind") == "ai" else None
        if keys:
            pid = f"{s['id']}_parse"
            out.append({"id": pid, "kind": "_parse", "name": f"Parse {s.get('name') or s['kind']}",
                        "config": {"keys": list(keys)}, "next": s.get("next")})
            s["next"] = [pid]
    spec["steps"] = out
    return spec


def build_n8n(spec):
    """Returns (workflow, info). info lists per node: name, kind, fills, credential, notes, config."""
    cat = load_catalog()
    spec = _prepare(spec)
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
    # Track predecessors to flag sheets_append after side-effect nodes & preserve upstream $json refs across wait_approval
    preds = {}
    for src, outs in edges.items():
        for _l, t in outs:
            preds.setdefault(t, []).append(src)
    for sid, s in steps.items():
        if s["kind"] == "sheets_append" and any(
            p in steps and steps[p]["kind"] in ("slack_post", "email_send", "sms_send", "wait_approval")
            for p in preds.get(sid, [])
        ):
            s["_after_side_effect"] = True
    # Build field -> node name mapping from trigger form fields and _parse nodes
    field_to_node = {}
    if trig.get("kind") == "form":
        t_fields = (trig.get("config") or {}).get("fields")
        for f in (t_fields if isinstance(t_fields, list) and t_fields else DEFAULT_FORM_FIELDS):
            field_to_node[str(f)] = names["trigger"]
    parse_nodes = [(sid, s) for sid, s in steps.items() if s["kind"] == "_parse"]
    for sid, s in parse_nodes:
        for k in (s.get("config") or {}).get("keys") or []:
            field_to_node[str(k)] = names[sid]
    # Enrich approval notifications with drafted fields & rewrite downstream $json.<field> after wait_approval
    for sid, s in steps.items():
        if s["kind"] == "wait_approval":
            nid = f"{sid}_notify"
            if nid in steps and parse_nodes:
                preview = ", ".join(
                    f"{k}: {{{{ $('{names[pid].replace(chr(39), chr(92) + chr(39))}').item.json.{k} }}}}"
                    for pid, ps in parse_nodes for k in (ps.get("config") or {}).get("keys") or []
                )
                if preview:
                    nc = steps[nid]["config"]
                    if "text" in nc:
                        nc["text"] += f" ({preview})"
                    elif "body" in nc:
                        nc["body"] += f" ({preview})"
            # BFS downstream from wait_approval
            queue = [t for _l, t in edges.get(sid, []) if t in steps]
            visited = set()
            while queue:
                cur = queue.pop(0)
                if cur in visited:
                    continue
                visited.add(cur)
                if steps[cur].get("config") and field_to_node:
                    steps[cur]["config"] = _rewrite_json_refs(steps[cur]["config"], field_to_node)
                for _l, nxt in edges.get(cur, []):
                    if nxt in steps and nxt not in visited:
                        queue.append(nxt)
    # depth = longest path from trigger; y from first-visit branch offsets
    depth, ypos = {"trigger": 0}, {"trigger": 0}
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
    nodes, info = [], []
    for key, obj in items:
        meta = _meta(obj["kind"], cat)
        params, fills, cfg = _params(obj)
        cred = _credential(obj, cat, cfg)
        notes = []
        if fills:
            parts = [k if not lab else f"{k} ({lab})" for k, lab in dict.fromkeys(fills)]
            notes.append("Fill in before activating: " + ", ".join(parts))
        notes += _extra_notes(obj, cfg)
        if cred:
            notes.append(f"Credential: attach {cred}.")
        node = {
            "id": str(uuid.uuid4()),
            "name": names[key],
            "type": meta["type"],
            "typeVersion": meta["v"],
            "position": [GRID * depth[key], ypos[key]],
            "parameters": params,
        }
        if notes:
            node["notes"] = "\n".join(notes)
            node["notesInFlow"] = True
        nodes.append(node)
        info.append({"name": names[key], "kind": obj["kind"], "fills": list(dict.fromkeys(fills)),
                     "credential": cred, "notes": notes, "config": cfg})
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
    wf = {"name": spec["name"], "nodes": nodes, "connections": connections,
          "settings": {"executionOrder": "v1"}, "pinData": {}}
    return wf, info


def to_n8n(spec):
    return build_n8n(spec)[0]


def n8n_checklist(spec, aid=""):
    """Markdown setup checklist for the n8n export: placeholders, credentials, webhook wiring."""
    wf, info = build_n8n(spec)
    title = f"{aid}: " if aid else ""
    lines = [f"# n8n setup checklist: {title}{wf['name']}", "",
             "Import the .n8n.json file (n8n: Workflows > Import from file), then work through this list.", ""]
    lines += ["## 1. Fill in these values", ""]
    fills = [(i["name"], k, lab) for i in info for k, lab in i["fills"]]
    lines += [f"- [ ] `{n}`, field `{k}`" + (f": {lab}" if lab else "") for n, k, lab in fills] or ["- None."]
    lines += ["", "## 2. Attach credentials", "",
              "The export never contains credentials. Open each node below and pick or create the credential.", ""]
    creds = [(i["name"], i["credential"]) for i in info if i["credential"]]
    lines += [f"- [ ] `{n}`: {c}" for n, c in creds] or ["- None needed."]
    lines += ["", "## 3. Wire the trigger", ""]
    wires = []
    for i in info[:1]:
        c, k = i["config"], i["kind"]
        if k == "webhook":
            wires.append(f"Point the sender at https://<your-n8n-host>/webhook/{c.get('path')} (POST); use /webhook-test/ while testing.")
        elif k == "form":
            wires.append("Share the form URL shown in the Form Trigger node after you save.")
        elif k == "sms_in":
            wires.append(f"In Twilio, set the incoming-message webhook of {c.get('number')} to the URL the Twilio Trigger node shows.")
        elif k == "email_in":
            wires.append(f"Set the IMAP folder (default INBOX) and log in as {c.get('mailbox')}.")
        elif k == "schedule":
            wires.append(f"Check the schedule ({c.get('cron')}) and the workflow time zone.")
    if any(i["kind"] == "wait_approval" for i in info):
        wires.append("Approval step: the resume URL (approval form link) is sent by 'Send approval link'; the approver submits the form to resume (link previews will not trigger it).")
    lines += [f"- [ ] {w}" for w in wires] or ["- None."]
    lines += ["", "## 4. Before you activate", "",
              "- [ ] Run once with test data and check each node's output.",
              "- [ ] Turn the workflow on (Active switch).", ""]
    return "\n".join(lines)


def validate_n8n(obj):
    errs = []
    cat = load_catalog()
    types = {m["n8n"]["type"] for m in cat.values()} | {CODE_TYPE}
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
