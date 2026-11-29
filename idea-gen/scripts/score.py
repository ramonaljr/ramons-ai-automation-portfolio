# idea-gen/scripts/score.py
"""Rank judged ideas. Usage: score.py <run-folder>  (rewrites 04-judge.md in place)"""
import sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage, CRITERIA

WEIGHTS = Path(__file__).parents[1] / "weights.yaml"

def load_weights():
    return yaml.safe_load(WEIGHTS.read_text())

def weighted_total(scores, weights):
    return round(sum(scores[c] * w for c, w in weights.items()), 2)

def rank(items, weights):
    for it in items:
        it["total"] = weighted_total(it["scores"], weights)
    ranked = sorted(items, key=lambda i: (-i["total"], -i["scores"]["demand"]))
    for n, it in enumerate(ranked, 1):
        it["rank"] = n
    return ranked

def main(run):
    run = Path(run)
    intake, _ = load_stage(run / "00-intake.md")
    meta, body = load_stage(run / "04-judge.md")
    meta["items"] = rank(meta["items"], load_weights()[intake["idea_type"]])
    rows = ["| Rank | Idea | Total | " + " | ".join(CRITERIA) + " |",
            "|---|---|---|" + "---|" * len(CRITERIA)]
    for it in meta["items"]:
        rows.append(f"| {it['rank']} | {it['id']} | {it['total']} | "
                    + " | ".join(str(it["scores"][c]) for c in CRITERIA) + " |")
    body = body.split("<!-- ranking -->")[0].rstrip() + "\n\n<!-- ranking -->\n" + "\n".join(rows) + "\n"
    fm = yaml.safe_dump(meta, sort_keys=False, allow_unicode=True)
    (run / "04-judge.md").write_text("---\n" + fm + "---\n" + body, encoding="utf-8")
    print("\n".join(rows))

if __name__ == "__main__":
    main(sys.argv[1])
