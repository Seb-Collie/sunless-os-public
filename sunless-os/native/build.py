#!/usr/bin/env python3
"""Build and install the native app outside the synced project directory."""
import argparse
import fcntl
import hashlib
import json
import os
import pathlib
import plistlib
import shutil
import subprocess
import tempfile
import uuid

SOURCE = pathlib.Path(__file__).resolve().parent.parent
NATIVE = pathlib.Path(__file__).resolve().parent
APP_NAME = 'Sunless OS.app'
BUNDLE_ID = 'local.sunless.realm'
ICON_PNG = NATIVE / 'SunlessIcon.png'
ICON_BASE = 'SunlessIcon'
BUILD_IDENTITY_FILE = 'build-identity.generated.js'

_ICONSET_ENTRIES = (
    (16, 'icon_16x16.png'),
    (32, 'icon_16x16@2x.png'),
    (32, 'icon_32x32.png'),
    (64, 'icon_32x32@2x.png'),
    (128, 'icon_128x128.png'),
    (256, 'icon_128x128@2x.png'),
    (256, 'icon_256x256.png'),
    (512, 'icon_256x256@2x.png'),
    (512, 'icon_512x512.png'),
    (1024, 'icon_512x512@2x.png'),
)


def run(*args):
    subprocess.run([str(arg) for arg in args], check=True)


def copy_bundle(source, target, *, into_new_directory=False):
    # copyfile copies data only: no Finder, resource-fork, or file-provider metadata.
    shutil.copytree(source, target, copy_function=shutil.copyfile,
                    ignore=shutil.ignore_patterns('.DS_Store', '._*'),
                    dirs_exist_ok=into_new_directory)
    (target / 'Contents/MacOS/SunlessOS').chmod(0o755)


def verify(app):
    run('/usr/bin/codesign', '--verify', '--deep', '--strict', app)


def refuse_existing_destination(path):
    """Refuse export or install targets that already exist, including broken symlinks."""
    if path.is_symlink() or path.exists():
        raise ValueError('Destination already exists: ' + str(path))


def require_outside_project(directory, project):
    directory = directory.expanduser().resolve()
    project = project.resolve()
    if directory == project or project in directory.parents:
        raise ValueError('Install or export outside the project, preferably ~/Applications')


def build_icns(icon_png, icns_out):
    if not icon_png.is_file():
        raise FileNotFoundError('Missing app icon source: ' + str(icon_png))
    with tempfile.TemporaryDirectory(prefix='sunless-icon-', dir='/private/tmp') as temporary:
        iconset = pathlib.Path(temporary) / (ICON_BASE + '.iconset')
        iconset.mkdir()
        for size, name in _ICONSET_ENTRIES:
            run('/usr/bin/sips', '-z', str(size), str(size), str(icon_png),
                '--out', str(iconset / name))
        run('/usr/bin/iconutil', '-c', 'icns', str(iconset), '-o', str(icns_out))


def web_payload_fingerprint(web):
    """SHA-256 over the staged resource paths and bytes, never the checkout."""
    files = sorted((path.relative_to(web).as_posix().encode('utf-8'), path)
                   for path in web.rglob('*') if path.is_file() and path != web / BUILD_IDENTITY_FILE)
    payload_hash = hashlib.sha256(b'Sunless OS web payload\0v1\0')
    for relative_name, path in files:
        content_hash = hashlib.sha256()
        with path.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                content_hash.update(chunk)
        # Framing prevents path/content boundary aliases. No mtimes, machine
        # names, project binding, signing metadata, or self-referential file.
        payload_hash.update(len(relative_name).to_bytes(8, 'big'))
        payload_hash.update(relative_name)
        payload_hash.update(content_hash.digest())
    return payload_hash.hexdigest()


def write_build_identity(web):
    metadata = {'version': 1, 'algorithm': 'sha256', 'fingerprint': web_payload_fingerprint(web)}
    # WKWebView's read access for a local bundle includes sibling scripts but
    # file-URL fetch has different rules. Keep the generated script data-only.
    script = ("document.currentScript.dispatchEvent(new CustomEvent('sunless:packaged-build-identity',{detail:"
              + json.dumps(metadata, separators=(',', ':')) + '}));\n')
    (web / BUILD_IDENTITY_FILE).write_text(script, encoding='utf-8')


def assemble_app(app, project):
    """Build bundle layout, resources, icon, project binding, ad-hoc sign, and verify."""
    web = app / 'Contents/Resources/web'
    web.mkdir(parents=True)
    (app / 'Contents/MacOS').mkdir(parents=True)
    run('swiftc', '-O', '-module-cache-path', '/private/tmp/sunless-swift-cache',
        *sorted((NATIVE).glob('*.swift')), '-o', app / 'Contents/MacOS/SunlessOS',
        '-framework', 'Cocoa', '-framework', 'WebKit')
    for source in SOURCE.iterdir():
        if (source.name != BUILD_IDENTITY_FILE and not source.name.startswith('._')
                and source.is_file() and source.suffix in ('.js', '.css', '.html')):
            shutil.copyfile(source, web / source.name)
    for notice in ('markdown-it.LICENSE.txt', 'markdown-it.vendor.json'):
        shutil.copyfile(SOURCE / notice, web / notice)
    if (SOURCE / 'assets').exists():
        shutil.copytree(SOURCE / 'assets', web / 'assets', copy_function=shutil.copyfile,
                        ignore=shutil.ignore_patterns('.DS_Store', '._*', 'prompts-*.json', 'layout-v1.json'))
    write_build_identity(web)
    resources = app / 'Contents/Resources'
    (resources / 'project.json').write_text(json.dumps({'root': str(project)}))
    build_icns(ICON_PNG, resources / (ICON_BASE + '.icns'))
    with (app / 'Contents/Info.plist').open('wb') as stream:
        plistlib.dump({
            'CFBundleExecutable': 'SunlessOS',
            'CFBundleIdentifier': BUNDLE_ID,
            'CFBundleName': 'Sunless OS',
            'CFBundlePackageType': 'APPL',
            'CFBundleShortVersionString': '0.5.1',
            'CFBundleIconFile': ICON_BASE + '.icns',
            'CFBundleVersion': '503',
            'NSHighResolutionCapable': True,
            'NSPrincipalClass': 'NSApplication',
        }, stream)
    run('/usr/bin/codesign', '--force', '--deep', '--sign', '-', app)
    verify(app)


def require_owned_bundle(app, project):
    """Never replace a different app or another checkout's installation."""
    with (app / 'Contents/Info.plist').open('rb') as stream:
        info = plistlib.load(stream)
    config = json.loads((app / 'Contents/Resources/project.json').read_text())
    if info.get('CFBundleIdentifier') != BUNDLE_ID or pathlib.Path(config.get('root', '')).resolve() != project.resolve():
        raise ValueError('Existing app belongs to another project: ' + str(app))


def install(staged, applications, project_entry, project):
    applications.mkdir(parents=True, exist_ok=True)
    target = applications / APP_NAME
    # Resolve directories, not the final entry: an existing unexpected link is rejected.
    if target.is_symlink():
        raise ValueError('Installation target must not be a symbolic link: ' + str(target))
    if target.exists():
        require_owned_bundle(target, project)
    if project_entry.is_symlink():
        if project_entry.resolve() != target.resolve():
            raise ValueError('Project app shortcut points to another installation')
    elif project_entry.exists():
        require_owned_bundle(project_entry, project)
    backups = applications / '.sunless-backups'
    token = uuid.uuid4().hex[:12]
    backup = backups / ('previous-' + token + '.app')
    migrated = backups / ('project-' + token + '.app')
    with tempfile.TemporaryDirectory(prefix='.sunless-install-', dir=applications) as temporary:
        candidate = pathlib.Path(temporary) / APP_NAME
        copy_bundle(staged, candidate)
        verify(candidate)
        had_target = target.exists()
        had_shortcut = project_entry.is_symlink()
        link_changed = False
        link = project_entry.with_name('.sunless-link-' + token)
        if had_target:
            backups.mkdir(exist_ok=True)
            target.rename(backup)
        try:
            candidate.rename(target)
            verify(target)
            # Replace the project entry only after the local installation verifies.
            link.symlink_to(target, target_is_directory=True)
            if project_entry.exists() and not project_entry.is_symlink():
                backups.mkdir(exist_ok=True)
                shutil.move(str(project_entry), str(migrated))
            os.replace(link, project_entry)
            link_changed = True
            verify(project_entry)
        except BaseException:
            if link_changed and project_entry.is_symlink():
                project_entry.unlink()
            if target.exists():
                target.rename(pathlib.Path(temporary) / 'failed.app')
            if had_target:
                backup.rename(target)
            if migrated.exists() and not project_entry.exists():
                shutil.move(str(migrated), str(project_entry))
            elif had_shortcut and not project_entry.is_symlink():
                project_entry.symlink_to(target, target_is_directory=True)
            raise
        finally:
            if link.is_symlink():
                link.unlink()
    print('Installed: ' + str(target))
    print('Project shortcut: ' + str(project_entry))
    if backup.exists():
        print('Previous build preserved: ' + str(backup))
    if migrated.exists():
        print('Original project bundle preserved: ' + str(migrated))


def export_app(staged, export_dir, project):
    require_outside_project(export_dir, project)
    export_dir = export_dir.expanduser().resolve()
    export_dir.mkdir(parents=True, exist_ok=True)
    target = export_dir / APP_NAME
    refuse_existing_destination(target)
    target.mkdir()  # exclusive: never reuse an unexpected destination
    try:
        copy_bundle(staged, target, into_new_directory=True)
        verify(target)
    except BaseException:
        shutil.rmtree(target)
        raise
    print('Exported: ' + str(target))


def stage_assembled_app(project):
    with tempfile.TemporaryDirectory(prefix='sunless-build-', dir='/private/tmp') as temporary:
        app = pathlib.Path(temporary) / APP_NAME
        assemble_app(app, project)
        yield app


def build(applications):
    project = SOURCE.parent
    applications = applications.expanduser().resolve()
    require_outside_project(applications, project)
    applications.mkdir(parents=True, exist_ok=True)
    with (applications / '.sunless-build.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for app in stage_assembled_app(project):
            install(app, applications, SOURCE / APP_NAME, project)


def export(applications_dir):
    project = SOURCE.parent
    for app in stage_assembled_app(project):
        export_app(app, applications_dir, project)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--export-app-dir', type=pathlib.Path, default=None,
                        help='Export a signed .app to DIR (does not install or change the project shortcut)')
    parser.add_argument('--applications-dir', type=pathlib.Path, default=None,
                        help='Install into this Applications directory (default: ~/Applications)')
    args = parser.parse_args()
    if args.export_app_dir is not None and args.applications_dir is not None:
        parser.error('--export-app-dir and --applications-dir are mutually exclusive')
    if args.export_app_dir is not None:
        export(args.export_app_dir)
    else:
        build(args.applications_dir or pathlib.Path.home() / 'Applications')
