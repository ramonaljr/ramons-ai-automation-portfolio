"""n8n converter: AI JSON handoff, no hard-coded model, finishability notes, approval notify."""
import sys, json, copy, pathlib, shutil, subprocess
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import pytest, yaml
from to_n8n import to_n8n, validate_n8n, n8n_checklist
from to_make import to_make, validate_make
from to_zapier import to_zapier, validate_zapier
from spec import validate_spec, ai_prompt, has_fill, FILL_RE

FIX = pathlib.Path(__file__).parent / "fixtures" / "n8n"


def load(name):
    return yaml.safe_load((FIX / f"{name}.spec.yaml").read_text())


def node(wf, name):
    return next(n for n in wf["nodes"] if n["name"] == name)


def targets(wf, name):
    return [c["node"] for arr in wf["connections"].get(name, {}).get("main", []) for c in arr]


# ---- ai json_keys ----
def test_json_keys_adds_instruction_and_parse_node_with_rewired_connections():
    wf = to_n8n(load("A"))
    assert validate_n8n(wf) == []
    triage = node(wf, "Triage")
    assert triage["parameters"]["messages"]["values"][0]["content"].endswith(
        "Reply with only a JSON object with keys: urgent, reply.")
    parse = node(wf, "Parse Triage")
    assert parse["type"] == "n8n-nodes-base.code"
    assert targets(wf, "Missed call") == ["Triage"]
    assert targets(wf, "Triage") == ["Parse Triage"]
    assert targets(wf, "Parse Triage") == ["Emergency?"]
    assert "credentials" not in parse


def test_no_json_keys_means_no_parse_node_and_no_instruction():
    spec = load("A"); del spec["steps"][0]["config"]["json_keys"]
    wf = to_n8n(spec)
    assert all(n["type"] != "n8n-nodes-base.code" for n in wf["nodes"])
    assert "Reply with only" not in json.dumps(wf)


def test_parse_code_handles_known_output_shapes_defensively():
    code = node(to_n8n(load("A")), "Parse Triage")["parameters"]["jsCode"]
    for needle in ("j.content[0].text", "j.text", "j.output", "parse_error", "catch"):
        assert needle in code


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
@pytest.mark.parametrize("item,expect", [
    ({"content": [{"type": "text", "text": '{"urgent": true, "reply": "hi"}'}]}, {"urgent": True, "reply": "hi", "parse_error": None}),
    ({"text": 'Sure!\n```json\n{"urgent": false, "reply": "ok"}\n```'}, {"urgent": False, "reply": "ok", "parse_error": None}),
    ({"output": '{"urgent": true}'}, {"urgent": True, "reply": None, "parse_error": None}),
    ({"output": {"urgent": True, "reply": "x"}}, {"urgent": True, "reply": "x", "parse_error": None}),
])
def test_parse_code_runs(item, expect):
    code = node(to_n8n(load("A")), "Parse Triage")["parameters"]["jsCode"]
    js = f"const $json = {json.dumps(item)};\nconst run = () => {{\n{code}\n}};\nconsole.log(JSON.stringify(run().json));"
    out = subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout
    assert json.loads(out) == expect


@pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")
def test_parse_code_sets_parse_error_on_garbage():
    code = node(to_n8n(load("A")), "Parse Triage")["parameters"]["jsCode"]
    js = f"const $json = {{text: 'no json here'}};\nconst run = () => {{\n{code}\n}};\nconsole.log(JSON.stringify(run().json));"
    out = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
    assert out["urgent"] is None and out["reply"] is None and out["parse_error"]


def test_json_keys_in_spec_validation():
    spec = load("A")
    assert validate_spec(spec) == []
    spec["steps"][0]["config"]["json_keys"] = []
    assert any("json_keys" in e for e in validate_spec(spec))
    spec["steps"][0]["config"]["json_keys"] = ["a b"]
    assert any("json_keys" in e for e in validate_spec(spec))
    spec["steps"][0]["config"]["json_keys"] = ["x", "x"]
    assert any("json_keys" in e for e in validate_spec(spec))


def test_ai_prompt_helper():
    assert ai_prompt({"prompt": "Hi"}) == "Hi"
    assert ai_prompt({"prompt": "Hi", "json_keys": ["a", "b"]}).endswith("Reply with only a JSON object with keys: a, b.")


def test_make_and_zapier_get_a_parse_step():
    spec = load("A")
    mk = to_make(spec)
    assert validate_make(mk) == []
    mods = [m["module"] for m in mk["flow"]]
    assert mods[1:3] == ["anthropic-claude:createAMessage", "json:ParseJSON"]
    assert "keys: urgent, reply" in mk["flow"][1]["mapper"]["prompt"]
    assert "urgent, reply" in mk["flow"][2]["metadata"]["note"]
    z = to_zapier(spec)
    assert validate_zapier(z) == []
    assert [s["app"] for s in z["steps"][:3]] == ["Webhooks by Zapier", "Anthropic (Claude)", "Code by Zapier"]
    assert "urgent, reply" in z["steps"][2]["note"]
    # the if path still points at the right step numbers
    assert z["paths"][0]["after"] == 4 and z["paths"][0]["branches"]["true"] == [5]


# ---- model ----
def test_no_hard_coded_model_anywhere():
    for p in FIX.glob("*.n8n.json"):
        assert "claude-" not in p.read_text().lower().replace("anthropic-claude", ""), p.name
    wf = to_n8n(load("A"))
    assert node(wf, "Triage")["parameters"]["modelId"]["value"] == "FILL_IN"
    assert "modelId" in node(wf, "Triage")["notes"]


# ---- fill_in ----
@pytest.mark.parametrize("text,label", [("{{fill_in}}", None), ("{{ fill_in }}", None), ("{{fill_in:on-call phone}}", "on-call phone"),
                                         ("{{ fill_in: Sheet name.v2 }}", "Sheet name.v2")])
def test_fill_regex_accepts_spaces_and_labels(text, label):
    m = FILL_RE.fullmatch(text)
    assert m and ((m.group(1) or "").strip() or None) == label
    assert has_fill("call {{fill_in:x}} now") and not has_fill("{{ $json.x }}")


def test_labeled_fill_becomes_fill_in_with_label_in_note():
    spec = load("A")
    spec["steps"][2]["config"]["to"] = "{{fill_in:on-call phone}}"
    spec["steps"][2]["config"]["from"] = "{{ fill_in }}"
    node_ = node(to_n8n(spec), "Page plumber")
    assert node_["parameters"]["to"] == "FILL_IN" and node_["parameters"]["from"] == "FILL_IN"
    assert "to (on-call phone)" in node_["notes"]


# ---- credentials, per-kind notes ----
def test_every_credential_node_has_a_credential_note():
    for name in ("A", "B", "C", "D", "E", "F"):
        wf = to_n8n(load(name))
        for n in wf["nodes"]:
            if n["type"] in ("n8n-nodes-base.webhook", "n8n-nodes-base.scheduleTrigger", "n8n-nodes-base.formTrigger",
                             "n8n-nodes-base.if", "n8n-nodes-base.set", "n8n-nodes-base.code", "n8n-nodes-base.wait"):
                continue
            if n["type"] == "n8n-nodes-base.httpRequest" and "authentication" not in n["parameters"]:
                continue
            assert "Credential: attach" in n.get("notes", ""), (name, n["name"])
    assert "twilioApi" in node(to_n8n(load("A")), "Page plumber")["notes"]
    assert "anthropicApi" in node(to_n8n(load("A")), "Triage")["notes"]


def test_form_trigger_default_and_custom_fields():
    labels = lambda wf: [f["fieldLabel"] for f in wf["nodes"][0]["parameters"]["formFields"]["values"]]
    assert labels(to_n8n(load("C"))) == ["Name", "Phone", "Address", "Issue", "Urgency"]
    assert labels(to_n8n(load("E"))) == ["Name", "Email", "Job details"]


def test_sms_in_keeps_number_in_a_note():
    spec = load("D"); spec["trigger"]["config"]["number"] = "+15551230000"
    n = to_n8n(spec)["nodes"][0]
    assert "+15551230000" in n["notes"] and "twilioApi" in n["notes"]


def test_email_in_notes_imap_folder_and_address():
    wf = to_n8n(load("F"))
    n = wf["nodes"][0]
    assert n["parameters"]["mailbox"] == "INBOX"
    assert "IMAP folder" in n["notes"] and "FILL_IN" in n["notes"] and "quotes mailbox address" in n["notes"]
    spec = load("F"); spec["trigger"]["config"] = {"mailbox": "quotes@acme.test", "folder": "Quotes"}
    n = to_n8n(spec)["nodes"][0]
    assert n["parameters"]["mailbox"] == "Quotes" and "quotes@acme.test" in n["notes"]


def test_sheets_documentid_fill_in_has_note():
    n = node(to_n8n(load("B")), "Log row")
    assert n["parameters"]["documentId"]["value"] == "FILL_IN"
    assert "documentId" in n["notes"] and "spreadsheet" in n["notes"]


def test_http_maps_body_headers_and_auth():
    p = node(to_n8n(load("E")), "Fetch price list")
    q = p["parameters"]
    assert q["sendBody"] and q["specifyBody"] == "json" and q["jsonBody"].startswith("={")
    assert q["sendHeaders"] and q["headerParameters"]["parameters"] == [{"name": "X-Source", "value": "quote-form"}]
    assert q["authentication"] == "genericCredentialType" and q["genericAuthType"] == "httpBearerAuth"
    assert "httpBearerAuth" in p["notes"] and "price list API url" in p["notes"]
    # plain http stays plain
    plain = node(to_n8n(load("B")), "Fetch data")["parameters"]
    assert "sendBody" not in plain and "authentication" not in plain and "sendHeaders" not in plain


def test_http_basic_and_none_auth_and_string_body():
    spec = load("B")
    spec["steps"][0]["config"].update({"method": "POST", "body": '{"a": 1}', "auth": "basic"})
    q = node(to_n8n(spec), "Fetch data")["parameters"]
    assert q["jsonBody"] == '{"a": 1}' and q["genericAuthType"] == "httpBasicAuth"
    spec["steps"][0]["config"]["auth"] = "none"
    assert "authentication" not in node(to_n8n(spec), "Fetch data")["parameters"]


# ---- wait_approval notify ----
def test_wait_approval_without_slack_gets_email_notify_with_resume_url():
    wf = to_n8n(load("C"))
    assert validate_n8n(wf) == []
    notify = node(wf, "Send approval link")
    assert notify["type"] == "n8n-nodes-base.gmail"
    assert notify["parameters"]["sendTo"] == "FILL_IN" and "approver email" in notify["notes"]
    assert "{{$execution.resumeUrl}}" in notify["parameters"]["message"] and notify["parameters"]["message"].startswith("=")
    assert targets(wf, "Tag") == ["Send approval link"]
    assert targets(wf, "Send approval link") == ["Approve"]


def test_wait_approval_with_slack_reuses_slack():
    wf = to_n8n(load("E"))
    notify = node(wf, "Send approval link")
    assert notify["type"] == "n8n-nodes-base.slack"
    assert "{{$execution.resumeUrl}}" in notify["parameters"]["text"]
    assert targets(wf, "Parse Draft quote") == ["Send approval link"]
    assert targets(wf, "Send approval link") == ["Owner approves"]


def test_wait_approval_as_first_step_and_after_if_branch():
    spec = load("C")
    spec["steps"] = [{"id": "s1", "kind": "wait_approval", "name": "Go?", "config": {"via": "x"}, "next": ["s2"]},
                     {"id": "s2", "kind": "set", "name": "After", "config": {"fields": {"a": "b"}}}]
    wf = to_n8n(spec)
    assert targets(wf, spec["trigger"]["name"]) == ["Send approval link"]
    spec = load("A")
    spec["steps"][1]["next"] = {"true": ["s3"], "false": ["s5"]}
    spec["steps"].append({"id": "s5", "kind": "wait_approval", "name": "Wait", "config": {"via": "x"}})
    wf = to_n8n(spec)
    arrays = wf["connections"]["Emergency?"]["main"]
    assert arrays[1][0]["node"] == "Send approval link"
    assert validate_n8n(wf) == []


def test_spec_is_not_mutated():
    spec = load("E"); before = copy.deepcopy(spec)
    to_n8n(spec)
    assert spec == before


# ---- checklist ----
def test_checklist_covers_fills_credentials_and_wiring():
    text = n8n_checklist(load("E"), "A2")
    assert "A2:" in text
    assert "`Fetch price list`, field `url`: price list API url" in text
    assert "`Send approval link`, field `channel`: approval channel" in text
    assert "`Draft quote`: Anthropic API (anthropicApi)" in text
    assert "Header Auth / Bearer (httpBearerAuth)" in text
    assert "form url" in text.lower()
    assert "resume URL" in text
    d = n8n_checklist(load("D"))
    assert "Twilio API (twilioApi)" in d and "`Inbound text`, field `number`" in d
    assert "webhook/missed-call" in n8n_checklist(load("A"))


def test_make_succeeds_on_all_fixtures_and_if_branches_have_distinct_filters():
    for name in ("A", "B", "C", "D", "E", "F"):
        mk = to_make(load(name))
        assert validate_make(mk) == [], name
        assert mk["metadata"]["blueprint_status"] == "manual_guide_beta"
    mk_a = to_make(load("A"))
    router = next(m for m in mk_a["flow"] if m.get("module") == "builtin:BasicRouter")
    ops = [r["flow"][0]["filter"]["conditions"][0][0]["o"] for r in router["routes"] if r.get("flow")]
    assert ops == ["exist", "notexist"]


def test_zapier_marks_manual_guide_non_importable():
    z = to_zapier(load("E"))
    assert validate_zapier(z) == []
    assert z["blueprint_status"] == "manual_guide" and z["importable"] is False


def test_wait_approval_honors_via_email_even_when_slack_exists_and_rewrites_downstream_json():
    spec = load("E")
    spec["steps"][2]["config"]["via"] = "email"
    wf = to_n8n(spec)
    notify = node(wf, "Send approval link")
    assert notify["type"] == "n8n-nodes-base.gmail"
    assert "Parse Draft quote" in notify["parameters"]["message"]
    assert node(wf, "Owner approves")["parameters"]["resume"] == "form"
    send_quote = node(wf, "Send quote")["parameters"]
    assert send_quote["sendTo"] == "={{ $('Quote form').item.json.Email }}"
    assert send_quote["subject"] == "={{ $('Parse Draft quote').item.json.subject }}"
    assert send_quote["message"] == "={{ $('Parse Draft quote').item.json.body }}"
