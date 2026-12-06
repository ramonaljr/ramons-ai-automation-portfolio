# idea-gen/scripts/validate_stage.py
"""Validate an idea-gen stage file. Usage: validate_stage.py <file.md>  (exit 1 on errors)"""
import datetime, re, sys
from pathlib import Path
from urllib.parse import urlsplit
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage, CRITERIA
from spec import validate_spec, design_errs, FILL_RE
from next_stage import pipeline_of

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

UUID_RE = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
ENGAGEMENT_MAX = 2000

_BAD_PREFIX_RE = re.compile(r"^\s*(?:none\s*:|unknown\s*\()", re.I)


def _check_no_bad_prefix(errs, key, val):
    if isinstance(val, str) and _BAD_PREFIX_RE.match(val):
        errs.append(f"intake: '{key}' must not start with 'none:' or 'unknown ('")


def _validate_outcome_intake(meta):
    """Intake for `pipeline: automation` + `flow: outcome` runs."""
    errs = []
    if meta.get("pipeline") != "automation":
        errs.append("intake: flow outcome needs pipeline automation")
    if "mode" in meta and meta["mode"] != "industry":
        errs.append("intake: flow outcome does not support mode idea")
    for k in ("business", "size", "volumes", "avg_job_value", "handled_by", "tools", "budget", "region"):
        if k not in meta:
            errs.append(f"intake: '{k}' is required for the outcome flow")
        elif not _nonempty_str(meta[k]):
            errs.append(f"intake: '{k}' must be a non-empty string")
        else:
            _check_no_bad_prefix(errs, k, meta[k])
    proc = meta.get("process")
    if not isinstance(proc, dict) or not all(_nonempty_str(proc.get(k)) for k in ("start", "end")):
        errs.append("intake: 'process' must be a mapping with non-empty start and end")
    out = meta.get("outcome")
    if not isinstance(out, dict):
        errs.append("intake: 'outcome' must be a mapping with statement and kpis")
    else:
        if not _nonempty_str(out.get("statement")):
            errs.append("intake: 'outcome.statement' is required")
        kpis = out.get("kpis")
        if not (isinstance(kpis, list) and 1 <= len(kpis) <= 3 and all(_nonempty_str(k) for k in kpis)):
            errs.append("intake: 'outcome.kpis' must be a list of 1 to 3 non-empty strings")
    if "engagement_id" in meta:
        eid = meta["engagement_id"]
        if not (isinstance(eid, str) and UUID_RE.fullmatch(eid)):
            errs.append("intake: 'engagement_id' must be a uuid string")
    if "engagement" in meta:
        eng = meta["engagement"]
        if not isinstance(eng, dict) or not all(isinstance(v, str) for v in eng.values()):
            errs.append("intake: 'engagement' must be a mapping of strings")
        elif sum(len(v) for v in eng.values()) > ENGAGEMENT_MAX:
            errs.append(f"intake: 'engagement' is longer than {ENGAGEMENT_MAX} characters")
    return errs

def _validate_intake(meta):
    errs = []
    if "flow" in meta:
        if meta["flow"] != "outcome":
            return ["intake: flow must be outcome when present"]
        return _validate_outcome_intake(meta)
    for k in ("industry", "region", "constraints"):
        if not _nonempty_str(meta.get(k)):
            errs.append(f"intake: '{k}' is required")
        else:
            _check_no_bad_prefix(errs, k, meta.get(k))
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
    if "validation_question" in item:
        question = item["validation_question"]
        if not _nonempty_str(question) or len(question) > 300 or not question.rstrip().endswith("?"):
            errs.append(f"judge item {i}: 'validation_question' must be a question of up to 300 characters")
    if "recommendation" in item and item["recommendation"] not in ("build", "narrow", "skip"):
        errs.append(f"judge item {i}: 'recommendation' must be build, narrow, or skip")
    return errs

# ---- outcome flow: research stage (quoted evidence) ----
RESEARCH_ANGLES = ("process", "tools", "failures", "benchmarks")
RESEARCH_KINDS = ("vendor", "forum", "review", "gov", "survey", "job_post", "secondary")
RESEARCH_MIN, RESEARCH_MAX, QUOTE_WORDS, PER_DOMAIN = 4, 12, 25, 3
NUMBER_RE = re.compile(r"(?<![A-Za-z\d])\d+(?:,\d{3})*(?:\.\d+)?")
COVERAGE_RE = re.compile(r"(?:COVERAGE WARNING:\s*|^[-*]\s*\w+:\s*)(\w+) found only (\d+)", re.M)
SECOND_LEVEL = {"co", "com", "org", "net", "gov", "ac", "edu"}

def _host(url):
    """Lower-case hostname of an https URL, or None when the URL is not usable evidence."""
    if not isinstance(url, str):
        return None
    try:
        parts = urlsplit(url.strip())
        host = (parts.hostname or "").lower()
    except ValueError:
        return None
    if parts.scheme != "https" or "." not in host:
        return None
    labels = host.split(".")
    if "example" in labels or host == "localhost" or labels[-1] == "localhost" or re.fullmatch(r"[\d.]+", host):
        return None
    return host

def _domain(host):
    labels = host.split(".")
    if len(labels) >= 3 and len(labels[-1]) == 2 and labels[-2] in SECOND_LEVEL:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:])

def _number_in(token, quote):
    """True when the number token appears in the quote as a whole number (commas ignored)."""
    plain = lambda t: t.replace(",", "")
    return any(plain(q) == plain(token) for q in NUMBER_RE.findall(quote))

def _research_item_errs(i, it):
    w = f"research item {i} ({it.get('id', '?')})"
    errs = []
    if not (isinstance(it.get("angle"), str) and it["angle"] in RESEARCH_ANGLES):
        errs.append(f"{w}: 'angle' must be one of {list(RESEARCH_ANGLES)}")
    for k in ("finding", "quote", "size"):
        if not _nonempty_str(it.get(k)):
            errs.append(f"{w}: '{k}' missing or invalid")
    if _host(it.get("source")) is None:
        errs.append(f"{w}: 'source' must be an https URL (not http, example.*, localhost)")
    if not (isinstance(it.get("kind"), str) and it["kind"] in RESEARCH_KINDS):
        errs.append(f"{w}: 'kind' must be one of {list(RESEARCH_KINDS)}")
    if "retrieved" in it:
        r = it["retrieved"]
        if isinstance(r, str):
            try:
                datetime.date.fromisoformat(r)
            except ValueError:
                errs.append(f"{w}: 'retrieved' must be a YYYY-MM-DD date")
        elif not isinstance(r, datetime.date) or isinstance(r, datetime.datetime):
            errs.append(f"{w}: 'retrieved' must be a YYYY-MM-DD date")
    finding, quote = it.get("finding"), it.get("quote")
    if _nonempty_str(quote) and len(quote.split()) > QUOTE_WORDS:
        errs.append(f"{w}: 'quote' is longer than {QUOTE_WORDS} words")
    if _nonempty_str(finding) and _nonempty_str(quote):
        for tok in dict.fromkeys(NUMBER_RE.findall(finding)):
            if not _number_in(tok, quote):
                errs.append(f"{w}: number {tok} in 'finding' does not appear in 'quote'")
    return errs

def _validate_research(meta, path=None):
    errs = []
    if not _nonempty_str(meta.get("business")):
        errs.append("research: 'business' is required")
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return errs + ["research: 'items' must be a non-empty list"]
    counts = {a: 0 for a in RESEARCH_ANGLES}
    domains, seen = {}, set()
    for i, it in enumerate(items):
        if not isinstance(it, dict):
            errs.append(f"research item {i}: must be a mapping"); continue
        want = f"S{i + 1}"
        iid = it.get("id")
        if not _id_ok(iid, "S"):
            errs.append(f"research item {i} ({iid if iid is not None else '?'}): 'id' must look like S1")
        elif iid in seen:
            errs.append(f"research item {i} ({iid}): duplicate id")
        elif iid != want:
            errs.append(f"research item {i} ({iid}): ids must be contiguous from S1, expected {want}")
        if isinstance(iid, str):
            seen.add(iid)
        errs += _research_item_errs(i, it)
        if it.get("angle") in counts:
            counts[it["angle"]] += 1
        host = _host(it.get("source"))
        if host:   # counted per angle: each researcher sees only its own angle file
            domains.setdefault((str(it.get("angle")), _domain(host)), []).append(it.get("id", f"#{i}"))
    for (angle, d), ids in sorted(domains.items()):
        if len(ids) > PER_DOMAIN:
            errs.append(f"research: {d} has {len(ids)} {angle} items ({', '.join(map(str, ids))}); at most {PER_DOMAIN} per domain in one angle")
    warned = {}
    if path is not None:
        try:
            body = load_stage(path)[1]
        except (OSError, ValueError):
            body = ""
        warned = {a: int(n) for a, n in COVERAGE_RE.findall(body)}
    for a, n in counts.items():
        if a in warned:
            if warned[a] != n:
                errs.append(f"research: coverage warning says {a} found only {warned[a]}, but the file has {n} {a} items")
            elif n >= RESEARCH_MIN:
                errs.append(f"research: coverage warning for {a} but it has {n} items (4 to 12 needs no warning)")
        if n > RESEARCH_MAX or (n < RESEARCH_MIN and a not in warned):
            errs.append(f"research: {a} has {n} items; 4 to 12 are required "
                        f"(fewer only with a '# COVERAGE WARNING: {a} found only {n}' line)")
    for a in warned:
        if a not in counts:
            errs.append(f"research: coverage warning names an unknown angle {a!r}")
    return errs

# ---- automation pipeline stages (map, problems, design, impact, auto briefs) ----
AUTO_STAGES = {"map", "problems", "design", "impact"}
COST_UNITS = ("hours_week", "usd_month", "leads_month", "pct")

def _id_ok(v, prefix): return isinstance(v, str) and re.fullmatch(prefix + r"\d+", v) is not None
def _num(v): return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and v >= 0
def _str_list(v, minimum=0):
    return isinstance(v, list) and len(v) >= minimum and all(_nonempty_str(x) for x in v)
def _id_list(v, prefix):
    return isinstance(v, list) and len(v) > 0 and all(_id_ok(x, prefix) for x in v)

def _is_auto_briefs(meta, path=None):
    """Briefs follow the run's pipeline (v2 automation or outcome); with no path, the business rules apply."""
    return path is not None and pipeline_of(Path(path).parent) in ("automation", "outcome")

def _range_errs(where, d, errs, unit=False, basis=False, signed=False):
    """Validate an ordered numeric range, non-negative by default."""
    if not isinstance(d, dict):
        errs.append(f"{where}: must be a mapping with low and high")
        return
    ok = True
    for k in ("low", "high"):
        v = d.get(k)
        valid = (isinstance(v, (int, float)) and not isinstance(v, bool)
                 and -float("inf") < v < float("inf")) if signed else _num(v)
        if not valid:
            bounds = "" if signed else " >= 0"
            errs.append(f"{where}: '{k}' must be a number{bounds}"); ok = False
    if ok and d["low"] > d["high"]:
        errs.append(f"{where}: low must be <= high")
    if unit and not _nonempty_str(d.get("unit")):
        errs.append(f"{where}: 'unit' missing or invalid")
    if basis and not _basis_ok(d.get("basis")):
        errs.append(f"{where}: 'basis' must be an S# finding id or 'assumption'")

def _basis_ok(v): return v == "assumption" or _id_ok(v, "S")

def _step_errs(where, s, lanes, errs, automated=False):
    if not isinstance(s, dict):
        errs.append(f"{where}: must be a mapping")
        return
    where = f"{where} ({s.get('id', '?')})"
    if not _id_ok(s.get("id"), "M"): errs.append(f"{where}: 'id' must look like M1")
    lane = s.get("lane")
    if not _nonempty_str(lane) or (lanes is not None and lane not in lanes):
        errs.append(f"{where}: 'lane' missing or not one of the lanes")
    label = s.get("label")
    if not _nonempty_str(label) or len(label) > 40:
        errs.append(f"{where}: 'label' must be non-empty and at most 40 characters")
    if not isinstance(s.get("tool"), str): errs.append(f"{where}: 'tool' must be a string")
    if not _num(s.get("minutes")): errs.append(f"{where}: 'minutes' must be a number >= 0")
    if "wait_minutes" in s and not _num(s["wait_minutes"]):
        errs.append(f"{where}: 'wait_minutes' must be a number >= 0 when present")
    if not isinstance(s.get("pain"), bool): errs.append(f"{where}: 'pain' must be true or false")
    if automated and not isinstance(s.get("automated"), bool):
        errs.append(f"{where}: 'automated' must be true or false")

def _steps_errs(prefix, steps, lanes, errs, automated=False):
    if not isinstance(steps, list) or not 2 <= len(steps) <= 12:
        errs.append(f"{prefix}: 'steps' must be a list of 2 to 12 items" if prefix == "map"
                    else f"{prefix}: 'future_steps' must be a list of 2 to 12 items")
        return set()
    seen = set()
    for j, s in enumerate(steps):
        _step_errs(f"{prefix} step {j}", s, lanes, errs, automated)
        sid = s.get("id") if isinstance(s, dict) else None
        if isinstance(sid, str):
            if sid in seen: errs.append(f"{prefix} step {j} ({sid}): duplicate id")
            seen.add(sid)
    return seen

def _unique_ids(stage, label, items, prefix, errs):
    ids, seen = [], set()
    for i, it in enumerate(items):
        if not isinstance(it, dict):
            errs.append(f"{stage} {label} {i}: must be a mapping"); continue
        iid = it.get("id")
        if not _id_ok(iid, prefix):
            errs.append(f"{stage} {label} {i} ({iid if iid is not None else '?'}): 'id' must look like {prefix}1")
        elif iid in seen:
            errs.append(f"{stage} {label} {i} ({iid}): duplicate id")
        else:
            seen.add(iid); ids.append(iid)
    return ids

def _selected_errs(stage, meta, ids, errs):
    if "selected" not in meta:
        return
    sel = meta["selected"]
    if not isinstance(sel, list) or not sel:
        errs.append(f"{stage}: 'selected' must be a non-empty list"); return
    for x in sel:
        if x not in ids:
            errs.append(f"{stage}: selected {x} is not an id in this file")

def _validate_map(meta, path=None):
    errs = []
    lanes = meta.get("lanes")
    if not _str_list(lanes, 1):
        errs.append("map: 'lanes' must be a non-empty list of non-empty strings")
        lanes = None
    ids = _steps_errs("map", meta.get("steps"), lanes, errs)
    edges = meta.get("edges")
    if not isinstance(edges, list):
        errs.append("map: 'edges' must be a list")
    else:
        for i, e in enumerate(edges):
            if not (isinstance(e, list) and len(e) == 2 and all(isinstance(x, str) and x in ids for x in e)):
                errs.append(f"map edge {i}: must be a pair of existing step ids")
    if path is not None and pipeline_of(Path(path).parent) == "outcome":
        errs += _outcome_map_errs(meta, ids)
    return errs

# ---- outcome flow: map with baseline, leaks and economics ----
OUTCOME_MAP_MAX_STEPS = 10
LEAKS_MIN, LEAKS_MAX = 2, 6
PCT_UNITS = ("pct", "%", "percent")
SOLUTION_WORDS = re.compile(
    r"\b(?:ai|gpt|chatgpt|bots?|chatbots?|autoresponders?|automate[sd]?|automations?|zapier|make\.com|n8n)\b"
    r"|\bauto-?(?:reply|respond\w*|text|send|schedul\w*)", re.I)
S_REF = re.compile(r"\bS\d+\b")

def _cited(basis):
    return S_REF.findall(basis) if isinstance(basis, str) else []

def _oc_basis_ok(v):
    """A basis is free text that cites at least one S# finding, or starts with 'assumption' or 'intake'."""
    return _nonempty_str(v) and (bool(_cited(v)) or v.strip().lower().startswith(("assumption", "intake")))

def _basis_err(where, v, errs):
    if not _oc_basis_ok(v):
        errs.append(f"{where}: 'basis' must cite an S# finding or start with 'assumption' or 'intake'")

def _oc_range_errs(where, d, errs, unit=False, basis=False, signed=False):
    _range_errs(where, d, errs, unit=unit, signed=signed)
    if not isinstance(d, dict):
        return
    if unit and _nonempty_str(d.get("unit")) and d["unit"].strip().lower() in PCT_UNITS \
            and _num(d.get("high")) and d["high"] > 100:
        errs.append(f"{where}: a pct value cannot be above 100")
    if signed and unit and _nonempty_str(d.get("unit")) and d["unit"].strip().lower() in PCT_UNITS \
            and isinstance(d.get("low"), (int, float)) and d["low"] < -100:
        errs.append(f"{where}: a pct change cannot be below -100")
    if basis:
        _basis_err(where, d.get("basis"), errs)

def _outcome_map_errs(meta, step_ids):
    errs = []
    steps = [s for s in meta.get("steps") if isinstance(s, dict)] if isinstance(meta.get("steps"), list) else []
    if isinstance(meta.get("steps"), list) and len(meta["steps"]) > OUTCOME_MAP_MAX_STEPS:
        errs.append(f"map: at most {OUTCOME_MAP_MAX_STEPS} steps in the outcome flow (aim for 9 or fewer)")
    for s in steps:
        m = SOLUTION_WORDS.search(s.get("label")) if isinstance(s.get("label"), str) else None
        if m:
            errs.append(f"map step ({s.get('id', '?')}): label has a solution word {m.group(0)!r}; describe today's work only")
    # baseline
    base = meta.get("baseline")
    if not isinstance(base, list) or not base:
        errs.append("map: 'baseline' must be a non-empty list (one entry per intake KPI)")
    else:
        for i, b in enumerate(base):
            w = f"baseline {i} ({b.get('kpi', '?') if isinstance(b, dict) else '?'})"
            if not isinstance(b, dict):
                errs.append(f"{w}: must be a mapping"); continue
            if not _nonempty_str(b.get("kpi")): errs.append(f"{w}: 'kpi' missing or invalid")
            if b.get("direction") not in ("increase", "decrease"):
                errs.append(f"{w}: direction must be increase or decrease")
            _oc_range_errs(f"{w}: value", b.get("value"), errs, unit=True)
            _basis_err(w, b.get("basis"), errs)
    # leaks
    leaks = meta.get("leaks")
    covered = set()
    if not isinstance(leaks, list) or not LEAKS_MIN <= len(leaks) <= LEAKS_MAX:
        errs.append(f"map: 'leaks' must be a list of {LEAKS_MIN} to {LEAKS_MAX} items")
    if isinstance(leaks, list):
        _unique_ids("map", "leak", leaks, "L", errs)
        for i, lk in enumerate(leaks):
            if not isinstance(lk, dict): continue
            w = f"leak {i} ({lk.get('id', '?')})"
            steps_ref = lk.get("steps")
            if not _id_list(steps_ref, "M"):
                errs.append(f"{w}: 'steps' must be a non-empty list of M# ids")
            else:
                for m in steps_ref:
                    if m in step_ids: covered.add(m)
                    else: errs.append(f"{w}: step {m} is not a step in this map")
            if not _nonempty_str(lk.get("what")): errs.append(f"{w}: 'what' missing or invalid")
            if "kpi" in lk and not _nonempty_str(lk["kpi"]):
                errs.append(f"{w}: 'kpi' must be an intake KPI string when present")
            _oc_range_errs(f"{w}: outcome_loss", lk.get("outcome_loss"), errs, unit=True)
            missing_value = "usd_month" in lk and lk["usd_month"] is None
            if missing_value:
                if not _nonempty_str(lk.get("value_unavailable_reason")):
                    errs.append(f"{w}: 'value_unavailable_reason' is required when usd_month is null")
            else:
                _oc_range_errs(f"{w}: usd_month", lk.get("usd_month"), errs)
            basis, calc = lk.get("basis"), lk.get("calc")
            _basis_err(w, basis, errs)
            if not missing_value and _cited(basis) and not _nonempty_str(calc):
                errs.append(f"{w}: 'calc' is required when the basis cites an S# finding")
            if calc is not None and _nonempty_str(calc) and not re.search(r"\d", calc):
                errs.append(f"{w}: 'calc' must show the arithmetic (it needs a number)")
            elif calc is not None and not _nonempty_str(calc) and not _cited(basis):
                errs.append(f"{w}: 'calc' must be a non-empty string when present")
    for s in steps:
        if s.get("pain") is True and isinstance(s.get("id"), str) and s["id"] not in covered:
            errs.append(f"map step {s['id']}: marked pain but is not in any leak")
    # economics
    eco = meta.get("economics")
    if not isinstance(eco, dict):
        errs.append("map: 'economics' must be a mapping with avg_ticket_usd, close_rate and owner_hour_usd")
    else:
        for k in ("avg_ticket_usd", "close_rate", "owner_hour_usd"):
            if k not in eco:
                errs.append(f"economics: '{k}' is required"); continue
            claim = eco[k]
            if isinstance(claim, dict) and "unavailable_reason" in claim:
                if not _nonempty_str(claim["unavailable_reason"]) or "low" in claim or "high" in claim:
                    errs.append(f"economics {k}: give an unavailable reason or a numeric range")
            else:
                _oc_range_errs(f"economics {k}", claim, errs, basis=True)
        cr = eco.get("close_rate")
        if isinstance(cr, dict) and any(_num(cr.get(x)) and cr[x] > 1 for x in ("low", "high")):
            errs.append("economics close_rate: low and high must be between 0 and 1")
    # proposed targets (optional)
    if "proposed_targets" in meta:
        pt = meta["proposed_targets"]
        if not isinstance(pt, list) or not pt:
            errs.append("map: 'proposed_targets' must be a non-empty list when present")
        else:
            for i, t in enumerate(pt):
                if not isinstance(t, dict) or not _nonempty_str(t.get("kpi")):
                    errs.append(f"proposed_targets {i}: must be a mapping with a 'kpi'"); continue
                _oc_range_errs(f"proposed_targets {i} ({t['kpi']}): target", t.get("target"), errs)
                u = _baseline_unit(base, t["kpi"])
                if u in PCT_UNITS and isinstance(t.get("target"), dict) and _num(t["target"].get("high")) \
                        and t["target"]["high"] > 100:
                    errs.append(f"proposed_targets {i} ({t['kpi']}): target is a pct and cannot be above 100")
    # targets (optional; written by targets.py apply at the targets gate)
    if "targets" in meta:
        tg = meta["targets"]
        if not isinstance(tg, list) or not tg:
            errs.append("map: 'targets' must be a non-empty list when present")
        else:
            for i, t in enumerate(tg):
                if not isinstance(t, dict) or not _nonempty_str(t.get("kpi")):
                    errs.append(f"targets {i}: must be a mapping with a 'kpi'"); continue
                w = f"targets {i} ({t['kpi']})"
                _oc_range_errs(f"{w}: target", t.get("target"), errs)
                _oc_range_errs(f"{w}: baseline", t.get("baseline"), errs)
                if not _nonempty_str(t.get("unit")): errs.append(f"{w}: 'unit' missing or invalid")
                elif t["unit"].strip().lower() in PCT_UNITS and isinstance(t.get("target"), dict) \
                        and _num(t["target"].get("high")) and t["target"]["high"] > 100:
                    errs.append(f"{w}: target is a pct and cannot be above 100")
                b_dir = next((b.get("direction") for b in (base or []) if isinstance(b, dict) and b.get("kpi") == t.get("kpi")), t.get("direction"))
                if isinstance(t.get("target"), dict) and isinstance(t.get("baseline"), dict) \
                        and _num(t["target"].get("low")) and _num(t["target"].get("high")) \
                        and _num(t["baseline"].get("low")) and _num(t["baseline"].get("high")):
                    if b_dir == "increase" and t["target"]["high"] <= t["baseline"]["low"]:
                        errs.append(f"{w}: increase target must move above baseline low ({t['baseline']['low']})")
                    elif b_dir == "decrease" and t["target"]["low"] >= t["baseline"]["high"]:
                        errs.append(f"{w}: decrease target must move below baseline high ({t['baseline']['high']})")
    return errs

def _unit_key(u):
    """A unit as compared between the map baseline and a design delta: pct, % and percent are one unit."""
    u = u.strip().lower()
    return "pct" if u in PCT_UNITS else u

def _baseline_unit(base, kpi):
    for b in base if isinstance(base, list) else []:
        if isinstance(b, dict) and b.get("kpi") == kpi and isinstance(b.get("value"), dict):
            u = b["value"].get("unit")
            return u.strip().lower() if isinstance(u, str) else None
    return None

def _kpi_errs(where, entries, kpis, errs):
    """One entry per intake KPI: nothing missing, nothing unknown, nothing twice."""
    seen = {}
    for e in entries if isinstance(entries, list) else []:
        k = e.get("kpi") if isinstance(e, dict) else None
        if not isinstance(k, str): continue
        seen[k] = seen.get(k, 0) + 1
    for k in kpis:
        if k not in seen: errs.append(f"{where}: no entry for the KPI {k!r} (one per intake KPI)")
    for k, n in seen.items():
        if k not in kpis: errs.append(f"{where}: {k!r} is not a KPI in 00-intake.md")
        elif n > 1: errs.append(f"{where}: the KPI {k!r} appears more than once")

def _outcome_bases(meta):
    for i, b in enumerate(meta.get("baseline") if isinstance(meta.get("baseline"), list) else []):
        if isinstance(b, dict): yield f"baseline {i} ({b.get('kpi', '?')})", b.get("basis")
    for i, lk in enumerate(meta.get("leaks") if isinstance(meta.get("leaks"), list) else []):
        if isinstance(lk, dict): yield f"leak {i} ({lk.get('id', '?')})", lk.get("basis")
    eco = meta.get("economics")
    for k, v in (eco.items() if isinstance(eco, dict) else []):
        if isinstance(v, dict): yield f"economics {k}", v.get("basis")

def _outcome_map_cross_check(meta, run):
    errs = []
    intake = _load_sibling(run, "00-intake.md", errs)
    out = intake.get("outcome") if intake is not None else None
    kpis = [k for k in (out.get("kpis") if isinstance(out, dict) else None) or [] if isinstance(k, str)]
    if kpis:
        _kpi_errs("baseline", meta.get("baseline"), kpis, errs)
        if "proposed_targets" in meta:
            _kpi_errs("proposed_targets", meta.get("proposed_targets"), kpis, errs)
        if "targets" in meta:
            _kpi_errs("targets", meta.get("targets"), kpis, errs)
        for lk in meta.get("leaks") if isinstance(meta.get("leaks"), list) else []:
            k = lk.get("kpi") if isinstance(lk, dict) else None
            if isinstance(k, str) and k not in kpis:
                errs.append(f"leak {lk.get('id', '?')}: kpi {k!r} is not a KPI in 00-intake.md")
    research = _load_sibling(run, "01-research.md", errs)
    if research is not None:
        findings = {i["id"]: i for i in _dict_items(research) if isinstance(i.get("id"), str)}
        for w, basis in _outcome_bases(meta):
            for ref in dict.fromkeys(_cited(basis)):
                f = findings.get(ref)
                if f is None:
                    errs.append(f"{w}: basis {ref} is not a finding in 01-research.md")
                elif not re.search(r"\d", str(f.get("finding", ""))):
                    errs.append(f"{w}: basis {ref} cites a finding with no digit, so it cannot back a number")
    return errs

def _validate_problems(meta):
    errs = []
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return ["problems: 'items' must be a non-empty list"]
    ids = _unique_ids("problems", "item", items, "P", errs)
    for i, it in enumerate(items):
        if not isinstance(it, dict): continue
        w = f"problems item {i} ({it.get('id', '?')})"
        if not _nonempty_str(it.get("problem")): errs.append(f"{w}: 'problem' missing or invalid")
        if not _id_list(it.get("steps"), "M"): errs.append(f"{w}: 'steps' must be a non-empty list of M# ids")
        if not _nonempty_str(it.get("root_cause")): errs.append(f"{w}: 'root_cause' missing or invalid")
        cost = it.get("cost")
        if not isinstance(cost, dict):
            errs.append(f"{w}: 'cost' must be a mapping")
        else:
            _range_errs(f"{w}: cost", cost, errs, basis=True)
            if cost.get("unit") not in COST_UNITS:
                errs.append(f"{w}: cost 'unit' must be one of {list(COST_UNITS)}")
    _selected_errs("problems", meta, ids, errs)
    return errs

def _validate_design(meta, path=None):
    outcome = path is not None and pipeline_of(Path(path).parent) == "outcome"
    errs = []
    autos = meta.get("automations")
    if not isinstance(autos, list) or not autos:
        return ["design: 'automations' must be a non-empty list"]
    _unique_ids("design", "automation", autos, "A", errs)
    for i, a in enumerate(autos):
        if not isinstance(a, dict): continue
        w = f"automation {i} ({a.get('id', '?')})"
        if not outcome and not _id_list(a.get("solves"), "P"):
            errs.append(f"{w}: 'solves' must be a non-empty list of P# ids")
        _steps_errs(w, a.get("future_steps"), None, errs, automated=True)
        if not _str_list(a.get("human_steps")): errs.append(f"{w}: 'human_steps' must be a list of strings")
        if not _str_list(a.get("tools"), 1): errs.append(f"{w}: 'tools' must be a non-empty list of strings")
        if "spec" not in a:
            errs.append(f"{w}: 'spec' missing")
        else:
            spec_errs = validate_spec(a["spec"])
            errs += [f"automation {i} spec: {e}" for e in spec_errs]
            errs += [f"automation {i} spec: {e}" for e in design_errs(a["spec"])]
        if outcome:
            errs += _outcome_design_errs(w, a)
    return errs

NEW_TOOLS_MAX = 2

def _outcome_design_errs(w, a):
    errs = []
    if not _id_list(a.get("fixes"), "L"): errs.append(f"{w}: 'fixes' must be a non-empty list of L# leak ids")
    moves = a.get("moves")
    if not isinstance(moves, list) or not moves:
        errs.append(f"{w}: 'moves' must be a non-empty list of {{kpi, delta, basis}}")
    else:
        for j, m in enumerate(moves):
            if not isinstance(m, dict) or not _nonempty_str(m.get("kpi")):
                errs.append(f"{w}: moves {j} must be a mapping with a 'kpi'"); continue
            _oc_range_errs(f"{w}: moves {j} ({m['kpi']}) delta", m.get("delta"), errs, unit=True, signed=True)
            _basis_err(f"{w}: moves {j} ({m['kpi']})", m.get("basis"), errs)
            if "leaks" in m or "independence_basis" in m:
                move_leaks = m.get("leaks")
                fixes = a.get("fixes")
                if not _id_list(move_leaks, "L") or not _id_list(fixes, "L") or not set(move_leaks) <= set(fixes):
                    errs.append(f"{w}: moves {j}: 'leaks' must name one or more of the automation's fixes")
                basis = m.get("independence_basis")
                if not _nonempty_str(basis) or not (_cited(basis) or basis.strip().lower().startswith("intake:")):
                    errs.append(f"{w}: moves {j}: 'independence_basis' must cite an S# or start with 'intake:'")
    nt = a.get("new_tools")
    if nt is not None:
        if not isinstance(nt, list) or len(nt) > NEW_TOOLS_MAX:
            errs.append(f"{w}: 'new_tools' must be a list of at most {NEW_TOOLS_MAX} items")
        else:
            for j, t in enumerate(nt):
                if not isinstance(t, dict) or not _nonempty_str(t.get("name")):
                    errs.append(f"{w}: new_tools {j} must be a mapping with a 'name'")
                elif not _num(t.get("usd_month")):
                    errs.append(f"{w}: new_tools {j} ({t['name']}): 'usd_month' must be a number >= 0")
    spec = a.get("spec")
    sids = {s["id"] for s in spec.get("steps") if isinstance(s, dict) and isinstance(s.get("id"), str)} \
        if isinstance(spec, dict) and isinstance(spec.get("steps"), list) else set()
    for j, s in enumerate(a.get("future_steps") if isinstance(a.get("future_steps"), list) else []):
        if not isinstance(s, dict): continue
        ref = s.get("spec_steps")
        sw = f"{w} step {j} ({s.get('id', '?')})"
        if ref is None:
            if s.get("automated") is True:
                errs.append(f"{sw}: automated step needs 'spec_steps' (the spec step ids that do it)")
        elif not _id_list(ref, "s"):
            errs.append(f"{sw}: 'spec_steps' must be a non-empty list of s# ids")
        else:
            for r in ref:
                if r not in sids: errs.append(f"{sw}: spec_steps {r} is not a step in this automation's spec")
    return errs

def _validate_outcome_impact(meta):
    errs = []
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return ["impact: 'items' must be a non-empty list"]
    ids = _unique_ids("impact", "item", items, "A", errs)
    for i, it in enumerate(items):
        if not isinstance(it, dict): continue
        w = f"impact item {i} ({it.get('id', '?')})"
        u = it.get("usd_month")
        if "usd_month" in it and u is None:
            if not _nonempty_str(it.get("value_unavailable_reason")):
                errs.append(f"{w}: 'value_unavailable_reason' is required when usd_month is null")
        else:
            _oc_range_errs(f"{w}: usd_month", u, errs, basis=True)
            calc = u.get("calc") if isinstance(u, dict) else None
            if not (_nonempty_str(calc) and re.search(r"\d", calc)):
                errs.append(f"{w}: usd_month 'calc' must show the arithmetic (a non-empty string with numbers)")
        _range_errs(f"{w}: effort_hours", it.get("effort_hours"), errs)
        if isinstance(it.get("effort_hours"), dict) and _num(it["effort_hours"].get("high")) and it["effort_hours"]["high"] <= 0:
            errs.append(f"{w}: effort_hours 'high' must be above 0")
        if "run_cost_usd_month" in it and it["run_cost_usd_month"] is None:
            if not _nonempty_str(it.get("cost_unavailable_reason")):
                errs.append(f"{w}: 'cost_unavailable_reason' is required when run_cost_usd_month is null")
        else:
            _range_errs(f"{w}: run_cost_usd_month", it.get("run_cost_usd_month"), errs)
        ch = it.get("challenge")
        if not isinstance(ch, dict) or ("changes" in ch) == ("no_change_reason" in ch):
            errs.append(f"{w}: 'challenge' must have exactly one of 'changes' (list) or 'no_change_reason' (text)")
        elif "changes" in ch and not _str_list(ch["changes"], 1):
            errs.append(f"{w}: challenge 'changes' must be a non-empty list of strings")
        elif "no_change_reason" in ch and not _nonempty_str(ch["no_change_reason"]):
            errs.append(f"{w}: challenge 'no_change_reason' must be a non-empty string")
        # fields written by score_auto.py (optional here: the model does not write them)
        pw = it.get("payback_weeks")
        if "payback_weeks" in it and pw is not None:
            _range_errs(f"{w}: payback_weeks", pw, errs)
        elif "payback_weeks" in it and not _nonempty_str(it.get("payback_note")):
            errs.append(f"{w}: payback_weeks is null, so 'payback_note' must say why")
        if "rank_basis" in it and it["rank_basis"] != "net":
            errs.append(f"{w}: 'rank_basis' must be 'net'")
        if "net_usd_month" in it and it["net_usd_month"] is not None:
            _range_errs(f"{w}: net_usd_month", it["net_usd_month"], errs, signed=True)
        if "outcome_per_hour" in it:
            per_hour = it["outcome_per_hour"]
            if it.get("rank_basis") == "net":
                if per_hour is None and (u is not None and it.get("run_cost_usd_month") is not None):
                    errs.append(f"{w}: 'outcome_per_hour' is required when both gross value and cost are known")
                elif per_hour is not None and (isinstance(per_hour, bool) or not isinstance(per_hour, (int, float))
                                               or not -float("inf") < per_hour < float("inf")):
                    errs.append(f"{w}: 'outcome_per_hour' must be a finite number or null")
            elif not _num(per_hour):
                errs.append(f"{w}: 'outcome_per_hour' must be a number >= 0")
        if "rank" in it and not (isinstance(it["rank"], int) and not isinstance(it["rank"], bool) and it["rank"] >= 1):
            errs.append(f"{w}: 'rank' must be an integer >= 1")
    _selected_errs("impact", meta, ids, errs)
    return errs

def _validate_impact(meta, path=None):
    if path is not None and pipeline_of(Path(path).parent) == "outcome":
        return _validate_outcome_impact(meta)
    errs = []
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return ["impact: 'items' must be a non-empty list"]
    ids = _unique_ids("impact", "item", items, "A", errs)
    for i, it in enumerate(items):
        if not isinstance(it, dict): continue
        w = f"impact item {i} ({it.get('id', '?')})"
        metrics = it.get("metrics")
        if not isinstance(metrics, list) or not metrics:
            errs.append(f"{w}: 'metrics' must be a non-empty list")
        else:
            for k, m in enumerate(metrics):
                if not isinstance(m, dict):
                    errs.append(f"{w}: metrics {k} must be a mapping"); continue
                if not _nonempty_str(m.get("name")): errs.append(f"{w}: metrics {k} 'name' missing or invalid")
                _range_errs(f"{w}: metrics {k}", m, errs, unit=True, basis=True)
        _range_errs(f"{w}: effort_hours", it.get("effort_hours"), errs)
        _range_errs(f"{w}: payback_weeks", it.get("payback_weeks"), errs)
        for k in ("impact", "effort"):
            if not _score(it.get(k)): errs.append(f"{w}: '{k}' must be an integer 1-5")
    _selected_errs("impact", meta, ids, errs)
    return errs

def _validate_auto_briefs(meta):
    errs = []
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return ["briefs: 'items' must be a non-empty list"]
    _unique_ids("briefs", "item", items, "A", errs)
    for i, it in enumerate(items):
        if not isinstance(it, dict): continue
        w = f"briefs item {i} ({it.get('id', '?')})"
        if not _nonempty_str(it.get("summary")): errs.append(f"{w}: 'summary' missing or invalid")
        if not _str_list(it.get("kpis"), 2): errs.append(f"{w}: 'kpis' must be a list of at least 2 strings")
        if not (isinstance(it.get("risks"), list) and len(it["risks"]) >= 1 and _str_list(it["risks"])):
            errs.append(f"{w}: 'risks' must be a list of at least 1 string")
        if not _str_list(it.get("build_outline"), 3): errs.append(f"{w}: 'build_outline' must be a list of at least 3 strings")
    return errs

CHECK_AT = ("week1", "week4", "week12")

def _validate_outcome_briefs(meta):
    errs = []
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return ["briefs: 'items' must be a non-empty list"]
    _unique_ids("briefs", "item", items, "A", errs)
    for i, it in enumerate(items):
        if not isinstance(it, dict): continue
        w = f"briefs item {i} ({it.get('id', '?')})"
        for k in ("promise", "pilot"):
            if not _nonempty_str(it.get(k)): errs.append(f"{w}: '{k}' missing or invalid")
        kpis = it.get("kpis")
        if not isinstance(kpis, list) or not kpis:
            errs.append(f"{w}: 'kpis' must be a non-empty list of {{kpi, baseline, target, measure, check_at}}")
        else:
            for j, k in enumerate(kpis):
                kw = f"{w}: kpis {j} ({k.get('kpi', '?') if isinstance(k, dict) else '?'})"
                if not isinstance(k, dict):
                    errs.append(f"{kw}: must be a mapping"); continue
                for f in ("kpi", "measure"):
                    if not _nonempty_str(k.get(f)): errs.append(f"{kw}: '{f}' missing or invalid")
                for f in ("baseline", "target"):
                    if not (_nonempty_str(k.get(f)) and re.search(r"\d", k[f])):
                        errs.append(f"{kw}: '{f}' must be a string with a number")
                ca = k.get("check_at")
                if not isinstance(ca, dict) or set(ca) != set(CHECK_AT) or not all(_nonempty_str(v) for v in ca.values()):
                    errs.append(f"{kw}: 'check_at' must have exactly {', '.join(CHECK_AT)}, each a non-empty string")
        if not (isinstance(it.get("risks"), list) and it["risks"] and _str_list(it["risks"])):
            errs.append(f"{w}: 'risks' must be a list of at least 1 string")
        if not _str_list(it.get("build_outline"), 3): errs.append(f"{w}: 'build_outline' must be a list of at least 3 strings")
        if not _str_list(it.get("client_inputs")): errs.append(f"{w}: 'client_inputs' must be a list of strings (empty when the build needs none)")
        if "pricing" in it: errs += _pricing_errs(w, it["pricing"])
    return errs

def _pricing_errs(w, p):
    errs = []
    if not isinstance(p, dict):
        return [f"{w}: 'pricing' must be a mapping"]
    _range_errs(f"{w}: pricing setup_usd", p.get("setup_usd"), errs)
    _range_errs(f"{w}: pricing monthly_usd", p.get("monthly_usd"), errs)
    fee = p.get("outcome_fee")
    if fee is not None:
        if not isinstance(fee, dict) or set(fee) not in ({"per", "usd"}, {"share_pct"}):
            errs.append(f"{w}: pricing outcome_fee must be {{per, usd}} or {{share_pct}}")
        elif "share_pct" in fee:
            if not (_num(fee["share_pct"]) and 0 < fee["share_pct"] <= 100):
                errs.append(f"{w}: pricing outcome_fee share_pct must be a number above 0 and up to 100")
        elif not (_nonempty_str(fee["per"]) and _num(fee["usd"])):
            errs.append(f"{w}: pricing outcome_fee needs 'per' (text) and 'usd' (a number >= 0)")
    if not (_nonempty_str(p.get("math")) and re.search(r"\d", p["math"])):
        errs.append(f"{w}: pricing 'math' must show the arithmetic (text with numbers)")
    if not _str_list(p.get("assumptions"), 1): errs.append(f"{w}: pricing 'assumptions' must be a non-empty list of strings")
    return errs

_AUTO_VALIDATORS = {"problems": _validate_problems}

def validate(meta, path=None):
    stage = meta.get("stage")
    if stage == "intake":
        return _validate_intake(meta)
    if stage == "design":
        return _validate_design(meta, path)
    if stage == "impact":
        return _validate_impact(meta, path)
    if isinstance(stage, str) and stage in _AUTO_VALIDATORS:
        return _AUTO_VALIDATORS[stage](meta)
    if stage == "research":
        return _validate_research(meta, path)
    if stage == "map":
        return _validate_map(meta, path)
    if stage == "briefs" and _is_auto_briefs(meta, path):
        if pipeline_of(Path(path).parent) == "outcome":
            return _validate_outcome_briefs(meta)
        return _validate_auto_briefs(meta)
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
        if stage == "ideas" and "buyer" in item and not _nonempty_str(item["buyer"]):
            errs.append(f"ideas item {i} ({item.get('id', '?')}): 'buyer' must be non-empty text")
        if stage == "briefs" and "economics" in item:
            eco = item["economics"]
            if not isinstance(eco, dict) or any(not _nonempty_str(eco.get(k)) for k in ("pricing_model", "target_wtp_evidence", "estimated_build_cost", "path_to_first_10k_mrr")):
                errs.append(f"briefs item {i} ({item.get('id', '?')}): 'economics' must include pricing_model, target_wtp_evidence, estimated_build_cost, and path_to_first_10k_mrr")
        if stage == "judge":
            errs += _validate_judge_item(i, item)
        iid = item.get("id")
        if isinstance(iid, str):
            if iid in seen:
                errs.append(f"{stage}: duplicate id {iid}")
            seen.add(iid)
    if stage == "check":
        by_dom = {}
        for item in items:
            if isinstance(item, dict) and isinstance(item.get("angle"), str):
                d = _domain(item.get("source"))
                if d:
                    by_dom.setdefault((item["angle"], d), []).append(item.get("id", "?"))
        for (angle, d), ids in by_dom.items():
            if len(ids) > PER_DOMAIN:
                errs.append(f"check: {d} has {len(ids)} {angle} items ({', '.join(map(str, ids))}); at most {PER_DOMAIN} per domain in one angle")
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

def _ids(meta, key, prefix=None):
    items = meta.get(key)
    return {i.get("id") for i in items if isinstance(i, dict) and isinstance(i.get("id"), str)} \
        if isinstance(items, list) else set()

def _selected_ids(meta, name, gate, errs):
    sel = meta.get("selected")
    if not isinstance(sel, list) or not sel:
        errs.append(f"sibling file {name} has no 'selected' ({gate} not done; not your file)")
        return None
    return {s for s in sel if isinstance(s, str)}

def _basis_errs(w, basis, run, cache, errs):
    """An S# basis must be a finding in 01-check.md (loaded once, lazily)."""
    if not _id_ok(basis, "S"):
        return
    if "found" not in cache:
        check = _load_sibling(run, "01-check.md", errs)
        cache["found"] = _ids(check, "items") if check is not None else None
    if cache["found"] is not None and basis not in cache["found"]:
        errs.append(f"{w}: basis {basis} is not a finding in 01-check.md")

def _outcome_design_cross_check(meta, run):
    errs = []
    intake = _load_sibling(run, "00-intake.md", errs)
    out = intake.get("outcome") if intake is not None else None
    kpis = {k for k in (out.get("kpis") if isinstance(out, dict) else None) or [] if isinstance(k, str)}
    mp = _load_sibling(run, "02-map.md", errs)
    autos = [a for a in meta.get("automations") if isinstance(a, dict)] if isinstance(meta.get("automations"), list) else []
    if mp is None:
        return errs
    leaks = {lk["id"]: lk for lk in mp.get("leaks") if isinstance(lk, dict) and isinstance(lk.get("id"), str)} \
        if isinstance(mp.get("leaks"), list) else {}
    targets = mp.get("targets")
    targeted = {t["kpi"] for t in targets if isinstance(t, dict) and isinstance(t.get("kpi"), str)} \
        if isinstance(targets, list) else set()
    if not targeted:
        errs.append("02-map.md has no 'targets' (the targets gate is not done; not your file)")
    baseline = mp.get("baseline")
    directions = {b["kpi"]: b.get("direction", "increase") for b in baseline
                  if isinstance(b, dict) and isinstance(b.get("kpi"), str)} if isinstance(baseline, list) else {}
    fixed = set()
    research = None
    for i, a in enumerate(autos):
        w = f"automation {i} ({a.get('id', '?')})"
        for lid in a.get("fixes") if isinstance(a.get("fixes"), list) else []:
            if lid not in leaks: errs.append(f"{w}: fixes {lid}, which is not a leak in 02-map.md")
            else: fixed.add(lid)
        for j, m in enumerate(a.get("moves") if isinstance(a.get("moves"), list) else []):
            if not (isinstance(m, dict) and isinstance(m.get("kpi"), str)):
                continue
            if kpis and m["kpi"] not in kpis:
                errs.append(f"{w}: moves {j}: {m['kpi']!r} is not a KPI in 00-intake.md")
                continue
            bu = _baseline_unit(mp.get("baseline"), m["kpi"])
            du = m["delta"].get("unit") if isinstance(m.get("delta"), dict) else None
            if bu and isinstance(du, str) and _unit_key(du) != _unit_key(bu):
                errs.append(f"{w}: moves {j} ({m['kpi']}): delta unit {du!r} must match the baseline unit {bu!r} in 02-map.md")
            refs = _cited(m.get("independence_basis"))
            if refs:
                if research is None:
                    stage = _load_sibling(run, "01-research.md", errs)
                    research = _ids(stage, "items") if stage is not None else set()
                for ref in dict.fromkeys(refs):
                    if ref not in research:
                        errs.append(f"{w}: moves {j}: independence_basis {ref} is not a finding in 01-research.md")
            delta = m.get("delta")
            if isinstance(delta, dict):
                direction = directions.get(m["kpi"], "increase")
                low, high = delta.get("low"), delta.get("high")
                wrong_sign = (isinstance(high, (int, float)) and high > 0 if direction == "decrease"
                              else isinstance(low, (int, float)) and low < 0)
                if wrong_sign:
                    errs.append(f"{w}: moves {j} ({m['kpi']}): delta must follow the baseline direction ({direction})")
        lanes = mp.get("lanes")
        if isinstance(lanes, list):
            for j, s in enumerate(a.get("future_steps") if isinstance(a.get("future_steps"), list) else []):
                if isinstance(s, dict) and s.get("lane") not in lanes:
                    errs.append(f"{w} step {j} ({s.get('id', '?')}): lane {s.get('lane')!r} is not a lane in 02-map.md")
    for lid, lk in leaks.items():
        if lk.get("kpi") in targeted and lid not in fixed:
            errs.append(f"design: leak {lid} affects the targeted KPI {lk['kpi']!r} but no automation fixes it")
    return errs

def _outcome_impact_cross_check(meta, run):
    errs = []
    items = [i for i in meta.get("items") if isinstance(i, dict)] if isinstance(meta.get("items"), list) else []
    design = _load_sibling(run, "04-design.md", errs)
    if design is not None:
        want, have = _ids(design, "automations"), [i.get("id") for i in items]
        for aid in sorted(want):
            if aid not in have: errs.append(f"impact: automation {aid} has no impact entry")
        for aid in have:
            if aid not in want: errs.append(f"impact: {aid} is not an automation in 04-design.md")
    research = _load_sibling(run, "01-research.md", errs)
    if research is not None:
        findings = {i["id"]: i for i in _dict_items(research) if isinstance(i.get("id"), str)}
        for it in items:
            u = it.get("usd_month")
            for ref in dict.fromkeys(_cited(u.get("basis") if isinstance(u, dict) else None)):
                f = findings.get(ref)
                w = f"impact item {it.get('id', '?')}: usd_month basis {ref}"
                if f is None: errs.append(f"{w} is not a finding in 01-research.md")
                elif not re.search(r"\d", str(f.get("finding", ""))):
                    errs.append(f"{w} cites a finding with no digit, so it cannot back a number")
    mp = _load_sibling(run, "02-map.md", errs)
    if mp is not None and not (isinstance(mp.get("economics"), dict) and isinstance(mp["economics"].get("owner_hour_usd"), dict)):
        errs.append("02-map.md has no economics.owner_hour_usd (not your file)")
    if design is not None and mp is not None:
        leak_usd = {lk.get("id"): lk.get("usd_month") for lk in (mp.get("leaks") or []) if isinstance(lk, dict)}
        fixes_map = {a.get("id"): (a.get("fixes") or []) for a in (design.get("automations") or []) if isinstance(a, dict)}
        for it in items:
            u = it.get("usd_month")
            if not isinstance(u, dict) or not _num(u.get("high")):
                continue
            fixed = fixes_map.get(it.get("id")) or []
            if not fixed:
                continue
            vals = [leak_usd.get(lid) for lid in fixed]
            if all(isinstance(v, dict) and _num(v.get("high")) for v in vals):
                cap = sum(v["high"] for v in vals)
                if u["high"] > cap + 1:
                    errs.append(f"impact item {it.get('id', '?')}: usd_month.high ({u['high']}) exceeds fixed leaks total ({cap})")
    return errs

def _fill_labels(v, out):
    """Labels of every {{fill_in:label}} in a spec, at any depth."""
    if isinstance(v, str):
        out.update(m.group(1).strip() for m in FILL_RE.finditer(v) if m.group(1) and m.group(1).strip())
    elif isinstance(v, dict):
        for x in v.values(): _fill_labels(x, out)
    elif isinstance(v, list):
        for x in v: _fill_labels(x, out)
    return out

def _outcome_briefs_cross_check(meta, run):
    errs = []
    items = [i for i in meta.get("items") if isinstance(i, dict)] if isinstance(meta.get("items"), list) else []
    imp = _load_sibling(run, "05-impact.md", errs)
    chosen = _selected_ids(imp, "05-impact.md", "the build stop", errs) if imp is not None else None
    if chosen is not None:
        have = [i.get("id") for i in items]
        for sid in sorted(chosen):
            if sid not in have: errs.append(f"briefs: selected automation {sid} has no brief")
        for bid in have:
            if bid not in chosen: errs.append(f"briefs: {bid} was not selected at the build stop")
    value = {i["id"]: i.get("usd_month") for i in _dict_items(imp)} if imp is not None else {}
    design = _load_sibling(run, "04-design.md", errs)
    autos = {a["id"]: a for a in meta_items(design, "automations")} if design is not None else {}
    intake = _load_sibling(run, "00-intake.md", errs)
    out = intake.get("outcome") if intake is not None else None
    kpis = {k for k in (out.get("kpis") if isinstance(out, dict) else None) or [] if isinstance(k, str)}
    for it in items:
        w = f"briefs item {it.get('id', '?')}"
        a = autos.get(it.get("id"))
        moved = {m.get("kpi") for m in (a.get("moves") if a else None) or [] if isinstance(m, dict)}
        for j, k in enumerate(it.get("kpis") if isinstance(it.get("kpis"), list) else []):
            name = k.get("kpi") if isinstance(k, dict) else None
            if not isinstance(name, str): continue
            if kpis and name not in kpis: errs.append(f"{w}: kpis {j}: {name!r} is not a KPI in 00-intake.md")
            elif a is not None and name not in moved:
                errs.append(f"{w}: kpis {j}: {name!r} is not one of the KPIs this automation moves in 04-design.md")
        if a is not None:
            named = {k.get("kpi") for k in it.get("kpis") or [] if isinstance(k, dict)} if isinstance(it.get("kpis"), list) else set()
            for m in sorted(x for x in moved if isinstance(x, str) and x not in named):
                errs.append(f"{w}: kpis must include {m!r}, a KPI this automation moves in 04-design.md")
            have = [x.lower() for x in it.get("client_inputs") if isinstance(x, str)] if isinstance(it.get("client_inputs"), list) else []
            for label in sorted(_fill_labels(a.get("spec"), set())):
                if not any(label.lower() in x for x in have):
                    errs.append(f"{w}: client_inputs must include the FILL_IN {label!r} from this automation's spec")
        aid = it.get("id")
        pr, v = it.get("pricing"), value.get(aid)
        mo = pr.get("monthly_usd") if isinstance(pr, dict) else None
        if pr is not None and aid in value and v is None:
            errs.append(f"{w}: omit pricing while the automation's usd_month is unavailable in 05-impact.md")
        elif isinstance(mo, dict) and isinstance(v, dict) and _num(mo.get("high")) and _num(v.get("high")) and mo["high"] > v["high"]:
            errs.append(f"{w}: pricing monthly_usd high ({mo['high']}) is above the automation's usd_month high ({v['high']}) in 05-impact.md")
    return errs

def meta_items(meta, key):
    v = meta.get(key)
    return [i for i in v if isinstance(i, dict) and isinstance(i.get("id"), str)] if isinstance(v, list) else []

def _auto_cross_check(meta, run):
    errs, stage, cache = [], meta.get("stage"), {}
    items = [i for i in (meta.get("automations") if stage == "design" else meta.get("items")) or []
             if isinstance(i, dict)] if isinstance(meta.get("automations" if stage == "design" else "items"), list) else []
    if stage == "problems":
        mp = _load_sibling(run, "02-map.md", errs)
        steps = _ids(mp, "steps") if mp is not None else None
        for i, it in enumerate(items):
            w = f"problems item {i} ({it.get('id', '?')})"
            for m in it.get("steps") if isinstance(it.get("steps"), list) else []:
                if steps is not None and m not in steps:
                    errs.append(f"{w}: step {m} is not in 02-map.md")
            cost = it.get("cost")
            if isinstance(cost, dict):
                _basis_errs(f"{w}: cost", cost.get("basis"), run, cache, errs)
    elif stage == "design":
        prob = _load_sibling(run, "03-problems.md", errs)
        allowed = _selected_ids(prob, "03-problems.md", "Gate 1", errs) if prob is not None else None
        mp = _load_sibling(run, "02-map.md", errs)
        lanes = mp.get("lanes") if mp is not None else None
        if allowed is not None:
            covered = {p for a in items for p in (a.get("solves") if isinstance(a.get("solves"), list) else [])}
            for p in sorted(allowed - covered):
                errs.append(f"design: problem {p} was selected at Gate 1 but no automation solves it")
        for i, a in enumerate(items):
            w = f"automation {i} ({a.get('id', '?')})"
            for p in a.get("solves") if isinstance(a.get("solves"), list) else []:
                if allowed is not None and p not in allowed:
                    errs.append(f"{w}: solves {p}, which was not selected at Gate 1")
            if isinstance(lanes, list):
                for j, s in enumerate(a.get("future_steps") if isinstance(a.get("future_steps"), list) else []):
                    if isinstance(s, dict) and s.get("lane") not in lanes:
                        errs.append(f"{w} step {j} ({s.get('id', '?')}): lane {s.get('lane')!r} is not a lane in 02-map.md")
    elif stage == "impact":
        design = _load_sibling(run, "04-design.md", errs)
        if design is not None:
            want, have = _ids(design, "automations"), [i.get("id") for i in items]
            for aid in sorted(want):
                if aid not in have: errs.append(f"impact: automation {aid} has no impact entry")
            for aid in have:
                if aid not in want: errs.append(f"impact: {aid} is not an automation in 04-design.md")
        for i, it in enumerate(items):
            for k, m in enumerate(it.get("metrics") if isinstance(it.get("metrics"), list) else []):
                if isinstance(m, dict):
                    _basis_errs(f"impact item {i} ({it.get('id', '?')}): metrics {k}", m.get("basis"), run, cache, errs)
    elif stage == "briefs":
        imp = _load_sibling(run, "05-impact.md", errs)
        chosen = _selected_ids(imp, "05-impact.md", "Gate 2", errs) if imp is not None else None
        if chosen is not None:
            have = [i.get("id") for i in items]
            for sid in sorted(chosen):
                if sid not in have: errs.append(f"briefs: selected automation {sid} has no brief")
            for bid in have:
                if bid not in chosen: errs.append(f"briefs: {bid} was not selected at Gate 2")
    return errs

def cross_check(meta, path):
    """Check references against sibling stage files in the same run folder."""
    run = Path(path).parent
    errs = []
    stage = meta.get("stage")
    if stage == "map" and pipeline_of(run) == "outcome":
        return _outcome_map_cross_check(meta, run)
    if stage == "design" and pipeline_of(run) == "outcome":
        return _outcome_design_cross_check(meta, run)
    if stage == "impact" and pipeline_of(run) == "outcome":
        return _outcome_impact_cross_check(meta, run)
    if stage == "briefs" and pipeline_of(run) == "outcome":
        return _outcome_briefs_cross_check(meta, run)
    if stage in AUTO_STAGES or (stage == "briefs" and _is_auto_briefs(meta, path)):
        return _auto_cross_check(meta, run)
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
    errs = validate(meta, path)
    if not errs:
        errs = cross_check(meta, path)
    for e in errs:
        print(f"ERROR: {e}")
    print("OK" if not errs else f"{len(errs)} error(s)")
    return 1 if errs else 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
