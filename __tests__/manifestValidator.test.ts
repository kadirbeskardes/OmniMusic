import {
  evaluateUpdateManifest,
  MAX_ALLOWED_APK_BYTES,
  normalizeHexSha256,
  UpdateValidationError,
  validateHttpsApkUrl,
  validateSafeApkFileName,
  validateUpdateManifest,
} from '@/services/updater/manifestValidator';

const VALID_SHA256 = 'a'.repeat(64);
const VALID_CERT = 'b'.repeat(64);

function buildRawManifest(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    appId: 'com.omnimusic.app',
    versionName: '1.0.1',
    versionCode: 2,
    minimumSupportedVersionCode: 1,
    mandatory: false,
    publishedAt: '2026-11-28T12:00:00Z',
    apk: {
      url: 'https://github.com/omnimusic-org/OmniMusic/releases/download/v1.0.1/OmniMusic-1.0.1.apk',
      fileName: 'OmniMusic-1.0.1.apk',
      sizeBytes: 12_345_678,
      sha256: VALID_SHA256,
      signingCertificateSha256: VALID_CERT,
    },
    releaseNotes: ['Güncelleme sistemi eklendi.', 'Kararlılık iyileştirildi.'],
    minimumAndroidSdk: 24,
    ...overrides,
  };
}

describe('manifestValidator', () => {
  it('validates a compliant manifest and normalizes hex digests', () => {
    const manifest = validateUpdateManifest(
      buildRawManifest({
        apk: {
          url: 'https://github.com/omnimusic-org/OmniMusic/releases/download/v1.0.1/OmniMusic-1.0.1.apk',
          fileName: 'OmniMusic-1.0.1.apk',
          sizeBytes: 12_345_678,
          sha256: VALID_SHA256.toUpperCase(),
          signingCertificateSha256: 'BB:'.repeat(31) + 'BB',
        },
      }),
      {
        expectedAppId: 'com.omnimusic.app',
        currentAndroidSdk: 34,
        allowedApkHosts: ['github.com', 'objects.githubusercontent.com'],
        pinnedCertSha256: VALID_CERT,
      },
    );

    expect(manifest.apk.sha256).toBe(VALID_SHA256);
    expect(manifest.apk.signingCertificateSha256).toBe(VALID_CERT);
    expect(normalizeHexSha256('invalid')).toBeNull();
  });

  it('rejects insecure URLs, disallowed hosts, and traversal filenames', () => {
    expect(() => validateHttpsApkUrl('http://github.com/a.apk')).toThrow(UpdateValidationError);
    expect(() => validateHttpsApkUrl('https://user:pass@github.com/a.apk')).toThrow(
      UpdateValidationError,
    );
    expect(() => validateHttpsApkUrl('https://evil.example.com/a.apk', ['github.com'])).toThrow(
      new UpdateValidationError('DISALLOWED_HOST', 'Disallowed APK host: evil.example.com'),
    );
    expect(() => validateSafeApkFileName('../OmniMusic.apk')).toThrow(UpdateValidationError);
    expect(() => validateSafeApkFileName('OmniMusic.zip')).toThrow(UpdateValidationError);
  });

  it('rejects unsupported schema, appId mismatch, pinned cert mismatch, and oversize APK', () => {
    expect(() =>
      validateUpdateManifest(buildRawManifest({ schemaVersion: 2 }), {
        expectedAppId: 'com.omnimusic.app',
      }),
    ).toThrow(
      new UpdateValidationError('UNSUPPORTED_SCHEMA', 'Unsupported manifest schemaVersion: 2'),
    );

    expect(() =>
      validateUpdateManifest(buildRawManifest({ appId: 'com.other.app' }), {
        expectedAppId: 'com.omnimusic.app',
      }),
    ).toThrow(UpdateValidationError);

    expect(() =>
      validateUpdateManifest(buildRawManifest(), {
        expectedAppId: 'com.omnimusic.app',
        pinnedCertSha256: 'c'.repeat(64),
      }),
    ).toThrow(UpdateValidationError);

    expect(() =>
      validateUpdateManifest(
        buildRawManifest({
          apk: {
            url: 'https://github.com/omnimusic-org/OmniMusic/releases/download/v1.0.1/app.apk',
            fileName: 'OmniMusic-1.0.1.apk',
            sizeBytes: MAX_ALLOWED_APK_BYTES + 1,
            sha256: VALID_SHA256,
            signingCertificateSha256: VALID_CERT,
          },
        }),
        { expectedAppId: 'com.omnimusic.app' },
      ),
    ).toThrow(UpdateValidationError);

    expect(() =>
      validateUpdateManifest(buildRawManifest({ minimumAndroidSdk: 35 }), {
        expectedAppId: 'com.omnimusic.app',
        currentAndroidSdk: 30,
      }),
    ).toThrow(UpdateValidationError);
  });

  it('evaluates versionCode upgrades, up-to-date, mandatory minimums, and downgrades', () => {
    const manifest = validateUpdateManifest(
      buildRawManifest({ versionCode: 5, minimumSupportedVersionCode: 3, mandatory: false }),
      { expectedAppId: 'com.omnimusic.app' },
    );

    expect(evaluateUpdateManifest(manifest, 4)).toEqual({
      kind: 'updateAvailable',
      manifest,
      isMandatory: false,
    });
    expect(evaluateUpdateManifest(manifest, 2)).toEqual({
      kind: 'updateAvailable',
      manifest,
      isMandatory: true,
    });
    expect(evaluateUpdateManifest(manifest, 5)).toEqual({
      kind: 'upToDate',
      manifest,
    });
    expect(evaluateUpdateManifest(manifest, 6)).toEqual({
      kind: 'downgradeRejected',
      manifest,
    });
  });
});
