"""Durable-store regressions. Every file belongs to a disposable /private/tmp store."""
import concurrent.futures
import copy
import hashlib
import json
import pathlib
import sqlite3
import tempfile
import unittest
from unittest import mock
import zlib

import storage

ERRORS=(ValueError,RuntimeError,sqlite3.DatabaseError,OSError)


class StorageTest(unittest.TestCase):
    def setUp(self):
        self.temporary=tempfile.TemporaryDirectory(prefix='sunless-storage-test-',dir='/private/tmp')
        self.directory=pathlib.Path(self.temporary.name)
        self.cache=self.directory/'state.json'
        self.database=self.directory/'.ledger.sqlite3'
        self.marker=self.directory/'.ledger-initialized'

    def tearDown(self):
        self.temporary.cleanup()

    def seed(self):
        def apply(state):
            capture={'sha256':'first-digest','text':'First prompt','receivedAt':'2026-12-07T10:00:00+00:00'}
            state['tasks'].append({'id':'task-kept','agent':3,'source':'dot-hook','missionId':'mission-kept',
                                   'title':'Observed work','status':'working','artifacts':['prior-output.txt']})
            state['missions'].append({'id':'mission-kept','source':'dot-hook','goal':'First prompt',
                                      'taskIds':['task-kept'],'promptCapture':copy.deepcopy(capture),
                                      'promptCaptures':[capture]})
            state['requests'].append({'id':'request-kept','goal':'Saved queued goal','hubs':[4],'status':'queued',
                                      'taskIds':['task-kept'],'missionIds':['mission-kept'],'artifacts':['prior-output.txt'],
                                      'history':[{'status':'queued','detail':'Queued','at':'2026-12-07T10:00:00+00:00'}],
                                      'outcome':None})
            return 'seeded'
        self.assertEqual(storage.mutate(self.directory,apply),'seeded')
        return storage.read(self.directory)

    def finish(self):
        def apply(state):
            state['tasks'][0].update(status='complete',detail='Result verified')
            state['tasks'][0]['artifacts'].append('new-output.txt')
            mission=state['missions'][0]
            capture={'sha256':'second-digest','text':'Follow-up prompt','receivedAt':'2026-12-07T11:00:00+00:00'}
            mission.update(goal='Follow-up prompt',promptCapture=copy.deepcopy(capture))
            mission['promptCaptures'].append(capture)
            request=state['requests'][0]
            request.update(status='complete',detail='Delivered',outcome={'status':'complete','detail':'Delivered','at':'2026-12-07T11:00:00+00:00'})
            request['artifacts'].append('new-output.txt')
            request['history'].append({'status':'complete','detail':'Delivered','at':'2026-12-07T11:00:00+00:00'})
        storage.mutate(self.directory,apply)
        return storage.read(self.directory)

    def test_new_store_starts_valid_and_commits_once(self):
        self.seed()
        state=storage.read(self.directory)
        self.assertEqual(state['revision'],1)
        self.assertTrue(self.database.is_file())
        self.assertTrue(self.marker.is_file())
        self.assertEqual(json.loads(self.cache.read_text()),state)

    def test_missing_corrupt_older_and_same_revision_cache_recover_latest_commit(self):
        older=self.seed()
        latest=self.finish()
        same_revision=copy.deepcopy(latest)
        same_revision['tasks'][0]['title']='Unauthenticated external replacement'
        replacements={'missing':None,'corrupt':'{broken','older':json.dumps(older),
                      'same-revision':json.dumps(same_revision)}
        for label,replacement in replacements.items():
            with self.subTest(label=label):
                if replacement is None:self.cache.unlink()
                else:self.cache.write_text(replacement)
                self.assertEqual(storage.read(self.directory),latest)
                self.assertEqual(json.loads(self.cache.read_text()),latest)

    def test_write_after_missing_cache_preserves_queued_goal_and_all_prior_work(self):
        before=self.seed()
        self.cache.unlink()
        storage.mutate(self.directory,lambda state:state['events'].append({'at':'2026-12-07T11:00:00+00:00',
                                                                        'kind':'observed','taskId':'task-kept','detail':'Next real event'}))
        state=storage.read(self.directory)
        self.assertEqual(state['revision'],before['revision']+1)
        self.assertEqual(state['tasks'],before['tasks'])
        self.assertEqual(state['missions'],before['missions'])
        self.assertEqual(state['requests'],before['requests'])

    def test_concurrent_writers_keep_every_committed_record(self):
        self.seed()
        def append(index):
            ident='concurrent-'+str(index)
            def apply(state):
                state['tasks'].append({'id':ident,'agent':3,'source':'dot-hook','title':ident,'status':'working','artifacts':[]})
                return ident
            return storage.mutate(self.directory,apply)
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results=list(pool.map(append,range(40)))
        state=storage.read(self.directory)
        self.assertEqual({task['id'] for task in state['tasks']},set(results)|{'task-kept'})
        self.assertEqual(state['revision'],41)
        self.assertEqual(state['requests'][0]['status'],'queued')

    def test_callback_failure_does_not_commit_partial_changes(self):
        before=self.seed()
        cache_bytes=self.cache.read_bytes()
        def fail(state):
            state['tasks'][0]['title']='Must not persist'
            state['requests'].clear()
            raise ValueError('Callback failed')
        with self.assertRaisesRegex(ValueError,'Callback failed'):
            storage.mutate(self.directory,fail)
        self.assertEqual(storage.read(self.directory),before)
        self.assertEqual(self.cache.read_bytes(),cache_bytes)

    def test_corrupt_database_fails_closed_instead_of_importing_cache(self):
        self.seed()
        self.database.write_bytes(b'not a SQLite database')
        original=self.cache.read_bytes()
        with self.assertRaises(ERRORS):storage.read(self.directory)
        with self.assertRaises(ERRORS):storage.mutate(self.directory,lambda state:None)
        self.assertEqual(self.cache.read_bytes(),original)
        self.assertEqual(self.database.read_bytes(),b'not a SQLite database')

    def test_missing_initialized_database_fails_closed(self):
        self.seed()
        self.assertTrue(self.marker.exists())
        self.database.unlink()
        original=self.cache.read_bytes()
        with self.assertRaises(ERRORS):storage.read(self.directory)
        with self.assertRaises(ERRORS):storage.mutate(self.directory,lambda state:None)
        self.assertFalse(self.database.exists())
        self.assertEqual(self.cache.read_bytes(),original)

    def test_first_use_corrupt_json_is_not_reset(self):
        corrupt=b'{"version":1,"tasks": [broken'
        self.cache.write_bytes(corrupt)
        with self.assertRaises(ERRORS):storage.read(self.directory)
        with self.assertRaises(ERRORS):storage.mutate(self.directory,lambda state:None)
        self.assertEqual(self.cache.read_bytes(),corrupt)
        self.assertFalse(self.marker.exists())

    def test_initial_valid_legacy_state_is_bootstrapped_without_data_loss(self):
        legacy={'version':1,'revision':959,'updatedAt':'2026-12-07T10:00:00+00:00',
                'tasks':[{'id':'legacy-task','title':'Legacy work','status':'complete','source':'dot','agent':3,'artifacts':[]}],
                'missions':[],'requests':[{'id':'queued','goal':'Preserve me','hubs':[4],'status':'queued'}],'events':[]}
        self.cache.write_text(json.dumps(legacy))
        self.assertEqual(storage.read(self.directory),legacy)
        self.cache.unlink()
        self.assertEqual(storage.read(self.directory),legacy)
        storage.mutate(self.directory,lambda state:state['tasks'][0].update(detail='New observation'))
        state=storage.read(self.directory)
        self.assertEqual(state['revision'],960)
        self.assertEqual(state['requests'],legacy['requests'])

    def test_callback_cannot_delete_records_or_existing_evidence(self):
        self.seed()
        before=self.finish()
        for key in ('tasks','missions','requests'):
            with self.subTest(deleted_collection=key):
                with self.assertRaises(ERRORS):storage.mutate(self.directory,lambda state:state[key].clear())
                self.assertEqual(storage.read(self.directory),before)
        for collection,field in (('tasks','artifacts'),('missions','promptCaptures'),('requests','history'),('requests','artifacts')):
            with self.subTest(collection=collection,field=field):
                with self.assertRaises(ERRORS):
                    storage.mutate(self.directory,lambda state:state[collection][0][field].pop(0))
                self.assertEqual(storage.read(self.directory),before)

    def test_all_events_remain_in_checksummed_journal_beyond_ui_window(self):
        self.seed()
        expected={'event-'+str(index) for index in range(315)}
        for index in range(315):
            storage.mutate(self.directory,lambda state:state['events'].append(
                {'at':'2026-12-07T12:00:00+00:00','kind':'observed','taskId':'task-kept','detail':'event-'+str(index)}))
        latest=storage.read(self.directory)
        self.assertEqual(len(latest['events']),300)
        self.assertEqual(latest['events'][0]['detail'],'event-15')
        archived=set()
        with sqlite3.connect(self.database) as database:
            rows=database.execute('SELECT revision,sha256,payload FROM snapshots ORDER BY sequence').fetchall()
        self.assertGreaterEqual(len(rows),316)
        for revision,digest,payload in rows:
            raw=zlib.decompress(payload)
            self.assertEqual(hashlib.sha256(raw).hexdigest(),digest)
            snapshot=json.loads(raw)
            self.assertEqual(snapshot['revision'],revision)
            archived.update(event['detail'] for event in snapshot['events'])
        self.assertEqual(archived,expected)

    def test_compatible_forward_cache_import_preserves_evidence_and_rejects_loss(self):
        before=self.seed()
        forward=copy.deepcopy(before)
        forward['revision']+=1
        forward['tasks'].append({'id':'old-client-task','title':'New event from already loaded client','agent':3,
                                 'source':'dot-hook','status':'working','artifacts':[]})
        self.cache.write_text(json.dumps(forward))
        self.assertEqual(storage.read(self.directory),forward)
        losing=copy.deepcopy(forward)
        losing['revision']+=100
        losing['requests'].clear()
        self.cache.write_text(json.dumps(losing))
        self.assertEqual(storage.read(self.directory),forward)
        self.assertEqual(json.loads(self.cache.read_text()),forward)

    def test_batched_events_are_archived_before_ui_truncation(self):
        self.seed()
        events=[{'at':'2026-12-07T12:00:00+00:00','kind':'observed','taskId':'task-kept','detail':'batch-'+str(index)}
                for index in range(325)]
        storage.mutate(self.directory,lambda state:state['events'].extend(events))
        self.assertEqual(storage.read(self.directory)['events'],events[-300:])
        with sqlite3.connect(self.database) as database:
            rows=database.execute('SELECT sha256,payload FROM event_archive').fetchall()
        archived=[]
        for digest,payload in rows:
            raw=zlib.decompress(payload)
            self.assertEqual(hashlib.sha256(raw).hexdigest(),digest)
            archived.append(json.loads(raw))
        self.assertCountEqual(archived,events)

    def test_rolled_back_journal_cannot_discard_newer_committed_evidence(self):
        self.seed()
        latest=self.finish()
        with sqlite3.connect(self.database) as database:
            database.execute('DELETE FROM snapshots WHERE sequence=(SELECT MAX(sequence) FROM snapshots)')
        with self.assertRaises(ERRORS):storage.read(self.directory)
        with self.assertRaises(ERRORS):storage.mutate(self.directory,lambda state:None)
        self.assertEqual(json.loads(self.cache.read_text()),latest)

    def test_interrupted_bootstrap_can_retry_without_losing_legacy_json(self):
        legacy = {'version': 1, 'revision': 40, 'tasks': [{'id': 'legacy'}],
                  'missions': [], 'requests': [], 'events': []}
        self.cache.write_text(json.dumps(legacy))
        with mock.patch.object(storage, 'save', side_effect=OSError('injected disk failure')):
            with self.assertRaises(OSError):
                storage.read(self.directory)
        self.assertFalse(self.database.exists())
        self.assertEqual(json.loads(self.cache.read_text()), legacy)
        self.assertEqual(storage.read(self.directory), legacy)

    def test_committed_write_recovers_after_snapshot_publication_failure(self):
        self.seed()
        original_atomic = storage.atomic
        def fail_cache(path, raw):
            if path.name == 'state.json':
                raise OSError('injected publication failure')
            return original_atomic(path, raw)
        with mock.patch.object(storage, 'atomic', side_effect=fail_cache):
            with self.assertRaises(OSError):
                storage.mutate(self.directory, lambda state: state['tasks'].append({'id': 'committed'}))
        self.assertIn('committed', {task['id'] for task in storage.read(self.directory)['tasks']})


if __name__=='__main__':unittest.main()
