"""Record a gate choice. Usage: select_ids.py <stage-file> <ID,ID,...>
Adds `selected: [...]` to the front matter, keeping every other key and the body.
Exits 1 (printing ERROR) if the list is empty or names an id the file doesn't have."""
import sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

def select(path, raw):
    meta, body = load_stage(path)
    ids = [s.strip() for s in raw.split(",") if s.strip()]
    known = [i.get("id") for i in meta.get("items") or [] if isinstance(i, dict)]
    unknown = [s for s in ids if s not in known]
    if not ids:
        raise ValueError("no ids given")
    if unknown:
        raise ValueError(f"unknown ids: {', '.join(unknown)} (known: {', '.join(map(str, known))})")
    meta["selected"] = list(dict.fromkeys(ids))
    Path(path).write_text("---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True)
                          + "---\n" + body, encoding="utf-8")
    return meta["selected"]

if __name__ == "__main__":
    if len(sys.argv) != 3:
        print("usage: select_ids.py <stage-file> <ID,ID,...>"); sys.exit(1)
    try:
        print("selected: " + ", ".join(select(sys.argv[1], sys.argv[2])))
    except (OSError, ValueError) as e:
        print(f"ERROR: {e}"); sys.exit(1)
