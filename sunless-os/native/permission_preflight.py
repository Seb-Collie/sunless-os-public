"""Read-only Mac update identity preflight; never reads or changes privacy grants."""
from __future__ import annotations

import math
import os
import plistlib
import re
import subprocess
import sys
from dataclasses import dataclass
from enum import Enum
from typing import Callable, Optional, Sequence, Tuple
from xml.parsers.expat import ExpatError

CODESIGN_PATH = "/usr/bin/codesign"
DEFAULT_TIMEOUT_SEC = 5.0
LIMIT = 64 * 1024
MAX_REQUIREMENT_LEN = 4096
_DESIGNATED = re.compile(r"^\s*#?\s*designated\s*=>\s*(.*)$")
_STRICT = ("-v", "--strict")


class PreflightStatus(str, Enum):
    INVALID = "invalid"
    UNKNOWN = "unknown"
    MISMATCHED = "mismatched"
    COMPATIBLE = "compatible"


@dataclass(frozen=True)
class PreflightResult:
    status: PreflightStatus
    message: str
    action: str


_MESSAGES = {
    PreflightStatus.INVALID: (
        "One or more bundle paths or metadata failed local .app validation.",
        "Use two valid local application bundles; do not assume permission continuity.",
    ),
    PreflightStatus.UNKNOWN: (
        "Could not verify code signatures and reciprocal designated requirements.",
        "Treat permission continuity as unknown before stopping the current app.",
    ),
    PreflightStatus.MISMATCHED: (
        "Verified bundles do not share compatible update identities.",
        "Plan for a possible macOS privacy prompt before stopping the current app.",
    ),
    PreflightStatus.COMPATIBLE: (
        "Bundle identifiers and both designated requirement checks agree.",
        "Identity check passed; macOS may still prompt or deny access.",
    ),
}


def _result(status: PreflightStatus) -> PreflightResult:
    return PreflightResult(status, *_MESSAGES[status])


def _absolute_app(path: object) -> bool:
    return (
        type(path) is str and len(path) <= 4096 and os.path.isabs(path)
        and path.endswith(".app") and "\x00" not in path
    )


def is_supported_app_bundle(path: str) -> bool:
    if not _absolute_app(path) or os.path.islink(path):
        return False
    contents = os.path.join(path, "Contents")
    info = os.path.join(contents, "Info.plist")
    return not os.path.islink(contents) and not os.path.islink(info) and os.path.isfile(info)


def _bundle_identifier(path: str) -> Optional[str]:
    try:
        with open(os.path.join(path, "Contents", "Info.plist"), "rb") as stream:
            raw = stream.read(LIMIT + 1)
        if len(raw) > LIMIT:
            return None
        info = plistlib.loads(raw)
        value = info.get("CFBundleIdentifier") if isinstance(info, dict) else None
    except (OSError, ValueError, TypeError, plistlib.InvalidFileException, OverflowError, RecursionError, ExpatError):
        return None
    return value if type(value) is str and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]{0,159}", value) else None


def parse_designated_requirement(output: str) -> Optional[str]:
    if type(output) is not str or len(output) > LIMIT:
        return None
    lines = output.splitlines()
    if len(lines) > 256 or any(len(line) > 8192 for line in lines):
        return None
    values = [m.group(1).strip() for line in lines if (m := _DESIGNATED.fullmatch(line))]
    if len(values) != 1 or not (0 < len(values[0]) <= MAX_REQUIREMENT_LEN) or not values[0].isprintable():
        return None
    return values[0]


def _allowed_codesign_argv(argv: Sequence[str]) -> bool:
    if len(argv) < 4 or argv[0] != CODESIGN_PATH or not _absolute_app(argv[-1]):
        return False
    flags = tuple(argv[1:-1])
    if flags in (("-d", "-r-"), _STRICT):
        return True
    if len(flags) == 4 and flags[:3] == (*_STRICT, "-R"):
        req = flags[3]
        return type(req) is str and req.startswith("=") and 1 < len(req) <= MAX_REQUIREMENT_LEN + 1 and req.isprintable()
    return False


RunCodesign = Callable[[Sequence[str], float], Tuple[int, str, str]]


def _default_run_codesign(argv: Sequence[str], timeout: float) -> Tuple[int, str, str]:
    if not _allowed_codesign_argv(argv):
        return -1, "", ""
    try:
        proc = subprocess.run(list(argv), capture_output=True, text=True, errors="replace",
                              timeout=timeout, shell=False, check=False,
                              env={"LC_ALL": "C", "PATH": "/usr/bin:/bin"})
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return -1, "", ""
    combined = (proc.stdout or "") + "\n" + (proc.stderr or "")
    return (proc.returncode, combined, proc.stderr or "") if len(combined) <= LIMIT else (-1, "", "")


def check_update_compatibility(
    old_app: str, new_app: str, *, timeout: float = DEFAULT_TIMEOUT_SEC,
    run_codesign: Optional[RunCodesign] = None,
) -> PreflightResult:
    if not all(is_supported_app_bundle(p) for p in (old_app, new_app)):
        return _result(PreflightStatus.INVALID)
    if type(timeout) not in (int, float) or not (0 < timeout <= 10) or not math.isfinite(timeout):
        return _result(PreflightStatus.UNKNOWN)
    paths = (os.path.realpath(old_app), os.path.realpath(new_app))
    ids = [_bundle_identifier(path) for path in paths]
    if not all(ids):
        return _result(PreflightStatus.INVALID)
    call = run_codesign or _default_run_codesign
    if any(call([CODESIGN_PATH, *_STRICT, path], timeout)[0] != 0 for path in paths):
        return _result(PreflightStatus.UNKNOWN)
    if ids[0] != ids[1]:
        return _result(PreflightStatus.MISMATCHED)
    requirements = []
    for path in paths:
        code, output, _ = call([CODESIGN_PATH, "-d", "-r-", path], timeout)
        req = parse_designated_requirement(output) if code == 0 else None
        if not req:
            return _result(PreflightStatus.UNKNOWN)
        requirements.append(req)
    checks = []
    for path, other in zip(paths, reversed(requirements)):
        code, output, _ = call([CODESIGN_PATH, *_STRICT, "-R", "=" + other, path], timeout)
        if code == 0:
            checks.append(True)
        elif code in (1, 3) and "code failed to satisfy specified code requirement" in output:
            checks.append(False)
        else:
            return _result(PreflightStatus.UNKNOWN)
    return _result(PreflightStatus.COMPATIBLE if all(checks) else PreflightStatus.MISMATCHED)


def main(argv: Optional[Sequence[str]] = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if args in (["--help"], ["-h"]):
        print("Usage: permission_preflight.py OLD_APP NEW_APP (absolute local .app paths)")
        return 0
    result = check_update_compatibility(*args) if len(args) == 2 else _result(PreflightStatus.INVALID)
    print(f"status: {result.status.value}\nsummary: {result.message}\naction: {result.action}")
    return {"compatible": 0, "mismatched": 1, "unknown": 2, "invalid": 3}[result.status.value]


if __name__ == "__main__":
    sys.exit(main())
