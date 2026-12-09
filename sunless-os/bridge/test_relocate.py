"""Atomic relocation and lock continuity, using disposable macOS stores."""
import concurrent.futures
import fcntl
import os
import pathlib
import sys
import tempfile
import threading
import unittest

import relocate
import storage


@unittest.skipUnless(sys.platform=='darwin','renamex_np relocation is macOS-specific')
class RelocateTest(unittest.TestCase):
    def setUp(self):
        self.temporary=tempfile.TemporaryDirectory(prefix='sunless-relocate-test-',dir='/private/tmp')
        self.root=pathlib.Path(self.temporary.name)
        self.source=self.root/'project/.sunless'
        self.destination=self.root/'local/stores/project-ledger'
        storage.mutate(self.source,lambda state:state['requests'].append(
            {'id':'queued-goal','status':'queued','goal':'Preserve this goal','hubs':[4]}))

    def tearDown(self):
        self.temporary.cleanup()

    def test_relocation_preserves_directory_lock_identity_bytes_and_project_path(self):
        directory_inode=self.source.stat().st_ino
        lock_inode=(self.source/'ledger.lock').stat().st_ino
        before={path.name:path.read_bytes() for path in self.source.iterdir() if path.is_file()}
        result=relocate.relocate(self.source,self.destination)
        self.assertTrue(result['sameDirectoryInode'])
        self.assertTrue(result['sameLockInode'])
        self.assertTrue(self.source.is_symlink())
        self.assertEqual(self.source.resolve(),self.destination)
        self.assertEqual(self.destination.stat().st_ino,directory_inode)
        self.assertEqual((self.source/'ledger.lock').stat().st_ino,lock_inode)
        self.assertEqual({name:(self.destination/name).read_bytes() for name in before},before)
        self.assertEqual(storage.read(self.source),storage.read(self.destination))
        self.assertTrue(relocate.relocate(self.source,self.destination)['alreadyRelocated'])

    def test_preexisting_lock_handle_serializes_post_move_threaded_writes(self):
        with (self.source/'ledger.lock').open('a') as old_handle:
            lock_inode=os.fstat(old_handle.fileno()).st_ino
            relocate.relocate(self.source,self.destination)
            self.assertEqual((self.destination/'ledger.lock').stat().st_ino,lock_inode)
            fcntl.flock(old_handle,fcntl.LOCK_EX)
            started=threading.Event()
            finished=threading.Event()
            def append(index):
                started.set()
                route=self.source if index%2 else self.destination
                storage.mutate(route,lambda state:state['tasks'].append(
                    {'id':'thread-'+str(index),'title':'Concurrent event','agent':3,'status':'working','artifacts':[]}))
                finished.set()
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
                first=pool.submit(append,0)
                self.assertTrue(started.wait(2))
                try:
                    self.assertFalse(finished.wait(.1),'Writer bypassed the still-open pre-move lock')
                finally:
                    fcntl.flock(old_handle,fcntl.LOCK_UN)
                first.result(timeout=5)
                list(pool.map(append,range(1,25)))
        state=storage.read(self.source)
        self.assertEqual({task['id'] for task in state['tasks']},{'thread-'+str(index) for index in range(25)})
        self.assertEqual(state['revision'],26)
        self.assertEqual(state['requests'][0]['id'],'queued-goal')
        self.assertEqual(storage.read(self.destination),state)

    def test_existing_destination_is_not_overwritten(self):
        self.destination.mkdir(parents=True)
        sentinel=self.destination/'keep.txt'
        sentinel.write_text('Unrelated data')
        original=(self.source/'state.json').read_bytes()
        with self.assertRaises(ValueError):relocate.relocate(self.source,self.destination)
        self.assertFalse(self.source.is_symlink())
        self.assertEqual((self.source/'state.json').read_bytes(),original)
        self.assertEqual(sentinel.read_text(),'Unrelated data')

    def test_existing_shortcut_to_another_store_is_not_retargeted(self):
        relocate.relocate(self.source,self.destination)
        other=self.root/'different-destination'
        with self.assertRaises(ValueError):relocate.relocate(self.source,other)
        self.assertEqual(self.source.resolve(),self.destination)
        self.assertFalse(other.exists())


if __name__=='__main__':unittest.main()
