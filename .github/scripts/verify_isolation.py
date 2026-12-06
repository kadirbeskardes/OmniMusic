#!/usr/bin/env python3
"""Static and bundle/APK environment isolation checks for OmniMusic CI."""

from __future__ import annotations

import argparse
import fnmatch
import glob
import pathlib
import re
import subprocess
import sys
import zipfile

FORBIDDEN_PROD_BUNDLE_TERMS: tuple[str, ...] = (
    'com.omnimusic.app.dev',
    'Test Geliştirici Menüsü',
    'Yalnızca Test Ortamı',
    'DebugMenuScreen',
    'TestDiagnostics',
    'DEBUG_STRINGS',
    'omnimusic-test.db',
)

FORBIDDEN_PROD_APK_ONLY_TERMS: tuple[str, ...] = (
    'expo-dev-client',
    'expo-dev-launcher',
)

REQUIRED_TEST_BUNDLE_TERMS: tuple[str, ...] = (
    'com.omnimusic.app.dev',
    'Yalnızca Test Ortamı',
    'Test Geliştirici Menüsü',
    'TestDiagnostics',
    'omnimusic-test.db',
)


def contains_bundle_term(data: bytes, term: str) -> bool:
    """Hermes stores ASCII strings as UTF-8 and non-ASCII strings as UTF-16LE."""
    return term.encode('utf-8') in data or term.encode('utf-16le') in data

FORBIDDEN_TRACKED_FILE_PATTERNS: tuple[str, ...] = (
    '*.jks',
    '*.keystore',
    '*.p12',
    '*.pem',
    '*.key',
    'keystore.properties',
    '.env',
    '.env.*.local',
)

SECRET_CONTENT_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r'ghp_[A-Za-z0-9]{20,}'),
    re.compile(r'github_pat_[A-Za-z0-9_]{20,}'),
    re.compile(r'-----BEGIN [A-Z ]*PRIVATE KEY-----'),
)

FORBIDDEN_PROD_IMPORT_PATTERN = re.compile(r'@/debug|environments/test|\.\./debug')


def check_repo_safety() -> int:
    tracked = subprocess.check_output(['git', 'ls-files'], text=True).splitlines()
    for rel_path in tracked:
        name = pathlib.Path(rel_path).name
        for pattern in FORBIDDEN_TRACKED_FILE_PATTERNS:
            if fnmatch.fnmatch(name, pattern) or fnmatch.fnmatch(rel_path, pattern):
                print(f'[ERROR] Secret/keystore file must not be tracked in git: {rel_path}')
                return 1

    scan_targets = [pathlib.Path('app.config.ts'), *pathlib.Path('src').rglob('*')]
    for path in scan_targets:
        if not path.is_file():
            continue
        text = path.read_text(encoding='utf-8', errors='ignore')
        for pattern in SECRET_CONTENT_PATTERNS:
            if pattern.search(text):
                print(f'[ERROR] Potential hardcoded secret matched {pattern.pattern} in {path}')
                return 1

    prod_dir = pathlib.Path('src/environments/production')
    if not prod_dir.is_dir():
        print('[ERROR] Missing src/environments/production directory')
        return 1

    for path in sorted(prod_dir.rglob('*')):
        if not path.is_file():
            continue
        text = path.read_text(encoding='utf-8')
        if FORBIDDEN_PROD_IMPORT_PATTERN.search(text):
            print(f'[ERROR] Forbidden test/debug reference in production module: {path}')
            return 1

    print('REPO_SAFETY_OK')
    return 0


def check_prod_bundle(pattern: str) -> int:
    paths = sorted(glob.glob(pattern))
    if not paths:
        print(f'[ERROR] No bundle files matched pattern: {pattern}')
        return 1

    for path in paths:
        data = pathlib.Path(path).read_bytes()
        found = [term for term in FORBIDDEN_PROD_BUNDLE_TERMS if contains_bundle_term(data, term)]
        if found:
            print(f'[ERROR] Forbidden test/debug terms found in {path}: {found}')
            return 1

    print(f'PROD_BUNDLE_ISOLATION_OK ({len(paths)} bundle(s) checked)')
    return 0


def check_test_bundle(pattern: str) -> int:
    paths = sorted(glob.glob(pattern))
    if not paths:
        print(f'[ERROR] No test bundle files matched pattern: {pattern}')
        return 1

    for path in paths:
        data = pathlib.Path(path).read_bytes()
        missing = [term for term in REQUIRED_TEST_BUNDLE_TERMS if not contains_bundle_term(data, term)]
        if missing:
            print(f'[ERROR] Expected test/debug markers missing from {path}: {missing}')
            return 1

    print(f'TEST_BUNDLE_ISOLATION_OK ({len(paths)} bundle(s) checked)')
    return 0


def check_prod_apk(apk_path: str) -> int:
    apk = pathlib.Path(apk_path)
    if not apk.is_file():
        print(f'[ERROR] APK not found: {apk}')
        return 1

    with zipfile.ZipFile(apk) as zf:
        names = zf.namelist()
        dev_entries = [n for n in names if 'devlauncher' in n.lower() or 'devmenu' in n.lower()]
        if dev_entries:
            print(f'[ERROR] Dev launcher/menu entries found in production APK: {dev_entries}')
            return 1

        if 'assets/index.android.bundle' not in names:
            print('[ERROR] Missing assets/index.android.bundle in production APK')
            return 1

        bundle = zf.read('assets/index.android.bundle')
        forbidden = [*FORBIDDEN_PROD_BUNDLE_TERMS, *FORBIDDEN_PROD_APK_ONLY_TERMS]
        found = [term for term in forbidden if contains_bundle_term(bundle, term)]
        if found:
            print(f'[ERROR] Forbidden test/debug terms in production APK bundle: {found}')
            return 1

    print(f'PROD_APK_ISOLATION_OK ({apk})')
    return 0


def check_test_apk(apk_path: str) -> int:
    apk = pathlib.Path(apk_path)
    if not apk.is_file():
        print(f'[ERROR] APK not found: {apk}')
        return 1

    with zipfile.ZipFile(apk) as zf:
        if 'assets/index.android.bundle' not in zf.namelist():
            print('[ERROR] Missing assets/index.android.bundle in test APK')
            return 1

        bundle = zf.read('assets/index.android.bundle')
        missing = [term for term in REQUIRED_TEST_BUNDLE_TERMS if not contains_bundle_term(bundle, term)]
        if missing:
            print(f'[ERROR] Expected test/debug markers missing from test APK bundle: {missing}')
            return 1

    print(f'TEST_APK_DEBUG_TOOLS_OK ({apk})')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description='Verify OmniMusic environment isolation.')
    subparsers = parser.add_subparsers(dest='mode', required=True)

    subparsers.add_parser('repo-safety')

    bundle_parser = subparsers.add_parser('prod-bundle')
    bundle_parser.add_argument('pattern')

    test_bundle_parser = subparsers.add_parser('test-bundle')
    test_bundle_parser.add_argument('pattern')

    prod_apk_parser = subparsers.add_parser('prod-apk')
    prod_apk_parser.add_argument('apk_path')

    test_apk_parser = subparsers.add_parser('test-apk')
    test_apk_parser.add_argument('apk_path')

    args = parser.parse_args()
    if args.mode == 'repo-safety':
        return check_repo_safety()
    if args.mode == 'prod-bundle':
        return check_prod_bundle(args.pattern)
    if args.mode == 'test-bundle':
        return check_test_bundle(args.pattern)
    if args.mode == 'prod-apk':
        return check_prod_apk(args.apk_path)
    if args.mode == 'test-apk':
        return check_test_apk(args.apk_path)
    return 1


if __name__ == '__main__':
    sys.exit(main())
