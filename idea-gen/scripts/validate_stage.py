# idea-gen/scripts/validate_stage.py
"""Validate an idea-gen stage file. Usage: validate_stage.py <file.md>  (exit 1 on errors)"""
import datetime, re, sys
from pathlib import Path
from urllib.parse import urlsplit
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage, CRITERIA
from spec import validate_spec, design_errs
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
        if host:
            domains.setdefault(_domain(host), []).append(it.get("id", f"#{i}"))
    for d, ids in sorted(domains.items()):
        if len(ids) > PER_DOMAIN:
            errs.append(f"research: {d} has {len(ids)} items ({', '.join(map(str, ids))}); at most {PER_DOMAIN} per domain")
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
    """Briefs follow the run's pipeline; with no path, the business rules apply."""
    return path is not None and pipeline_of(Path(path).parent) == "automation"

def _range_errs(where, d, errs, unit=False, basis=False):
    """low/high numbers >= 0 with low <= high; optionally a unit and a basis."""
    if not isinstance(d, dict):
        errs.append(f"{where}: must be a mapping with low and high")
        return
    ok = True
    for k in ("low", "high"):
        if not _num(d.get(k)):
            errs.append(f"{where}: '{k}' must be a number >= 0"); ok = False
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

def _validate_map(meta):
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

def _validate_design(meta):
    errs = []
    autos = meta.get("automations")
    if not isinstance(autos, list) or not autos:
        return ["design: 'automations' must be a non-empty list"]
    _unique_ids("design", "automation", autos, "A", errs)
    for i, a in enumerate(autos):
        if not isinstance(a, dict): continue
        w = f"automation {i} ({a.get('id', '?')})"
        if not _id_list(a.get("solves"), "P"): errs.append(f"{w}: 'solves' must be a non-empty list of P# ids")
        _steps_errs(w, a.get("future_steps"), None, errs, automated=True)
        if not _str_list(a.get("human_steps")): errs.append(f"{w}: 'human_steps' must be a list of strings")
        if not _str_list(a.get("tools"), 1): errs.append(f"{w}: 'tools' must be a non-empty list of strings")
        if "spec" not in a:
            errs.append(f"{w}: 'spec' missing")
        else:
            spec_errs = validate_spec(a["spec"])
            errs += [f"automation {i} spec: {e}" for e in spec_errs]
            errs += [f"automation {i} spec: {e}" for e in design_errs(a["spec"])]
    return errs

def _validate_impact(meta):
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

_AUTO_VALIDATORS = {"map": _validate_map, "problems": _validate_problems,
                    "design": _validate_design, "impact": _validate_impact}

def validate(meta, path=None):
    stage = meta.get("stage")
    if stage == "intake":
        return _validate_intake(meta)
    if isinstance(stage, str) and stage in _AUTO_VALIDATORS:
        return _AUTO_VALIDATORS[stage](meta)
    if stage == "research":
        return _validate_research(meta, path)
    if stage == "briefs" and _is_auto_briefs(meta, path):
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
    errs = validate(meta, path)
    if not errs:
        errs = cross_check(meta, path)
    for e in errs:
        print(f"ERROR: {e}")
    print("OK" if not errs else f"{len(errs)} error(s)")
    return 1 if errs else 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
