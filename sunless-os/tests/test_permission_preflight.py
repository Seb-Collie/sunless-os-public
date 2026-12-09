"""Deterministic tests for permission preflight (mocked codesign; no real bundles)."""

from __future__ import annotations

import os
import shutil
import tempfile
import unittest
from typing import Callable, Dict, List, Sequence, Tuple
from unittest import mock

from native.permission_preflight import (
    CODESIGN_PATH,
    PreflightStatus,
    _allowed_codesign_argv,
    check_update_compatibility,
    is_supported_app_bundle,
    parse_designated_requirement,
)

MUTATING_CODESIGN_FLAGS = frozenset(
    {
        "-s",
        "--sign",
        "-f",
        "--force",
        "--remove-signature",
        "-i",
        "--identifier",
        "--entitlements",
        "--deep",
    }
)

SHARED_REQ = (
    'identifier "com.example.sunless" and anchor apple generic and '
    'certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */'
)
OTHER_REQ = (
    'identifier "com.example.sunless.other" and anchor apple generic and '
    'certificate 1[field.1.2.840.113635.100.6.2.6] /* exists */'
)
ADHOC_REQ = 'cdhash H"deadbeef"'


def _make_fake_app(test) -> str:
    root = tempfile.mkdtemp()
    test.addCleanup(shutil.rmtree, root)
    bundle = os.path.join(root, "Fixture Name.app")
    contents = os.path.join(bundle, "Contents")
    os.makedirs(contents)
    with open(os.path.join(contents, "Info.plist"), "w", encoding="utf-8") as fh:
        fh.write('<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>com.example.sunless</string></dict></plist>')
    return bundle


class ParseDesignatedRequirementTests(unittest.TestCase):
    def test_explicit_designated_line(self) -> None:
        text = f'Executable=/private/tmp/x\n\ndesignated => {SHARED_REQ}\n'
        self.assertEqual(parse_designated_requirement(text), SHARED_REQ)

    def test_implicit_ad_hoc_comment_line(self) -> None:
        text = f"# designated => {ADHOC_REQ}\n"
        self.assertEqual(parse_designated_requirement(text), ADHOC_REQ)

    def test_malformed_no_designated(self) -> None:
        self.assertIsNone(parse_designated_requirement("no signing info here\n"))

    def test_rejects_multiple_candidates(self) -> None:
        text = f"designated => {SHARED_REQ}\n# designated => {ADHOC_REQ}"
        self.assertIsNone(parse_designated_requirement(text))

    def test_malformed_overlong_requirement(self) -> None:
        huge = "x" * 5000
        text = f"designated => {huge}\n"
        self.assertIsNone(parse_designated_requirement(text))


class PathValidationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.app = _make_fake_app(self)

    def test_valid_fake_bundle(self) -> None:
        self.assertTrue(is_supported_app_bundle(self.app))

    def test_rejects_non_app(self) -> None:
        self.assertFalse(is_supported_app_bundle("/tmp/not-a-bundle"))

    def test_rejects_relative(self) -> None:
        self.assertFalse(is_supported_app_bundle("relative/Fake.app"))


class AllowedArgvTests(unittest.TestCase):
    def test_display_argv_allowed(self) -> None:
        self.assertTrue(
            _allowed_codesign_argv(
                [CODESIGN_PATH, "-d", "-r-", "/Applications/Foo.app"]
            )
        )

    def test_verify_argv_allowed(self) -> None:
        self.assertTrue(
            _allowed_codesign_argv(
                [CODESIGN_PATH, "-v", "--strict", "-R", "=" + SHARED_REQ, "/Applications/Foo.app"]
            )
        )

    def test_mutating_sign_rejected(self) -> None:
        self.assertFalse(
            _allowed_codesign_argv(
                [CODESIGN_PATH, "-s", "-", "/Applications/Foo.app"]
            )
        )


def _recording_runner_factory(
    responses: Dict[Tuple[str, ...], Tuple[int, str]],
    recorded: List[Sequence[str]],
) -> Callable[[Sequence[str], float], Tuple[int, str, str]]:
    def runner(argv: Sequence[str], timeout: float) -> Tuple[int, str, str]:
        recorded.append(list(argv))
        for flag in MUTATING_CODESIGN_FLAGS:
            if flag in argv:
                raise AssertionError(f"mutating codesign flag used: {flag}")
        key = tuple(argv)
        if key[1:-1] == ("-v", "--strict") and key not in responses:
            return 0, "", ""
        if key not in responses:
            return -1, "", "missing mock"
        code, text = responses[key]
        return code, text, ""

    return runner


class ReciprocalCompatibilityTests(unittest.TestCase):
    def setUp(self) -> None:
        self.old_app = _make_fake_app(self)
        self.new_app = _make_fake_app(self)
        self.old_r = os.path.realpath(self.old_app)
        self.new_r = os.path.realpath(self.new_app)

    def _run(self, responses: Dict[Tuple[str, ...], Tuple[int, str]]):
        recorded: List[Sequence[str]] = []
        runner = _recording_runner_factory(responses, recorded)
        result = check_update_compatibility(
            self.old_app, self.new_app, run_codesign=runner
        )
        return result, recorded

    def test_mutually_compatible_both_directions(self) -> None:
        responses = {
            (CODESIGN_PATH, "-d", "-r-", self.old_r): (
                0,
                f"designated => {SHARED_REQ}\n",
            ),
            (CODESIGN_PATH, "-d", "-r-", self.new_r): (
                0,
                f"designated => {SHARED_REQ}\n",
            ),
            (CODESIGN_PATH, "-v", "--strict", "-R", "=" + SHARED_REQ, self.new_r): (0, ""),
            (CODESIGN_PATH, "-v", "--strict", "-R", "=" + SHARED_REQ, self.old_r): (0, ""),
        }
        result, recorded = self._run(responses)
        self.assertEqual(result.status, PreflightStatus.COMPATIBLE)
        self.assertIn("both designated requirement", result.message)
        self.assertNotIn(self.old_r, result.message)
        verify_new_old = (CODESIGN_PATH, "-v", "--strict", "-R", "=" + SHARED_REQ, self.new_r)
        verify_old_new = (CODESIGN_PATH, "-v", "--strict", "-R", "=" + SHARED_REQ, self.old_r)
        self.assertIn(verify_new_old, [tuple(x) for x in recorded])
        self.assertIn(verify_old_new, [tuple(x) for x in recorded])

    def test_one_way_false_mismatched(self) -> None:
        responses = {
            (CODESIGN_PATH, "-d", "-r-", self.old_r): (
                0,
                f"designated => {SHARED_REQ}\n",
            ),
            (CODESIGN_PATH, "-d", "-r-", self.new_r): (
                0,
                f"designated => {OTHER_REQ}\n",
            ),
            (CODESIGN_PATH, "-v", "--strict", "-R", "=" + SHARED_REQ, self.new_r): (0, ""),
            (CODESIGN_PATH, "-v", "--strict", "-R", "=" + OTHER_REQ, self.old_r): (3, "code failed to satisfy specified code requirement(s)"),
        }
        result, _ = self._run(responses)
        self.assertEqual(result.status, PreflightStatus.MISMATCHED)
        self.assertIn("privacy prompt", result.action)

    def test_display_failure_unknown(self) -> None:
        responses = {
            (CODESIGN_PATH, "-d", "-r-", self.old_r): (1, "garbled\n"),
            (CODESIGN_PATH, "-d", "-r-", self.new_r): (
                0,
                f"designated => {SHARED_REQ}\n",
            ),
        }
        result, _ = self._run(responses)
        self.assertEqual(result.status, PreflightStatus.UNKNOWN)

    def test_malformed_output_unknown(self) -> None:
        responses = {
            (CODESIGN_PATH, "-d", "-r-", self.old_r): (0, "no designated line\n"),
            (CODESIGN_PATH, "-d", "-r-", self.new_r): (0, "no designated line\n"),
        }
        result, _ = self._run(responses)
        self.assertEqual(result.status, PreflightStatus.UNKNOWN)

    def test_implicit_ad_hoc_parsed_reciprocal(self) -> None:
        responses = {
            (CODESIGN_PATH, "-d", "-r-", self.old_r): (
                0,
                f"# designated => {ADHOC_REQ}\n",
            ),
            (CODESIGN_PATH, "-d", "-r-", self.new_r): (
                0,
                f"# designated => {ADHOC_REQ}\n",
            ),
            (CODESIGN_PATH, "-v", "--strict", "-R", "=" + ADHOC_REQ, self.new_r): (0, ""),
            (CODESIGN_PATH, "-v", "--strict", "-R", "=" + ADHOC_REQ, self.old_r): (0, ""),
        }
        result, _ = self._run(responses)
        self.assertEqual(result.status, PreflightStatus.COMPATIBLE)

    def test_codesign_failure_unknown(self) -> None:
        def fail_runner(argv: Sequence[str], timeout: float) -> Tuple[int, str, str]:
            return -1, "", ""

        result = check_update_compatibility(
            self.old_app, self.new_app, timeout=0.1, run_codesign=fail_runner
        )
        self.assertEqual(result.status, PreflightStatus.UNKNOWN)

    def test_subprocess_timeout_unknown(self) -> None:
        import subprocess

        with mock.patch(
            "native.permission_preflight.subprocess.run",
            side_effect=subprocess.TimeoutExpired(cmd=[CODESIGN_PATH], timeout=30),
        ):
            result = check_update_compatibility(self.old_app, self.new_app)
        self.assertEqual(result.status, PreflightStatus.UNKNOWN)

    def test_invalid_path_gates(self) -> None:
        result = check_update_compatibility("/not/real/Fake.app", self.new_app)
        self.assertEqual(result.status, PreflightStatus.INVALID)

    def test_wrong_bundle_identifier_mismatches_even_when_signatures_valid(self) -> None:
        info = os.path.join(self.new_app, "Contents", "Info.plist")
        with open(info, "r+", encoding="utf-8") as stream:
            replacement = stream.read().replace("com.example.sunless", "com.example.other")
            stream.seek(0)
            stream.write(replacement)
            stream.truncate()
        result, recorded = self._run({})
        self.assertEqual(result.status, PreflightStatus.MISMATCHED)
        self.assertEqual(len(recorded), 2)

    def test_invalid_signature_is_not_claimed_to_be_a_requirement_mismatch(self) -> None:
        result, _ = self._run({(CODESIGN_PATH, "-v", "--strict", self.old_r): (1, "unsigned")})
        self.assertEqual(result.status, PreflightStatus.UNKNOWN)

    def test_malformed_plist_is_invalid_without_echo(self) -> None:
        with open(os.path.join(self.old_app, "Contents", "Info.plist"), "wb") as stream:
            stream.write(b'<?xml version="1.0"?><plist><dict><key>private</broken>')
        result, recorded = self._run({})
        self.assertEqual(result.status, PreflightStatus.INVALID)
        self.assertNotIn("private", result.message)
        self.assertEqual(recorded, [])

    def test_no_shell_and_exact_codesign_binary(self) -> None:
        responses = {
            (CODESIGN_PATH, "-d", "-r-", self.old_r): (
                0,
                f"designated => {SHARED_REQ}\n",
            ),
            (CODESIGN_PATH, "-d", "-r-", self.new_r): (
                0,
                f"designated => {SHARED_REQ}\n",
            ),
            (CODESIGN_PATH, "-v", "--strict", "-R", "=" + SHARED_REQ, self.new_r): (0, ""),
            (CODESIGN_PATH, "-v", "--strict", "-R", "=" + SHARED_REQ, self.old_r): (0, ""),
        }
        recorded: List[Sequence[str]] = []
        runner = _recording_runner_factory(responses, recorded)
        check_update_compatibility(self.old_app, self.new_app, run_codesign=runner)
        for call in recorded:
            self.assertEqual(call[0], CODESIGN_PATH)
            self.assertFalse(any("sh" == call[0] for call in recorded))


class MainOutputHygiene(unittest.TestCase):
    def test_main_does_not_echo_paths_or_stderr(self) -> None:
        from io import StringIO

        from native import permission_preflight

        old_app = _make_fake_app(self)
        new_app = _make_fake_app(self)
        old_r = os.path.realpath(old_app)
        new_r = os.path.realpath(new_app)

        def runner(argv: Sequence[str], timeout: float) -> Tuple[int, str, str]:
            if "-d" in argv:
                return (
                    0,
                    f"designated => {SHARED_REQ}\n",
                    f"stderr with path {old_r} and hash H\"SECRET\"",
                )
            return 0, "", "stderr SECRET"

        buf = StringIO()
        with mock.patch.object(permission_preflight, "_default_run_codesign", side_effect=runner):
            with mock.patch("sys.stdout", buf):
                code = permission_preflight.main([old_r, new_r])
        out = buf.getvalue()
        self.assertEqual(code, 0)
        self.assertNotIn(old_r, out)
        self.assertNotIn(new_r, out)
        self.assertNotIn("SECRET", out)
        self.assertNotIn(SHARED_REQ, out)
        self.assertNotIn("stderr", out.lower())


if __name__ == "__main__":
    unittest.main()