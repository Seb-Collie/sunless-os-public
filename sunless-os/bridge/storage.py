"""Durable ledger commits; state.json is a recoverable compatibility snapshot.

Every committed version is retained, compressed and checksummed, in SQLite.
The existing flock also serializes older already-running clients during upgrade.
"""
import copy
import datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import tempfile
import zlib

from locations import canonical_store, DURABLE, LOCATION

DB = '.ledger.sqlite3'
MARKER = '.ledger-initialized'
COLLECTIONS = ('tasks', 'missions', 'requests')
SPIRE_TIME = re.compile(r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|\+00:00)')
SPIRE_WORKSPACE = re.compile(r'[0-9a-f]{64}')
SPIRE_ATTEMPT = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}')


def valid_spire_attempt(token):
    return isinstance(token, str) and SPIRE_ATTEMPT.fullmatch(token) is not None


def valid_spire_workspace(scope):
    return isinstance(scope, str) and SPIRE_WORKSPACE.fullmatch(scope) is not None


def valid_spire_time(value):
    if not isinstance(value, str) or SPIRE_TIME.fullmatch(value) is None:
        return False
    try:
        datetime.datetime.fromisoformat(value.replace('Z', '+00:00'))
        return True
    except ValueError:
        return False


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()


def validate(state):
    if not isinstance(state, dict) or type(state.get('version')) is not int or state.get('version') != 1 or type(state.get('revision')) is not int or state['revision'] < 0:
        raise ValueError('Invalid ledger version or revision')
    for key in (*COLLECTIONS, 'events'):
        if not isinstance(state.get(key), list):
            raise ValueError('Invalid ledger collection: ' + key)
    for key in COLLECTIONS:
        ids = [item.get('id') if isinstance(item, dict) else None for item in state[key]]
        if any(not isinstance(i, str) or not i for i in ids) or len(set(ids)) != len(ids):
            raise ValueError('Invalid or duplicate ledger IDs: ' + key)
    tokens = set()
    for request in state['requests']:
        if 'spireAcceptance' not in request:
            continue
        stamp = request['spireAcceptance']
        if (request.get('intake') != 'spire' or not isinstance(stamp, dict)
                or set(stamp) != {'attemptToken', 'acceptedAt', 'workspaceScope'}
                or not valid_spire_attempt(stamp.get('attemptToken'))
                or not valid_spire_workspace(stamp.get('workspaceScope'))
                or not valid_spire_time(stamp.get('acceptedAt'))
                or stamp['acceptedAt'] != request.get('createdAt')):
            raise ValueError('Invalid Spire save receipt')
        token = stamp['attemptToken']
        if token in tokens:
            raise ValueError('Duplicate Spire save attempt')
        tokens.add(token)
    return state


def _preserves_verification_stages(old_stages, new_stages):
    old_stages = old_stages or []
    new_stages = new_stages or []
    if len(new_stages) < len(old_stages):
        raise ValueError('Ledger would lose preserved verificationStages')
    if new_stages[:len(old_stages)] != old_stages:
        raise ValueError('Ledger would rewrite verificationStages')


def preserves(before, after):
    """No delete API exists; revisions must retain records and accumulated evidence."""
    list_fields = (
        'promptCaptures', 'resultCaptures', 'history', 'artifacts', 'taskIds', 'missionIds',
    )
    for key in COLLECTIONS:
        current = {item['id']: item for item in after[key]}
        for old in before[key]:
            new = current.get(old['id'])
            if new is None:
                raise ValueError('Ledger would lose ' + key + ': ' + old['id'])
            for field in list_fields:
                if any(item not in new.get(field, []) for item in old.get(field, [])):
                    raise ValueError('Ledger would lose preserved ' + field)
            if key == 'requests':
                if old.get('spireAcceptance') != new.get('spireAcceptance'):
                    raise ValueError('Ledger would rewrite the Spire save receipt')
                _preserves_verification_stages(
                    old.get('verificationStages'),
                    new.get('verificationStages'),
                )
                old_bounded = old.get('boundedVerification')
                if old_bounded is not None and new.get('boundedVerification') != old_bounded:
                    raise ValueError('Ledger would lose preserved boundedVerification')
                if old.get('boundedVerificationDraft') and not new.get('boundedVerificationDraft'):
                    raise ValueError('Ledger would lose preserved boundedVerificationDraft')
                if old.get('boundedVerificationFinished') and not new.get('boundedVerificationFinished'):
                    raise ValueError('Ledger would lose preserved boundedVerificationFinished')
            if old.get('updatedAt') and new.get('updatedAt', '') < old['updatedAt']:
                raise ValueError('Ledger would roll back a record')


def sync_directory(directory):
    fd = os.open(directory, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def atomic(path, raw):
    fd, temporary = tempfile.mkstemp(prefix='.' + path.name + '-', dir=path.parent)
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(raw)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        sync_directory(path.parent)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def save(db, state, reason, events=None):
    raw = encoded(state)
    digest = hashlib.sha256(raw).hexdigest()
    with db:
        for item in (state['events'] if events is None else events):
            event_raw = encoded(item)
            db.execute('INSERT OR IGNORE INTO event_archive(sha256,payload) VALUES(?,?)',
                       (hashlib.sha256(event_raw).hexdigest(), zlib.compress(event_raw)))
        db.execute('INSERT INTO snapshots(revision, sha256, payload, reason, committed_at) VALUES(?,?,?,?,?)',
                   (state['revision'], digest, zlib.compress(raw), reason, now()))
    return digest


def latest(db):
    row = db.execute('SELECT revision,sha256,payload FROM snapshots ORDER BY sequence DESC LIMIT 1').fetchone()
    if row is None:
        raise ValueError('Ledger journal has no committed snapshot; refusing to reset it')
    try:
        raw = zlib.decompress(row[2])
        if hashlib.sha256(raw).hexdigest() != row[1]:
            raise ValueError('Ledger journal checksum mismatch')
        state = validate(json.loads(raw))
        if state['revision'] != row[0]:
            raise ValueError('Ledger journal revision mismatch')
        return state, row[1]
    except (zlib.error, UnicodeError) as error:
        raise ValueError('Ledger journal snapshot is damaged') from error


def preserve_rejected(db, raw, reason):
    if raw is not None:
        digest = hashlib.sha256(raw).hexdigest()
        with db:
            db.execute('INSERT OR IGNORE INTO rejected(sha256,payload,reason,observed_at) VALUES(?,?,?,?)',
                       (digest, zlib.compress(raw), reason, now()))


def marker(directory, state, digest):
    atomic(directory / MARKER, encoded({'revision': state['revision'], 'sha256': digest}))


def load_locked(directory):
    path = directory / 'state.json'
    raw = path.read_bytes() if path.exists() else None
    try:
        cache = validate(json.loads(raw)) if raw is not None else None
    except (ValueError, UnicodeError):
        cache = None
    dbpath = directory / DB
    if not dbpath.exists():
        if (directory / MARKER).exists() or (directory == DURABLE and LOCATION.exists()):
            raise ValueError('Ledger journal is missing; refusing to create an empty ledger')
        if raw is not None and cache is None:
            raise ValueError('Existing ledger is invalid; refusing to replace it')
        state = cache if cache is not None else {'version': 1, 'revision': 0, 'tasks': [], 'missions': [], 'requests': [], 'events': []}
        fd, bootstrap = tempfile.mkstemp(prefix='.ledger-bootstrap-', dir=directory)
        os.close(fd)
        db = sqlite3.connect(bootstrap)
        try:
            configure(db)
            db.executescript('CREATE TABLE snapshots(sequence INTEGER PRIMARY KEY AUTOINCREMENT,revision INTEGER NOT NULL,sha256 TEXT NOT NULL,payload BLOB NOT NULL,reason TEXT NOT NULL,committed_at TEXT NOT NULL); CREATE TABLE rejected(sha256 TEXT PRIMARY KEY,payload BLOB NOT NULL,reason TEXT NOT NULL,observed_at TEXT NOT NULL);')
            digest = save(db, state, 'initial-import' if cache is not None else 'new-store')
            db.close()
            os.replace(bootstrap, dbpath)
            sync_directory(directory)
            db = sqlite3.connect(dbpath)
            configure(db)
            marker(directory, state, digest)
            return db, state
        except BaseException:
            db.close()
            raise
        finally:
            if os.path.exists(bootstrap):
                os.unlink(bootstrap)
    db = sqlite3.connect(dbpath)
    try:
        configure(db)
        state, digest = latest(db)
        if (directory / MARKER).exists():
            highwater = json.loads((directory / MARKER).read_bytes())
            if highwater['revision'] > state['revision'] or (highwater['revision'] == state['revision'] and highwater['sha256'] != digest):
                raise ValueError('Ledger journal was rolled back; refusing to discard committed history')
        if cache != state:
            # An already-running older worker may still write the JSON file. Import
            # only forward revisions that preserve all known records/evidence.
            accepted = False
            if cache is not None and cache['revision'] > state['revision']:
                try:
                    preserves(state, cache)
                    accepted = True
                except ValueError:
                    pass
            if accepted:
                state = cache
                digest = save(db, state, 'compatible-forward-write')
            else:
                preserve_rejected(db, raw, 'missing-invalid-or-regressed-snapshot')
            marker(directory, state, digest)
            atomic(path, encoded(state))
        elif not (directory / MARKER).exists():
            marker(directory, state, digest)
        return db, state
    except BaseException:
        db.close()
        raise


def configure(db):
    db.execute('PRAGMA synchronous=FULL')
    db.execute('PRAGMA fullfsync=ON')
    db.execute('PRAGMA journal_mode=DELETE')
    db.execute('CREATE TABLE IF NOT EXISTS event_archive(sha256 TEXT PRIMARY KEY,payload BLOB NOT NULL)')


def transaction(directory, fn=None):
    directory = canonical_store(directory)
    directory.mkdir(parents=True, exist_ok=True)
    with (directory / 'ledger.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            db, state = load_locked(directory)
            try:
                if fn is None:
                    if not (directory / 'state.json').exists():
                        atomic(directory / 'state.json', encoded(state))
                    return state
                before = copy.deepcopy(state)
                state['events'] = state['events'][-300:]
                result = fn(state)
                validate(state)
                preserves(before, state)
                state['revision'] = before['revision'] + 1
                state['updatedAt'] = now()
                # Keep the UI's bounded event window; every prior window remains
                # available in the immutable snapshot history.
                all_events = state['events']
                state['events'] = all_events[-300:]
                digest = save(db, state, 'commit', events=all_events)
                marker(directory, state, digest)
                atomic(directory / 'state.json', encoded(state))
                return result
            finally:
                db.close()
        except sqlite3.DatabaseError as error:
            raise ValueError('Ledger journal is damaged or unavailable; refusing to reset it') from error


def mutate(directory, fn):
    return transaction(directory, fn)


def read(directory):
    return transaction(directory)
