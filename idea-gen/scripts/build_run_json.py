# idea-gen/scripts/build_run_json.py
"""Write <run>/run.json for the dashboard's Ideas tab. Usage: build_run_json.py <run> [--partial]
--partial builds from whatever stage files exist (live feed); missing stages become empty."""
import datetime, json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage
from next_stage import pipeline_of
import yaml

FORMAT = "idea-gen/run@1"
AUTO_FORMAT = "idea-gen/auto@1"
AUTO2_FORMAT = "idea-gen/auto@2"

def _strkeys(o):
    if isinstance(o, dict):
        return {(k if isinstance(k, str) else str(k)): _strkeys(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_strkeys(v) for v in o]
    return o

def _models(run):
    try:
        m = yaml.safe_load((run / "models.yaml").read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError, UnicodeDecodeError):
        return {}
    return m if isinstance(m, dict) else {}

def _exports(run, ids, checklist=False):
    out = {}
    d = run / "exports"
    for aid in ids:
        entry = {"n8n": None, "make": None, "zapier": None, "errors": {}}
        found = False
        if checklist:
            cf = d / f"{aid}.checklist.md"
            entry["checklist"] = None
            if cf.exists():
                found = True
                entry["checklist"] = cf.read_text(encoding="utf-8", errors="replace").strip()
        for name in ("n8n", "make", "zapier"):
            jf, ef = d / f"{aid}.{name}.json", d / f"{aid}.{name}.error"
            if ef.exists():
                found = True
                entry["errors"][name] = ef.read_text(encoding="utf-8", errors="replace").strip()
            if jf.exists():
                found = True
                try:
                    entry[name] = json.loads(jf.read_text(encoding="utf-8"))
                except (ValueError, OSError) as e:
                    entry["errors"].setdefault(name, f"unparseable JSON: {e}")
        if found:
            out[aid] = entry
    return out

def _build_auto(run, partial, meta, items):
    intake, check, mp = meta("00-intake.md"), meta("01-check.md"), meta("02-map.md")
    prob, design, impact, briefs = (meta("03-problems.md"), meta("04-design.md"),
                                    meta("05-impact.md"), meta("06-briefs.md"))
    autos = design.get("automations", []) if partial else design["automations"]
    if not partial:
        for k in ("lanes", "steps", "edges"):
            mp[k]
    data = {
        "format": AUTO_FORMAT, "run": run.name, "date": datetime.date.today().isoformat(),
        "partial": partial, "pipeline": "automation", "models": _models(run),
        "intake": dict(intake),
        "findings": items(check),
        "map": {k: mp.get(k) for k in ("lanes", "steps", "edges")} if mp else {},
        "problems": items(prob),
        "selected_problems": prob.get("selected") or [],
        "automations": autos,
        "impact": items(impact),
        "selected_automations": impact.get("selected") or [],
        "briefs": items(briefs),
    }
    for k in ("findings", "problems", "automations", "impact", "briefs"):
        if not isinstance(data[k], list):
            raise ValueError(f"{k}: expected a list of items")
    data["exports"] = _exports(run, [a.get("id") for a in autos if isinstance(a, dict)])
    return data

def _build_outcome(run, partial, meta, items):
    intake, research, mp = meta("00-intake.md"), meta("01-research.md"), meta("02-map.md")
    design, impact, briefs = meta("04-design.md"), meta("05-impact.md"), meta("06-briefs.md")
    autos = design.get("automations", []) if partial else design["automations"]
    if not partial:
        for k in ("lanes", "steps", "edges", "baseline", "leaks", "economics", "targets"):
            mp[k]
        if mp["targets"] is None:
            raise ValueError("02-map.md: targets is empty (the targets gate has not been answered)")
    intake = dict(intake)
    if not intake.get("industry") and intake.get("business"):
        intake["industry"] = intake["business"]  # outcome intakes name a business, not an industry
    mp_out = {k: mp.get(k) for k in ("lanes", "steps", "edges", "baseline", "leaks", "economics", "targets")} if mp else {}
    if mp and mp.get("proposed_targets") is not None:
        mp_out["proposed_targets"] = mp["proposed_targets"]
    data = {
        "format": AUTO2_FORMAT, "run": run.name, "date": datetime.date.today().isoformat(),
        "partial": partial, "pipeline": "automation", "flow": "outcome", "models": _models(run),
        "intake": intake,
        "findings": items(research),
        "map": mp_out,
        "automations": autos,
        "impact": items(impact),
        "selected_automations": impact.get("selected") or [],
        "briefs": items(briefs),
    }
    for k in ("findings", "automations", "impact", "briefs"):
        if not isinstance(data[k], list):
            raise ValueError(f"{k}: expected a list of items")
    data["exports"] = _exports(run, [a.get("id") for a in autos if isinstance(a, dict)], checklist=True)
    return data

def build(run, partial=False):
    run = Path(run)

    def meta(name):
        if partial and not (run / name).exists():
            return {}
        try:
            return load_stage(run / name)[0]
        except ValueError:
            if partial:  # present but half-written or unparseable: treat as not there yet
                return {}
            raise

    def items(m):
        return m.get("items", []) if partial else m["items"]

    pipeline = pipeline_of(run)
    if pipeline == "outcome":
        return _build_outcome(run, partial, meta, items)
    if pipeline == "automation":
        return _build_auto(run, partial, meta, items)
    intake = meta("00-intake.md")
    check = meta("01-check.md")
    diag = meta("02-diagnose.md")
    ideas = meta("03-ideas.md")
    judge = meta("04-judge.md")
    briefs = meta("05-briefs.md")
    data = {
        "format": FORMAT,
        "run": run.name,
        "date": datetime.date.today().isoformat(),
        "partial": partial,
        "pipeline": pipeline,
        "models": _models(run),
        "intake": {**{k: intake.get(k) for k in ("industry", "idea_type", "region", "constraints", "seed")},
                   "mode": intake.get("mode", "industry")},
        "findings": items(check),
        "pains": items(diag),
        "selected_pains": diag.get("selected") or [],
        "ideas": items(ideas),
        "ranking": [{**{k: i.get(k) for k in ("id", "total", "scores", "reasons")},
                     **({"validation_question": i["validation_question"]} if "validation_question" in i else {})}
                    for i in items(judge)],
        "selected_ideas": judge.get("selected") or [],
        "briefs": items(briefs),
    }
    for k in ("findings", "pains", "ideas", "ranking", "briefs"):
        if not isinstance(data[k], list):
            raise ValueError(f"{k}: expected a list of items")
    return data

def main(argv):
    args = argv[1:]
    partial = "--partial" in args
    args = [a for a in args if a != "--partial"]
    if len(args) != 1:
        print("ERROR: usage: build_run_json.py <run> [--partial]")
        return 1
    path = Path(args[0]) / "run.json"
    try:
        data = _strkeys(build(args[0], partial=partial))
        path.write_text(json.dumps(data, ensure_ascii=False, indent=1, default=str), encoding="utf-8")
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as e:
        print(f"ERROR: {type(e).__name__}: {e}")
        return 1
    print(path)
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
