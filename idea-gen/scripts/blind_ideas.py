# idea-gen/scripts/blind_ideas.py
"""Write a blinded copy of the ideas for the judge. Usage: blind_ideas.py <run-folder>
Reads 03-ideas.md, writes judge-input.yaml: ids kept, `seed`/`stretch` flags dropped, pitch trimmed to
1-2 short sentences, order shuffled deterministically from the run folder name. score.py maps by id,
so the shuffled order never matters downstream."""
import hashlib, random, re, sys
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


def write_blinded(run):
    run = Path(run).resolve()
    meta, _ = load_stage(run / "03-ideas.md")
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        raise ValueError("03-ideas.md has no items")
    out = run / "judge-input.yaml"
    out.write_text("# Ideas to judge, in no particular order.\n"
                   + yaml.safe_dump({"items": blind(items, run.name)}, sort_keys=False, allow_unicode=True),
                   encoding="utf-8")
    return out


def main(argv):
    if len(argv) != 2:
        print("usage: blind_ideas.py <run-folder>")
        return 1
    try:
        print(write_blinded(argv[1]))
    except (OSError, ValueError) as e:
        print(f"ERROR: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
