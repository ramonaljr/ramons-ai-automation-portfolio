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
