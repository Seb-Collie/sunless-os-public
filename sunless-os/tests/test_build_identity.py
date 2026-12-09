"""Deterministic identity of copied web payloads. No installs, signing or execution."""
import hashlib
import importlib.util
import json
import os
import pathlib
import re
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location(
    'sunless_build_identity_test', pathlib.Path(__file__).resolve().parents[1] / 'native/build.py')
BUILD = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILD)


class BuildIdentityTest(unittest.TestCase):
    def test_fingerprint_frames_exact_sorted_paths_and_file_bytes(self):
        with tempfile.TemporaryDirectory() as location:
            root = pathlib.Path(location)
            roots = [root / 'first', root / 'second']
            files = {'assets/z.bin': b'\x00\xff', 'assets/é.png': b'picture', 'index.html': b'hello\n'}
            for target, entries in zip(roots, (files.items(), reversed(tuple(files.items())))):
                for name, content in entries:
                    file = target / name
                    file.parent.mkdir(exist_ok=True, parents=True)
                    file.write_bytes(content)
                    os.utime(file, (1, 1) if target == roots[0] else (20, 20))
            expected = hashlib.sha256(
                b'Sunless OS web payload\0v1\0'
                + b'\x00' * 7 + b'\x0cassets/z.bin' + hashlib.sha256(b'\x00\xff').digest()
                + b'\x00' * 7 + b'\x0dassets/\xc3\xa9.png' + hashlib.sha256(b'picture').digest()
                + b'\x00' * 7 + b'\x0aindex.html' + hashlib.sha256(b'hello\n').digest()
            ).hexdigest()
            self.assertEqual([BUILD.web_payload_fingerprint(u) for u in roots], [expected, expected])
            (roots[1] / 'assets/z.bin').write_bytes(b'\x00\xfe')
            self.assertNotEqual(BUILD.web_payload_fingerprint(roots[1]), expected)
            (roots[1] / 'assets/z.bin').write_bytes(b'\x00\xff')
            (roots[1] / 'assets/z.bin').rename(roots[1] / 'assets/y.bin')
            self.assertNotEqual(BUILD.web_payload_fingerprint(roots[1]), expected)

    def test_metadata_excludes_itself_and_contains_no_operational_properties(self):
        with tempfile.TemporaryDirectory() as location:
            bundle = pathlib.Path(location) / 'fixture-path' / 'Example.app'
            web = bundle / 'Contents' / 'Resources' / 'web'
            web.mkdir(parents=True)
            (web.parent / 'project.json').write_text('{"fixture":"separate private project binding"}')
            (web / 'index.html').write_text('fixture interface')
            ident = web / BUILD.BUILD_IDENTITY_FILE
            ident.write_text('old metadata bytes')
            expected = BUILD.web_payload_fingerprint(web)
            BUILD.write_build_identity(web)
            script = ident.read_text()
            payload = json.loads(re.search(r'\{detail:(\{.*?)\}\)\);', script).group(1))
            self.assertEqual(payload, {'version': 1, 'algorithm': 'sha256', 'fingerprint': expected})
            self.assertNotIn('fixture-path', script)
            self.assertNotIn('project', script)
            self.assertEqual(BUILD.web_payload_fingerprint(web), expected)
            (web.parent / 'project.json').write_text('new unrelated project binding')
            BUILD.write_build_identity(web)
            self.assertEqual(ident.read_text(), script)
            # Only the root metadata filename is excluded, not similarly named
            # resources in nested directories.
            (web / 'assets').mkdir()
            (web / 'assets' / BUILD.BUILD_IDENTITY_FILE).write_text('ordinary bundled content')
            self.assertNotEqual(BUILD.web_payload_fingerprint(web), expected)


if __name__ == '__main__':
    unittest.main()
