"""Installer filesystem contracts; never build, sign, or touch the real app."""
import contextlib
import errno
import importlib.util
import io
import json
import os
import pathlib
import plistlib
import shutil
import subprocess
import tempfile
import unittest
from unittest import mock


SPEC = importlib.util.spec_from_file_location(
    'sunless_build_under_test', pathlib.Path(__file__).resolve().parents[1]/'native/build.py')
BUILD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILD)


class InstallTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='sunless-install-test-', dir='/private/tmp')
        self.root = pathlib.Path(self.temporary.name)
        self.project = self.root/'project'
        self.project.mkdir()
        self.applications = self.root/'Applications'
        self.applications.mkdir()
        self.target = self.applications/BUILD.APP_NAME
        self.entry = self.project/BUILD.APP_NAME
        self.staged = self.root/'staged.app'
        self.make_bundle(self.staged, 'new')

    def tearDown(self):
        self.temporary.cleanup()

    def make_bundle(self, path, marker, project=None, bundle_id=None):
        (path/'Contents/MacOS').mkdir(parents=True)
        (path/'Contents/Resources/web').mkdir(parents=True)
        (path/'Contents/MacOS/SunlessOS').write_bytes(('executable '+marker).encode())
        (path/'Contents/Resources/web'/f'{marker}.js').write_text(marker)
        (path/'Contents/Resources/project.json').write_text(json.dumps({'root':str(project or self.project)}))
        with (path/'Contents/Info.plist').open('wb') as stream:
            plistlib.dump({'CFBundleIdentifier':bundle_id or BUILD.BUNDLE_ID}, stream)

    def install(self):
        with contextlib.redirect_stdout(io.StringIO()):
            BUILD.install(self.staged, self.applications, self.entry, self.project)

    def backup_paths(self, prefix):
        return list((self.applications/'.sunless-backups').glob(prefix+'-*.app'))

    def snapshot(self, root):
        return {str(path.relative_to(root)):path.read_bytes() for path in root.rglob('*') if path.is_file()}

    def test_byte_copy_preserves_data_and_executable_but_excludes_sidecars(self):
        resources=self.staged/'Contents/Resources'
        (resources/'.DS_Store').write_bytes(b'finder data')
        (resources/'._new.js').write_bytes(b'apple double data')
        copied=self.root/'copied.app'
        BUILD.copy_bundle(self.staged, copied)
        self.assertEqual((copied/'Contents/MacOS/SunlessOS').read_bytes(),b'executable new')
        self.assertTrue(os.access(copied/'Contents/MacOS/SunlessOS',os.X_OK))
        self.assertEqual((copied/'Contents/Resources/web/new.js').read_text(),'new')
        self.assertFalse((copied/'Contents/Resources/.DS_Store').exists())
        self.assertFalse((copied/'Contents/Resources/._new.js').exists())

    def set_xattr(self, path, name, value):
        if hasattr(os,'setxattr'):
            try:
                os.setxattr(path,name,value)
                return
            except OSError as error:
                if error.errno in (errno.ENOTSUP,errno.EOPNOTSUPP):
                    self.skipTest('Fixture filesystem does not support macOS attributes')
                raise
        command=shutil.which('xattr')
        if not command:self.skipTest('No extended attribute API or xattr tool available')
        result=subprocess.run([command,'-wx',name,value.hex(),str(path)],capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr)

    def attributes(self,path):
        if hasattr(os,'listxattr'):return os.listxattr(path)
        result=subprocess.run([shutil.which('xattr'),str(path)],capture_output=True,text=True)
        self.assertEqual(result.returncode,0,result.stderr)
        return result.stdout.splitlines()

    def test_byte_copy_excludes_actual_finder_info_and_resource_fork(self):
        resource=self.staged/'Contents/Resources/web/new.js'
        self.set_xattr(self.staged,'com.apple.FinderInfo',bytes.fromhex('54455354')+bytes(28))
        self.set_xattr(resource,'com.apple.FinderInfo',bytes.fromhex('54455354')+bytes(28))
        self.set_xattr(resource,'com.apple.ResourceFork',b'fixture resource fork')
        self.assertIn('com.apple.FinderInfo',self.attributes(self.staged))
        self.assertIn('com.apple.ResourceFork',self.attributes(resource))
        copied=self.root/'copied.app'
        BUILD.copy_bundle(self.staged,copied)
        for path in [copied,*copied.rglob('*')]:
            with self.subTest(path=str(path.relative_to(copied))):
                attrs=self.attributes(path)
                self.assertNotIn('com.apple.FinderInfo',attrs)
                self.assertNotIn('com.apple.ResourceFork',attrs)
        self.assertEqual((copied/'Contents/Resources/web/new.js').read_bytes(),resource.read_bytes())

    def test_fresh_install_removes_old_resources_and_retains_previous_bundle(self):
        self.make_bundle(self.target,'old')
        previous=self.snapshot(self.target)
        self.entry.symlink_to(self.target,target_is_directory=True)
        with mock.patch.object(BUILD,'verify') as verify:
            self.install()
        self.assertFalse((self.target/'Contents/Resources/web/old.js').exists())
        self.assertTrue((self.target/'Contents/Resources/web/new.js').exists())
        backups=self.backup_paths('previous')
        self.assertEqual(len(backups),1)
        self.assertEqual(self.snapshot(backups[0]),previous)
        self.assertTrue(self.entry.is_symlink())
        self.assertEqual(self.entry.resolve(),self.target.resolve())
        self.assertIn(mock.call(self.target),verify.call_args_list)
        self.assertIn(mock.call(self.entry),verify.call_args_list)
        self.assertFalse(list(self.applications.glob('.sunless-install-*')))

    def test_unrelated_installation_is_rejected_without_changes(self):
        for variant in ('bundle','project'):
            with self.subTest(variant=variant):
                if self.target.exists():shutil.rmtree(self.target)
                self.make_bundle(self.target,'unrelated',
                                 project=self.root/'other-project' if variant=='project' else self.project,
                                 bundle_id='other.application' if variant=='bundle' else BUILD.BUNDLE_ID)
                before=self.snapshot(self.target)
                with mock.patch.object(BUILD,'verify') as verify:
                    with self.assertRaises(ValueError):self.install()
                verify.assert_not_called()
                self.assertEqual(self.snapshot(self.target),before)
                self.assertFalse(self.entry.exists())
                self.assertFalse(self.backup_paths('previous'))

    def test_target_verification_failure_restores_old_bundle_and_shortcut(self):
        self.make_bundle(self.target,'old')
        previous=self.snapshot(self.target)
        self.entry.symlink_to(self.target,target_is_directory=True)
        def verify(path):
            if path==self.target:raise RuntimeError('Injected installed signature failure')
        with mock.patch.object(BUILD,'verify',side_effect=verify):
            with self.assertRaisesRegex(RuntimeError,'signature failure'):self.install()
        self.assertEqual(self.snapshot(self.target),previous)
        self.assertTrue(self.entry.is_symlink())
        self.assertEqual(self.entry.resolve(),self.target.resolve())
        self.assertFalse(self.backup_paths('previous'))
        self.assertFalse(list(self.applications.glob('.sunless-install-*')))

    def test_candidate_verification_failure_never_replaces_existing_installation(self):
        self.make_bundle(self.target,'old')
        self.make_bundle(self.entry,'project-old')
        previous=self.snapshot(self.target)
        project_previous=self.snapshot(self.entry)
        with mock.patch.object(BUILD,'verify',side_effect=RuntimeError('Candidate signature failure')):
            with self.assertRaises(RuntimeError):self.install()
        self.assertEqual(self.snapshot(self.target),previous)
        self.assertEqual(self.snapshot(self.entry),project_previous)
        self.assertFalse(self.entry.is_symlink())
        self.assertFalse(self.backup_paths('previous'))

    def assert_shortcut_failure_restores_installation(self, original_is_directory):
        self.make_bundle(self.target,'old')
        previous=self.snapshot(self.target)
        if original_is_directory:
            self.make_bundle(self.entry,'project-old')
            project_previous=self.snapshot(self.entry)
        else:
            self.entry.symlink_to(self.target,target_is_directory=True)
            project_previous=None
        def verify(path):
            if path==self.entry:raise RuntimeError('Injected shortcut signature failure')
        with mock.patch.object(BUILD,'verify',side_effect=verify):
            with self.assertRaisesRegex(RuntimeError,'shortcut signature failure'):self.install()
        self.assertEqual(self.snapshot(self.target),previous)
        if original_is_directory:
            self.assertFalse(self.entry.is_symlink())
            self.assertEqual(self.snapshot(self.entry),project_previous)
        else:
            self.assertTrue(self.entry.is_symlink())
            self.assertEqual(self.entry.resolve(),self.target.resolve())
        self.assertFalse(self.backup_paths('previous'))
        self.assertFalse(self.backup_paths('project'))
        self.assertFalse(list(self.project.glob('.sunless-link-*')))
        self.assertFalse(list(self.applications.glob('.sunless-install-*')))

    def test_shortcut_verification_failure_restores_existing_install_and_symlink(self):
        self.assert_shortcut_failure_restores_installation(False)

    def test_shortcut_verification_failure_restores_original_project_directory(self):
        self.assert_shortcut_failure_restores_installation(True)

    def test_project_compatibility_symlink_preserves_config_and_original_bundle(self):
        self.make_bundle(self.entry,'project-old')
        previous=self.snapshot(self.entry)
        with mock.patch.object(BUILD,'verify'):
            self.install()
        self.assertTrue(self.entry.is_symlink())
        self.assertEqual(self.entry.resolve(),self.target.resolve())
        config=json.loads((self.entry/'Contents/Resources/project.json').read_text())
        self.assertEqual(config,{'root':str(self.project)})
        migrated=self.backup_paths('project')
        self.assertEqual(len(migrated),1)
        self.assertEqual(self.snapshot(migrated[0]),previous)
        self.assertFalse(list(self.project.glob('.sunless-link-*')))


    def test_export_leaves_main_install_and_project_shortcut_alone(self):
        self.make_bundle(self.target,'existing')
        self.entry.symlink_to(self.target, target_is_directory=True)
        export=self.root/'deliverables'
        with mock.patch.object(BUILD,'verify'):
            BUILD.export_app(self.staged,export,self.project)
        self.assertTrue((export/BUILD.APP_NAME/'Contents/Resources/web/new.js').exists())
        self.assertTrue((self.target/'Contents/Resources/web/existing.js').exists())
        self.assertEqual(self.entry.resolve(),self.target.resolve())

    def test_export_does_not_replace_a_broken_destination_symlink(self):
        export=self.root/'deliverables'
        export.mkdir()
        existing=export/BUILD.APP_NAME
        existing.symlink_to(self.root/'missing.app')
        with self.assertRaises(ValueError):
            BUILD.export_app(self.staged,export,self.project)
        self.assertTrue(existing.is_symlink())

    def test_signature_failure_cleans_only_the_new_export(self):
        export=self.root/'deliverables'
        export.mkdir()
        existing=export/'keep.txt'
        existing.write_text('user file')
        with mock.patch.object(BUILD,'verify',side_effect=RuntimeError('Bad signature')):
            with self.assertRaises(RuntimeError):
                BUILD.export_app(self.staged,export,self.project)
        self.assertEqual(existing.read_text(),'user file')
        self.assertFalse((export/BUILD.APP_NAME).exists())


if __name__=='__main__':unittest.main()
