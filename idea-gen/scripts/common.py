# idea-gen/scripts/common.py
"""Shared helpers for idea-gen stage files (YAML front matter + Markdown body)."""
from pathlib import Path
import yaml

CRITERIA = ["demand", "competition", "effort", "money", "fit"]

def load_stage(path):
    text = Path(path).read_text(encoding="utf-8")
    if not text.startswith("---\n"):
        raise ValueError(f"{path}: missing YAML front matter")
    try:
        _, fm, body = text.split("---\n", 2)
    except ValueError:
        raise ValueError(f"{path}: unterminated YAML front matter")
    try:
        meta = yaml.safe_load(fm)
    except yaml.YAMLError as e:
        msg = " ".join(str(e).split())[:120]
        raise ValueError(f"{path}: invalid YAML front matter: {msg}")
    if meta is None:
        meta = {}
    if not isinstance(meta, dict):
        raise ValueError(f"{path}: front matter must be a mapping")
    return meta, body.lstrip("\n")
