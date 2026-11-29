# idea-gen/scripts/build_report.py
"""Fill templates/report.html from a run folder. Usage: build_report.py <run>  (writes <run>/report.html)"""
import datetime, html, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage, CRITERIA

TEMPLATE = Path(__file__).parents[1] / "templates" / "report.html"
TOKEN = re.compile(r"(https?://[^\s<>\"']*[^\s<>\"'.,;:)\]])|\b(S\d+)\b")
SECTIONS = [("problem", "Problem"), ("solution", "Solution"), ("mvp", "MVP"),
            ("first_customers", "First customers"), ("risks", "Risks")]

def E(t):
    return html.escape(str(t), quote=True)

def rich(text, sources):
    """Escape text; link raw URLs and S# ids that name a finding."""
    out, pos = [], 0
    for m in TOKEN.finditer(str(text)):
        out.append(E(text[pos:m.start()]))
        url, sid = m.groups()
        if url:
            out.append(f'<a href="{E(url)}">{E(url)}</a>')
        elif sid in sources:
            out.append(f'<a href="{E(sources[sid])}">{sid}</a>')
        else:
            out.append(E(sid))
        pos = m.end()
    out.append(E(str(text)[pos:]))
    return "".join(out)

def block(text, sources):
    """Numbered lines become an <ol>; other lines become paragraphs."""
    lines = [l.strip() for l in str(text).strip().splitlines() if l.strip()]
    nums = [re.match(r"^\d+[.)]\s*(.*)", l) for l in lines]
    if lines and all(nums):
        return "<ol>" + "".join(f"<li>{rich(m[1], sources)}</li>" for m in nums) + "</ol>"
    return "".join(f"<p>{rich(l, sources)}</p>" for l in lines)

def build(run):
    run = Path(run)
    intake = load_stage(run / "00-intake.md")[0]
    check = load_stage(run / "01-check.md")[0]["items"]
    diag = load_stage(run / "02-diagnose.md")[0]
    ideas = {i["id"]: i for i in load_stage(run / "03-ideas.md")[0]["items"]}
    judge = load_stage(run / "04-judge.md")[0]
    briefs = {b["id"]: b for b in load_stage(run / "05-briefs.md")[0]["items"]}
    sources = {s["id"]: s["source"] for s in check}
    ranked = judge["items"]  # score.py already sorted these
    rank = {i["id"]: n for n, i in enumerate(ranked, 1)}
    total = {i["id"]: i.get("total", "") for i in ranked}

    cards = []
    for iid in sorted(briefs, key=lambda k: rank.get(k, 10**6)):
        b, idea = briefs[iid], ideas[iid]
        parts = "".join(f"<h4>{label}</h4>{block(b[key], sources)}" for key, label in SECTIONS)
        steps = "".join(f"<li>{rich(s, sources)}</li>" for s in b["next_steps"])
        cards.append(
            f'<article class="card"><h3>#{rank.get(iid, "?")} · {E(idea["title"])} '
            f'<small>({E(iid)}, score {E(total.get(iid, ""))})</small></h3>'
            f'<p><strong>Solves:</strong> {E(", ".join(idea["solves"]))}</p>'
            f'{parts}<h4>Next 3 steps</h4><ol>{steps}</ol></article>')

    picked = set(judge.get("selected") or [])
    rows = "".join(
        f'<tr><td>{n}</td><td>{E(ideas[i["id"]]["title"])}{" ✓" if i["id"] in picked else ""}</td>'
        f'<td>{E(", ".join(ideas[i["id"]]["solves"]))}</td><td>{E(i.get("total", ""))}</td>'
        + "".join(f'<td>{E(i["scores"][c])}</td>' for c in CRITERIA) + "</tr>"
        for n, i in enumerate(ranked, 1))
    ranking = ("<table><thead><tr><th>#</th><th>Idea (✓ = briefed)</th><th>Solves</th><th>Total</th>"
               + "".join(f"<th>{c}</th>" for c in CRITERIA) + f"</tr></thead><tbody>{rows}</tbody></table>")

    chosen = set(diag.get("selected") or [])
    pains = sorted(diag["items"], key=lambda p: (-p["severity"], int(p["id"][1:])))
    prows = "".join(
        f'<tr><td>{E(p["id"])}{" ✓" if p["id"] in chosen else ""}</td><td>{E(p["pain"])}</td>'
        f'<td>{E(p["severity"])}</td><td>{" ".join(rich(x, sources) for x in p["evidence"])}</td></tr>'
        for p in pains)
    pain = ("<table><thead><tr><th>ID (✓ = picked)</th><th>Pain</th><th>Severity</th><th>Evidence</th>"
            f"</tr></thead><tbody>{prows}</tbody></table>")

    src = "".join(f'<li><strong>{E(s["id"])}</strong> ({E(s["angle"])}): {E(s["finding"])} '
                  f'<a href="{E(s["source"])}">{E(s["source"])}</a></li>' for s in check)

    out = TEMPLATE.read_text(encoding="utf-8")
    for key, val in {"INDUSTRY": E(intake["industry"]), "IDEA_TYPE": E(intake["idea_type"]),
                     "DATE": datetime.date.today().isoformat(), "BRIEFS": "\n".join(cards),
                     "RANKING_TABLE": ranking, "PAIN_TABLE": pain, "SOURCES": src}.items():
        out = out.replace("{{" + key + "}}", val)
    return out

def main(argv):
    if len(argv) != 2:
        print("usage: build_report.py <run>")
        return 1
    try:
        out = build(argv[1])
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"ERROR: {type(e).__name__}: {e}")
        return 1
    path = Path(argv[1]) / "report.html"
    path.write_text(out, encoding="utf-8")
    print(path)
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
