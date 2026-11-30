# idea-gen/scripts/read_ask.py
"""Validate and print an orchestrator question. Usage: read_ask.py <ask.yaml>
Prints JSON {question, options, default, why}; prints ERROR: ... and exits 1 when the file is invalid."""
import json, sys
import yaml


def read_ask(path):
    try:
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
    if (not isinstance(opts, list) or not 2 <= len(opts) <= 4
            or not all(isinstance(o, str) and o.strip() for o in opts)):
        raise ValueError("options must be a list of 2 to 4 non-empty strings")
    dflt = d.get("default")
    if not isinstance(dflt, str) or not dflt.strip():
        raise ValueError("default must be a string")
    why = d.get("why", "")
    if why is None:
        why = ""
    if not isinstance(why, str):
        raise ValueError("why must be a string")
    return {"question": q.strip(), "options": [o.strip() for o in opts], "default": dflt.strip(), "why": why.strip()}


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
