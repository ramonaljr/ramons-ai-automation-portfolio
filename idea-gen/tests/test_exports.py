import sys, pathlib, yaml
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
from exports import main
from test_spec import spec

def _run(tmp_path, bad_spec=False):
    good = spec()
    bad = spec(); bad["steps"][0]["kind"] = "teleport"
    design = {"stage": "design", "automations": [{"id": "A1", "spec": bad if bad_spec else good}, {"id": "A2", "spec": good}]}
    (tmp_path / "04-design.md").write_text("---\n" + yaml.safe_dump(design) + "---\nbody\n")
    (tmp_path / "05-impact.md").write_text("---\nstage: impact\nselected: [A1]\n---\nbody\n")

def test_exports_selected_only(tmp_path):
    _run(tmp_path)
    assert main(["exports.py", str(tmp_path)]) == 0
    names = sorted(p.name for p in (tmp_path / "exports").iterdir())
    assert names == [".done", "A1.checklist.md", "A1.make.json", "A1.n8n.json", "A1.zapier.json"]

def test_broken_spec_writes_errors(tmp_path):
    _run(tmp_path, bad_spec=True)
    assert main(["exports.py", str(tmp_path)]) == 0
    names = sorted(p.name for p in (tmp_path / "exports").iterdir())
    assert names == [".done", "A1.make.error", "A1.n8n.error", "A1.zapier.error"]
    assert "teleport" in (tmp_path / "exports" / "A1.n8n.error").read_text()

def test_missing_inputs(tmp_path, capsys):
    assert main(["exports.py", str(tmp_path)]) == 1
    assert "ERROR:" in capsys.readouterr().out


def test_converter_failure_writes_error_and_cleans_stale_files(tmp_path, monkeypatch):
    import exports
    _run(tmp_path)
    (tmp_path / "exports").mkdir()
    (tmp_path / "exports" / "A1.make.error").write_text("stale")
    (tmp_path / "exports" / "A1.zapier.json").write_text("stale")
    def boom(spec):
        raise RuntimeError("boom")
    monkeypatch.setattr(exports, "CONVERTERS", [("n8n", exports.to_n8n, exports.validate_n8n), ("make", boom, exports.validate_make), ("zapier", exports.to_zapier, exports.validate_zapier)])
    assert main(["exports.py", str(tmp_path)]) == 0
    names = sorted(p.name for p in (tmp_path / "exports").iterdir())
    assert names == [".done", "A1.checklist.md", "A1.make.error", "A1.n8n.json", "A1.zapier.json"]
    assert "boom" in (tmp_path / "exports" / "A1.make.error").read_text()
    assert "stale" not in (tmp_path / "exports" / "A1.zapier.json").read_text()


def test_checklist_lists_fill_ins_credentials_and_webhook(tmp_path):
    _run(tmp_path)
    assert main(["exports.py", str(tmp_path)]) == 0
    text = (tmp_path / "exports" / "A1.checklist.md").read_text()
    assert text.startswith("# n8n setup checklist: A1:")
    assert "`Page plumber`, field `from`" in text and "`Page plumber`, field `to`" in text
    assert "modelId" in text and "Claude model to use" in text
    assert "Anthropic API (anthropicApi)" in text and "Twilio API (twilioApi)" in text
    assert "/webhook/missed-call" in text


def test_checklist_removed_when_spec_breaks_and_only_exports_dir_is_written(tmp_path):
    _run(tmp_path)
    main(["exports.py", str(tmp_path)])
    before = {p.name for p in tmp_path.iterdir()}
    _run(tmp_path, bad_spec=True)
    main(["exports.py", str(tmp_path)])
    assert not (tmp_path / "exports" / "A1.checklist.md").exists()
    assert {p.name for p in tmp_path.iterdir()} == before  # nothing outside exports/
