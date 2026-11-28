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

describe('OmniMusic Phase 0 App shell', () => {
  it('renders navigation tabs, switches library filter, and opens test debug menu on 5 taps', async () => {
    await render(<App />);

    expect(screen.getByText(STRINGS.home.recentTitle)).toBeTruthy();

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.libraryTab));
    expect(screen.getByText(STRINGS.library.emptyTitle)).toBeTruthy();

    const artistsTab = screen.getByLabelText(
      STRINGS.accessibility.libraryFilterTab(STRINGS.library.filters.artists),
    );
    await fireEvent.press(artistsTab);
    expect(artistsTab.props.accessibilityState).toEqual({ selected: true });

    await fireEvent.press(screen.getByLabelText(STRINGS.accessibility.settingsTab));
    expect(screen.getByText('com.omnimusic.app.dev')).toBeTruthy();
    expect(screen.getByText('OmniMusic Test')).toBeTruthy();

    const versionButton = screen.getByLabelText(STRINGS.accessibility.versionInfoCard);
    for (let i = 0; i < 5; i += 1) {
      await fireEvent.press(versionButton);
    }

    expect(screen.getByText(DEBUG_STRINGS.bannerTitle)).toBeTruthy();
  });
});
