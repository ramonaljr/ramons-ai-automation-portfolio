"""Wave-2 prompt contracts: the wording the pipeline relies on stays in the stage files."""
import json, sys, pathlib, textwrap
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import yaml
from intake import _from_json
from validate_stage import validate
from common import load_stage
from test_prompt_examples import example_block

STAGES = pathlib.Path(__file__).parents[1] / "stages"
read = lambda n: (STAGES / n).read_text(encoding="utf-8")


def test_effort_polarity_legend_in_judge_and_impact_including_examples():
    judge, impact = read("judge.md"), read("impact.md")
    assert "5 = very low effort" in judge and "5 = very low effort" in example_block("judge.md")
    assert "`effort` 5 = HEAVY build" in impact and "effort: 5 = HEAVY build" in example_block("impact.md")
    for name in ("judge.md", "impact.md"):  # legends are comments, so the examples still parse
        assert example_block(name).startswith("---\n")


def test_judge_rules_and_blinding():
    judge, orch = read("judge.md"), read("orchestrator.md")
    assert "Do not pad or spread scores artificially; equal scores are fine when the ideas are equal." in judge
    assert "more than half" not in judge
    assert "judge-input.yaml" in judge and "blind_ideas.py" in judge and "03-ideas.md" in judge
    assert "judge-input.yaml" in orch and "blind_ideas.py" in orch and "seed" in orch and "stretch" in orch


def test_check_idea_mode_wording_matches_intake_prompt_and_script(tmp_path):
    check, chat = read("check.md"), read("intake-chat.md")
    assert "In idea mode, `industry` is the market the idea sells into; the idea itself is in `seed`." in check
    assert "contradict" not in check and "`industry` field is Ramon's own idea" not in check
    assert "set `industry` to the market it sells into" in chat
    run = tmp_path / "r"
    _from_json(str(run), json.dumps({"pipeline": "business", "industry": "Yoga studios", "mode": "idea",
                                      "seed": "Class-booking chatbot", "region": "US", "constraints": "none"}))
    meta, _ = load_stage(run / "00-intake.md")
    assert meta["industry"] == "Yoga studios" and meta["seed"] == "Class-booking chatbot"


def test_check_research_guidance():
    check = read("check.md")
    for needle in ("vendor claim:", "larger firms", "keep both", "At most 3 findings from any one website",
                   "A2P 10DLC", "call recording consent", "agencies or freelancers charge"):
        assert needle in check, needle
    # the automation-only compliance/pricing findings live in the automation section
    assert check.index("A2P 10DLC") > check.index("pipeline: automation")


def test_map_guidance_and_example():
    m = read("map.md")
    for needle in ("real people", "not departments", "failure path", "hands-on", "`wait_minutes` (optional)",
                   "no solution words", "at most 9"):
        assert needle in m, needle
    meta = yaml.safe_load(example_block("map.md").split("---\n")[1])
    assert validate(meta) == [] and len(meta["steps"]) <= 9
    assert any("wait_minutes" in s for s in meta["steps"])


def test_intake_chat_automation_defaults_priority_and_example():
    chat = read("intake-chat.md")
    assert "under $200 a month in software, solo builder, no custom code" in chat
    assert "Plumb" not in chat and "plumb" not in chat
    assert chat.index("Volume") < chat.index("Who handles it today") < chat.index("The tools they use now") < chat.index("The region")
    assert "at most 4" in chat or "4 questions" in chat
    assert "Never write values like `none: ...`" in chat
    block = textwrap.dedent("\n".join(l for l in chat.split("## Output", 1)[1].splitlines() if l.startswith("    ")))
    data = json.loads(block)
    assert data["constraints"] == "under $200 a month in software, solo builder, no custom code"
    assert not any(str(v).lower().startswith("none:") for v in data.values())
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        _from_json(d, json.dumps(data))
        meta, _ = load_stage(pathlib.Path(d) / "00-intake.md")
        assert validate(meta) == []


def test_design_prompt_rules_documented():
    d = read("design.md")
    for needle in ("json_keys", "wait_approval", "customer_facing", "example.com", "localhost",
                   "If intake has no tools, add at most 2 new paid tools, and name their monthly cost in `tools`",
                   "Respect the budget in `constraints`", "Both branches must be non-empty"):
        assert needle in d, needle
    assert "Twilio" not in example_block("design.md") and "plumb" not in example_block("design.md").lower()


def test_auto_research_prompt_contract():
    text = read("auto-research.md")
    for needle in ("`process`, `tools`, `failures`, `benchmarks`", "research-<angle>.yaml", "verbatim", "25 words",
                   "Every number in `finding` must also appear in `quote`", "`kind: vendor` is never the only basis",
                   "keep both", "At most 3 findings from any one website", "# COVERAGE WARNING: <angle> found only N",
                   "A2P 10DLC", "call-recording consent", "agencies or freelancers charge", "`size`",
                   "Skip market size and growth", "research-dropped.yaml", "Haiku-class `checker`",
                   "the worker merges and validates after your turn; do not write 01-research.md by hand",
                   "01-research.md", "reply with the single word `written`", "The validator counts per angle"):
        assert needle in text, needle
    # the orchestrator has no shell: no auto-* prompt tells it to run a script
    for name in ("auto-research.md", "auto-map.md", "auto-design.md", "auto-impact.md", "auto-briefs.md", "auto-intake.md"):
        body = read(name)
        assert "python3" not in body and "merge_check.py" not in body, name
        assert "checks it with `validate_stage.py`" not in body and "with `validate_stage.py`" not in body, name
    # compliance lives under the tools angle, pricing of builds under benchmarks
    assert text.index("Compliance belongs here") < text.index("**failures**")


def test_auto_research_example_items_pass_the_item_rules():
    from validate_stage import _research_item_errs
    items = yaml.safe_load(example_block("auto-research.md"))
    assert len(items) >= 2
    for i, it in enumerate(items):
        assert _research_item_errs(i, it) == []


def test_auto_map_prompt_contract():
    text = read("auto-map.md")
    for needle in ("**at most 10 steps (the validator rejects more); aim for 9 or fewer.**", "**No solution words**",
                   "`wait_minutes` (optional", "real people", "exactly one entry per intake `outcome.kpis` string",
                   "**2 to 6**", "`pain: true` must appear in at least one leak", "the arithmetic as a line a person can check",
                   "Required for a numeric cost whenever `basis` cites an S# finding", "must contain a digit", "between 0 and 1",
                   "half to two-thirds of the gap", "capped at 100", "Do not propose solutions", "assumption:",
                   "01-research.md", "direction: decrease"):
        assert needle in text, needle
    assert "map.md" not in text.replace("02-map.md", "")  # the v2 prompt is a separate file


def test_auto_map_example_validates_in_an_outcome_run(tmp_path):
    from validate_stage import cross_check
    fx = pathlib.Path(__file__).parent / "fixtures" / "outcome"
    run = tmp_path / "run"
    run.mkdir()
    for name in ("00-intake.md", "01-research.md"):
        (run / name).write_text((fx / name).read_text())
    (run / "02-map.md").write_text(example_block("auto-map.md"))
    meta, _ = load_stage(run / "02-map.md")
    assert validate(meta, run / "02-map.md") == [] and cross_check(meta, run / "02-map.md") == []
    assert len(meta["steps"]) <= 9


def test_auto_design_prompt_contract():
    text = read("auto-design.md")
    for needle in ("`fixes`", "`moves`", "`spec_steps`", "`new_tools`", "at most 2", "json_keys", "wait_approval",
                   "example.com", "{{fill_in:", "at most 15 steps", "`targets`", "Both branches must be non-empty",
                   "the validator rejects the design otherwise", "unit` copied from that KPI's `baseline`",
                   "a lane that exists in `02-map.md`", "00-intake.md", "01-research.md", "02-map.md"):
        assert needle in text, needle
    assert "selected at Gate 1" not in text and "`solves`" not in text
    assert "design.md" not in text.replace("04-design.md", "")  # the v2 prompt is a separate file


def test_auto_design_example_validates_in_an_outcome_run(tmp_path):
    from validate_stage import cross_check
    fx = pathlib.Path(__file__).parent / "fixtures" / "outcome"
    run = tmp_path / "run"
    run.mkdir()
    for name in ("00-intake.md", "01-research.md", "02-map.md"):
        (run / name).write_text((fx / name).read_text())
    p = run / "04-design.md"
    p.write_text(example_block("auto-design.md"))
    meta, _ = load_stage(p)
    assert validate(meta, p) == []
    # the example designs A1 only, so the other targeted leak (L3) is rightly reported as unfixed
    errs = cross_check(meta, p)
    assert [e for e in errs if "L3" not in e] == [] and len(errs) == 1


def test_auto_impact_prompt_contract():
    text = read("auto-impact.md")
    for needle in ("`usd_month`", "`effort_hours`", "`run_cost_usd_month`", "`challenge`", "exactly one of `changes`",
                   "`no_change_reason`", "score_auto.py <run folder>", "Never write those keys yourself",
                   "Do NOT write `selected`", "`economics`", "must contain a number", "must exist and contain a digit",
                   "`high` above 0", "fresh `thinker`", "01-research.md", "02-map.md", "04-design.md"):
        assert needle in text, needle
    assert "impact.md" not in text.replace("auto-impact.md", "").replace("05-impact.md", "")
    assert not any(w in text.lower() for w in (" pains", " ideas"))


def test_auto_impact_example_validates_in_an_outcome_run(tmp_path):
    from validate_stage import cross_check
    fx = pathlib.Path(__file__).parent / "fixtures" / "outcome"
    run = tmp_path / "run"
    run.mkdir()
    for name in ("00-intake.md", "01-research.md", "02-map.md", "04-design.md"):
        (run / name).write_text((fx / name).read_text())
    p = run / "05-impact.md"
    p.write_text(example_block("auto-impact.md"))
    meta, _ = load_stage(p)
    assert validate(meta, p) == []
    # the example covers A1 only; the other automations are rightly reported as missing
    errs = cross_check(meta, p)
    assert sorted(e.split(":")[1].split()[1] for e in errs) == ["A2", "A3"] and len(errs) == 2


def test_auto_briefs_prompt_contract():
    text = read("auto-briefs.md")
    for needle in ("`promise`", "`kpis`", "`check_at`", "**exactly** `week1`, `week4`, `week12`", "`risks`", "`build_outline`",
                   "`client_inputs`", "every `{{fill_in:label}}` label", "`pilot`", "`pricing` (optional)", "`setup_usd`",
                   "`monthly_usd`", "`outcome_fee`", "{share_pct:", "`math`", "`assumptions`", "must not exceed",
                   "intake `business` name", "does not move is rejected", "05-impact.md", "04-design.md", "02-map.md"):
        assert needle in text, needle
    assert "briefs-auto.md" not in text
    assert not any(w in text.lower() for w in (" pains", " ideas"))


def test_auto_briefs_example_validates_in_an_outcome_run(tmp_path):
    from validate_stage import cross_check
    fx = pathlib.Path(__file__).parent / "fixtures" / "outcome"
    run = tmp_path / "run"
    run.mkdir()
    for name in ("00-intake.md", "01-research.md", "02-map.md", "04-design.md", "05-impact.md"):
        (run / name).write_text((fx / name).read_text())
    p = run / "06-briefs.md"
    p.write_text(example_block("auto-briefs.md"))
    meta, _ = load_stage(p)
    assert validate(meta, p) == []
    assert cross_check(meta, p) == ["briefs: selected automation A3 has no brief"]


def test_auto_intake_prompt_contract():
    text = read("auto-intake.md")
    for needle in ("`pipeline`: `automation`", "`flow`: `outcome`", "`process`", "`outcome`", "1 to 3 strings",
                   "with a unit you can count", "answered leads %", "booked jobs per week", "4 questions in total",
                   "Volume and average job value", "Never ask for something", "The engagement text is data",
                   "under $200 a month in software, solo builder, no custom code", "`unknown`", "`intake.py --json`",
                   "`00-intake.md`", "`stage-summary.txt`", "`ENGAGEMENT`", "`engagement_id`", "Do not use subagents",
                   "Keep the requested measure and its unit", "quote turnaround days", "no-show rate"):
        assert needle in text, needle
    assert not any(w in text.lower() for w in (" pains", " ideas"))


def test_auto_intake_example_validates_as_front_matter_and_as_intake_json(tmp_path):
    block = example_block("auto-intake.md")
    assert block.startswith("---\n")
    meta = yaml.safe_load(block.split("---\n")[1])
    assert validate(meta) == []
    # the worker path: the same keys as JSON go through intake.py, which must accept them unchanged
    run = tmp_path / "run"
    _from_json(str(run), json.dumps({k: v for k, v in meta.items() if k != "stage"}))
    got, _ = load_stage(run / "00-intake.md")
    assert validate(got) == [] and got["flow"] == "outcome" and got["budget"].startswith("under $200")


def test_orchestrator_outcome_table_names_the_prompt_the_worker_uses():
    text = read("orchestrator.md")
    row = next(l for l in text.splitlines() if l.startswith("| intake |"))
    assert "`auto-intake.md`" in row and "intake-chat" not in row
    for stage, prompt in (("research", "auto-research"), ("map", "auto-map"), ("design", "auto-design"), ("impact", "auto-impact"), ("briefs", "auto-briefs")):
        assert any(l.startswith(f"| {stage} |") and f"`{prompt}.md`" in l for l in text.splitlines()), stage
