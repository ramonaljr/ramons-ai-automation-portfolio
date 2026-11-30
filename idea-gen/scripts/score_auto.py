# idea-gen/scripts/score_auto.py
"""Score and rank outcome-run automations. Usage: score_auto.py <run-folder>  (rewrites 05-impact.md in place)
Per automation it adds: payback_weeks {low, high} (or null plus payback_note), outcome_per_hour, rank.
  build price     = effort_hours x owner_hour_usd (02-map.md economics); worst = high x high, best = low x low
  net per month   = usd_month - run_cost_usd_month; worst = usd low - run high, best = usd high - run low
  payback weeks   = build price / (net / 4.33); worst = worst price / worst net, best = best price / best net
  outcome_per_hour = usd_month mid / effort_hours mid (dollars a month gained per build hour)
Rank: highest outcome_per_hour first; an automation that cannot pay back even in the best case goes last;
ties break on id. Everything else in the file (selected, challenge, body) is kept. Prints ERROR and exits 1 on bad input."""
import re, sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

WEEKS_PER_MONTH = 4.33
COMPUTED = ("payback_weeks", "payback_note", "outcome_per_hour", "rank")

def _num(v): return isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and abs(v) != float("inf")

def _range(it, key, positive=False):
    r = it.get(key)
    if not (isinstance(r, dict) and _num(r.get("low")) and _num(r.get("high")) and 0 <= r["low"] <= r["high"]) \
            or (positive and r["high"] <= 0):
        raise ValueError(f"{it.get('id', '?')}: {key} must have numbers 0 <= low <= high" + (" and a high above 0" if positive else ""))
    return r["low"], r["high"]

def _score_one(it, owner):
    ulo, uhi = _range(it, "usd_month")
    elo, ehi = _range(it, "effort_hours", positive=True)
    rlo, rhi = _range(it, "run_cost_usd_month")
    worst_net, best_net = ulo - rhi, uhi - rlo
    out = {"outcome_per_hour": round(((ulo + uhi) / 2) / ((elo + ehi) / 2), 2)}
    if owner is None:
        out["payback_weeks"], out["payback_note"] = None, "no owner_hour_usd in 02-map.md economics, so the build price is unknown"
    elif best_net <= 0:
        out["payback_weeks"], out["payback_note"] = None, "never pays back: the run cost is at or above the monthly value even in the best case"
    elif worst_net <= 0:
        out["payback_weeks"], out["payback_note"] = None, "the worst case never pays back: the run cost can reach the monthly value"
    else:
        price_lo, price_hi = elo * owner[0], ehi * owner[1]
        out["payback_weeks"] = {"low": round(price_lo * WEEKS_PER_MONTH / best_net, 2),
                                "high": round(price_hi * WEEKS_PER_MONTH / worst_net, 2)}
    out["_never"] = best_net <= 0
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
    order = sorted(scored, key=lambda i: (scored[i]["_never"], -scored[i]["outcome_per_hour"], aid(i)))
    for n, i in enumerate(order, 1):
        scored[i]["rank"] = n
    for it in items:
        for k in COMPUTED:
            it.pop(k, None)
        s = scored[it["id"]]
        for k in COMPUTED:
            if k in s and not (k == "payback_note" and s["payback_weeks"] is not None):
                it[k] = s[k]
    return [items[[x["id"] for x in items].index(i)] for i in order]

def table(ranked):
    rows = ["| Rank | Automation | Value $/month | Build hours | Payback weeks | $/month per build hour |",
            "|---|---|---|---|---|---|"]
    for it in ranked:
        u, e, p = it["usd_month"], it["effort_hours"], it["payback_weeks"]
        pay = "n/a" if p is None else f"{p['low']}-{p['high']}"
        rows.append(f"| {it['rank']} | {it['id']} | {u['low']}-{u['high']} | {e['low']}-{e['high']} | {pay} | {it['outcome_per_hour']} |")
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
