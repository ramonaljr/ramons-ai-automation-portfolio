# Idea Generator Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build `/idea-gen`, a Claude Code skill that turns an industry into scored, evidence-backed idea briefs through staged subagents with two human gates.

**Architecture:** An orchestrator `SKILL.md` runs six stages. Each stage is a subagent driven by a prompt file in `stages/` and writes one Markdown file with YAML front matter to `runs/<date>-<slug>/`. Two small Python scripts keep the pipeline honest: `validate_stage.py` checks each stage file's structure and pain-point traceability, and `score.py` computes the weighted Judge totals so the model never does the arithmetic.

**Tech Stack:** Claude Code skills + Agent subagents, WebSearch, Python 3.14 run via `uv run --with pyyaml --with pytest` (no global installs), Markdown/YAML, claude-artifacts for the report page.

**Design doc:** `docs/plans/2026-11-30-idea-generator-design.md`

**Conventions used below**
- `$ROOT` = the project folder containing `idea-gen/` (this repo).
- Test command everywhere: `uv run --with pyyaml --with pytest pytest idea-gen/tests -v`
- The skill is developed in `$ROOT/idea-gen/` and installed by symlink to `~/.claude/skills/idea-gen` in Task 9 (ask the user before creating the symlink).

---

### Task 0: Repo setup

**Files:**
- Create: `.gitignore`

**Step 1: Init git and ignore run output**

```bash
git init
printf 'runs/\n__pycache__/\n.pytest_cache/\n' > .gitignore
mkdir -p idea-gen/{stages,scripts,templates,tests/fixtures}
```

**Step 2: Commit the design and plan docs**

```bash
git add .gitignore docs/
git commit -m "docs: idea generator design and implementation plan"
```

---

### Task 1: Front-matter loader (`common.py`)

**Files:**
- Create: `idea-gen/scripts/common.py`
- Test: `idea-gen/tests/test_common.py`

**Step 1: Write the failing test**

```python
# idea-gen/tests/test_common.py
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import pytest
from common import load_stage

def test_load_stage_splits_front_matter_and_body(tmp_path):
    f = tmp_path / "02-diagnose.md"
    f.write_text("---\nstage: diagnose\nitems: []\n---\n# Body\ntext\n")
    meta, body = load_stage(f)
    assert meta == {"stage": "diagnose", "items": []}
    assert body.startswith("# Body")

def test_load_stage_without_front_matter_raises(tmp_path):
    f = tmp_path / "x.md"
    f.write_text("# no front matter")
    with pytest.raises(ValueError, match="front matter"):
        load_stage(f)
```

**Step 2: Run test to verify it fails**

Run: `uv run --with pyyaml --with pytest pytest idea-gen/tests/test_common.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'common'`

**Step 3: Write minimal implementation**

```python
# idea-gen/scripts/common.py
"""Shared helpers for idea-gen stage files (YAML front matter + Markdown body)."""
from pathlib import Path
import yaml

def load_stage(path):
    text = Path(path).read_text()
    if not text.startswith("---\n"):
        raise ValueError(f"{path}: missing YAML front matter")
    try:
        _, fm, body = text.split("---\n", 2)
    except ValueError:
        raise ValueError(f"{path}: unterminated YAML front matter")
    return (yaml.safe_load(fm) or {}), body.lstrip("\n")
```

**Step 4: Run test to verify it passes**

Run: `uv run --with pyyaml --with pytest pytest idea-gen/tests/test_common.py -v`
Expected: 2 passed

**Step 5: Commit**

```bash
git add idea-gen/scripts/common.py idea-gen/tests/test_common.py
git commit -m "feat(idea-gen): stage file front-matter loader"
```

---

### Task 2: Stage validator — schema per stage

**Files:**
- Create: `idea-gen/scripts/validate_stage.py`
- Test: `idea-gen/tests/test_validate_stage.py`

Required fields per stage (this table is the contract every prompt file in Tasks 5–6 must follow):

| stage | top-level | each item |
|---|---|---|
| intake | `industry`, `idea_type` ∈ {startup, automation, content}, `region`, `constraints` | — |
| check | `items` (≥1) | `id` (S#), `angle` ∈ {market, players, complaints}, `finding`, `source` (http URL) |
| diagnose | `items` (≥1) | `id` (P#), `pain`, `evidence` (non-empty list), `severity` 1–5 |
| ideas | `items` (≥1) | `id` (I#), `title`, `solves` (non-empty list of P#), `pitch` |
| judge | `items` (≥1) | `id` (I#), `scores` (all 5 criteria, int 1–5), `reasons` (all 5 criteria) |
| briefs | `items` (≥1) | `id`, `problem`, `solution`, `mvp`, `first_customers`, `risks`, `next_steps` (exactly 3) |

Criteria keys: `demand`, `competition`, `effort`, `money`, `fit`.

**Step 1: Write the failing tests**

```python
# idea-gen/tests/test_validate_stage.py
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from validate_stage import validate

CRIT = ["demand", "competition", "effort", "money", "fit"]

def test_valid_diagnose_has_no_errors():
    meta = {"stage": "diagnose", "items": [
        {"id": "P1", "pain": "Missed calls", "evidence": ["https://x.com/a"], "severity": 4}]}
    assert validate(meta) == []

def test_diagnose_missing_evidence_and_bad_severity():
    meta = {"stage": "diagnose", "items": [{"id": "P1", "pain": "x", "evidence": [], "severity": 9}]}
    errs = validate(meta)
    assert any("evidence" in e for e in errs)
    assert any("severity" in e for e in errs)

def test_unknown_stage():
    assert validate({"stage": "nope"}) == ["unknown stage: 'nope'"]

def test_intake_rejects_bad_idea_type():
    meta = {"stage": "intake", "industry": "dental", "idea_type": "crypto",
            "region": "US", "constraints": "solo"}
    assert any("idea_type" in e for e in validate(meta))

def test_check_requires_http_source():
    meta = {"stage": "check", "items": [
        {"id": "S1", "angle": "market", "finding": "f", "source": "my head"}]}
    assert any("source" in e for e in validate(meta))

def test_judge_requires_all_criteria():
    meta = {"stage": "judge", "items": [{"id": "I1",
            "scores": {"demand": 4}, "reasons": {c: "r" for c in CRIT}}]}
    errs = validate(meta)
    assert any("competition" in e for e in errs)

def test_briefs_need_three_next_steps():
    item = {"id": "I1", "problem": "p", "solution": "s", "mvp": "m",
            "first_customers": "f", "risks": "r", "next_steps": ["a", "b"]}
    assert any("next_steps" in e for e in validate({"stage": "briefs", "items": [item]}))

def test_empty_items_is_error():
    assert any("items" in e for e in validate({"stage": "ideas", "items": []}))
```

**Step 2: Run tests to verify they fail**

Run: `uv run --with pyyaml --with pytest pytest idea-gen/tests/test_validate_stage.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'validate_stage'`

**Step 3: Write minimal implementation**

```python
# idea-gen/scripts/validate_stage.py
"""Validate an idea-gen stage file. Usage: validate_stage.py <file.md>  (exit 1 on errors)"""
import re, sys
from pathlib import Path

CRITERIA = ["demand", "competition", "effort", "money", "fit"]
IDEA_TYPES = {"startup", "automation", "content"}
ANGLES = {"market", "players", "complaints"}

def _nonempty_str(v): return isinstance(v, str) and v.strip() != ""
def _score(v): return isinstance(v, int) and 1 <= v <= 5

ITEM_RULES = {
    "check": {
        "id": lambda v: isinstance(v, str) and re.fullmatch(r"S\d+", v),
        "angle": lambda v: v in ANGLES,
        "finding": _nonempty_str,
        "source": lambda v: isinstance(v, str) and v.startswith("http"),
    },
    "diagnose": {
        "id": lambda v: isinstance(v, str) and re.fullmatch(r"P\d+", v),
        "pain": _nonempty_str,
        "evidence": lambda v: isinstance(v, list) and len(v) > 0,
        "severity": _score,
    },
    "ideas": {
        "id": lambda v: isinstance(v, str) and re.fullmatch(r"I\d+", v),
        "title": _nonempty_str,
        "solves": lambda v: isinstance(v, list) and len(v) > 0
                  and all(isinstance(p, str) and re.fullmatch(r"P\d+", p) for p in v),
        "pitch": _nonempty_str,
    },
    "judge": {"id": lambda v: isinstance(v, str) and re.fullmatch(r"I\d+", v)},
    "briefs": {
        "id": _nonempty_str, "problem": _nonempty_str, "solution": _nonempty_str,
        "mvp": _nonempty_str, "first_customers": _nonempty_str, "risks": _nonempty_str,
        "next_steps": lambda v: isinstance(v, list) and len(v) == 3,
    },
}

def _validate_intake(meta):
    errs = []
    for k in ("industry", "region", "constraints"):
        if not _nonempty_str(meta.get(k)):
            errs.append(f"intake: '{k}' is required")
    if meta.get("idea_type") not in IDEA_TYPES:
        errs.append(f"intake: idea_type must be one of {sorted(IDEA_TYPES)}")
    return errs

def _validate_judge_item(i, item):
    errs = []
    for field in ("scores", "reasons"):
        d = item.get(field) or {}
        for c in CRITERIA:
            ok = _score(d.get(c)) if field == "scores" else _nonempty_str(d.get(c))
            if not ok:
                errs.append(f"judge item {i}: {field}.{c} missing or invalid")
    return errs

def validate(meta):
    stage = meta.get("stage")
    if stage == "intake":
        return _validate_intake(meta)
    if stage not in ITEM_RULES:
        return [f"unknown stage: {stage!r}"]
    items = meta.get("items")
    if not isinstance(items, list) or not items:
        return [f"{stage}: 'items' must be a non-empty list"]
    errs = []
    for i, item in enumerate(items):
        for field, rule in ITEM_RULES[stage].items():
            if not rule(item.get(field)):
                errs.append(f"{stage} item {i} ({item.get('id', '?')}): '{field}' missing or invalid")
        if stage == "judge":
            errs += _validate_judge_item(i, item)
    return errs

def main(argv):
    sys.path.insert(0, str(Path(__file__).parent))
    from common import load_stage
    path = Path(argv[1])
    meta, _ = load_stage(path)
    errs = validate(meta) + cross_check(meta, path)
    for e in errs:
        print(f"ERROR: {e}")
    print("OK" if not errs else f"{len(errs)} error(s)")
    return 1 if errs else 0

def cross_check(meta, path):
    return []  # filled in by Task 3

if __name__ == "__main__":
    sys.exit(main(sys.argv))
```

**Step 4: Run tests to verify they pass**

Run: `uv run --with pyyaml --with pytest pytest idea-gen/tests/test_validate_stage.py -v`
Expected: 8 passed

**Step 5: Commit**

```bash
git add idea-gen/scripts/validate_stage.py idea-gen/tests/test_validate_stage.py
git commit -m "feat(idea-gen): per-stage schema validator"
```

---

### Task 3: Validator — traceability cross-checks

Ideas must only solve pain points that exist in `02-diagnose.md` **and** were picked at Gate 1 (`selected: [P#...]` in its front matter). Judge items must reference real idea ids.

**Files:**
- Modify: `idea-gen/scripts/validate_stage.py` (replace the `cross_check` stub)
- Test: `idea-gen/tests/test_cross_check.py`

**Step 1: Write the failing tests**

```python
# idea-gen/tests/test_cross_check.py
import sys, pathlib, subprocess
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from validate_stage import cross_check

def write(p, text): p.write_text(text); return p

DIAG = """---
stage: diagnose
selected: [P1]
items:
  - {id: P1, pain: a, evidence: [u], severity: 3}
  - {id: P2, pain: b, evidence: [u], severity: 3}
---
"""

def test_idea_solving_unselected_pain_is_error(tmp_path):
    write(tmp_path / "02-diagnose.md", DIAG)
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P2"]}]}
    errs = cross_check(meta, tmp_path / "03-ideas.md")
    assert any("P2" in e for e in errs)

def test_idea_solving_selected_pain_ok(tmp_path):
    write(tmp_path / "02-diagnose.md", DIAG)
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P1"]}]}
    assert cross_check(meta, tmp_path / "03-ideas.md") == []

def test_judge_unknown_idea_id_is_error(tmp_path):
    write(tmp_path / "03-ideas.md", "---\nstage: ideas\nitems:\n  - {id: I1}\n---\n")
    meta = {"stage": "judge", "items": [{"id": "I9"}]}
    assert any("I9" in e for e in cross_check(meta, tmp_path / "04-judge.md"))

def test_cli_exit_code(tmp_path):
    f = write(tmp_path / "02-diagnose.md", "---\nstage: diagnose\nitems: []\n---\n")
    script = pathlib.Path(__file__).parents[1] / "scripts" / "validate_stage.py"
    r = subprocess.run([sys.executable, str(script), str(f)], capture_output=True, text=True)
    assert r.returncode == 1 and "ERROR" in r.stdout
```

**Step 2: Run tests to verify they fail**

Run: `uv run --with pyyaml --with pytest pytest idea-gen/tests/test_cross_check.py -v`
Expected: first and third tests FAIL (stub returns `[]`); `test_cli_exit_code` passes already.

**Step 3: Replace the stub**

```python
def cross_check(meta, path):
    """Check references against sibling stage files in the same run folder."""
    from common import load_stage
    run = Path(path).parent
    errs = []
    if meta.get("stage") == "ideas" and (run / "02-diagnose.md").exists():
        diag, _ = load_stage(run / "02-diagnose.md")
        allowed = set(diag.get("selected") or [i["id"] for i in diag.get("items", [])])
        for item in meta.get("items", []):
            for p in item.get("solves", []):
                if p not in allowed:
                    errs.append(f"idea {item.get('id')}: solves {p}, which was not selected at Gate 1")
    if meta.get("stage") == "judge" and (run / "03-ideas.md").exists():
        ideas, _ = load_stage(run / "03-ideas.md")
        known = {i["id"] for i in ideas.get("items", [])}
        for item in meta.get("items", []):
            if item.get("id") not in known:
                errs.append(f"judge: {item.get('id')} is not an idea in 03-ideas.md")
    return errs
```

Also add `sys.path.insert(0, str(Path(__file__).parent))` at module top (after imports) so `from common import load_stage` works when imported by tests.

**Step 4: Run all tests**

Run: `uv run --with pyyaml --with pytest pytest idea-gen/tests -v`
Expected: all passed (14)

**Step 5: Commit**

```bash
git add idea-gen/scripts/validate_stage.py idea-gen/tests/test_cross_check.py
git commit -m "feat(idea-gen): pain-point and idea traceability checks"
```

---

### Task 4: Deterministic scorer (`score.py` + `weights.yaml`)

The Judge subagent writes scores and reasons; `score.py` computes weighted totals, ranks, and writes them back into `04-judge.md` front matter plus a ranked table in the body.

**Files:**
- Create: `idea-gen/weights.yaml`
- Create: `idea-gen/scripts/score.py`
- Test: `idea-gen/tests/test_score.py`

**Step 1: Create weights**

```yaml
# idea-gen/weights.yaml — weights per idea type (each row sums to 1.0)
# effort is scored so that 5 = LOW effort (easier is better)
startup:    {demand: 0.30, competition: 0.20, effort: 0.15, money: 0.25, fit: 0.10}
automation: {demand: 0.25, competition: 0.15, effort: 0.25, money: 0.25, fit: 0.10}
content:    {demand: 0.30, competition: 0.20, effort: 0.20, money: 0.15, fit: 0.15}
```

**Step 2: Write the failing tests**

```python
# idea-gen/tests/test_score.py
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from score import weighted_total, rank, load_weights

W = {"demand": 0.5, "competition": 0.5, "effort": 0, "money": 0, "fit": 0}

def test_weighted_total():
    s = {"demand": 4, "competition": 2, "effort": 1, "money": 1, "fit": 1}
    assert weighted_total(s, W) == 3.0

def test_rank_orders_desc_and_ties_by_demand():
    items = [
        {"id": "I1", "scores": {"demand": 2, "competition": 4, "effort": 1, "money": 1, "fit": 1}},
        {"id": "I2", "scores": {"demand": 4, "competition": 2, "effort": 1, "money": 1, "fit": 1}},
        {"id": "I3", "scores": {"demand": 5, "competition": 5, "effort": 1, "money": 1, "fit": 1}},
    ]
    ranked = rank(items, W)
    assert [i["id"] for i in ranked] == ["I3", "I2", "I1"]
    assert ranked[0]["total"] == 5.0 and ranked[0]["rank"] == 1

def test_weights_file_rows_sum_to_one():
    for t, row in load_weights().items():
        assert abs(sum(row.values()) - 1.0) < 1e-9, t
```

**Step 3: Run tests to verify they fail**

Run: `uv run --with pyyaml --with pytest pytest idea-gen/tests/test_score.py -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'score'`

**Step 4: Write minimal implementation**

```python
# idea-gen/scripts/score.py
"""Rank judged ideas. Usage: score.py <run-folder>  (rewrites 04-judge.md in place)"""
import sys
from pathlib import Path
import yaml
sys.path.insert(0, str(Path(__file__).parent))
from common import load_stage

WEIGHTS = Path(__file__).parents[1] / "weights.yaml"

def load_weights():
    return yaml.safe_load(WEIGHTS.read_text())

def weighted_total(scores, weights):
    return round(sum(scores[c] * w for c, w in weights.items()), 2)

def rank(items, weights):
    for it in items:
        it["total"] = weighted_total(it["scores"], weights)
    ranked = sorted(items, key=lambda i: (-i["total"], -i["scores"]["demand"]))
    for n, it in enumerate(ranked, 1):
        it["rank"] = n
    return ranked

def main(run):
    run = Path(run)
    intake, _ = load_stage(run / "00-intake.md")
    meta, body = load_stage(run / "04-judge.md")
    meta["items"] = rank(meta["items"], load_weights()[intake["idea_type"]])
    rows = ["| Rank | Idea | Total | " + " | ".join(meta["items"][0]["scores"]) + " |",
            "|---|---|---|" + "---|" * len(meta["items"][0]["scores"])]
    for it in meta["items"]:
        rows.append(f"| {it['rank']} | {it['id']} | {it['total']} | "
                    + " | ".join(str(v) for v in it["scores"].values()) + " |")
    body = body.split("<!-- ranking -->")[0].rstrip() + "\n\n<!-- ranking -->\n" + "\n".join(rows) + "\n"
    (run / "04-judge.md").write_text("---\n" + yaml.safe_dump(meta, sort_keys=False) + "---\n" + body)
    print("\n".join(rows))

if __name__ == "__main__":
    main(sys.argv[1])
```

**Step 5: Run tests to verify they pass**

Run: `uv run --with pyyaml --with pytest pytest idea-gen/tests -v`
Expected: all passed (17)

**Step 6: Commit**

```bash
git add idea-gen/weights.yaml idea-gen/scripts/score.py idea-gen/tests/test_score.py
git commit -m "feat(idea-gen): deterministic weighted scoring and ranking"
```

---

### Task 5: Stage prompts — Check and Diagnose

Prompts are not unit-tested; they're verified by the end-to-end dry runs in Task 10. Each prompt ends with the exact output contract from Task 2.

**Files:**
- Create: `idea-gen/stages/check.md`
- Create: `idea-gen/stages/diagnose.md`

**Step 1: Write `stages/check.md`**

```markdown
# Stage 1 — Check (research subagent)

You are one of three parallel researchers. Your ANGLE is given in the task: `market`, `players`, or `complaints`.
Read `00-intake.md` in the run folder for industry, region, idea type, and constraints.

## What to find, by angle
- **market**: size/growth, recent shifts (regulation, tech, labor, pricing), where money is moving. Prefer sources < 2 years old.
- **players**: notable incumbents and newcomers, what they charge, what they're known for, obvious gaps between them.
- **complaints**: real frustrations from operators AND their customers. Search Reddit (`site:reddit.com <industry> frustrating|hate|nightmare|wish`), 1–3★ reviews (G2, Capterra, Google, Trustpilot), industry forums, job posts that reveal manual work.

## Rules
- Use WebSearch (and page reads where needed). 6–12 findings. Every finding needs a real URL you actually saw.
- Quote or paraphrase specifically ("owners say no-shows cost ~$200/slot"), never generic ("the industry faces challenges").
- If you find fewer than 5 sourced findings, say so plainly in the body under `## Coverage warning`.

## Output
Return ONLY a YAML block (the orchestrator merges the three angles into `01-check.md`):

    - id: S1            # orchestrator renumbers across angles
      angle: <your angle>
      finding: "<one specific sentence>"
      source: "https://..."
```

**Step 2: Write `stages/diagnose.md`**

```markdown
# Stage 2 — Diagnose

Input: `00-intake.md`, `01-check.md`. Output: write `02-diagnose.md`.

Turn the research into **8–15 distinct pain points**. A pain point is a specific, recurring problem someone would pay or change behaviour to fix.

## Rules
- Cluster findings; each pain point cites 1+ `S#` ids or URLs from `01-check.md` in `evidence`. No evidence → don't include it.
- `severity` 1–5: 5 = costs real money/time daily and people complain loudly; 1 = mild annoyance.
- Note who feels it (owner, staff, end customer) in the body.
- Do NOT propose solutions here.

## Output file format

    ---
    stage: diagnose
    industry: <from intake>
    idea_type: <from intake>
    items:
      - id: P1
        pain: "<specific problem>"
        evidence: ["S3", "S7"]
        severity: 4
    ---
    # Pain points — <industry>
    (A short table: id | pain | who feels it | severity | evidence)
```

**Step 3: Commit**

```bash
git add idea-gen/stages/check.md idea-gen/stages/diagnose.md
git commit -m "feat(idea-gen): check and diagnose stage prompts"
```

---

### Task 6: Stage prompts — Ideate, Judge, Refine

**Files:**
- Create: `idea-gen/stages/ideate.md`
- Create: `idea-gen/stages/judge.md`
- Create: `idea-gen/stages/refine.md`

**Step 1: Write `stages/ideate.md`**

```markdown
# Stage 3 — Ideate

Input: `00-intake.md`, `02-diagnose.md` (only pain points listed in its `selected` field). Output: `03-ideas.md`.

Generate **15–25 ideas**. Go wide first: obvious, adjacent, and weird. Don't self-censor — Judge filters later.

## Shape by idea_type
- **startup**: a product or company. Say who pays, and the core mechanism.
- **automation**: a sellable AI/automation workflow for businesses in this industry. Name trigger → steps → outcome, and the tools (n8n, Claude, CRM, phone/SMS, etc.).
- **content**: a content asset or campaign aimed at this industry (lead magnet, series, tool, newsletter). Name the format and the hook.

## Rules
- Every idea has `solves:` with 1+ selected `P#`. Ideas that solve nothing selected are not allowed.
- At least one idea per selected pain point.
- Respect constraints from intake (budget/skills/time) — but include 2–3 "stretch" ideas flagged `stretch: true`.

## Output file format

    ---
    stage: ideas
    items:
      - id: I1
        title: "<short name>"
        solves: ["P2"]
        pitch: "<2 sentences: what it is + why it works for that pain>"
        stretch: false
    ---
    # Ideas — <industry>
```

**Step 2: Write `stages/judge.md`**

```markdown
# Stage 4 — Judge

You did NOT write these ideas. Be a skeptical investor/operator. Input: `00-intake.md`, `02-diagnose.md`, `03-ideas.md`. Output: `04-judge.md`.

## Criteria (score each 1–5, integers only)
| key | meaning | 5 means |
|---|---|---|
| demand | evidence people want this, from the cited pain points' evidence | strong, repeated, sourced demand |
| competition | how open the gap is | few/weak alternatives |
| effort | how easy to build/launch for THIS user's constraints | very LOW effort |
| money | startup: market size · automation: value per client · content: lead/reach potential | large |
| fit | match with intake constraints and skills | perfect fit |

## Rules
- For each criterion write the **reason first**, then the score. Reasons must point at evidence (`P#`, `S#`) where possible.
- Use the full range. If more than half your scores for a criterion are the same number, reconsider.
- Do NOT compute totals or rank — `score.py` does that.

## Output file format

    ---
    stage: judge
    items:
      - id: I1
        reasons: {demand: "...", competition: "...", effort: "...", money: "...", fit: "..."}
        scores:  {demand: 4, competition: 3, effort: 5, money: 3, fit: 4}
    ---
    # Judgement — <industry>
    (one paragraph per idea; ranking table is appended by score.py)
```

**Step 3: Write `stages/refine.md`**

```markdown
# Stage 5 — Refine

Input: all prior files; `04-judge.md` front matter has `selected: [I#...]` from Gate 2. Output: `05-briefs.md`, one brief per selected idea.

You may run 1–3 targeted WebSearches per idea to sharpen first customers or competitors.

## Each brief
- **problem**: the pain, with its strongest evidence quoted/linked
- **solution**: what it is, concretely
- **mvp**: smallest version testable in ≤ 2 weeks, given intake constraints
- **first_customers**: who exactly, where to find the first 10
- **risks**: top 2–3 and how to de-risk
- **next_steps**: exactly 3 actions for this week

## Output file format

    ---
    stage: briefs
    items:
      - id: I4
        problem: "..."
        solution: "..."
        mvp: "..."
        first_customers: "..."
        risks: "..."
        next_steps: ["...", "...", "..."]
    ---
    # Idea briefs — <industry>
    (one readable section per brief)
```

**Step 4: Commit**

```bash
git add idea-gen/stages/
git commit -m "feat(idea-gen): ideate, judge and refine stage prompts"
```

---

### Task 7: Report template

**Files:**
- Create: `idea-gen/templates/report.html`

**Step 1: Before writing, read the claude-artifacts guidance**

Call `guide` with `topic: "pages"` and `topic: "design"` and follow its rules for the page (self-contained HTML, no external fetches unless allowed).

**Step 2: Write the template**

A single self-contained HTML file with placeholder markers the orchestrator fills: `{{INDUSTRY}}`, `{{IDEA_TYPE}}`, `{{DATE}}`, `{{PAIN_TABLE}}`, `{{RANKING_TABLE}}`, `{{BRIEFS}}`, `{{SOURCES}}`. Sections in order: header (industry, type, date) → top briefs as cards → ranking table → pain points with evidence → sources list. Clean typography, light/dark via `prefers-color-scheme`, no JS required.

**Step 3: Commit**

```bash
git add idea-gen/templates/report.html
git commit -m "feat(idea-gen): report page template"
```

---

### Task 8: Orchestrator `SKILL.md`

**Files:**
- Create: `idea-gen/SKILL.md`

**Step 1: Write the orchestrator**

```markdown
---
name: idea-gen
description: Generate evidence-backed ideas for an industry through staged research → diagnose → ideate → judge → refine, with two human gates. Use when the user runs /idea-gen or asks to generate startup, AI-automation, or content ideas for an industry.
---

# Idea Generator

`SKILL_DIR` = the folder containing this file. Scripts run as:
`uv run --with pyyaml python $SKILL_DIR/scripts/<script>.py ...`

## Arguments
`/idea-gen "<industry>" [--type startup|automation|content] [--resume <run-folder>] [--rerun <stage>]`

## Run folder
`./runs/YYYY-MM-DD-<industry-slug>/`. **If a stage file already exists, skip that stage** (that's how resume works). `--rerun <stage>` deletes that stage's file and every later one, then continues.

## After every stage
Run `validate_stage.py <file>`. On errors: send the errors back to the same stage once and ask it to fix the file. If it still fails, show the errors to the user and stop.

## Stages

**0 Intake.** Ask (AskUserQuestion, one at a time, skip any given in args): idea type, region, constraints (budget / skills / time). Write `00-intake.md` with `stage: intake`.

**1 Check.** Launch 3 Agent subagents IN PARALLEL (one message), each given `stages/check.md`, the run folder path, and its angle (`market`, `players`, `complaints`). Merge their YAML into `01-check.md` (`stage: check`), renumbering ids S1..Sn. If total findings < 5, tell the user and ask: broaden the industry, or continue.

**2 Diagnose.** One subagent with `stages/diagnose.md` → `02-diagnose.md`.

**GATE 1.** Show the pain point table. AskUserQuestion (multiSelect) — the user picks pain points (top severities are recommended). Write their choice into `02-diagnose.md` front matter as `selected: [P#...]`.

**3 Ideate.** One subagent with `stages/ideate.md` → `03-ideas.md`.

**4 Judge.** A NEW subagent (fresh context) with `stages/judge.md` → `04-judge.md`. Then run `score.py <run-folder>` to compute totals and the ranking.

**GATE 2.** Show the ranking table. AskUserQuestion (multiSelect, top 3 pre-recommended). Write `selected: [I#...]` into `04-judge.md` front matter.

**5 Refine.** One subagent with `stages/refine.md` → `05-briefs.md`.

**6 Report.** Fill `templates/report.html` from the run files and publish it as a private artifact (read the claude-artifacts `guide` pages topic first). Give the user the link and the run folder path.

## Rules
- Findings go in files, not chat; in chat give a one-line status per stage.
- Never invent sources. Never let the orchestrator do Judge's scoring.
```

**Step 2: Commit**

```bash
git add idea-gen/SKILL.md
git commit -m "feat(idea-gen): orchestrator skill"
```

---

### Task 9: Install the skill

**Step 1: Ask the user before writing to `~/.claude/skills`** (persistent config change). On yes:

```bash
ln -s "$PWD/idea-gen" ~/.claude/skills/idea-gen
ls -la ~/.claude/skills/idea-gen/SKILL.md
```

Expected: the symlink resolves to this repo's `idea-gen/SKILL.md`.

**Step 2:** Start a new Claude Code session (skills load at session start) and confirm `/idea-gen` is listed.

---

### Task 10: End-to-end dry runs

**Step 1: Run 1** — `/idea-gen "dental clinics" --type automation`, region US, constraints "solo builder, n8n + Claude, ~20 hrs/week". Pass both gates with the recommended picks.

**Step 2: Run 2** — `/idea-gen "indie coffee roasters" --type startup`, region US, constraints "$5k budget, no coding team".

**Step 3: Check each run against the acceptance list**
- [ ] `01-check.md` has ≥ 5 findings with real, distinct URLs (open 3 at random)
- [ ] every pain point has evidence; every idea's `solves` is a selected `P#` (validator passed)
- [ ] score spread: totals are not all within 0.5 of each other
- [ ] briefs are specific (named customer segments, concrete MVP), 3 next steps each
- [ ] report artifact renders and links work
- [ ] `--rerun judge` on run 1 regenerates only `04-judge.md` and `05-briefs.md`

**Step 4: Fix any prompt weaknesses found, re-run the affected stage with `--rerun`, then commit**

```bash
git add idea-gen/
git commit -m "fix(idea-gen): prompt tuning from dry runs"
```
