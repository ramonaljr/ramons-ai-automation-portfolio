"""Targets gate for outcome runs. Usage:
  targets.py propose <run>          print JSON [{kpi, unit, direction?, baseline {low, high}, target {low, high}}]
  targets.py apply <run> <json>     validate and write `targets:` into 02-map.md ([{kpi, target {low, high}}] or {"targets": [...]})
Propose uses the map's `proposed_targets`, else baseline x 0.67 for a decrease or x 1.5 for an increase.
Apply prints ERROR: <reason> and exits 1 without writing when the targets are invalid."""
import json, math, sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

PCT_UNITS = ("pct", "%", "percent")   # same convention as validate_stage.PCT_UNITS

def _num(v): return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)

def _clean(x):
    x = round(x, 2)
    return int(x) if x == int(x) else x

def _baseline(meta):
    """{kpi: (unit, low, high, direction)} in map order."""
    out = {}
    for b in meta.get("baseline") if isinstance(meta.get("baseline"), list) else []:
        v = b.get("value") if isinstance(b, dict) else None
        if isinstance(b, dict) and isinstance(b.get("kpi"), str) and isinstance(v, dict) \
                and _num(v.get("low")) and _num(v.get("high")):
            out[b["kpi"]] = (str(v.get("unit", "")), v["low"], v["high"], b.get("direction"))
    if not out:
        raise ValueError("02-map.md has no usable baseline")
    return out

def _is_pct(unit): return unit.strip().lower() in PCT_UNITS

def propose(meta):
    given = {t["kpi"]: t["target"] for t in meta.get("proposed_targets") or []
             if isinstance(t, dict) and isinstance(t.get("target"), dict) and isinstance(t.get("kpi"), str)}
    res = []
    for kpi, (unit, lo, hi, direction) in _baseline(meta).items():
        t = given.get(kpi)
        if t and _num(t.get("low")) and _num(t.get("high")):
            tl, th = t["low"], t["high"]
        else:
            if direction == "decrease":
                tl, th = lo * (2 / 3), hi * (2 / 3)
            elif _is_pct(unit):
                tl = lo + 0.5 * (100 - lo)
                th = hi + 0.67 * (100 - hi)
                tl, th = min(max(tl, 0), 100), min(max(th, 0), 100)
                if tl > th:
                    tl = th
            else:
                tl, th = lo * 1.5, hi * 1.5
        res.append({"kpi": kpi, "unit": unit, "baseline": {"low": lo, "high": hi},
                    **({"direction": direction} if direction else {}),
                    "target": {"low": _clean(tl), "high": _clean(th)}})
    return res

def build(meta, payload):
    """Validated targets block for the map, or ValueError."""
    entries = payload.get("targets") if isinstance(payload, dict) else payload
    if not isinstance(entries, list):
        raise ValueError("expected a list of {kpi, target {low, high}} (or {\"targets\": [...]})")
    base = _baseline(meta)
    chosen = {}
    for i, e in enumerate(entries):
        kpi = e.get("kpi") if isinstance(e, dict) else None
        if not isinstance(kpi, str) or kpi not in base:
            raise ValueError(f"entry {i}: {kpi!r} is not a KPI in the map baseline (KPIs: {', '.join(base)})")
        if kpi in chosen:
            raise ValueError(f"the KPI {kpi!r} appears twice")
        t = e.get("target")
        if not isinstance(t, dict) or not _num(t.get("low")) or not _num(t.get("high")):
            raise ValueError(f"{kpi}: target low and high must be a number")
        if t["low"] < 0 or t["high"] < 0:
            raise ValueError(f"{kpi}: target must be >= 0")
        if t["low"] > t["high"]:
            raise ValueError(f"{kpi}: target low must be <= high")
        if _is_pct(base[kpi][0]) and t["high"] > 100:
            raise ValueError(f"{kpi}: a pct target cannot be above 100")
        direction = base[kpi][3]
        if direction == "increase" and t["high"] <= base[kpi][1]:
            raise ValueError(f"{kpi}: an increase target must move above baseline low ({base[kpi][1]})")
        if direction == "decrease" and t["low"] >= base[kpi][2]:
            raise ValueError(f"{kpi}: a decrease target must move below baseline high ({base[kpi][2]})")
        chosen[kpi] = t
    missing = [k for k in base if k not in chosen]
    if missing:
        raise ValueError(f"missing target for: {', '.join(missing)}")
    return [{"kpi": k, "unit": u, "baseline": {"low": lo, "high": hi},
             **({"direction": direction} if direction else {}),
             "target": {"low": chosen[k]["low"], "high": chosen[k]["high"]}}
            for k, (u, lo, hi, direction) in base.items()]

def apply(run, raw):
    path = Path(run) / "02-map.md"
    meta, body = load_stage(path)
    try:
        payload = json.loads(raw)
    except ValueError as e:
        raise ValueError(f"not valid JSON: {str(e)[:80]}")
    meta["targets"] = build(meta, payload)
    path.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True) + "---\n" + body,
                    encoding="utf-8")

def main(argv):
    a = argv[1:]
    try:
        if len(a) == 2 and a[0] == "propose":
            print(json.dumps(propose(load_stage(Path(a[1]) / "02-map.md")[0]), ensure_ascii=False)); return 0
        if len(a) == 3 and a[0] == "apply":
            apply(a[1], a[2]); print("OK"); return 0
    except (OSError, ValueError) as e:
        print(f"ERROR: {e}"); return 1
    print("ERROR: usage: targets.py propose <run> | apply <run> <json>"); return 1

if __name__ == "__main__":
    sys.exit(main(sys.argv))
