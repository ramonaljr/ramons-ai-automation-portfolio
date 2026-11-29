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
