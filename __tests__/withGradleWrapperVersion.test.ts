import type { ConfigContext } from 'expo/config';
import type { ExportedConfig } from 'expo/config-plugins';
import fs from 'fs';
import os from 'os';
import path from 'path';

import appConfigFactory from '../app.config';
import {
  TARGET_GRADLE_SHA256,
  TARGET_GRADLE_VERSION,
  updateGradleWrapperProperties,
  withGradleWrapperVersion,
} from '../plugins/withGradleWrapperVersion';

describe('withGradleWrapperVersion', () => {
  it('updates distributionUrl and adds distributionSha256Sum', () => {
    const initial = [
      'distributionBase=GRADLE_USER_HOME',
      'distributionPath=wrapper/dists',
      'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.4.1-bin.zip',
      'networkTimeout=10000',
      'validateDistributionUrl=true',
      'zipStoreBase=GRADLE_USER_HOME',
      'zipStorePath=wrapper/dists',
      '',
    ].join('\n');

    const updated = updateGradleWrapperProperties(initial);

    expect(updated).toContain(
      `distributionUrl=https\\://services.gradle.org/distributions/gradle-${TARGET_GRADLE_VERSION}-bin.zip`,
    );
    expect(updated).toContain(`distributionSha256Sum=${TARGET_GRADLE_SHA256}`);
    expect(updated).not.toContain('gradle-9.4.1-bin.zip');
  });

  it('replaces an existing distributionSha256Sum without duplicating it', () => {
    const initial = [
      'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.4.1-bin.zip',
      'distributionSha256Sum=0000000000000000000000000000000000000000000000000000000000000000',
      '',
    ].join('\n');

    const updated = updateGradleWrapperProperties(initial, '9.6.1', TARGET_GRADLE_SHA256);
    const shaMatches = updated.match(/^distributionSha256Sum=/gm) ?? [];

    expect(shaMatches).toHaveLength(1);
    expect(updated).toContain(`distributionSha256Sum=${TARGET_GRADLE_SHA256}`);
  });

  it('registers an android dangerous mod that rewrites gradle-wrapper.properties', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnimusic-gradle-plugin-'));
    const wrapperDir = path.join(tempDir, 'gradle', 'wrapper');
    const wrapperFile = path.join(wrapperDir, 'gradle-wrapper.properties');

    try {
      fs.mkdirSync(wrapperDir, { recursive: true });
      fs.writeFileSync(
        wrapperFile,
        'distributionUrl=https\\://services.gradle.org/distributions/gradle-9.4.1-bin.zip\n',
        'utf8',
      );

      const context: ConfigContext = {
        projectRoot: path.resolve(__dirname, '..'),
        staticConfigPath: null,
        packageJsonPath: path.resolve(__dirname, '..', 'package.json'),
        config: {},
      };

      const expoConfig = appConfigFactory(context) as ExportedConfig;
      const dangerousMod = expoConfig.mods?.android?.dangerous as unknown as
        ((modConfig: Record<string, unknown>) => Promise<Record<string, unknown>>) | undefined;

      expect(typeof dangerousMod).toBe('function');

      await dangerousMod!({
        ...expoConfig,
        modRequest: {
          platformProjectRoot: tempDir,
        },
      });

      const rewritten = fs.readFileSync(wrapperFile, 'utf8');
      expect(rewritten).toContain(
        `distributionUrl=https\\://services.gradle.org/distributions/gradle-${TARGET_GRADLE_VERSION}-bin.zip`,
      );
      expect(rewritten).toContain(`distributionSha256Sum=${TARGET_GRADLE_SHA256}`);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('rejects empty Gradle version strings', () => {
    expect(() => updateGradleWrapperProperties('distributionUrl=x\n', '   ')).toThrow(
      'Gradle wrapper version must not be empty.',
    );
    expect(typeof withGradleWrapperVersion).toBe('function');
  });
});
