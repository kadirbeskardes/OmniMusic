const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withDangerousMod } = require('expo/config-plugins');

const DESUGAR_JDK_LIBS_VERSION = '2.1.5';
const DESUGAR_DEPENDENCY = `coreLibraryDesugaring("com.android.tools:desugar_jdk_libs_nio:${DESUGAR_JDK_LIBS_VERSION}")`;

const EXTRACTOR_PROGUARD_MARKER = '# OmniMusic Extractor (NewPipeExtractor / Rhino)';
const EXTRACTOR_PROGUARD_RULES = `${EXTRACTOR_PROGUARD_MARKER}
-keep class org.mozilla.javascript.** { *; }
-keep class org.mozilla.classfile.ClassFileWriter
-dontwarn org.mozilla.javascript.tools.**
-dontwarn org.jsoup.**
-dontwarn java.beans.**
-dontwarn javax.script.**
-dontwarn jdk.dynalink.**
`;

/**
 * Ensures `android/app/build.gradle` enables Java 17 + NIO core library desugaring for NewPipeExtractor.
 */
function applyExtractorBuildGradle(contents) {
  let updated = contents;

  if (!updated.includes('coreLibraryDesugaringEnabled')) {
    if (/compileOptions\s*\{/.test(updated)) {
      updated = updated.replace(
        /compileOptions\s*\{/,
        'compileOptions {\n        coreLibraryDesugaringEnabled true',
      );
    } else if (/android\s*\{/.test(updated)) {
      updated = updated.replace(
        /android\s*\{/,
        `android {\n    compileOptions {\n        coreLibraryDesugaringEnabled true\n        sourceCompatibility JavaVersion.VERSION_17\n        targetCompatibility JavaVersion.VERSION_17\n    }\n`,
      );
    }
  }

  if (!updated.includes('desugar_jdk_libs_nio')) {
    const depsMatch = updated.match(/\ndependencies\s*\{/);
    if (depsMatch) {
      updated = updated.replace(
        /\ndependencies\s*\{/,
        `\ndependencies {\n    ${DESUGAR_DEPENDENCY}`,
      );
    }
  }

  return updated;
}

/**
 * Appends Rhino / NewPipeExtractor ProGuard rules idempotently.
 */
function applyExtractorProguardRules(contents) {
  if (contents.includes(EXTRACTOR_PROGUARD_MARKER)) {
    return contents;
  }
  const normalized = contents.endsWith('\n') ? contents : `${contents}\n`;
  return `${normalized}\n${EXTRACTOR_PROGUARD_RULES}`;
}

/**
 * Expo config plugin configuring Android coreLibraryDesugaring and ProGuard rules
 * required by the native `omnimusic-extractor` module.
 */
const withExtractorAndroidConfig = (config) => {
  const withGradle = withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language === 'groovy') {
      modConfig.modResults.contents = applyExtractorBuildGradle(modConfig.modResults.contents);
    }
    return modConfig;
  });

  return withDangerousMod(withGradle, [
    'android',
    async (modConfig) => {
      const proguardPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro',
      );
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        const next = applyExtractorProguardRules(current);
        if (next !== current) {
          fs.writeFileSync(proguardPath, next, 'utf8');
        }
      }
      return modConfig;
    },
  ]);
};

module.exports = {
  DESUGAR_JDK_LIBS_VERSION,
  EXTRACTOR_PROGUARD_MARKER,
  applyExtractorBuildGradle,
  applyExtractorProguardRules,
  withExtractorAndroidConfig,
};
