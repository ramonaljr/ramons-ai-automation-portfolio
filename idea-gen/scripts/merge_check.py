# idea-gen/scripts/merge_check.py
"""Merge <stage>-<angle>.yaml files into one stage file (default: check-<angle>.yaml -> 01-check.md).
Usage: merge_check.py <run> [--stage S] [--angles a,b,c] [--out FILE] [--name-key K]
  default:                 --stage check --angles market,players,complaints --out 01-check.md --name-key industry
  --stage research:        --angles process,tools,failures,benchmarks --out 01-research.md --name-key business
Explicit flags override those defaults."""
import sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

ANGLES = ["market", "players", "complaints"]
OUTCOME_ANGLES = ["process", "tools", "failures", "benchmarks"]
# per-stage defaults for the CLI; "check" is the original behaviour
STAGE_DEFAULTS = {"check": {"angles": ANGLES, "out": "01-check.md", "name_key": "industry"},
                  "research": {"angles": OUTCOME_ANGLES, "out": "01-research.md", "name_key": "business"}}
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

def merge(run, angles=None, stage="check", out=None, name_key="industry"):
    """Merge `<stage>-<angle>.yaml` for each angle into `out` (default `01-<stage>.md`) with `stage` in the
    front matter and the intake's `name_key` value (`industry`, or `business` for outcome runs)."""
    run = Path(run)
    angles = ANGLES if angles is None else list(angles)
    out = out or f"01-{stage}.md"
    industry = load_stage(run / "00-intake.md")[0][name_key]
    items, warns, merged_files = [], [], []
    for angle in angles:
        path = run / f"{stage}-{angle}.yaml"
        if not path.exists():
            raise ValueError(f"missing {path.name} (the {angle} researcher did not write its file)")
        files = [path] + sorted(run.glob(f"{stage}-{angle}-*.yaml"))
        for f in files:
            got, warn = _read(f, angle)
            items += got
            if warn:
                warns.append(warn)
            merged_files.append(f)
    for n, it in enumerate(items, 1):
        if isinstance(it, dict):
            it["id"] = f"S{n}"
    meta = {"stage": stage, name_key: industry, "items": items}
    body = f"# Research — {industry}\n\n"
    if warns:
        body += "## Coverage warning\n\n" + "".join(f"- {w}\n" for w in warns) + "\n"
    body += "".join(f"- **{i.get('id')}** ({i.get('angle')}): {i.get('finding')} — {i.get('source')}\n"
                    for i in items if isinstance(i, dict))
    (run / out).write_text(
        "---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True) + "---\n\n" + body, encoding="utf-8")
    raw = run / "raw"
    raw.mkdir(exist_ok=True)
    for f in merged_files:
        f.replace(raw / f.name)
    return len(items), warns

USAGE = "usage: merge_check.py <run> [--stage S] [--angles a,b,c] [--out FILE] [--name-key K]"
FLAGS = {"--stage": "stage", "--angles": "angles", "--out": "out", "--name-key": "name_key"}

def _parse(argv):
    """-> (run, options) or None when the arguments are malformed."""
    if len(argv) < 2 or argv[1].startswith("--"):
        return None
    opts, rest = {}, argv[2:]
    while rest:
        flag = rest.pop(0)
        if flag not in FLAGS or not rest or rest[0].startswith("--"):
            return None
        opts[FLAGS[flag]] = rest.pop(0)
    return argv[1], opts

def main(argv):
    parsed = _parse(argv)
    if parsed is None:
        print(USAGE)
        return 1
    run, opts = parsed
    stage = opts.get("stage", "check")
    if stage not in STAGE_DEFAULTS and "angles" not in opts:
        print(f"ERROR: unknown stage {stage!r}; pass --angles")
        return 1
    defaults = STAGE_DEFAULTS.get(stage, {"angles": ANGLES, "out": f"01-{stage}.md", "name_key": "industry"})
    angles = [a.strip() for a in opts["angles"].split(",") if a.strip()] if "angles" in opts else defaults["angles"]
    if not angles:
        print("ERROR: --angles is empty")
        return 1
    try:
        n, warns = merge(run, angles, stage, opts.get("out", defaults["out"]), opts.get("name_key", defaults["name_key"]))
    except (OSError, ValueError, KeyError) as e:
        print(f"ERROR: {e}")
        return 1
    print(f"{n} findings; {len(warns)} coverage warning(s)")
    for w in warns:
        print(f"WARNING: {w}")
    return 0

if __name__ == "__main__":
    sys.exit(main(sys.argv))
