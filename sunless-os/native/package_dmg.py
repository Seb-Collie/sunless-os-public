#!/usr/bin/env python3
"""Export a project-linked local Sunless disk image without changing the live app."""
import argparse
import os
from pathlib import Path
import tempfile

from build import SOURCE, APP_NAME, export, refuse_existing_destination, require_outside_project, run

README = """Sunless OS 0.5.1 - Local Mac package

This build is linked to the Sunless source project on the Mac that built it.
The app UI and icon are in the bundle. It does not include chat records,
local ledgers, credentials, the source checkout, or model-provider runtimes.

The live copy is installed in your user Applications folder. Use the app
there if you already have Sunless set up. Keep the source checkout in place.
Grok Build and Codex use their existing local setup and accounts.

This is an ad-hoc-signed, unnotarized development build, not a macOS release
for distribution to other computers. Do not replace a running installation.
"""


def package(output):
    output = output.expanduser().absolute()
    if output.suffix.lower() != '.dmg':
        raise ValueError('Output must end in .dmg')
    require_outside_project(output.parent, SOURCE.parent)
    output.parent.mkdir(parents=True, exist_ok=True)
    refuse_existing_destination(output)
    with tempfile.TemporaryDirectory(prefix='sunless-dmg-', dir=output.parent) as temporary:
        base = Path(temporary)
        staging = base/'contents'
        export(staging)
        if not (staging/APP_NAME).is_dir():
            raise RuntimeError('App export failed')
        (staging/'Read Me.txt').write_text(README)
        image = base/'Sunless.dmg'
        run('/usr/bin/hdiutil','create','-quiet','-format','UDZO','-fs','HFS+',
            '-volname','Sunless OS 0.5.1','-srcfolder',staging,image)
        run('/usr/bin/hdiutil','verify','-quiet',image)
        os.link(image, output)  # Atomic no-clobber publish; same volume as the output.
    print('Verified local disk image:',output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output',type=Path)
    package(parser.parse_args().output)
