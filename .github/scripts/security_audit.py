#!/usr/bin/env python3
"""Comprehensive SAST, entropy secret scanning, supply-chain/SBOM, manifest attack-surface, and APK pentest audit for OmniMusic."""

from __future__ import annotations

import argparse
import ast
import datetime as dt
import hashlib
import json
import math
import pathlib
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from typing import Any

ANDROID_NS = '{http://schemas.android.com/apk/res/android}'

SECRET_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ('github_classic_token', re.compile(r'\bgh[pousr]_[A-Za-z0-9]{20,}\b')),
    ('github_fine_grained_token', re.compile(r'\bgithub_pat_[A-Za-z0-9_]{20,}\b')),
    ('aws_access_key', re.compile(r'\bAKIA[0-9A-Z]{16}\b')),
    ('google_api_key', re.compile(r'\bAIza[0-9A-Za-z_-]{35}\b')),
    ('slack_token', re.compile(r'\bxox[baprs]-[0-9A-Za-z-]{10,}\b')),
    ('stripe_live_key', re.compile(r'\bsk_live_[0-9a-zA-Z]{20,}\b')),
    ('jwt_token', re.compile(r'\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b')),
    ('private_key_block', re.compile(r'-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----')),
    ('basic_auth_url', re.compile(r'https?://[^/\s"\'`@$]+:[^/\s"\'`@$]+@[A-Za-z0-9.-]+')),
)

SYNTHETIC_PENTEST_FILES: frozenset[str] = frozenset(
    {
        '.github/scripts/security_audit.py',
        '.github/scripts/pentest_suite.py',
    }
)

TEST_SYNTHETIC_BASIC_AUTH_RE = re.compile(
    r'https?://user[^:/\s"\'`@$]*:[^/\s"\'`@$]*@[A-Za-z0-9.-]+'
)

SYNTHETIC_BASIC_AUTH_PLACEHOLDER_RE = re.compile(
    r'https?://user(?:\{i\})?:pass(?:\{i\})?@github\.com'
)


def is_test_source_path(rel: str) -> bool:
    """Return True for unit/integration test paths that may hold synthetic URL fixtures."""
    parts = pathlib.PurePosixPath(rel).parts
    if len(parts) >= 2 and parts[0] == '__tests__':
        return True
    return (
        len(parts) >= 5
        and parts[0] == 'modules'
        and parts[2:5] == ('android', 'src', 'test')
    )


def find_secret_pattern_matches(text: str, rel_path: str) -> list[str]:
    """Return secret pattern names matched in `text`, allowing only synthetic test placeholders."""
    is_pentest = rel_path in SYNTHETIC_PENTEST_FILES
    is_test = is_test_source_path(rel_path)
    matched_names: list[str] = []
    for name, pattern in SECRET_PATTERNS:
        for match in pattern.finditer(text):
            if name == 'basic_auth_url':
                literal = match.group(0)
                if is_pentest and SYNTHETIC_BASIC_AUTH_PLACEHOLDER_RE.fullmatch(literal):
                    continue
                if is_test and TEST_SYNTHETIC_BASIC_AUTH_RE.fullmatch(literal):
                    continue
            matched_names.append(name)
            break
    return matched_names

CREDENTIAL_ASSIGNMENT_RE = re.compile(
    r"""(?i)\b(?:api_?key|secret_?key|private_?key|access_?token|auth_?token|keystore_?pass(?:word)?|signing_?pass(?:word)?)\b\s*[:=]\s*['"]([^'"\s]{20,})['"]"""
)

TS_DANGEROUS_SINKS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ('eval_call', re.compile(r'\beval\s*\(')),
    ('new_function', re.compile(r'\bnew\s+Function\s*\(')),
    ('dangerously_set_html', re.compile(r'\bdangerouslySetInnerHTML\b')),
    ('tls_reject_disabled', re.compile(r'rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED')),
    ('child_process_import', re.compile(r'child_process')),
    ('weak_crypto_md5_sha1', re.compile(r"""createHash\s*\(\s*['"](?:md5|sha1)['"]\s*\)""", re.IGNORECASE)),
)

KOTLIN_DANGEROUS_SINKS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ('runtime_exec', re.compile(r'Runtime\.getRuntime\(\)\.exec|ProcessBuilder')),
    ('file_uri_share', re.compile(r'Uri\.fromFile\s*\(')),
    ('world_readable_mode', re.compile(r'MODE_WORLD_READABLE|MODE_WORLD_WRITEABLE')),
    ('trust_all_tls', re.compile(r'TrustAll|ALLOW_ALL_HOSTNAME_VERIFIER|X509TrustManager')),
    ('custom_hostname_bypass', re.compile(r'HostnameVerifier\s*\{[^}]*true\s*\}')),
    ('dynamic_dex_loader', re.compile(r'\b(?:DexClassLoader|PathClassLoader|InMemoryDexClassLoader)\b')),
    ('webview_js_bridge', re.compile(r'addJavascriptInterface|setAllowUniversalAccessFromFileURLs')),
    ('weak_hash_algo', re.compile(r'MessageDigest\.getInstance\s*\(\s*"(?:MD5|SHA-1|SHA1)"\s*\)')),
    ('silent_install_perm', re.compile(r'android\.permission\.INSTALL_PACKAGES')),
)

BANNED_PROVIDER_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ('banned_legacy_pkg', re.compile(r'\b(?:ffmpeg-kit|youtube-dl-exec)\b', re.IGNORECASE)),
)

BANNED_DEX_MARKERS: tuple[bytes, ...] = (
    b'ffmpegkit',
    b'ALLOW_ALL_HOSTNAME_VERIFIER',
    b'TrustAllX509',
    b'MODE_WORLD_READABLE',
)

BANNED_NPM_PACKAGES: tuple[str, ...] = (
    'ffmpeg-kit-react-native',
    'youtube-dl-exec',
)

ALLOWED_INSTALL_SCRIPT_PACKAGES: frozenset[str] = frozenset(
    {
        'node_modules/@parcel/watcher',
        'node_modules/fsevents',
    }
)

FORBIDDEN_LICENSE_TOKENS: tuple[str, ...] = (
    'AGPL',
    'SSPL',
    'BUSL',
    'UNLICENSED',
)

FORBIDDEN_APK_FILE_EXTENSIONS: tuple[str, ...] = (
    '.jks',
    '.keystore',
    '.p12',
    '.pem',
    '.key',
    '.env',
    '.sh',
    '.bat',
    '.exe',
)

FORBIDDEN_APK_FILENAMES: frozenset[str] = frozenset(
    {
        'google-services.json',
        'keystore.properties',
        'local.properties',
    }
)

FORBIDDEN_ANDROID_PERMISSIONS: frozenset[str] = frozenset(
    {
        'android.permission.RECORD_AUDIO',
        'android.permission.CAMERA',
        'android.permission.ACCESS_FINE_LOCATION',
        'android.permission.ACCESS_COARSE_LOCATION',
        'android.permission.ACCESS_BACKGROUND_LOCATION',
        'android.permission.READ_CONTACTS',
        'android.permission.WRITE_CONTACTS',
        'android.permission.READ_SMS',
        'android.permission.SEND_SMS',
        'android.permission.RECEIVE_SMS',
        'android.permission.READ_CALL_LOG',
        'android.permission.READ_PHONE_STATE',
        'android.permission.SYSTEM_ALERT_WINDOW',
        'android.permission.INSTALL_PACKAGES',
        'android.permission.MANAGE_EXTERNAL_STORAGE',
        'android.permission.WRITE_SETTINGS',
        'android.permission.QUERY_ALL_PACKAGES',
    }
)

ALLOWED_EXPORTED_COMPONENT_SUBSTRINGS: dict[str, tuple[str, ...]] = {
    'test': (
        '.MainActivity',
        'expo.modules.devlauncher',
        'expo.modules.devmenu',
        'androidx.profileinstaller.ProfileInstallReceiver',
        'androidx.work.impl.',
        'expo.modules.audio.',
    ),
    'production': (
        '.MainActivity',
        'androidx.profileinstaller.ProfileInstallReceiver',
        'androidx.work.impl.',
        'expo.modules.audio.',
    ),
}

EXPECTED_DEEP_LINK_SCHEMES: dict[str, str] = {
    'test': 'omnimusic-test',
    'production': 'omnimusic',
}

PROD_ONLY_SECRETS: tuple[str, ...] = (
    'ANDROID_KEYSTORE_BASE64',
    'ANDROID_KEYSTORE_PASSWORD',
    'ANDROID_KEY_PASSWORD',
    'ANDROID_KEY_ALIAS',
)

UNTRUSTED_WORKFLOW_EXPR_PATTERN = re.compile(
    r'\$\{\{\s*github\.event\.(?:pull_request\.(?:title|body|head\.ref)|issue\.(?:title|body)|comment\.body|head_commit\.message)'
)

PIPE_TO_SHELL_PATTERN = re.compile(r'\b(?:curl|wget)\b[^\n|]*\|\s*(?:ba)?sh\b')

CLEARTEXT_HTTP_PATTERN = re.compile(r'http://(?!schemas\.android\.com|www\.w3\.org)')
EXPLICIT_ANY_RE = re.compile(r':\s*any\b|\bas\s+any\b')


def shannon_entropy(text: str) -> float:
    if not text:
        return 0.0
    freq: dict[str, int] = {}
    for ch in text:
        freq[ch] = freq.get(ch, 0) + 1
    length = len(text)
    return -sum((count / length) * math.log2(count / length) for count in freq.values())


def fail(errors: list[str], report: dict[str, Any] | None = None, report_path: str | None = None) -> int:
    for err in errors:
        print(f'[SECURITY ERROR] {err}')
    if report_path and report is not None:
        report['status'] = 'failed'
        report['errors'] = errors
        out = pathlib.Path(report_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    return 1


def succeed(label: str, report: dict[str, Any] | None = None, report_path: str | None = None) -> int:
    if report_path and report is not None:
        report['status'] = 'passed'
        report['errors'] = []
        out = pathlib.Path(report_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    print(label)
    return 0


def audit_python_script_ast(path: pathlib.Path) -> list[str]:
    errors: list[str] = []
    source = path.read_text(encoding='utf-8')
    rel = path.as_posix()
    try:
        tree = ast.parse(source, filename=rel)
    except SyntaxError as exc:
        return [f'Python syntax error in {rel}: {exc}']

    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Name) and func.id in {'eval', 'exec'}:
                errors.append(f'Forbidden Python call {func.id}() in {rel}:{node.lineno}')
            if isinstance(func, ast.Attribute):
                if func.attr == 'system' and isinstance(func.value, ast.Name) and func.value.id == 'os':
                    errors.append(f'Forbidden os.system() in {rel}:{node.lineno}')
                if func.attr in {'loads', 'load'} and isinstance(func.value, ast.Name) and func.value.id == 'pickle':
                    errors.append(f'Forbidden pickle.{func.attr}() in {rel}:{node.lineno}')
                if isinstance(func.value, ast.Name) and func.value.id == 'subprocess':
                    for kw in node.keywords:
                        if kw.arg == 'shell' and isinstance(kw.value, ast.Constant) and kw.value.value is True:
                            errors.append(f'Forbidden subprocess shell=True in {rel}:{node.lineno}')
    return errors


def check_source_sast(report_path: str | None) -> int:
    errors: list[str] = []
    files_scanned = 0

    ts_targets = [
        pathlib.Path('app.config.ts'),
        pathlib.Path('modules/omnimusic-updater/index.ts'),
        pathlib.Path('modules/omnimusic-extractor/index.ts'),
        *sorted(pathlib.Path('src').rglob('*.ts')),
        *sorted(pathlib.Path('src').rglob('*.tsx')),
        *sorted(pathlib.Path('plugins').rglob('*.js')),
    ]
    for path in ts_targets:
        if not path.is_file():
            continue
        files_scanned += 1
        text = path.read_text(encoding='utf-8', errors='ignore')
        rel = path.as_posix()

        for name, pattern in SECRET_PATTERNS:
            if pattern.search(text):
                errors.append(f'Secret pattern ({name}) matched in {rel}')

        for name, pattern in TS_DANGEROUS_SINKS:
            if pattern.search(text):
                errors.append(f'Dangerous sink ({name}) matched in {rel}')

        if not rel.startswith('src/debug/'):
            if CLEARTEXT_HTTP_PATTERN.search(text):
                errors.append(f'Cleartext http:// reference found in non-debug source: {rel}')

        if rel.startswith('src/providers/'):
            for name, pattern in BANNED_PROVIDER_PATTERNS:
                if pattern.search(text):
                    errors.append(f'Banned provider pattern ({name}) found in {rel}')

        if rel.startswith('src/providers/') or rel.startswith('src/services/updater/'):
            if EXPLICIT_ANY_RE.search(text):
                errors.append(f'Explicit "any" type disallowed in security-critical module: {rel}')

        if 'Linking.openURL' in text and 'parseAndValidateHttpsUrl' not in text:
            errors.append(f'Linking.openURL used without parseAndValidateHttpsUrl guard in {rel}')

        if rel.startswith('src/database/'):
            for line_no, line in enumerate(text.splitlines(), start=1):
                if '${' in line and re.search(r'\b(SELECT|INSERT|UPDATE|DELETE)\b', line, re.IGNORECASE):
                    if 'SELECT COUNT(*) AS count FROM ${table}' not in line:
                        errors.append(f'Possible dynamic SQL interpolation in {rel}:{line_no}')

    kotlin_root = pathlib.Path('modules/omnimusic-updater/android/src/main')
    kotlin_files = sorted(kotlin_root.rglob('*.kt')) if kotlin_root.is_dir() else []
    if not kotlin_files:
        errors.append('Expected Kotlin updater source files under modules/omnimusic-updater/android/src/main')

    combined_kotlin = ''
    for path in kotlin_files:
        files_scanned += 1
        text = path.read_text(encoding='utf-8', errors='ignore')
        combined_kotlin += '\n' + text
        rel = path.as_posix()
        for name, pattern in SECRET_PATTERNS:
            if pattern.search(text):
                errors.append(f'Secret pattern ({name}) matched in {rel}')
        for name, pattern in KOTLIN_DANGEROUS_SINKS:
            if pattern.search(text):
                errors.append(f'Dangerous Kotlin sink ({name}) matched in {rel}')
        if CLEARTEXT_HTTP_PATTERN.search(text):
            errors.append(f'Cleartext http:// URL found in Kotlin module: {rel}')

    required_kotlin_guards = (
        'RECEIVER_NOT_EXPORTED',
        'instanceFollowRedirects = false',
        'HttpsURLConnection',
        'expectedVersionCode',
        'canonicalPath',
        'constantTimeEquals',
        'UpdaterSecurityValidator.validateHttpsTarget',
        'UpdaterSecurityValidator.validateResolvedAddresses',
        'UpdaterSecurityValidator.validateApkZipEntries',
    )
    for guard in required_kotlin_guards:
        if guard not in combined_kotlin:
            errors.append(f'Missing required Kotlin updater security guard: {guard}')

    extractor_kotlin_root = pathlib.Path('modules/omnimusic-extractor/android/src/main')
    extractor_kotlin_files = (
        sorted(extractor_kotlin_root.rglob('*.kt')) if extractor_kotlin_root.is_dir() else []
    )
    if not extractor_kotlin_files:
        errors.append('Expected Kotlin extractor source files under modules/omnimusic-extractor/android/src/main')

    combined_extractor_kotlin = ''
    for path in extractor_kotlin_files:
        files_scanned += 1
        text = path.read_text(encoding='utf-8', errors='ignore')
        combined_extractor_kotlin += '\n' + text
        rel = path.as_posix()
        for name, pattern in SECRET_PATTERNS:
            if pattern.search(text):
                errors.append(f'Secret pattern ({name}) matched in {rel}')
        for name, pattern in KOTLIN_DANGEROUS_SINKS:
            if pattern.search(text):
                errors.append(f'Dangerous Kotlin sink ({name}) matched in {rel}')
        if CLEARTEXT_HTTP_PATTERN.search(text):
            errors.append(f'Cleartext http:// URL found in Kotlin extractor module: {rel}')

    required_extractor_guards = (
        'ExtractorSecurityValidator.validateHttpsUrl',
        'ExtractorSecurityValidator.validateResolvedAddresses',
        'SsrfSafeDns',
        'followSslRedirects(false)',
    )
    for guard in required_extractor_guards:
        if guard not in combined_extractor_kotlin:
            errors.append(f'Missing required Kotlin extractor security guard: {guard}')

    for py_script in sorted(pathlib.Path('.github/scripts').glob('*.py')):
        files_scanned += 1
        errors.extend(audit_python_script_ast(py_script))

    for wf_name in ('pr-validation.yml', 'test-build.yml'):
        wf_path = pathlib.Path('.github/workflows') / wf_name
        if not wf_path.is_file():
            errors.append(f'Missing workflow file: {wf_path}')
            continue
        files_scanned += 1
        wf_text = wf_path.read_text(encoding='utf-8')
        if not re.search(r'^permissions:\s*$', wf_text, re.MULTILINE):
            errors.append(f'Workflow missing explicit top-level least-privilege permissions block: {wf_path}')
        if 'pull_request_target' in wf_text:
            errors.append(f'Unsafe pull_request_target trigger forbidden in {wf_path}')
        for secret_name in PROD_ONLY_SECRETS:
            if secret_name in wf_text:
                errors.append(f'Production signing secret {secret_name} must never appear in {wf_path}')
        if UNTRUSTED_WORKFLOW_EXPR_PATTERN.search(wf_text):
            errors.append(f'Potential GitHub Actions script injection expression in {wf_path}')
        if PIPE_TO_SHELL_PATTERN.search(wf_text):
            errors.append(f'Unsafe curl/wget pipe-to-shell pattern detected in {wf_path}')

    report = {'mode': 'source-sast', 'filesScanned': files_scanned}
    if errors:
        return fail(errors, report, report_path)
    return succeed(f'SECURITY_SAST_OK ({files_scanned} files scanned)', report, report_path)


def check_repo_entropy_secrets(report_path: str | None) -> int:
    errors: list[str] = []
    tracked = subprocess.check_output(['git', 'ls-files'], text=True).splitlines()
    files_scanned = 0

    for rel in tracked:
        path = pathlib.Path(rel)
        if not path.is_file():
            continue
        lower = rel.lower()
        if lower == 'package-lock.json' or lower.endswith(('.png', '.jpg', '.jpeg', '.webp', '.ico', '.ttf', '.otf')):
            continue

        raw_bytes = path.read_bytes()
        files_scanned += 1

        if raw_bytes.startswith(b'\xfe\xed\xfe\xed'):
            errors.append(f'Java KeyStore (JKS) binary header detected in tracked file: {rel}')
            continue

        text = raw_bytes.decode('utf-8', errors='ignore')
        for name in find_secret_pattern_matches(text, rel):
            errors.append(f'Secret pattern ({name}) detected in tracked file: {rel}')

        if not rel.startswith('docs/') and not rel.startswith('examples/'):
            for match in CREDENTIAL_ASSIGNMENT_RE.finditer(text):
                candidate = match.group(1)
                if 'REPLACE_WITH' in candidate or 'REDACTED' in candidate or 'EXAMPLE' in candidate.upper():
                    continue
                if shannon_entropy(candidate) >= 4.2:
                    errors.append(f'High-entropy credential literal detected in {rel}')

    report = {'mode': 'repo-entropy-secrets', 'filesScanned': files_scanned}
    if errors:
        return fail(errors, report, report_path)
    return succeed(f'REPO_ENTROPY_SECRETS_OK ({files_scanned} tracked files scanned)', report, report_path)


def check_lockfile_integrity(report_path: str | None) -> int:
    errors: list[str] = []
    pkg_json_path = pathlib.Path('package.json')
    lock_path = pathlib.Path('package-lock.json')

    if not pkg_json_path.is_file() or not lock_path.is_file():
        return fail(['Missing package.json or package-lock.json'], {'mode': 'lockfile-integrity'}, report_path)

    pkg_data = json.loads(pkg_json_path.read_text(encoding='utf-8'))
    all_deps = {
        **pkg_data.get('dependencies', {}),
        **pkg_data.get('devDependencies', {}),
    }
    for banned in BANNED_NPM_PACKAGES:
        if banned in all_deps:
            errors.append(f'Banned package present in package.json: {banned}')

    lock_data = json.loads(lock_path.read_text(encoding='utf-8'))
    lock_version = lock_data.get('lockfileVersion', 0)
    if lock_version < 3:
        errors.append(f'Expected package-lock.json lockfileVersion >= 3, got {lock_version}')

    packages = lock_data.get('packages', {})
    checked_packages = 0
    install_script_packages: list[str] = []

    for pkg_key, meta in packages.items():
        if pkg_key == '' or not isinstance(meta, dict):
            continue
        if meta.get('link') is True:
            continue
        if meta.get('hasInstallScript') is True:
            install_script_packages.append(pkg_key)
            if pkg_key not in ALLOWED_INSTALL_SCRIPT_PACKAGES:
                errors.append(f'Unapproved lifecycle install script in dependency: {pkg_key}')
        resolved = meta.get('resolved')
        integrity = meta.get('integrity')
        if resolved is not None:
            checked_packages += 1
            if not isinstance(resolved, str) or not resolved.startswith('https://registry.npmjs.org/'):
                errors.append(f'Untrusted resolved registry URL for {pkg_key}: {resolved}')
            if not isinstance(integrity, str) or not integrity.startswith(('sha512-', 'sha256-')):
                errors.append(f'Missing strong integrity hash for {pkg_key}')

    report = {
        'mode': 'lockfile-integrity',
        'lockfileVersion': lock_version,
        'packagesChecked': checked_packages,
        'installScriptPackages': sorted(install_script_packages),
    }
    if errors:
        return fail(errors, report, report_path)
    return succeed(
        f'LOCKFILE_INTEGRITY_OK ({checked_packages} resolved packages, {len(install_script_packages)} audited install scripts)',
        report,
        report_path,
    )


def check_sbom_and_licenses(sbom_out: str | None, report_path: str | None) -> int:
    errors: list[str] = []
    lock_path = pathlib.Path('package-lock.json')
    if not lock_path.is_file():
        return fail(['Missing package-lock.json'], {'mode': 'sbom-and-licenses'}, report_path)

    lock_data = json.loads(lock_path.read_text(encoding='utf-8'))
    packages = lock_data.get('packages', {})
    components: list[dict[str, Any]] = []
    license_counts: dict[str, int] = {}

    for pkg_key, meta in sorted(packages.items()):
        if pkg_key == '' or not isinstance(meta, dict) or meta.get('link') is True:
            continue
        name = meta.get('name') or pkg_key.split('node_modules/')[-1]
        version = str(meta.get('version', 'unknown'))
        license_expr = str(meta.get('license', 'UNKNOWN')).strip() or 'UNKNOWN'
        license_counts[license_expr] = license_counts.get(license_expr, 0) + 1

        upper_lic = license_expr.upper()
        if any(token in upper_lic for token in FORBIDDEN_LICENSE_TOKENS):
            errors.append(f'Forbidden copyleft/proprietary license ({license_expr}) for {name}@{version}')
        elif ('GPL-' in upper_lic or upper_lic == 'GPL') and ' OR ' not in upper_lic and 'LGPL' not in upper_lic:
            errors.append(f'Standalone GPL-only license ({license_expr}) for {name}@{version}')

        comp: dict[str, Any] = {
            'type': 'library',
            'name': name,
            'version': version,
            'purl': f'pkg:npm/{name}@{version}',
            'scope': 'optional' if meta.get('optional') else ('excluded' if meta.get('dev') else 'required'),
            'licenses': [{'expression': license_expr}],
        }
        integrity = meta.get('integrity')
        if isinstance(integrity, str) and '-' in integrity:
            alg, digest_b64 = integrity.split('-', 1)
            comp['hashes'] = [{'alg': alg.upper(), 'content': digest_b64}]
        components.append(comp)

    sbom_doc = {
        'bomFormat': 'CycloneDX',
        'specVersion': '1.5',
        'version': 1,
        'metadata': {
            'timestamp': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'component': {
                'type': 'application',
                'name': lock_data.get('name', 'omnimusic'),
                'version': lock_data.get('version', '0.1.0'),
            },
        },
        'components': components,
    }

    if sbom_out:
        out = pathlib.Path(sbom_out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(sbom_doc, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')

    report = {
        'mode': 'sbom-and-licenses',
        'componentCount': len(components),
        'licenseSummary': dict(sorted(license_counts.items())),
        'sbomPath': sbom_out,
    }
    if errors:
        return fail(errors, report, report_path)
    return succeed(
        f'SBOM_AND_LICENSES_OK ({len(components)} components inventoried, {len(license_counts)} distinct licenses)',
        report,
        report_path,
    )


def check_manifest_adversarial(report_path: str | None) -> int:
    errors: list[str] = []
    script = pathlib.Path('.github/scripts/generate_update_manifest.py')
    if not script.is_file():
        return fail(['Missing generate_update_manifest.py'], {'mode': 'manifest-adversarial'}, report_path)

    valid_cert = 'a' * 64
    with tempfile.TemporaryDirectory(prefix='omnimusic-sec-') as tmp_dir:
        tmp = pathlib.Path(tmp_dir)
        apk = tmp / 'OmniMusic-Test-0.1.0.apk'
        bad_ext_file = tmp / 'OmniMusic-Test-0.1.0.zip'
        hidden_file = tmp / '.hidden.apk'
        payload = b'PK\x03\x04omnimusic-adversarial-apk-payload'
        apk.write_bytes(payload)
        bad_ext_file.write_bytes(payload)
        hidden_file.write_bytes(payload)
        expected_sha = hashlib.sha256(payload).hexdigest()
        out_file = tmp / 'manifest.json'

        base_args = [
            sys.executable,
            str(script),
            '--variant',
            'test',
            '--app-id',
            'com.omnimusic.app.dev',
            '--version-name',
            '0.1.0-test.99',
            '--version-code',
            '100',
            '--min-supported-version-code',
            '1',
            '--apk-url',
            'https://github.com/kadirbeskardes/OmniMusic/releases/download/test-latest/OmniMusic-Test-0.1.0.apk',
            '--apk-path',
            str(apk),
            '--cert-sha256',
            valid_cert,
            '--min-sdk',
            '24',
            '--output',
            str(out_file),
        ]

        negative_cases: list[tuple[str, dict[str, str]]] = [
            ('cleartext_http_url', {'--apk-url': 'http://github.com/kadirbeskardes/OmniMusic/app.apk'}),
            ('disallowed_host', {'--apk-url': 'https://evil.example.org/OmniMusic.apk'}),
            ('spoofed_github_host', {'--apk-url': 'https://evilgithub.com/OmniMusic.apk'}),
            ('url_with_credentials', {'--apk-url': 'https://' + 'user' + ':' + 'pass' + '@github.com/OmniMusic.apk'}),
            ('non_443_port', {'--apk-url': 'https://github.com:8443/OmniMusic.apk'}),
            ('ssrf_loopback_url', {'--apk-url': 'https://127.0.0.1/OmniMusic.apk'}),
            ('app_id_mismatch', {'--app-id': 'com.omnimusic.app'}),
            ('non_positive_version_code', {'--version-code': '0'}),
            ('negative_version_code', {'--version-code': '-5'}),
            ('min_supported_exceeds_version_code', {'--min-supported-version-code': '101'}),
            ('min_sdk_below_24', {'--min-sdk': '21'}),
            ('invalid_cert_fingerprint', {'--cert-sha256': 'not-a-valid-sha256'}),
            ('non_apk_extension', {'--apk-path': str(bad_ext_file)}),
            ('hidden_dotfile_apk', {'--apk-path': str(hidden_file)}),
            ('invalid_release_notes_object', {'--release-notes-json': '{"not":"array"}'}),
            ('malformed_release_notes_json', {'--release-notes-json': '[broken'}),
        ]

        for case_name, overrides in negative_cases:
            cmd = list(base_args)
            for flag, value in overrides.items():
                if flag in cmd:
                    idx = cmd.index(flag)
                    cmd[idx + 1] = value
                else:
                    cmd.extend([flag, value])
            proc = subprocess.run(cmd, capture_output=True, text=True)
            if proc.returncode == 0:
                errors.append(f'generate_update_manifest.py unexpectedly accepted adversarial case: {case_name}')

        valid_proc = subprocess.run(base_args, capture_output=True, text=True)
        if valid_proc.returncode != 0:
            errors.append(f'generate_update_manifest.py failed on valid input: {valid_proc.stdout} {valid_proc.stderr}')
        elif out_file.is_file():
            manifest = json.loads(out_file.read_text(encoding='utf-8'))
            if manifest.get('apk', {}).get('sha256') != expected_sha:
                errors.append('Generated manifest SHA-256 did not match APK payload digest')
            if manifest.get('apk', {}).get('sizeBytes') != len(payload):
                errors.append('Generated manifest sizeBytes did not match APK payload size')
        else:
            errors.append('Generated manifest output file missing')

    report = {'mode': 'manifest-adversarial', 'negativeCasesTested': len(negative_cases)}
    if errors:
        return fail(errors, report, report_path)
    return succeed(
        f'MANIFEST_ADVERSARIAL_OK ({len(negative_cases)} negative cases rejected + 1 valid verified)',
        report,
        report_path,
    )


def audit_manifest_xml(manifest_path: pathlib.Path, variant: str, build_type: str = 'release') -> list[str]:
    errors: list[str] = []
    if not manifest_path.is_file():
        return [f'Manifest file not found: {manifest_path}']

    root = ET.fromstring(manifest_path.read_text(encoding='utf-8'))
    allowed_debug_only_perms = {'android.permission.SYSTEM_ALERT_WINDOW'} if build_type == 'debug' else set()
    for perm_el in root.findall('uses-permission'):
        name = perm_el.attrib.get(f'{ANDROID_NS}name', '')
        if name in FORBIDDEN_ANDROID_PERMISSIONS and name not in allowed_debug_only_perms:
            errors.append(f'Forbidden Android permission present in merged manifest: {name}')

    app_el = root.find('application')
    if app_el is None:
        errors.append('Missing <application> element in AndroidManifest.xml')
        return errors

    if build_type == 'release':
        if app_el.attrib.get(f'{ANDROID_NS}debuggable', '').lower() == 'true':
            errors.append(f'{variant} release AndroidManifest.xml must not have android:debuggable="true"')
    if variant == 'production':
        if app_el.attrib.get(f'{ANDROID_NS}usesCleartextTraffic', '').lower() == 'true':
            errors.append('Production AndroidManifest.xml must not enable android:usesCleartextTraffic="true"')

    allowed_exported = list(ALLOWED_EXPORTED_COMPONENT_SUBSTRINGS[variant])
    if build_type == 'debug':
        allowed_exported.append('androidx.compose.ui.tooling.PreviewActivity')
    expected_scheme = EXPECTED_DEEP_LINK_SCHEMES[variant]
    observed_schemes: set[str] = set()

    for tag in ('activity', 'activity-alias', 'service', 'receiver', 'provider'):
        for comp in app_el.findall(tag):
            exported = comp.attrib.get(f'{ANDROID_NS}exported', '').lower()
            comp_name = comp.attrib.get(f'{ANDROID_NS}name', '<unnamed>')
            if exported == 'true':
                if not any(allowed in comp_name for allowed in allowed_exported):
                    errors.append(f'Unexpected exported Android {tag} in {variant}/{build_type} manifest: {comp_name}')

            for intent_filter in comp.findall('intent-filter'):
                for data_el in intent_filter.findall('data'):
                    scheme = data_el.attrib.get(f'{ANDROID_NS}scheme', '')
                    if scheme:
                        observed_schemes.add(scheme)
                        if scheme in {'http', 'https'} and not data_el.attrib.get(f'{ANDROID_NS}host'):
                            errors.append(f'Wildcard {scheme} intent-filter without host on {comp_name}')

    if expected_scheme not in observed_schemes:
        errors.append(f'Expected deep-link scheme "{expected_scheme}" missing in {variant} manifest')
    if variant == 'production' and 'omnimusic-test' in observed_schemes:
        errors.append('Forbidden test deep-link scheme "omnimusic-test" present in production manifest')

    return errors


def check_merged_manifest(
    manifest_path: str, variant: str, build_type: str, report_path: str | None
) -> int:
    path = pathlib.Path(manifest_path)
    errors = audit_manifest_xml(path, variant, build_type)
    report = {
        'mode': 'merged-manifest',
        'variant': variant,
        'buildType': build_type,
        'manifestPath': str(path),
    }
    if errors:
        return fail(errors, report, report_path)
    return succeed(f'MERGED_MANIFEST_SECURITY_OK ({variant}/{build_type}: {path})', report, report_path)


def audit_apk_archive_structure(apk: pathlib.Path, variant: str) -> list[str]:
    """Deep ZIP, secret, Hermes bundle, and DEX bytecode security inspection of an APK archive."""
    errors: list[str] = []
    try:
        with zipfile.ZipFile(apk) as zf:
            infos = zf.infolist()
            seen_names: set[str] = set()
            dex_files_scanned = 0

            for info in infos:
                entry = info.filename
                if (
                    not entry
                    or entry.startswith('/')
                    or '\\' in entry
                    or '\x00' in entry
                    or '..' in pathlib.PurePosixPath(entry).parts
                ):
                    errors.append(f'Zip Slip / unsafe path entry inside APK: {entry}')
                if entry in seen_names:
                    errors.append(f'Duplicate ZIP entry detected inside APK (MasterKey vector): {entry}')
                seen_names.add(entry)

                lower_entry = entry.lower()
                base_name = pathlib.PurePosixPath(lower_entry).name
                if base_name in FORBIDDEN_APK_FILENAMES or lower_entry.endswith(FORBIDDEN_APK_FILE_EXTENSIONS):
                    errors.append(f'Forbidden sensitive/executable file bundled inside APK: {entry}')

            if 'assets/index.android.bundle' not in seen_names:
                errors.append('Missing assets/index.android.bundle in APK')
            else:
                bundle_bytes = zf.read('assets/index.android.bundle')
                bundle_text = bundle_bytes.decode('latin-1', errors='ignore')
                for name, pattern in SECRET_PATTERNS:
                    if pattern.search(bundle_text):
                        errors.append(f'Secret pattern ({name}) leaked into APK JS bundle')
                for prod_secret in PROD_ONLY_SECRETS:
                    if prod_secret.encode('utf-8') in bundle_bytes or prod_secret.encode('utf-16le') in bundle_bytes:
                        errors.append(f'Production secret name leaked into APK JS bundle: {prod_secret}')
                for marker in (b'ffmpeg-kit', b'youtube-dl-exec'):
                    if marker in bundle_bytes:
                        errors.append(f'Banned package marker ({marker.decode()}) found in APK JS bundle')

            for entry in sorted(seen_names):
                if re.fullmatch(r'classes\d*\.dex', entry):
                    dex_files_scanned += 1
                    dex_bytes = zf.read(entry)
                    for marker in BANNED_DEX_MARKERS:
                        if marker in dex_bytes:
                            errors.append(f'Banned API/extractor marker ({marker.decode()}) found in {entry}')
                    dex_text = dex_bytes.decode('latin-1', errors='ignore')
                    for name, pattern in SECRET_PATTERNS:
                        if pattern.search(dex_text):
                            errors.append(f'Secret pattern ({name}) leaked into DEX bytecode ({entry})')

            if variant == 'production':
                for entry in seen_names:
                    if 'devlauncher' in entry.lower() or 'devmenu' in entry.lower():
                        errors.append(f'Dev client artifact leaked into production APK: {entry}')
    except zipfile.BadZipFile:
        errors.append(f'Corrupt or invalid ZIP/APK archive: {apk}')

    return errors


def check_apk_pentest(
    apk_path: str,
    variant: str,
    aapt2: str,
    apksigner: str,
    zipalign: str | None,
    expected_cert_sha256: str | None,
    report_path: str | None,
) -> int:
    errors: list[str] = []
    apk = pathlib.Path(apk_path)
    if not apk.is_file():
        return fail([f'APK not found: {apk}'], {'mode': 'apk-pentest'}, report_path)

    errors.extend(audit_apk_archive_structure(apk, variant))

    if zipalign:
        align_proc = subprocess.run([zipalign, '-c', '-v', '4', str(apk)], capture_output=True, text=True)
        if align_proc.returncode != 0:
            errors.append(f'zipalign 4-byte alignment verification failed: {align_proc.stderr.strip()}')

    sign_proc = subprocess.run(
        [apksigner, 'verify', '--verbose', '--print-certs', str(apk)],
        capture_output=True,
        text=True,
    )
    if sign_proc.returncode != 0:
        errors.append(f'apksigner verify failed: {sign_proc.stderr.strip()}')
    else:
        sign_out = sign_proc.stdout
        if 'Verified using v2 scheme (APK Signature Scheme v2): true' not in sign_out:
            errors.append('APK is not verified with APK Signature Scheme v2')
        if expected_cert_sha256:
            norm_expected = expected_cert_sha256.strip().replace(':', '').lower()
            cert_match = re.search(r'certificate SHA-256 digest:\s*([0-9a-fA-F]{64})', sign_out)
            if not cert_match or cert_match.group(1).lower() != norm_expected:
                errors.append('APK signer certificate SHA-256 did not match expected fingerprint')

    badging_proc = subprocess.run([aapt2, 'dump', 'badging', str(apk)], capture_output=True, text=True)
    if badging_proc.returncode != 0:
        errors.append(f'aapt2 dump badging failed: {badging_proc.stderr.strip()}')
    else:
        badging = badging_proc.stdout
        if 'application-debuggable' in badging:
            errors.append('Built release APK must NOT have android:debuggable=true')
        sdk_match = re.search(r"(?:minS|s)dkVersion:'(\d+)'", badging)
        if not sdk_match or int(sdk_match.group(1)) < 24:
            errors.append(f'APK minSdkVersion below 24: {sdk_match.group(1) if sdk_match else None}')

    perm_proc = subprocess.run([aapt2, 'dump', 'permissions', str(apk)], capture_output=True, text=True)
    if perm_proc.returncode != 0:
        errors.append(f'aapt2 dump permissions failed: {perm_proc.stderr.strip()}')
    else:
        for perm in FORBIDDEN_ANDROID_PERMISSIONS:
            if f"name='{perm}'" in perm_proc.stdout:
                errors.append(f'Forbidden Android permission compiled into APK: {perm}')

    xmltree_proc = subprocess.run(
        [aapt2, 'dump', 'xmltree', '--file', 'AndroidManifest.xml', str(apk)],
        capture_output=True,
        text=True,
    )
    if xmltree_proc.returncode != 0:
        errors.append(f'aapt2 dump xmltree failed: {xmltree_proc.stderr.strip()}')
    else:
        tree = xmltree_proc.stdout
        if variant == 'production' and 'usesCleartextTraffic(0x010104ec)=true' in tree:
            errors.append('Production APK enables cleartext HTTP traffic')
        if 'debuggable(0x0101000f)=true' in tree:
            errors.append('Compiled APK sets android:debuggable=true')
        expected_scheme = EXPECTED_DEEP_LINK_SCHEMES[variant]
        if f'"{expected_scheme}"' not in tree:
            errors.append(f'Expected deep-link scheme "{expected_scheme}" missing in compiled APK manifest')

    report = {
        'mode': 'apk-pentest',
        'variant': variant,
        'apkPath': str(apk),
        'apkSizeBytes': apk.stat().st_size,
        'apkSha256': hashlib.sha256(apk.read_bytes()).hexdigest(),
    }
    if errors:
        return fail(errors, report, report_path)
    return succeed(f'APK_PENTEST_OK ({variant}: {apk})', report, report_path)


def check_git_diff_secrets(base_ref: str, head_ref: str, report_path: str | None) -> int:
    errors: list[str] = []
    proc = subprocess.run(
        ['git', 'log', '-p', '--unified=0', f'{base_ref}..{head_ref}', '--', ':!package-lock.json'],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        return fail(
            [f'git log failed for range {base_ref}..{head_ref}: {proc.stderr.strip()}'],
            {'mode': 'git-diff-secrets'},
            report_path,
        )

    current_file = '<unknown>'
    added_lines = 0
    for line in proc.stdout.splitlines():
        if line.startswith('+++ b/'):
            current_file = line[6:]
            lower_name = current_file.lower()
            if lower_name.endswith(('.jks', '.keystore', '.p12', '.pem', '.key')) or lower_name == '.env':
                errors.append(f'Forbidden secret/keystore file added in git history: {current_file}')
            continue
        if not line.startswith('+') or line.startswith('+++'):
            continue
        added_lines += 1
        content = line[1:]
        for name in find_secret_pattern_matches(content, current_file):
            errors.append(f'Secret pattern ({name}) added in git history for {current_file}')

    report = {
        'mode': 'git-diff-secrets',
        'range': f'{base_ref}..{head_ref}',
        'addedLinesScanned': added_lines,
    }
    if errors:
        return fail(errors, report, report_path)
    return succeed(
        f'GIT_DIFF_SECRETS_OK ({added_lines} added lines scanned in {base_ref}..{head_ref})',
        report,
        report_path,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description='OmniMusic deep security and pentest audit tool.')
    parser.add_argument('--report-json', default=None, help='Optional path to write JSON audit report.')
    subparsers = parser.add_subparsers(dest='mode', required=True)

    subparsers.add_parser('source-sast')
    subparsers.add_parser('repo-entropy-secrets')
    subparsers.add_parser('lockfile-integrity')
    subparsers.add_parser('manifest-adversarial')

    sbom_parser = subparsers.add_parser('sbom-and-licenses')
    sbom_parser.add_argument('--sbom-out', default=None)

    mm_parser = subparsers.add_parser('merged-manifest')
    mm_parser.add_argument('manifest_path')
    mm_parser.add_argument('--variant', choices=['test', 'production'], required=True)
    mm_parser.add_argument('--build-type', choices=['release', 'debug'], default='release')

    apk_parser = subparsers.add_parser('apk-pentest')
    apk_parser.add_argument('apk_path')
    apk_parser.add_argument('--variant', choices=['test', 'production'], required=True)
    apk_parser.add_argument('--aapt2', required=True)
    apk_parser.add_argument('--apksigner', required=True)
    apk_parser.add_argument('--zipalign', default=None)
    apk_parser.add_argument('--expected-cert-sha256', default=None)

    diff_parser = subparsers.add_parser('git-diff-secrets')
    diff_parser.add_argument('--base', required=True)
    diff_parser.add_argument('--head', default='HEAD')

    args = parser.parse_args()
    if args.mode == 'source-sast':
        return check_source_sast(args.report_json)
    if args.mode == 'repo-entropy-secrets':
        return check_repo_entropy_secrets(args.report_json)
    if args.mode == 'lockfile-integrity':
        return check_lockfile_integrity(args.report_json)
    if args.mode == 'sbom-and-licenses':
        return check_sbom_and_licenses(args.sbom_out, args.report_json)
    if args.mode == 'manifest-adversarial':
        return check_manifest_adversarial(args.report_json)
    if args.mode == 'merged-manifest':
        return check_merged_manifest(args.manifest_path, args.variant, args.build_type, args.report_json)
    if args.mode == 'apk-pentest':
        return check_apk_pentest(
            args.apk_path,
            args.variant,
            args.aapt2,
            args.apksigner,
            args.zipalign,
            args.expected_cert_sha256,
            args.report_json,
        )
    if args.mode == 'git-diff-secrets':
        return check_git_diff_secrets(args.base, args.head, args.report_json)
    return 1


if __name__ == '__main__':
    sys.exit(main())
