#!/usr/bin/env python3
"""Verify prebuilt Android Gradle and manifest configuration matches APP_VARIANT."""

from __future__ import annotations

import argparse
import pathlib
import re
import sys
import xml.etree.ElementTree as ET

EXPECTED = {
    'test': {
        'package': 'com.omnimusic.app.dev',
        'label': 'OmniMusic Test',
        'scheme': 'omnimusic-test',
        'forbidden_scheme': None,
    },
    'production': {
        'package': 'com.omnimusic.app',
        'label': 'OmniMusic',
        'scheme': 'omnimusic',
        'forbidden_scheme': 'omnimusic-test',
    },
}


def main() -> int:
    parser = argparse.ArgumentParser(description='Verify generated Android configuration.')
    parser.add_argument('--variant', choices=['test', 'production'], required=True)
    args = parser.parse_args()

    spec = EXPECTED[args.variant]

    gradle_path = pathlib.Path('android/app/build.gradle')
    wrapper_path = pathlib.Path('android/gradle/wrapper/gradle-wrapper.properties')
    strings_path = pathlib.Path('android/app/src/main/res/values/strings.xml')
    manifest_path = pathlib.Path('android/app/src/main/AndroidManifest.xml')

    for required in (gradle_path, wrapper_path, strings_path, manifest_path):
        if not required.is_file():
            print(f'[ERROR] Missing generated Android file: {required}')
            return 1

    wrapper_text = wrapper_path.read_text(encoding='utf-8')
    if 'gradle-9.6.1-bin.zip' not in wrapper_text:
        print(f'[ERROR] Expected Gradle 9.6.1 wrapper distributionUrl in {wrapper_path}')
        return 1
    if 'distributionSha256Sum=9c0f7faeeb306cb14e4279a3e084ca6b596894089a0638e68a07c945a32c9e14' not in wrapper_text:
        print(f'[ERROR] Expected Gradle 9.6.1 distributionSha256Sum in {wrapper_path}')
        return 1

    gradle_text = gradle_path.read_text(encoding='utf-8')
    ns_match = re.search(r"namespace\s+['\"]([^'\"]+)['\"]", gradle_text)
    app_id_match = re.search(r"applicationId\s+['\"]([^'\"]+)['\"]", gradle_text)
    if not ns_match or ns_match.group(1) != spec['package']:
        print(f"[ERROR] Expected namespace {spec['package']}, got {ns_match.group(1) if ns_match else None}")
        return 1
    if not app_id_match or app_id_match.group(1) != spec['package']:
        print(
            f"[ERROR] Expected applicationId {spec['package']}, got {app_id_match.group(1) if app_id_match else None}"
        )
        return 1

    strings_root = ET.fromstring(strings_path.read_text(encoding='utf-8'))
    app_name_el = strings_root.find("./string[@name='app_name']")
    app_name = app_name_el.text if app_name_el is not None else None
    if app_name != spec['label']:
        print(f"[ERROR] Expected app_name '{spec['label']}', got '{app_name}'")
        return 1

    manifest_text = manifest_path.read_text(encoding='utf-8')
    expected_scheme = f'android:scheme="{spec["scheme"]}"'
    if expected_scheme not in manifest_text:
        print(f'[ERROR] Expected {expected_scheme} in AndroidManifest.xml')
        return 1

    forbidden_scheme = spec['forbidden_scheme']
    if forbidden_scheme and f'android:scheme="{forbidden_scheme}"' in manifest_text:
        print(f'[ERROR] Forbidden test scheme {forbidden_scheme} found in production AndroidManifest.xml')
        return 1

    if args.variant == 'production' and 'devlauncher' in manifest_text.lower():
        print('[ERROR] DevLauncher reference found in production AndroidManifest.xml')
        return 1

    print(f"ANDROID_CONFIG_OK ({args.variant}: {spec['package']} / {spec['label']})")
    return 0


if __name__ == '__main__':
    sys.exit(main())
