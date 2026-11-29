"""Write 00-intake.md safely. Usage: intake.py <run-folder> <industry> <idea_type> <region> <constraints>
Values are YAML-quoted by safe_dump, so free text like 'budget: $500' is fine. Empty region/constraints become 'none'."""
import sys
from pathlib import Path
import yaml

def write_intake(run, industry, idea_type, region, constraints):
    meta = {"stage": "intake", "industry": industry.strip(), "idea_type": idea_type.strip(),
            "region": region.strip() or "none", "constraints": constraints.strip() or "none"}
    run = Path(run); run.mkdir(parents=True, exist_ok=True)
    out = run / "00-intake.md"
    out.write_text("---\n" + yaml.safe_dump(meta, sort_keys=False, allow_unicode=True)
                   + f"---\n# Intake — {meta['industry']}\n", encoding="utf-8")
    return out

if __name__ == "__main__":
    if len(sys.argv) != 6:
        print("usage: intake.py <run-folder> <industry> <idea_type> <region> <constraints>"); sys.exit(1)
    print(write_intake(*sys.argv[1:]))
