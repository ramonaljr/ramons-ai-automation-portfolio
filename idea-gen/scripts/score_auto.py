# idea-gen/scripts/score_auto.py
"""Score and rank outcome-run automations. Usage: score_auto.py <run-folder>  (rewrites 05-impact.md in place)
Adds net_usd_month, payback_weeks (or null plus payback_note), outcome_per_hour, rank_basis and rank.
  build price     = effort_hours x owner_hour_usd (02-map.md economics); worst = high x high, best = low x low
  net per month   = usd_month - run_cost_usd_month; worst = usd low - run high, best = usd high - run low
  payback weeks   = build price / (net / 4.33); worst = worst price / worst net, best = best price / best net
  outcome_per_hour = net per month mid / effort_hours mid
Rank by net per build hour, then list unknown returns and finally known non-paying automations.
Ties break on id. Keeps selected, challenge and the body. Prints ERROR and exits 1 on bad input."""
import re, sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

WEEKS_PER_MONTH = 4.33
COMPUTED = ("net_usd_month", "payback_weeks", "payback_note", "outcome_per_hour", "rank_basis", "rank")

def _num(v): return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")

def _range(it, key, positive=False):
    r = it.get(key)
    if not (isinstance(r, dict) and _num(r.get("low")) and _num(r.get("high")) and 0 <= r["low"] <= r["high"]) \
            or (positive and r["high"] <= 0):
        raise ValueError(f"{it.get('id', '?')}: {key} must have numbers 0 <= low <= high" + (" and a high above 0" if positive else ""))
    return r["low"], r["high"]

def _money_range(it, key, reason_key):
    reason = it.get(reason_key)
    if key in it and it[key] is None and isinstance(reason, str) and reason.strip():
        return None
    return _range(it, key)

def _score_one(it, owner):
    value = _money_range(it, "usd_month", "value_unavailable_reason")
    elo, ehi = _range(it, "effort_hours", positive=True)
    cost = _money_range(it, "run_cost_usd_month", "cost_unavailable_reason")
    if value is None or cost is None:
        reasons = [it[k].strip() for k, r in (("value_unavailable_reason", value), ("cost_unavailable_reason", cost)) if r is None]
        return {"net_usd_month": None, "outcome_per_hour": None, "rank_basis": "net", "payback_weeks": None,
                "payback_note": "Payback needs gross value and running cost. " + " ".join(reasons), "_rank_group": 1}
    ulo, uhi = value
    rlo, rhi = cost
    worst_net, best_net = ulo - rhi, uhi - rlo
    out = {"net_usd_month": {"low": round(worst_net, 2), "high": round(best_net, 2)},
           "outcome_per_hour": round(((worst_net + best_net) / 2) / ((elo + ehi) / 2), 2),
           "rank_basis": "net"}
    if best_net <= 0:
        out["payback_weeks"], out["payback_note"] = None, "never pays back: the run cost is at or above the monthly value even in the best case"
    elif owner is None:
        out["payback_weeks"], out["payback_note"] = None, "no owner_hour_usd in 02-map.md economics, so the build price is unknown"
    elif worst_net <= 0:
        out["payback_weeks"], out["payback_note"] = None, "the worst case never pays back: the run cost can reach the monthly value"
    else:
        price_lo, price_hi = elo * owner[0], ehi * owner[1]
        out["payback_weeks"] = {"low": round(price_lo * WEEKS_PER_MONTH / best_net, 2),
                                "high": round(price_hi * WEEKS_PER_MONTH / worst_net, 2)}
    out["_rank_group"] = 2 if best_net <= 0 else 0
    return out

def score(meta, economics):
    items = meta.get("items")
    if not isinstance(items, list) or not items or not all(isinstance(i, dict) for i in items):
        raise ValueError("05-impact.md: 'items' must be a non-empty list")
    oh = economics.get("owner_hour_usd") if isinstance(economics, dict) else None
    owner = (oh["low"], oh["high"]) if isinstance(oh, dict) and _num(oh.get("low")) and _num(oh.get("high")) else None
    scored = {}
    for it in items:
        if not isinstance(it.get("id"), str):
            raise ValueError(f"05-impact.md: every item needs a string id, got {it.get('id')!r}")
        if it["id"] in scored:
            raise ValueError(f"05-impact.md: duplicate id {it['id']}")
        scored[it["id"]] = _score_one(it, owner)
    def aid(i): return (int(re.sub(r"\D", "", i)) if re.search(r"\d", i) else 0, i)
    order = sorted(scored, key=lambda i: (scored[i]["_rank_group"], -(scored[i]["outcome_per_hour"] or 0), aid(i)))
    for n, i in enumerate(order, 1):
        scored[i]["rank"] = n
    for it in items:
        for k in COMPUTED:
            it.pop(k, None)
        s = scored[it["id"]]
        for k in COMPUTED:
            if k in s and not (k == "payback_note" and s["payback_weeks"] is not None):
                it[k] = s[k]
    by_id = {it["id"]: it for it in items}
    return [by_id[i] for i in order]

def table(ranked):
    rows = ["| Rank | Automation | Gross $/month | Run cost $/month | Net $/month | Build hours | Payback weeks | Net $/month per build hour |",
            "|---|---|---|---|---|---|---|---|"]
    for it in ranked:
        ranges = (it[k] for k in ("usd_month", "run_cost_usd_month", "net_usd_month", "effort_hours", "payback_weeks"))
        cells = ["n/a" if r is None else f"{r['low']} to {r['high']}" for r in ranges]
        per_hour = it["outcome_per_hour"]
        rows.append("| " + " | ".join([str(it["rank"]), it["id"], *cells, "n/a" if per_hour is None else str(per_hour)]) + " |")
    return rows

def main(argv):
    if len(argv) != 2:
        print("ERROR: usage: score_auto.py <run-folder>"); return 1
    run = Path(argv[1])
    try:
        meta, body = load_stage(run / "05-impact.md")
        economics = load_stage(run / "02-map.md")[0].get("economics")
        ranked = score(meta, economics)
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"ERROR: {e}"); return 1
    rows = table(ranked)
    body = body.split("<!-- ranking -->")[0].rstrip() + "\n\n<!-- ranking -->\n" + "\n".join(rows) + "\n"
    (run / "05-impact.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True) + "---\n" + body,
                                      encoding="utf-8")
    print("\n".join(rows)); return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
