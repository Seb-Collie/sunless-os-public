# macOS update permissions preflight (Sunless)

This note supports **release planning** when users replace an installed Sunless `.app` with a newer build. It does **not** change system privacy settings, handle signing keys, or bypass Apple’s Transparency, Consent, and Control (TCC) framework.

## Why identity matters

macOS associates many privacy grants (for example **Documents** folder access) with the **code identity** of the application that requested them. When an update is installed, the system may treat the new binary as a different app if its **designated requirement** does not match what TCC expects, which can lead to **new consent prompts** even when the product intent is unchanged.

Using a **stable, Apple-issued signing identity** appropriate to the release (consistent Team ID and signing practice across builds that should be treated as the same app) **reduces needless prompts**. That is a packaging and release discipline choice—not a way to circumvent privacy rules or to guarantee access without user consent.

## What the preflight tool does

`native/permission_preflight.py` is a **read-only** helper run **before** a future update, with **two explicit local `.app` bundle paths**:

1. The **currently installed** application bundle (for example the build users are running today).
2. The **replacement** bundle planned for the update.

On macOS it:

- Validates local bundle metadata and checks both signature seals using only Apple’s **`/usr/bin/codesign`** (argv, no shell, bounded timeout).
- Reads each bundle’s **designated requirement** from `codesign -d -r-` output, including Apple’s **explicit** (`designated => …`) and **implicit ad-hoc** (`# designated => …`, tied to **cdhash**) forms described in [TN3127 Inside Code Signing: Requirements](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements/).
- Performs **reciprocal** checks with `codesign -v --strict -R "=…"` (whether each bundle satisfies the other’s designated requirement).

The tool **does not**:

- Read or modify the TCC database or System Settings privacy entries
- Sign, re-sign, or alter bundles
- Prompt the user, start or quit applications, or change OS permissions
- Print raw paths, hashes, requirement expressions, signing identities, or `codesign` stderr

## Interpreting results

Outcomes are intentionally conservative:

| Status | Meaning | Suggested action |
|--------|---------|------------------|
| **invalid** / **unknown** | Paths failed validation or requirements could not be determined reliably. | **Gate** release assumptions; do not treat permission continuity as established. |
| **mismatched** | Signatures verified, but bundle identifiers differ or Apple reports a designated requirement mismatch. | **Plan** for a possible macOS privacy prompt **before** stopping the existing app; communicate that Documents (and other) access may need to be granted again. |
| **compatible** | Bundle identifiers match and both reciprocal `codesign -R` checks succeeded. | **No warning from this identity check**, but **never** interpret this as a guarantee that all OS privacy access is preserved—only macOS and the user’s prior choices determine that. |

A successful compatibility result means the **signing identity story is consistent** between the two bundles for Apple’s designated-requirement machinery. It is **not** an entitlement extension, not a TCC bypass, and not legal or product permission to access user data without appropriate consent.

## Relationship to Sunless #52 / Documents access

Users already waiting on **Documents** permission for an existing install are unaffected by running this tool: it does not write to either bundle or reset or expedite TCC. If an update is **mismatched**, they may see **another** prompt after switching to the new app; release notes and support flows should account for that.

## Testing on a real Mac

Automated tests in the repository use **deterministic mocks** only. End-to-end verification against real `codesign` output should be performed **manually** on a Mac by someone with sufficient privileges, using **disposable** test `.app` bundles that may be discarded afterward. Do not run destructive or signing experiments against production user installs from this document alone.

## Wiring

This preflight is **standalone** and is **not** integrated into install scripts or update delivery. Teams may run it voluntarily during QA or release sign-off when comparing two local build artifacts.

Run `python3 native/permission_preflight.py "$OLD_APP" "$CANDIDATE_APP"` using absolute paths. Exit status is 0 for compatible, 1 for mismatched, 2 for unknown, and 3 for invalid. Do not use 0 alone as approval to replace a running installation.
