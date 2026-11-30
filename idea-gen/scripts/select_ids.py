"""Record a gate choice. Usage: select_ids.py <stage-file> [--] <ID,ID,...>
Adds `selected: [...]` to the front matter, keeping every other key and the body.
Ids must look like P1, I12, A3 (one capital letter and digits). Exits 1 (printing ERROR) if the
list is empty, an id is malformed or names an id the file doesn't have."""
import re, sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

ID_RE = re.compile(r"[A-Z]\d+")

def select(path, raw):
    meta, body = load_stage(path)
    ids = [s.strip() for s in raw.split(",") if s.strip()]
    bad = [s for s in ids if not ID_RE.fullmatch(s)]
    if bad:
        raise ValueError(f"invalid ids (expected like P1): {', '.join(b[:20] for b in bad[:5])}")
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

def main(argv):
    args = argv[1:]
    if len(args) == 3 and args[1] == "--":   # ids after "--" may not be read as options
        args = [args[0], args[2]]
    if len(args) != 2:
        print("usage: select_ids.py <stage-file> [--] <ID,ID,...>"); return 1
    try:
        print("selected: " + ", ".join(select(args[0], args[1])))
    except (OSError, ValueError) as e:
        print(f"ERROR: {e}"); return 1
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
