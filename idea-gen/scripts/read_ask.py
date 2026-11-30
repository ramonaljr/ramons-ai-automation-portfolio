# idea-gen/scripts/read_ask.py
"""Validate and print an orchestrator question. Usage: read_ask.py <ask.yaml>
Prints JSON {question, options, default, why}; prints ERROR: ... and exits 1 when the file is invalid."""
import json, os, sys
import yaml

MAX_BYTES = 20 * 1024   # the file is written by an agent that reads untrusted pages: bound what we parse
MAX_QUESTION, MAX_OPTIONS, MAX_OPTION, MAX_DEFAULT = 500, 6, 120, 120


def read_ask(path):
    try:
        if os.path.getsize(path) > MAX_BYTES:
            raise ValueError(f"ask.yaml is larger than {MAX_BYTES // 1024} KB")
        with open(path, encoding="utf-8") as f:
            d = yaml.safe_load(f)
    except (OSError, UnicodeDecodeError, yaml.YAMLError) as e:
        raise ValueError(f"cannot read ask.yaml: {e}")
    if not isinstance(d, dict):
        raise ValueError("ask.yaml must be a mapping with question, options, default, why")
    q = d.get("question")
    if not isinstance(q, str) or not q.strip():
        raise ValueError("question must be a non-empty string")
    opts = d.get("options")
    if (not isinstance(opts, list) or len(opts) < 2
            or not all(isinstance(o, str) and o.strip() for o in opts)):
        raise ValueError("options must be a list of at least 2 non-empty strings")
    dflt = d.get("default")
    if not isinstance(dflt, str) or not dflt.strip():
        raise ValueError("default must be a string")
    why = d.get("why", "")
    if why is None:
        why = ""
    if not isinstance(why, str):
        raise ValueError("why must be a string")
    options = [o.strip()[:MAX_OPTION] for o in opts[:MAX_OPTIONS]]
    default = dflt.strip()[:MAX_DEFAULT]
    if default not in options:
        default = options[0]
    return {"question": q.strip()[:MAX_QUESTION], "options": options, "default": default, "why": why.strip()}


def main(argv):
    if len(argv) != 2:
        print("usage: read_ask.py <ask.yaml>")
        return 1
    try:
        print(json.dumps(read_ask(argv[1])))
    except ValueError as e:
        print(f"ERROR: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
