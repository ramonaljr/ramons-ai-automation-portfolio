import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from common import load_stage
from validate_stage import validate
from merge_check import merge, main

def _f(i, angle):
    return f'- id: S{i}\n  angle: {angle}\n  finding: "finding {angle} {i}"\n  source: "https://ex.com/{angle}/{i}"\n'

def _intake(run):
    (run / "00-intake.md").write_text('---\nstage: intake\nindustry: "Pet care"\nidea_type: startup\nregion: US\nconstraints: none\n---\n')

def test_merges_renumbers_and_validates(tmp_path):
    _intake(tmp_path)
    (tmp_path / "check-market.yaml").write_text(_f(1, "market") + _f(2, "market"))
    (tmp_path / "check-players.yaml").write_text("```yaml\n" + _f(1, "players") + "```\n")
    (tmp_path / "check-complaints.yaml").write_text("# COVERAGE WARNING: complaints found only 1 sourced findings\n" + _f(1, "complaints"))
    n, warns = merge(tmp_path)
    assert n == 4 and warns == ["complaints: complaints found only 1 sourced findings"]
    meta, body = load_stage(tmp_path / "01-check.md")
    assert [i["id"] for i in meta["items"]] == ["S1", "S2", "S3", "S4"]
    assert [i["angle"] for i in meta["items"]] == ["market", "market", "players", "complaints"]
    assert meta["industry"] == "Pet care" and validate(meta) == []
    assert body.startswith("# Research — Pet care") and "## Coverage warning" in body
    assert not list(tmp_path.glob("check-*.yaml"))  # raw files moved out of the run folder
    assert len(list((tmp_path / "raw").glob("check-*.yaml"))) == 3

def test_missing_or_bad_file_is_an_error(tmp_path, capsys):
    _intake(tmp_path)
    (tmp_path / "check-market.yaml").write_text(_f(1, "market"))
    (tmp_path / "check-players.yaml").write_text("not: [a list")
    assert main(["merge_check.py", str(tmp_path)]) == 1
    out = capsys.readouterr().out
    assert "ERROR:" in out and not (tmp_path / "01-check.md").exists()


# ---- outcome research: generalised angles / stage / output name ----
import shutil
import pytest
from merge_check import OUTCOME_ANGLES

OUTCOME_FIXTURE = pathlib.Path(__file__).parent / "fixtures" / "outcome"

def _outcome_run(tmp_path):
    run = tmp_path / "run"
    run.mkdir()
    for name in ["00-intake.md"] + [f"research-{a}.yaml" for a in OUTCOME_ANGLES]:
        shutil.copy(OUTCOME_FIXTURE / name, run / name)
    return run

def test_outcome_angles_constant():
    assert OUTCOME_ANGLES == ["process", "tools", "failures", "benchmarks"]

def test_merge_outcome_angles_writes_01_research(tmp_path):
    run = _outcome_run(tmp_path)
    n, warns = merge(run, angles=OUTCOME_ANGLES, stage="research", name_key="business")
    meta, body = load_stage(run / "01-research.md")
    assert not (run / "01-check.md").exists()
    assert meta["stage"] == "research" and meta["business"] == "Hollis Plumbing & Drain" and "industry" not in meta
    assert [i["id"] for i in meta["items"]] == [f"S{k}" for k in range(1, n + 1)] and n == 22 and warns == []
    assert [i["angle"] for i in meta["items"]][:2] == ["process", "process"]
    assert {i["angle"] for i in meta["items"]} == set(OUTCOME_ANGLES)
    assert body.startswith("# Research — Hollis Plumbing & Drain")
    assert validate(meta, run / "01-research.md") == []
    assert not list(run.glob("research-*.yaml")) and len(list((run / "raw").glob("research-*.yaml"))) == 4

def test_merged_fixture_matches_fresh_merge(tmp_path):
    run = _outcome_run(tmp_path)
    merge(run, angles=OUTCOME_ANGLES, stage="research", name_key="business")
    assert (run / "01-research.md").read_text() == (OUTCOME_FIXTURE / "01-research.md").read_text()

def test_cli_research_flags(tmp_path, capsys):
    run = _outcome_run(tmp_path)
    assert main(["merge_check.py", str(run), "--stage", "research"]) == 0
    assert "22 findings" in capsys.readouterr().out
    assert (run / "01-research.md").exists()

def test_cli_custom_angles_and_out(tmp_path, capsys):
    _intake(tmp_path)
    (tmp_path / "check-a.yaml").write_text(_f(1, "a"))
    (tmp_path / "check-b.yaml").write_text(_f(1, "b"))
    assert main(["merge_check.py", str(tmp_path), "--angles", "a,b", "--out", "merged.md"]) == 0
    assert load_stage(tmp_path / "merged.md")[0]["stage"] == "check"
    assert not (tmp_path / "01-check.md").exists()

def test_cli_bad_flags(tmp_path, capsys):
    assert main(["merge_check.py", str(tmp_path), "--bogus"]) == 1
    assert main(["merge_check.py", str(tmp_path), "--angles"]) == 1

def test_outcome_missing_angle_file(tmp_path):
    run = _outcome_run(tmp_path)
    (run / "research-tools.yaml").unlink()
    with pytest.raises(ValueError, match="research-tools.yaml"):
        merge(run, angles=OUTCOME_ANGLES, stage="research", name_key="business")

def test_default_merge_is_unchanged_by_the_new_parameters(tmp_path):
    _intake(tmp_path)
    for a in ("market", "players", "complaints"):
        (tmp_path / f"check-{a}.yaml").write_text(_f(1, a))
    merge(tmp_path)
    assert (tmp_path / "01-check.md").read_text() == (
        "---\nstage: check\nindustry: Pet care\nitems:\n"
        + "".join(f"- id: S{n}\n  angle: {a}\n  finding: finding {a} 1\n  source: https://ex.com/{a}/1\n"
                  for n, a in enumerate(("market", "players", "complaints"), 1))
        + "---\n\n# Research — Pet care\n\n"
        + "".join(f"- **S{n}** ({a}): finding {a} 1 — https://ex.com/{a}/1\n"
                  for n, a in enumerate(("market", "players", "complaints"), 1)))


def test_merge_includes_supplemental_angle_files(tmp_path):
    _intake(tmp_path)
    for a in ("market", "players", "complaints"):
        (tmp_path / f"check-{a}.yaml").write_text(_f(1, a))
    (tmp_path / "check-complaints-add.yaml").write_text(_f(2, "complaints"))
    n, _ = merge(tmp_path)
    assert n == 4
    assert (tmp_path / "raw" / "check-complaints-add.yaml").exists()
    assert not (tmp_path / "check-complaints-add.yaml").exists()
