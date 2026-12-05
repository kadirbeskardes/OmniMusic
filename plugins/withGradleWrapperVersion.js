const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

/**
 * Gradle 9.6.1 is the newest Gradle 9 release whose embedded Kotlin stdlib (2.3.x)
 * remains compatible with Expo SDK 58 / React Native 0.88.1's Kotlin 2.2 Gradle plugins,
 * while staying within `gradle/actions/setup-gradle@v6`'s supported minor grace window.
 */
const TARGET_GRADLE_VERSION = '9.6.1';
const TARGET_GRADLE_SHA256 = '9c0f7faeeb306cb14e4279a3e084ca6b596894089a0638e68a07c945a32c9e14';

function upsertProperty(lines, key, value) {
  const prefix = `${key}=`;
  let replaced = false;
  const updated = lines.map((line) => {
    if (line.startsWith(prefix)) {
      replaced = true;
      return `${prefix}${value}`;
    }
    return line;
  });

  if (!replaced) {
    updated.push(`${prefix}${value}`);
  }

  return updated;
}

/**
 * Rewrites `gradle-wrapper.properties` to pin the requested Gradle distribution and SHA-256 checksum.
 */
function updateGradleWrapperProperties(
  contents,
  version = TARGET_GRADLE_VERSION,
  sha256 = TARGET_GRADLE_SHA256,
) {
  const trimmedVersion = String(version).trim();
  const trimmedSha256 = String(sha256).trim().toLowerCase();
  if (!trimmedVersion) {
    throw new Error('Gradle wrapper version must not be empty.');
  }

  const distributionUrl = `https\\://services.gradle.org/distributions/gradle-${trimmedVersion}-bin.zip`;
  const lines = contents.replace(/\r\n/g, '\n').split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') {
    lines.pop();
  }

  let updated = upsertProperty(lines, 'distributionUrl', distributionUrl);
  if (trimmedSha256) {
    updated = upsertProperty(updated, 'distributionSha256Sum', trimmedSha256);
  }

  return `${updated.join('\n')}\n`;
}

/**
 * Expo config plugin that upgrades the generated Android Gradle Wrapper version during `expo prebuild`.
 */
const withGradleWrapperVersion = (config, options) => {
  const version = options?.version ?? TARGET_GRADLE_VERSION;
  const sha256 = options?.sha256 ?? TARGET_GRADLE_SHA256;

  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const wrapperPropertiesPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'gradle',
        'wrapper',
        'gradle-wrapper.properties',
      );

      if (!fs.existsSync(wrapperPropertiesPath)) {
        throw new Error(`Missing gradle-wrapper.properties at ${wrapperPropertiesPath}`);
      }

      const currentContents = fs.readFileSync(wrapperPropertiesPath, 'utf8');
      const nextContents = updateGradleWrapperProperties(currentContents, version, sha256);
      if (nextContents !== currentContents) {
        fs.writeFileSync(wrapperPropertiesPath, nextContents, 'utf8');
      }

      return modConfig;
    },
  ]);
};

module.exports = {
  TARGET_GRADLE_VERSION,
  TARGET_GRADLE_SHA256,
  updateGradleWrapperProperties,
  withGradleWrapperVersion,
};
