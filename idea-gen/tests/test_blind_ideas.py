import sys, pathlib, yaml
sys.path.insert(0, str(pathlib.Path(__file__).parents[1] / "scripts"))
import blind_ideas, score
from blind_ideas import main, trim_pitch, blind
from common import load_stage

def ideas(n=8):
    return [{"id": f"I{k}", "title": f"Idea {k}", "solves": ["P1"], "seed": k == 1, "stretch": k == 5,
             "pitch": f"First sentence {k}. Second sentence here. Third sentence that must go. Fourth."} for k in range(1, n + 1)]

def write_run(root, name="2026-11-30-acme", n=8):
    run = root / name; run.mkdir()
    (run / "00-intake.md").write_text("---\nstage: intake\nidea_type: startup\n---\n")
    (run / "03-ideas.md").write_text("---\n" + yaml.safe_dump({"stage": "ideas", "items": ideas(n)}) + "---\n# Ideas\n")
    return run

def test_flags_dropped_pitch_trimmed_ids_kept(tmp_path):
    run = write_run(tmp_path)
    assert main(["blind_ideas.py", str(run)]) == 0
    text = (run / "judge-input.yaml").read_text()
    assert "seed" not in text and "stretch" not in text
    items = yaml.safe_load(text)["items"]
    assert sorted(i["id"] for i in items) == sorted(f"I{k}" for k in range(1, 9))
    assert all(set(i) == {"id", "title", "solves", "pitch"} for i in items)
    assert all(i["pitch"].endswith("Second sentence here.") for i in items)

def test_shuffle_is_deterministic_per_run_name_and_actually_shuffles(tmp_path):
    a = write_run(tmp_path, "run-a")
    first = [i["id"] for i in yaml.safe_load((blind_ideas.write_blinded(a)).read_text())["items"]]
    second = [i["id"] for i in yaml.safe_load((blind_ideas.write_blinded(a)).read_text())["items"]]
    assert first == second
    assert first != [f"I{k}" for k in range(1, 9)]
    other = [i["id"] for i in blind(ideas(), "run-b")]
    assert other != first

def test_trim_pitch():
    assert trim_pitch("One. Two! Three?") == "One. Two!"
    assert trim_pitch("  no\n  breaks   here ") == "no breaks here"
    long = trim_pitch("word " * 200)
    assert len(long) <= 245 and long.endswith("...")
    assert trim_pitch(None) == ""

def test_errors(tmp_path, capsys):
    assert main(["blind_ideas.py", str(tmp_path)]) == 1
    assert "ERROR:" in capsys.readouterr().out
    assert main(["blind_ideas.py"]) == 1

def test_score_maps_ids_back_from_shuffled_order(tmp_path):
    run = write_run(tmp_path, n=4)
    blinded = [i["id"] for i in yaml.safe_load(blind_ideas.write_blinded(run).read_text())["items"]]
    scores = {"I1": 2, "I2": 5, "I3": 3, "I4": 4}  # judge writes in blinded order
    items = [{"id": i, "reasons": {c: "r" for c in score.CRITERIA},
              "scores": {c: scores[i] for c in score.CRITERIA}} for i in blinded]
    (run / "04-judge.md").write_text("---\n" + yaml.safe_dump({"stage": "judge", "items": items}) + "---\n# Judgement\n")
    score.main(str(run))
    meta, _ = load_stage(run / "04-judge.md")
    assert [(i["id"], i["rank"]) for i in meta["items"]] == [("I2", 1), ("I4", 2), ("I3", 3), ("I1", 4)]
    from validate_stage import validate, cross_check
    assert validate(meta, run / "04-judge.md") == [] and cross_check(meta, run / "04-judge.md") == []


def test_mode_idea_remaps_ids_strips_seed_and_unblinds(tmp_path):
    run = tmp_path / "2026-12-06-dental-bot"
    run.mkdir()
    (run / "00-intake.md").write_text("---\nstage: intake\nindustry: Dental\nidea_type: startup\nmode: idea\nseed: My secret bot\nregion: US\nconstraints: solo\npipeline: business\n---\n")
    (run / "03-ideas.md").write_text("---\nstage: ideas\nitems:\n"
        + "".join(f"  - id: I{n}\n    title: T{n}\n    solves: [P1]\n    pitch: Pitch {n}.\n" for n in range(1, 5)) + "---\n")
    map_file = tmp_path / "state" / "blind-map.json"
    blind_ideas.write_blinded(run, map_path=map_file)
    intake_text = (run / "judge-intake.yaml").read_text()
    assert "seed" not in intake_text and "mode" not in intake_text and "Dental" in intake_text
    blinded = yaml.safe_load((run / "judge-input.yaml").read_text())["items"]
    assert [i["id"] for i in blinded] == ["C1", "C2", "C3", "C4"]
    j_items = [{"id": i["id"], "reasons": {c: f"for {i['id']}" for c in score.CRITERIA},
                "scores": {c: 3 for c in score.CRITERIA}} for i in blinded]
    (run / "04-judge.md").write_text("---\n" + yaml.safe_dump({"stage": "judge", "items": j_items}) + "---\nJudged C1.\n")
    blind_ideas.unblind_judge(run, map_file)
    meta, body = load_stage(run / "04-judge.md")
    assert sorted(i["id"] for i in meta["items"]) == ["I1", "I2", "I3", "I4"]
    assert "C1" not in body
