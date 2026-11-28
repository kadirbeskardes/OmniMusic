const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const variant = process.env.APP_VARIANT === 'production' ? 'production' : 'test';
const envRoot = path.resolve(__dirname, 'src', 'environments', variant);
const srcRoot = path.resolve(__dirname, 'src');
const debugRoot = path.resolve(__dirname, 'src', 'debug');
const testEnvRoot = path.resolve(__dirname, 'src', 'environments', 'test');

const previousResolveRequest = config.resolver.resolveRequest;

config.resolver.resolveRequest = (context, moduleName, platform) => {
  let targetModule = moduleName;

  if (moduleName.startsWith('@env/')) {
    targetModule = path.join(envRoot, moduleName.slice('@env/'.length));
  } else if (moduleName.startsWith('@/')) {
    targetModule = path.join(srcRoot, moduleName.slice('@/'.length));
  }

  const resolved = previousResolveRequest
    ? previousResolveRequest(context, targetModule, platform)
    : context.resolveRequest(context, targetModule, platform);

  if (variant === 'production' && resolved && resolved.type === 'sourceFile') {
    const resolvedPath = path.resolve(resolved.filePath);
    if (
      resolvedPath === debugRoot ||
      resolvedPath.startsWith(debugRoot + path.sep) ||
      resolvedPath === testEnvRoot ||
      resolvedPath.startsWith(testEnvRoot + path.sep)
    ) {
      throw new Error(
        `[EnvironmentIsolation] Production bundle cannot import test/debug module: ${resolvedPath}`,
      );
    }
  }

  return resolved;
};

module.exports = config;
