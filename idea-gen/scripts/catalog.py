from pathlib import Path
import yaml

CATALOG_PATH = Path(__file__).resolve().parents[1] / "catalog" / "steps.yaml"


def load_catalog():
    return yaml.safe_load(CATALOG_PATH.read_text(encoding="utf-8"))
