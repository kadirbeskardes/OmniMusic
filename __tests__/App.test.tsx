import { fireEvent, render, screen } from '@testing-library/react-native';

import { App } from '@/app/App';
import { STRINGS } from '@/constants/strings';
import { DEBUG_STRINGS } from '@/debug/strings';

jest.mock('expo-application', () => ({
  applicationId: 'com.omnimusic.app.dev',
  nativeApplicationVersion: '0.1.0',
  nativeBuildVersion: '1',
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      version: '0.1.0',
    },
  },
}));

jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: jest.fn(async () => {}),
    runAsync: jest.fn(async () => ({ lastInsertRowId: 1, changes: 1 })),
    getFirstAsync: jest.fn(async (sql: string) => {
      if (sql === 'PRAGMA user_version') {
        return { user_version: 2 };
      }
      if (sql.includes('COUNT(*)')) {
        return { count: 0 };
      }
      return null;
    }),
    getAllAsync: jest.fn(async () => []),
    withTransactionAsync: jest.fn(async (task: () => Promise<void>) => task()),
    closeAsync: jest.fn(async () => {}),
  })),
}));

jest.mock('expo-media-library', () => {
  const MockQuery = jest.fn().mockImplementation(() => ({
    eq: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    offset: jest.fn().mockReturnThis(),
    exeForMetadata: jest.fn(async () => []),
  }));
  return {
    Asset: jest.fn().mockImplementation((id: string) => ({
      id,
      getUri: jest.fn(async () => id),
    })),
    AssetField: {
      MEDIA_TYPE: 'mediaType',
      MODIFICATION_TIME: 'modificationTime',
    },
    MediaType: {
      AUDIO: 'audio',
    },
    PermissionStatus: {
      GRANTED: 'granted',
      DENIED: 'denied',
      UNDETERMINED: 'undetermined',
    },
    Query: MockQuery,
    getPermissionsAsync: jest.fn(async () => ({
      granted: false,
      status: 'undetermined',
      canAskAgain: true,
      expires: 'never',
    })),
    requestPermissionsAsync: jest.fn(async () => ({
      granted: true,
      status: 'granted',
      canAskAgain: true,
      expires: 'never',
    })),
  };
});

jest.mock('expo-document-picker', () => ({
  getDocumentAsync: jest.fn(async () => ({
    canceled: true,
    assets: null,
  })),
}));

jest.mock('expo-file-system', () => ({
  Paths: {
    document: { uri: 'file:///mock-documents/' },
    cache: { uri: 'file:///mock-cache/' },
  },
  Directory: jest.fn().mockImplementation(() => ({
    exists: true,
    create: jest.fn(),
  })),
  File: jest.fn().mockImplementation((...parts: unknown[]) => ({
    uri: String(parts[0] ?? 'file:///mock-file'),
    exists: false,
    copy: jest.fn(async () => {}),
    open: jest.fn(() => ({
      size: 0,
      offset: 0,
      readBytesSync: jest.fn(() => new Uint8Array(0)),
      close: jest.fn(),
    })),
  })),
  FileMode: {
    ReadOnly: 'r',
  },
}));

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn(async () => {}),
  createAudioPlaylist: jest.fn(() => ({
    loop: 'none',
    play: jest.fn(),
    pause: jest.fn(),
    skipTo: jest.fn(),
    seekTo: jest.fn(async () => {}),
    add: jest.fn(),
    insert: jest.fn(),
    remove: jest.fn(),
    clear: jest.fn(),
    destroy: jest.fn(),
    setActiveForLockScreen: jest.fn(),
    updateLockScreenMetadata: jest.fn(),
    clearLockScreenControls: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  })),
}));

describe('OmniMusic Phase 1 App shell', () => {
  it('renders tabs, permission prompt, and test debug menu on 5 taps', async () => {
    await render(<App />);

    expect(await screen.findByText(STRINGS.home.recentTitle)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.libraryTab));
    expect(screen.getByText(STRINGS.library.emptyTitle)).toBeTruthy();
    expect(screen.getByText(STRINGS.library.permissionTitle)).toBeTruthy();

    const artistsTab = screen.getByLabelText(
      STRINGS.accessibility.libraryFilterTab(STRINGS.library.filters.artists),
    );
    await fireEvent.press(artistsTab);
    expect(artistsTab.props.accessibilityState).toEqual({ selected: true });

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.settingsTab));
    expect(screen.getByText('com.omnimusic.app.dev')).toBeTruthy();
    expect(screen.getByText('OmniMusic Test')).toBeTruthy();
    expect(screen.getByLabelText(STRINGS.accessibility.checkUpdatesButton)).toBeTruthy();

    const versionButton = screen.getByLabelText(STRINGS.accessibility.versionInfoCard);
    for (let i = 0; i < 5; i += 1) {
      await fireEvent.press(versionButton);
    }

    expect(await screen.findByText(DEBUG_STRINGS.bannerTitle)).toBeTruthy();
    expect(await screen.findByText(DEBUG_STRINGS.databaseInspectorTitle)).toBeTruthy();
    expect(await screen.findByText(DEBUG_STRINGS.updaterSimulatorTitle)).toBeTruthy();
    expect(await screen.findByText(DEBUG_STRINGS.playbackInspectorTitle)).toBeTruthy();
    expect(await screen.findByText(DEBUG_STRINGS.providerInspectorTitle)).toBeTruthy();
  });
});
