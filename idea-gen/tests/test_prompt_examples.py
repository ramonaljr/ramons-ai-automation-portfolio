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


# ---- v2: automation stage prompts, agents.json ----
import json, shutil
from validate_stage import cross_check
from common import load_stage

FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "auto"

@pytest.mark.parametrize("name,out", [
    ("map.md", "02-map.md"), ("problems.md", "03-problems.md"), ("design.md", "04-design.md"),
    ("impact.md", "05-impact.md"), ("briefs-auto.md", "06-briefs.md")])
def test_auto_stage_examples_validate(name, out, tmp_path):
    run = tmp_path / "run"
    shutil.copytree(FIXTURE, run)
    (run / out).write_text(example_block(name), encoding="utf-8")
    if name == "design.md":  # the example designs one automation; Gate 1 picked just its problem
        prob, body = load_stage(run / "03-problems.md")
        prob["selected"] = ["P1"]
        (run / "03-problems.md").write_text("---\n" + yaml.safe_dump(prob, sort_keys=False) + "---\n" + body, encoding="utf-8")
    meta, _ = load_stage(run / out)
    assert validate(meta, run / out) == []
    assert cross_check(meta, run / out) == []

def test_agents_json():
    agents = json.loads((STAGES / "agents.json").read_text(encoding="utf-8"))
    assert set(agents) == {"researcher", "thinker", "checker"}
    allowed = {"Read", "Write", "Edit", "WebSearch", "WebFetch"}
    for a in agents.values():
        assert set(a["tools"]) <= allowed
    assert {a["model"] for a in agents.values()} == {"${IDEA_WORKER_MODEL}", "${IDEA_LIGHT_MODEL}"}

def test_orchestrator_and_intake_prompts_exist():
    for n in ("orchestrator.md", "intake-chat.md"):
        assert (STAGES / n).read_text(encoding="utf-8").strip()
