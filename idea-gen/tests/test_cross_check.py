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

def test_sibling_item_missing_id_does_not_crash(tmp_path):
    write(tmp_path / "02-diagnose.md",
          "---\nstage: diagnose\nselected: [P2, 7, null]\nitems:\n  - {pain: a}\n  - {id: P2}\n  - oops\n---\n")
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P2"]}]}
    assert cross_check(meta, tmp_path / "03-ideas.md") == []

GATE1_ERR = "sibling file 02-diagnose.md has no 'selected' (Gate 1 not done; not your file)"

def test_ideas_selected_not_a_list_is_gate1_error(tmp_path):
    write(tmp_path / "02-diagnose.md",
          "---\nstage: diagnose\nselected: P1\nitems:\n  - {id: P2}\n---\n")
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P2"]}]}
    assert cross_check(meta, tmp_path / "03-ideas.md") == [GATE1_ERR]

def test_ideas_selected_missing_is_gate1_error(tmp_path):
    write(tmp_path / "02-diagnose.md", "---\nstage: diagnose\nitems:\n  - {id: P2}\n---\n")
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P2"]}]}
    assert cross_check(meta, tmp_path / "03-ideas.md") == [GATE1_ERR]

def test_ideas_selected_empty_list_is_gate1_error(tmp_path):
    write(tmp_path / "02-diagnose.md", "---\nstage: diagnose\nselected: []\nitems:\n  - {id: P2}\n---\n")
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P2"]}]}
    assert cross_check(meta, tmp_path / "03-ideas.md") == [GATE1_ERR]

def test_ideas_selected_with_non_string_entries_does_not_crash(tmp_path):
    write(tmp_path / "02-diagnose.md",
          "---\nstage: diagnose\nselected: [[P1], {a: b}, 3]\nitems:\n  - {id: P1}\n---\n")
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P1", {"x": 1}]}]}
    errs = cross_check(meta, tmp_path / "03-ideas.md")
    assert len(errs) == 2 and all("not selected at Gate 1" in e for e in errs)

def test_malformed_diagnose_sibling_reported(tmp_path):
    write(tmp_path / "02-diagnose.md", "---\nstage: [oops\n---\n")
    meta = {"stage": "ideas", "items": [{"id": "I1", "solves": ["P1"]}]}
    errs = cross_check(meta, tmp_path / "03-ideas.md")
    assert len(errs) == 1
    assert errs[0].startswith("sibling file 02-diagnose.md is invalid (not your file): ")

def test_malformed_ideas_sibling_names_correct_file(tmp_path):
    write(tmp_path / "03-ideas.md", "---\n- a\n---\n")
    meta = {"stage": "judge", "items": [{"id": "I1"}]}
    errs = cross_check(meta, tmp_path / "04-judge.md")
    assert len(errs) == 1
    assert errs[0].startswith("sibling file 03-ideas.md is invalid (not your file): ")

def test_judge_unscored_idea_is_error(tmp_path):
    write(tmp_path / "03-ideas.md", "---\nstage: ideas\nitems:\n  - {id: I1}\n  - {id: I2}\n---\n")
    meta = {"stage": "judge", "items": [{"id": "I1"}]}
    assert cross_check(meta, tmp_path / "04-judge.md") == ["judge: idea I2 was not scored"]


# ---- briefs vs Gate 2 ----
def judge(tmp_path, body="selected: [I1, I2]"):
    return write(tmp_path / "04-judge.md", f"---\nstage: judge\n{body}\nitems:\n  - {{id: I1}}\n---\n")

def briefs(*ids): return {"stage": "briefs", "items": [{"id": i} for i in ids]}

def test_briefs_matching_selected_ok(tmp_path):
    judge(tmp_path)
    assert cross_check(briefs("I2", "I1"), tmp_path / "05-briefs.md") == []

def test_briefs_missing_brief_for_selected(tmp_path):
    judge(tmp_path)
    assert cross_check(briefs("I1"), tmp_path / "05-briefs.md") == ["briefs: selected idea I2 has no brief"]

def test_briefs_extra_brief_not_selected(tmp_path):
    judge(tmp_path)
    assert cross_check(briefs("I1", "I2", "I3"), tmp_path / "05-briefs.md") == ["briefs: I3 was not selected at Gate 2"]

def test_briefs_no_judge_file_is_skipped(tmp_path):
    assert cross_check(briefs("I1"), tmp_path / "05-briefs.md") == []

def test_briefs_judge_without_selected(tmp_path):
    judge(tmp_path, "")
    assert cross_check(briefs("I1"), tmp_path / "05-briefs.md") == [
        "sibling file 04-judge.md has no 'selected' (Gate 2 not done; not your file)"]

def test_briefs_judge_selected_not_a_list(tmp_path):
    judge(tmp_path, "selected: I1")
    assert cross_check(briefs("I1"), tmp_path / "05-briefs.md") == [
        "sibling file 04-judge.md has no 'selected' (Gate 2 not done; not your file)"]

def test_briefs_malformed_judge_reported(tmp_path):
    write(tmp_path / "04-judge.md", "---\nstage: [oops\n---\n")
    errs = cross_check(briefs("I1"), tmp_path / "05-briefs.md")
    assert len(errs) == 1 and errs[0].startswith("sibling file 04-judge.md is invalid (not your file): ")

def test_briefs_junk_entries_do_not_crash(tmp_path):
    judge(tmp_path, "selected: [I1, [x], {a: b}, 5]")
    meta = {"stage": "briefs", "items": [{"id": "I1"}, {"id": ["I1"]}, {}, "oops"]}
    assert cross_check(meta, tmp_path / "05-briefs.md") == []

def test_briefs_items_not_a_list_does_not_crash(tmp_path):
    judge(tmp_path)
    errs = cross_check({"stage": "briefs", "items": "x"}, tmp_path / "05-briefs.md")
    assert sorted(errs) == ["briefs: selected idea I1 has no brief", "briefs: selected idea I2 has no brief"]

# ---- diagnose evidence vs 01-check ----
CHECK = "---\nstage: check\nitems:\n  - {id: S1}\n  - {id: S2}\n  - oops\n---\n"

def diag(*evidence): return {"stage": "diagnose", "items": [{"id": "P1", "evidence": list(evidence)}]}

def test_diagnose_evidence_known_ids_ok(tmp_path):
    write(tmp_path / "01-check.md", CHECK)
    assert cross_check(diag("S1", "S2"), tmp_path / "02-diagnose.md") == []

def test_diagnose_evidence_unknown_id(tmp_path):
    write(tmp_path / "01-check.md", CHECK)
    assert cross_check(diag("S1", "S9"), tmp_path / "02-diagnose.md") == [
        "diagnose P1: evidence S9 is not a finding in 01-check.md"]

def test_diagnose_evidence_urls_rejected(tmp_path):
    write(tmp_path / "01-check.md", CHECK)
    errs = cross_check(diag("https://x.example/a", "http://y.example"), tmp_path / "02-diagnose.md")
    assert len(errs) == 2 and all("is not a finding in 01-check.md" in e for e in errs)

def test_diagnose_no_check_file_is_skipped(tmp_path):
    assert cross_check(diag("S9"), tmp_path / "02-diagnose.md") == []

def test_diagnose_malformed_check_reported(tmp_path):
    write(tmp_path / "01-check.md", "---\nstage: [oops\n---\n")
    errs = cross_check(diag("S1"), tmp_path / "02-diagnose.md")
    assert len(errs) == 1 and errs[0].startswith("sibling file 01-check.md is invalid (not your file): ")

def test_diagnose_junk_evidence_does_not_crash(tmp_path):
    write(tmp_path / "01-check.md", CHECK)
    meta = {"stage": "diagnose", "items": [
        {"id": "P1", "evidence": ["S1", 7, None, ["S1"], {"a": 1}]},
        {"id": "P2", "evidence": "S9"}, {"id": "P3"}, "oops"]}
    errs = cross_check(meta, tmp_path / "02-diagnose.md")
    assert len(errs) == 4 and all(e.startswith("diagnose P1: evidence ") for e in errs)
