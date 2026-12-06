# idea-gen/scripts/blind_ideas.py
"""Write a blinded copy of the ideas for the judge. Usage: blind_ideas.py <run-folder>
Reads 03-ideas.md, writes judge-input.yaml: ids kept, `seed`/`stretch` flags dropped, pitch trimmed to
1-2 short sentences, order shuffled deterministically from the run folder name. score.py maps by id,
so the shuffled order never matters downstream."""
import hashlib, json, random, re, sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

MAX_SENTENCES = 2
MAX_PITCH_CHARS = 240


def trim_pitch(text):
    """First one or two sentences, whitespace collapsed, capped in length."""
    text = " ".join(str(text or "").split())
    parts = re.split(r"(?<=[.!?])\s+", text)
    out = " ".join(parts[:MAX_SENTENCES])
    if len(out) > MAX_PITCH_CHARS:
        out = out[:MAX_PITCH_CHARS].rsplit(" ", 1)[0].rstrip(",;:") + "..."
    return out


def blind(items, run_name):
    rows = [{"id": i["id"], "title": str(i.get("title", "")).strip(),
             **({"buyer": i["buyer"].strip()[:120]} if isinstance(i.get("buyer"), str) and i["buyer"].strip() else {}),
             "solves": list(i.get("solves") or []), "pitch": trim_pitch(i.get("pitch"))}
            for i in items if isinstance(i, dict) and isinstance(i.get("id"), str)]
    seed = int.from_bytes(hashlib.sha256(run_name.encode("utf-8")).digest()[:8], "big")
    random.Random(seed).shuffle(rows)
    return rows


def write_blinded(run, map_path=None):
    run = Path(run).resolve()
    meta, _ = load_stage(run / "03-ideas.md")
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        raise ValueError("03-ideas.md has no items")
    rows = blind(items, run.name)
    intake_file = run / "00-intake.md"
    intake = {}
    if intake_file.exists():
        try:
            intake = load_stage(intake_file)[0]
        except (OSError, ValueError):
            intake = {}
    stripped_intake = {k: intake[k] for k in ("stage", "industry", "idea_type", "region", "constraints", "pipeline") if k in intake}
    if stripped_intake:
        (run / "judge-intake.yaml").write_text(
            yaml.safe_dump(stripped_intake, sort_keys=False, allow_unicode=True), encoding="utf-8")
    if intake.get("mode") == "idea" and map_path:
        id_map = {}
        for idx, row in enumerate(rows, 1):
            alias = f"C{idx}"
            id_map[alias] = row["id"]
            row["id"] = alias
        mp = Path(map_path)
        mp.parent.mkdir(parents=True, exist_ok=True)
        mp.write_text(json.dumps(id_map, indent=2), encoding="utf-8")
    out = run / "judge-input.yaml"
    out.write_text("# Ideas to judge, in no particular order.\n"
                   + yaml.safe_dump({"items": rows}, sort_keys=False, allow_unicode=True),
                   encoding="utf-8")
    return out


def unblind_judge(run, map_path):
    run = Path(run).resolve()
    mp = Path(map_path)
    id_map = json.loads(mp.read_text(encoding="utf-8"))
    judge_file = run / "04-judge.md"
    meta, body = load_stage(judge_file)
    for item in meta.get("items") or []:
        if isinstance(item, dict) and item.get("id") in id_map:
            item["id"] = id_map[item["id"]]
    if id_map:
        pat = re.compile(r"\b(" + "|".join(re.escape(k) for k in sorted(id_map, key=len, reverse=True)) + r")\b")
        body = pat.sub(lambda m: id_map[m.group(1)], body)
    judge_file.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True) + "---\n" + body,
                          encoding="utf-8")
    return judge_file


def main(argv):
    args = argv[1:]
    unblind = False
    if "--unblind" in args:
        unblind = True
        args = [a for a in args if a != "--unblind"]
    map_path = None
    if "--map" in args:
        i = args.index("--map")
        if i + 1 >= len(args):
            print("ERROR: --map requires a path")
            return 1
        map_path = args[i + 1]
        args = args[:i] + args[i + 2:]
    if len(args) != 1:
        print("usage: blind_ideas.py [--unblind] <run-folder> [--map <map-path>]")
        return 1
    try:
        if unblind:
            if not map_path:
                raise ValueError("--unblind requires --map <map-path>")
            print(unblind_judge(args[0], map_path))
        else:
            print(write_blinded(args[0], map_path=map_path))
    except (OSError, ValueError) as e:
        print(f"ERROR: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
