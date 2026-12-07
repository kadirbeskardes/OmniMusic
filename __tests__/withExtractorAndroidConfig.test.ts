import {
  applyExtractorBuildGradle,
  applyExtractorProguardRules,
  DESUGAR_JDK_LIBS_VERSION,
  EXTRACTOR_PROGUARD_MARKER,
} from '../plugins/withExtractorAndroidConfig';

describe('withExtractorAndroidConfig plugin', () => {
  const sampleBuildGradle = `
android {
    namespace 'com.omnimusic.app.dev'
    defaultConfig {
        applicationId 'com.omnimusic.app.dev'
    }
}

dependencies {
    implementation("com.facebook.react:react-android")
}
`;

  it('adds coreLibraryDesugaringEnabled, Java 17 compileOptions, and desugar_jdk_libs_nio idempotently', () => {
    const once = applyExtractorBuildGradle(sampleBuildGradle);
    expect(once).toContain('coreLibraryDesugaringEnabled true');
    expect(once).toContain('sourceCompatibility JavaVersion.VERSION_17');
    expect(once).toContain(
      `coreLibraryDesugaring("com.android.tools:desugar_jdk_libs_nio:${DESUGAR_JDK_LIBS_VERSION}")`,
    );

    const twice = applyExtractorBuildGradle(once);
    expect(twice).toBe(once);
  });

  it('appends Rhino / NewPipeExtractor ProGuard rules idempotently', () => {
    const initial = '# Default ProGuard rules\n-keep class com.omnimusic.** { *; }\n';
    const once = applyExtractorProguardRules(initial);
    expect(once).toContain(EXTRACTOR_PROGUARD_MARKER);
    expect(once).toContain('-keep class org.mozilla.javascript.** { *; }');
    expect(once).toContain('-keep class org.mozilla.classfile.ClassFileWriter');
    expect(once).toContain('-dontwarn java.beans.**');
    expect(once).toContain('-dontwarn javax.script.**');
    expect(once).toContain('-dontwarn jdk.dynalink.**');

    const twice = applyExtractorProguardRules(once);
    expect(twice).toBe(once);
  });
});
