const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const eslintPluginPrettierRecommended = require('eslint-plugin-prettier/recommended');
const globals = require('globals');

module.exports = defineConfig([
  {
    ignores: [
      'agents/**',
      'android/**',
      'ios/**',
      'modules/*/android/build/**',
      '.expo/**',
      'dist/**',
      'dist-prod-check/**',
      'dist-test-check/**',
      'security-reports/**',
      'artifacts/**',
      'release-out/**',
      'node_modules/**',
      'coverage/**',
    ],
  },
  ...expoConfig,
  eslintPluginPrettierRecommended,
  {
    rules: {
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  {
    files: ['**/*.ts', '**/*.tsx', '**/*.d.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['**/*.test.ts', '**/*.test.tsx', '**/__tests__/**/*'],
    languageOptions: {
      globals: {
        ...globals.jest,
      },
    },
  },
  {
    files: [
      'eslint.config.js',
      'metro.config.js',
      'jest.config.js',
      'jest.setup.js',
      'plugins/**/*.js',
    ],
    languageOptions: {
      globals: {
        ...globals.node,
        ...globals.jest,
      },
    },
  },
]);
