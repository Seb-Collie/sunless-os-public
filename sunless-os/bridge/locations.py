"""Stable project storage identity, independent of the synced compatibility link."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LOGICAL = ROOT / '.sunless'
LOCATION = ROOT / '.sunless-location.json'
DURABLE = Path.home() / 'Library/Application Support/Sunless OS/stores' / hashlib.sha256(str(ROOT).encode()).hexdigest()[:16]


def live_store():
    if LOCATION.exists():
        info = json.loads(LOCATION.read_text())
        if info.get('version') != 1 or info.get('store') != str(DURABLE):
            raise ValueError('Invalid ledger location; refusing to create another store')
        if not DURABLE.is_dir():
            raise ValueError('The relocated ledger is unavailable; refusing to start an empty store')
        return DURABLE
    return DURABLE if DURABLE.is_dir() else LOGICAL


def canonical_store(directory):
    path = Path(directory).absolute()
    if path in (LOGICAL, DURABLE):
        return live_store()
    return path
