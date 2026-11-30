# idea-gen/scripts/strip_key.py
"""Drop a gate-answer key a model wrote into a stage file. Usage: strip_key.py <stage-file> <selected|targets>
The worker runs it right after a stage's agent turn: only the worker's own select_ids.py / targets.py
may record a gate answer, and next_stage.py reads these keys as "gate answered".
Prints `stripped` when the key was removed, `clean` when there was nothing to do (or the file is missing
or unreadable: validation reports that). The file is only rewritten when the key is present."""
import sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

KEYS = ("selected", "targets")

def strip(path, key):
    try:
        meta, body = load_stage(path)
    except (OSError, ValueError):
        return False
    if key not in meta:
        return False
    del meta[key]
    Path(path).write_text("---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True)
                          + "---\n" + body, encoding="utf-8")
    return True

def main(argv):
    if len(argv) != 3 or argv[2] not in KEYS:
        print(f"ERROR: usage: strip_key.py <stage-file> <{'|'.join(KEYS)}>"); return 1
    print("stripped" if strip(argv[1], argv[2]) else "clean")
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
