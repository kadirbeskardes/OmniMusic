import type { DebugEntryModule, VersionPressAction } from '@/environments/types';

const NO_OP_VERSION_ACTION: VersionPressAction = {
  enabled: false,
  hintText: null,
};

/**
 * Production builds must never import `src/debug/` or test-only modules.
 */
export const debugEntry: DebugEntryModule = {
  extraRoutes: [],
  useVersionPressAction: () => NO_OP_VERSION_ACTION,
};
