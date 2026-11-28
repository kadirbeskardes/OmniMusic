import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { GroupSummaryRow } from '@/components/GroupSummaryRow';
import { ScreenContainer } from '@/components/ScreenContainer';
import { TrackRow } from '@/components/TrackRow';
import { STRINGS } from '@/constants/strings';
import { type LibraryFilter, useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';

const FILTER_OPTIONS: readonly { readonly key: LibraryFilter; readonly label: string }[] = [
  { key: 'tracks', label: STRINGS.library.filters.tracks },
  { key: 'artists', label: STRINGS.library.filters.artists },
  { key: 'albums', label: STRINGS.library.filters.albums },
];

export function LibraryScreen() {
  const libraryFilter = useAppShellStore((state) => state.libraryFilter);
  const setLibraryFilter = useAppShellStore((state) => state.setLibraryFilter);

  const tracks = useLibraryStore((state) => state.tracks);
  const artists = useLibraryStore((state) => state.artists);
  const albums = useLibraryStore((state) => state.albums);
  const permissionState = useLibraryStore((state) => state.permissionState);
  const isScanning = useLibraryStore((state) => state.isScanning);
  const isImporting = useLibraryStore((state) => state.isImporting);
  const statusMessage = useLibraryStore((state) => state.statusMessage);
  const errorMessage = useLibraryStore((state) => state.errorMessage);
  const initializeLibrary = useLibraryStore((state) => state.initializeLibrary);
  const requestPermissionAndScan = useLibraryStore((state) => state.requestPermissionAndScan);
  const scanDeviceLibrary = useLibraryStore((state) => state.scanDeviceLibrary);
  const importLocalFiles = useLibraryStore((state) => state.importLocalFiles);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const playTrack = usePlaybackStore((state) => state.playTrack);

  const permissionDescription =
    permissionState === 'blocked'
      ? STRINGS.library.permissionBlockedDescription
      : permissionState === 'denied'
        ? STRINGS.library.permissionDeniedDescription
        : STRINGS.library.permissionPendingDescription;

  const handlePermissionAction = () => {
    if (permissionState === 'blocked') {
      void Linking.openSettings();
      return;
    }
    void requestPermissionAndScan();
  };

  return (
    <ScreenContainer title={STRINGS.library.title} subtitle={STRINGS.library.subtitle}>
      <View style={styles.filterRow} accessibilityRole="tablist">
        {FILTER_OPTIONS.map((option) => {
          const isSelected = option.key === libraryFilter;
          return (
            <Pressable
              key={option.key}
              onPress={() => setLibraryFilter(option.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={STRINGS.accessibility.libraryFilterTab(option.label)}
              style={[styles.filterChip, isSelected ? styles.filterChipActive : null]}
            >
              <Text style={[styles.filterText, isSelected ? styles.filterTextActive : null]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {errorMessage ? (
        <FeedbackBanner
          tone="error"
          message={errorMessage}
          actionLabel={STRINGS.common.retry}
          onAction={() => void initializeLibrary()}
        />
      ) : null}

      {statusMessage ? <FeedbackBanner tone="info" message={statusMessage} /> : null}

      {permissionState !== 'granted' ? (
        <View style={styles.permissionCard}>
          <Text style={styles.permissionTitle}>{STRINGS.library.permissionTitle}</Text>
          <Text style={styles.permissionDescription}>{permissionDescription}</Text>
          <View style={styles.actionsRow}>
            <View style={styles.actionCell}>
              <ActionButton
                label={STRINGS.library.permissionGrantButton}
                icon="shield-checkmark-outline"
                onPress={handlePermissionAction}
                loading={isScanning}
                accessibilityLabel={STRINGS.accessibility.requestPermissionButton}
              />
            </View>
            <View style={styles.actionCell}>
              <ActionButton
                label={STRINGS.library.importButton}
                icon="folder-open-outline"
                variant="secondary"
                onPress={() => void importLocalFiles()}
                loading={isImporting}
                accessibilityLabel={STRINGS.accessibility.pickAudioFilesButton}
              />
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.actionsRow}>
          <View style={styles.actionCell}>
            <ActionButton
              label={isScanning ? STRINGS.library.scanningButton : STRINGS.library.scanButton}
              icon="refresh-outline"
              onPress={() => void scanDeviceLibrary()}
              loading={isScanning}
              accessibilityLabel={STRINGS.accessibility.scanMediaButton}
            />
          </View>
          <View style={styles.actionCell}>
            <ActionButton
              label={STRINGS.library.importButton}
              icon="folder-open-outline"
              variant="secondary"
              onPress={() => void importLocalFiles()}
              loading={isImporting}
              accessibilityLabel={STRINGS.accessibility.pickAudioFilesButton}
            />
          </View>
        </View>
      )}

      {tracks.length === 0 ? (
        <EmptyStateCard
          icon="musical-notes-outline"
          title={STRINGS.library.emptyTitle}
          description={STRINGS.library.emptyDescription}
        />
      ) : libraryFilter === 'tracks' ? (
        <View>
          {tracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={track.id === currentTrackId}
              isPlaying={isPlaying}
              onPress={(selected) => void playTrack(selected, tracks)}
            />
          ))}
        </View>
      ) : libraryFilter === 'artists' ? (
        <View>
          {artists.map((artist) => (
            <GroupSummaryRow
              key={artist.name}
              icon="person-outline"
              title={artist.name}
              trackCount={artist.trackCount}
            />
          ))}
        </View>
      ) : (
        <View>
          {albums.map((album) => (
            <GroupSummaryRow
              key={`${album.title}:${album.artist ?? ''}`}
              icon="disc-outline"
              title={album.title}
              subtitle={album.artist}
              trackCount={album.trackCount}
            />
          ))}
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  filterChip: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: SPACING.md,
  },
  filterChipActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  filterText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  filterTextActive: {
    color: COLORS.accent,
    fontWeight: '700',
  },
  permissionCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  permissionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  permissionDescription: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  actionCell: {
    flex: 1,
  },
});
