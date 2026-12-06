#!/usr/bin/env python3
"""Generate and strictly validate OmniMusic latest.json update manifest."""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import pathlib
import re
import sys
import urllib.parse

HEX64_RE = re.compile(r'^[0-9a-f]{64}$')
SAFE_APK_NAME_RE = re.compile(r'^[a-zA-Z0-9][a-zA-Z0-9._-]*\.apk$')
MAX_ALLOWED_APK_BYTES = 250 * 1024 * 1024
ALLOWED_APK_HOSTS: tuple[str, ...] = (
    'github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
)
EXPECTED_APP_IDS: dict[str, str] = {
    'production': 'com.omnimusic.app',
    'test': 'com.omnimusic.app.dev',
}


def sha256_file(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def normalize_cert_sha256(value: str) -> str:
    cleaned = value.strip().replace(':', '').lower()
    if not HEX64_RE.fullmatch(cleaned):
        raise ValueError(f'Invalid signingCertificateSha256 (expected 64 hex chars): {value}')
    return cleaned


def validate_apk_url(raw_url: str) -> str:
    trimmed = raw_url.strip()
    if not trimmed or len(trimmed) > 2048 or '\\' in trimmed or any(ord(c) < 0x20 or ord(c) == 0x7F for c in trimmed):
        raise ValueError(f'Malformed or unsafe apk.url: {raw_url}')
    parsed = urllib.parse.urlparse(trimmed)
    if parsed.scheme != 'https':
        raise ValueError(f'apk.url must use HTTPS: {raw_url}')
    if parsed.username or parsed.password:
        raise ValueError(f'apk.url must not contain credentials: {raw_url}')
    if parsed.port not in (None, 443):
        raise ValueError(f'apk.url must use standard port 443: {raw_url}')
    host = (parsed.hostname or '').lower()
    if not host or not any(host == h or host.endswith(f'.{h}') for h in ALLOWED_APK_HOSTS):
        raise ValueError(f'apk.url host is not in allowlist: {host}')
    return trimmed


def main() -> int:
    parser = argparse.ArgumentParser(description='Generate validated update manifest JSON.')
    parser.add_argument('--variant', choices=sorted(EXPECTED_APP_IDS.keys()), default='production')
    parser.add_argument('--app-id', required=True)
    parser.add_argument('--version-name', required=True)
    parser.add_argument('--version-code', type=int, required=True)
    parser.add_argument('--min-supported-version-code', type=int, default=1)
    parser.add_argument('--mandatory', action='store_true')
    parser.add_argument('--apk-url', required=True)
    parser.add_argument('--apk-path', required=True)
    parser.add_argument('--cert-sha256', required=True)
    parser.add_argument('--min-sdk', type=int, default=24)
    parser.add_argument('--release-notes-json', default='')
    parser.add_argument('--output', required=True)
    args = parser.parse_args()

    expected_app_id = EXPECTED_APP_IDS[args.variant]
    if args.app_id != expected_app_id:
        print(f'[ERROR] Manifest appId for {args.variant} must be {expected_app_id}, got {args.app_id}')
        return 1
    if not args.version_name.strip() or any(ord(c) < 0x20 or ord(c) == 0x7F for c in args.version_name):
        print(f'[ERROR] Invalid versionName: {args.version_name}')
        return 1
    if args.version_code <= 0:
        print(f'[ERROR] versionCode must be positive, got {args.version_code}')
        return 1
    if args.min_supported_version_code <= 0 or args.min_supported_version_code > args.version_code:
        print(
            f'[ERROR] minimumSupportedVersionCode ({args.min_supported_version_code}) must be in 1..{args.version_code}'
        )
        return 1
    try:
        validated_apk_url = validate_apk_url(args.apk_url)
    except ValueError as exc:
        print(f'[ERROR] {exc}')
        return 1
    if args.min_sdk < 24:
        print(f'[ERROR] minimumAndroidSdk must be >= 24, got {args.min_sdk}')
        return 1

    apk_path = pathlib.Path(args.apk_path)
    if not apk_path.is_file():
        print(f'[ERROR] APK file not found: {apk_path}')
        return 1

    file_name = apk_path.name
    if (
        '/' in file_name
        or '\\' in file_name
        or '..' in file_name
        or len(file_name) > 128
        or not SAFE_APK_NAME_RE.fullmatch(file_name)
    ):
        print(f'[ERROR] Unsafe apk fileName: {file_name}')
        return 1

    size_bytes = apk_path.stat().st_size
    if size_bytes <= 0 or size_bytes > MAX_ALLOWED_APK_BYTES:
        print(f'[ERROR] APK sizeBytes out of allowed range: {size_bytes}')
        return 1

    apk_sha256 = sha256_file(apk_path)
    if not HEX64_RE.fullmatch(apk_sha256):
        print(f'[ERROR] Invalid computed APK SHA-256: {apk_sha256}')
        return 1

    try:
        cert_sha256 = normalize_cert_sha256(args.cert_sha256)
    except ValueError as exc:
        print(f'[ERROR] {exc}')
        return 1

    if args.release_notes_json.strip():
        try:
            notes = json.loads(args.release_notes_json)
        except json.JSONDecodeError as exc:
            print(f'[ERROR] Invalid releaseNotes JSON: {exc}')
            return 1
        if not isinstance(notes, list) or not all(isinstance(item, str) for item in notes):
            print('[ERROR] releaseNotes must be a JSON array of strings')
            return 1
    else:
        app_label = 'OmniMusic' if args.variant == 'production' else 'OmniMusic Test'
        notes = [f'{app_label} {args.version_name} sürümü.']

    manifest = {
        'schemaVersion': 1,
        'appId': args.app_id,
        'versionName': args.version_name.strip(),
        'versionCode': args.version_code,
        'minimumSupportedVersionCode': args.min_supported_version_code,
        'mandatory': bool(args.mandatory),
        'publishedAt': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        'apk': {
            'url': validated_apk_url,
            'fileName': file_name,
            'sizeBytes': size_bytes,
            'sha256': apk_sha256,
            'signingCertificateSha256': cert_sha256,
        },
        'releaseNotes': notes,
        'minimumAndroidSdk': args.min_sdk,
    }

    output_path = pathlib.Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(f'UPDATE_MANIFEST_OK ({output_path})')
    return 0


if __name__ == '__main__':
    sys.exit(main())
