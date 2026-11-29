"""Every stage prompt's example output must itself pass the validator."""
import sys, pathlib, textwrap
import pytest, yaml
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from validate_stage import validate

STAGES = pathlib.Path(__file__).parents[1] / "stages"

def example_block(name):
    """Return the dedented 4-space-indented block after the '## Output' heading."""
    text = (STAGES / name).read_text(encoding="utf-8")
    after = text.split("## Output", 1)[1]
    lines, started = [], False
    for line in after.splitlines():
        if line.startswith("    "):
            started = True
            lines.append(line)
        elif started and line.strip():
            break
        elif started:
            lines.append(line)
    return textwrap.dedent("\n".join(lines)).strip() + "\n"

@pytest.mark.parametrize("name", ["diagnose.md", "ideate.md", "judge.md", "refine.md"])
def test_file_examples_validate(name):
    block = example_block(name)
    assert block.startswith("---\n")
    meta = yaml.safe_load(block.split("---\n")[1])
    assert validate(meta) == []

def test_check_example_list_validates_when_wrapped():
    items = yaml.safe_load(example_block("check.md"))
    assert validate({"stage": "check", "items": items}) == []
