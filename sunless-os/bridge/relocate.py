#!/usr/bin/env python3
"""Move a ledger out of a synced project without a missing-path interval (macOS)."""
import argparse
import ctypes
import fcntl
import hashlib
import json
import os
from pathlib import Path
import sys

from storage import sync_directory, atomic
from locations import ROOT, LOGICAL, DURABLE, LOCATION


def relocate(source, destination):
    source, destination = Path(source).absolute(), Path(destination).absolute()
    if source.is_symlink():
        if source.resolve() != destination:
            raise ValueError('Existing ledger link points somewhere else')
        if source == LOGICAL and destination == DURABLE:
            atomic(LOCATION, json.dumps({'version': 1, 'store': str(destination)}).encode())
        return {'alreadyRelocated': True, 'store': str(destination)}
    if not source.is_dir() or not (source / 'state.json').is_file():
        raise ValueError('Existing ledger is required; refusing to create a new store')
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    if destination.exists() or destination.is_symlink():
        raise ValueError('Destination already exists; refusing to overwrite data')
    if source.stat().st_dev != destination.parent.stat().st_dev:
        raise ValueError('Atomic relocation requires the same filesystem')
    if sys.platform != 'darwin':
        raise ValueError('Atomic relocation requires macOS renamex_np')
    with (source / 'ledger.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        inode = source.stat().st_ino
        lock_inode = os.fstat(lock.fileno()).st_ino
        before = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in source.iterdir() if p.is_file()}
        # Swapping a directory and symlink preserves open handles and locks. The
        # link deliberately points at the location that becomes the real directory.
        destination.symlink_to(destination, target_is_directory=True)
        swap = ctypes.CDLL(None, use_errno=True).renamex_np
        swap.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
        swap.restype = ctypes.c_int
        if swap(os.fsencode(source), os.fsencode(destination), 2) != 0:  # RENAME_SWAP
            error = ctypes.get_errno()
            destination.unlink()
            raise OSError(error, os.strerror(error))
        sync_directory(source.parent)
        sync_directory(destination.parent)
        if source.resolve() != destination or destination.stat().st_ino != inode or (source / 'ledger.lock').stat().st_ino != lock_inode:
            raise RuntimeError('Relocated ledger identity check failed; preserve both paths for inspection')
        after = {name: hashlib.sha256((source / name).read_bytes()).hexdigest() for name in before}
        # hook-health has a separate lock and can legitimately change during the swap.
        stable = {k for k in before if k != 'hook-health.json'}
        if any(before[k] != after[k] for k in stable):
            raise RuntimeError('Ledger content changed during relocation; inspect before further writes')
        if source == LOGICAL and destination == DURABLE:
            atomic(LOCATION, json.dumps({'version': 1, 'store': str(destination)}).encode())
        return {'store': str(destination), 'sameDirectoryInode': True, 'sameLockInode': True,
                'preservedFiles': sorted(before), 'unchangedLedgerBytes': True}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, default=ROOT / '.sunless')
    parser.add_argument('--destination', type=Path, default=DURABLE)
    parser.add_argument('--apply', action='store_true', required=True)
    args = parser.parse_args()
    print(json.dumps(relocate(args.source, args.destination)))
