# idea-gen/scripts/merge_check.py
"""Merge check-<angle>.yaml files into 01-check.md. Usage: merge_check.py <run>"""
import sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

ANGLES = ["market", "players", "complaints"]
WARN = "# COVERAGE WARNING:"

def _read(path, angle):
    """Return (items, warning or None). Fences are dropped; the warning line is pulled out before parsing."""
    lines = [l for l in path.read_text(encoding="utf-8").splitlines() if l.strip() not in ("```", "```yaml")]
    warn = None
    if lines and lines[0].startswith(WARN):
        warn = f"{angle}: " + lines.pop(0)[len(WARN):].strip()
    try:
        items = yaml.safe_load("\n".join(lines)) or []
    except yaml.YAMLError as e:
        raise ValueError(f"{path.name} is not valid YAML: {e}") from e
    if not isinstance(items, list):
        raise ValueError(f"{path.name} must be a YAML list")
    return items, warn

def merge(run):
    run = Path(run)
    industry = load_stage(run / "00-intake.md")[0]["industry"]
    items, warns = [], []
    for angle in ANGLES:
        path = run / f"check-{angle}.yaml"
        if not path.exists():
            raise ValueError(f"missing {path.name} (the {angle} researcher did not write its file)")
        got, warn = _read(path, angle)
        items += got
        if warn:
            warns.append(warn)
    for n, it in enumerate(items, 1):
        if isinstance(it, dict):
            it["id"] = f"S{n}"
    meta = {"stage": "check", "industry": industry, "items": items}
    body = f"# Research — {industry}\n\n"
    if warns:
        body += "## Coverage warning\n\n" + "".join(f"- {w}\n" for w in warns) + "\n"
    body += "".join(f"- **{i.get('id')}** ({i.get('angle')}): {i.get('finding')} — {i.get('source')}\n"
                    for i in items if isinstance(i, dict))
    (run / "01-check.md").write_text(
        "---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True) + "---\n\n" + body, encoding="utf-8")
    raw = run / "raw"
    raw.mkdir(exist_ok=True)
    for angle in ANGLES:
        (run / f"check-{angle}.yaml").replace(raw / f"check-{angle}.yaml")
    return len(items), warns

def main(argv):
    if len(argv) != 2:
        print("usage: merge_check.py <run>")
        return 1
    try:
        n, warns = merge(argv[1])
    except (OSError, ValueError, KeyError) as e:
        print(f"ERROR: {e}")
        return 1
    print(f"{n} findings; {len(warns)} coverage warning(s)")
    for w in warns:
        print(f"WARNING: {w}")
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
