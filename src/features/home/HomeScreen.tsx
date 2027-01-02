import { Ionicons } from '@expo/vector-icons';
import { type BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { PlaylistPickerModal } from '@/components/PlaylistPickerModal';
import { ScreenContainer } from '@/components/ScreenContainer';
import { TrackManagementModal } from '@/components/TrackManagementModal';
import { TrackRow } from '@/components/TrackRow';
import { STRINGS } from '@/constants/strings';
import type { MainTabParamList } from '@/navigation/types';
import { formatDurationMs, formatTotalDuration } from '@/services/metadataParser';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { Track } from '@/types/music';

const HOME_PREVIEW_LIMIT = 5;

export function HomeScreen() {
  const navigation = useNavigation<BottomTabNavigationProp<MainTabParamList>>();
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);
  const [managedTrack, setManagedTrack] = useState<Track | null>(null);

  const tracks = useLibraryStore((state) => state.tracks);
  const artists = useLibraryStore((state) => state.artists);
  const albums = useLibraryStore((state) => state.albums);
  const playlists = useLibraryStore((state) => state.playlists);
  const recentTracks = useLibraryStore((state) => state.recentTracks);
  const playHistory = useLibraryStore((state) => state.playHistory);
  const mostPlayedTracks = useLibraryStore((state) => state.mostPlayedTracks);
  const listeningStats = useLibraryStore((state) => state.listeningStats);
  const favoriteTrackIds = useLibraryStore((state) => state.favoriteTrackIds);
  const favoriteTracks = useLibraryStore((state) => state.favoriteTracks);
  const missingTrackIds = useLibraryStore((state) => state.missingTrackIds);
  const isScanning = useLibraryStore((state) => state.isScanning);
  const statusMessage = useLibraryStore((state) => state.statusMessage);
  const errorMessage = useLibraryStore((state) => state.errorMessage);
  const scanDeviceLibrary = useLibraryStore((state) => state.scanDeviceLibrary);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const clearHistory = useLibraryStore((state) => state.clearHistory);
  const openPlaylist = useLibraryStore((state) => state.openPlaylist);
  const clearMessages = useLibraryStore((state) => state.clearMessages);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const savedSession = usePlaybackStore((state) => state.savedSession);
  const playTrack = usePlaybackStore((state) => state.playTrack);
  const playShuffled = usePlaybackStore((state) => state.playShuffled);
  const addToQueue = usePlaybackStore((state) => state.addToQueue);
  const restoreSavedSession = usePlaybackStore((state) => state.restoreSavedSession);
  const dismissSavedSession = usePlaybackStore((state) => state.dismissSavedSession);

  const favoriteSet = useMemo(() => new Set(favoriteTrackIds), [favoriteTrackIds]);
  const missingTrackIdSet = useMemo(() => new Set(missingTrackIds), [missingTrackIds]);

  const localTrackCount = useMemo(
    () => tracks.filter((item) => item.playbackMode === 'local_file').length,
    [tracks],
  );
  const remoteTrackCount = tracks.length - localTrackCount;
  const totalLibraryDurationMs = useMemo(
    () => tracks.reduce((sum, item) => sum + (item.durationMs ?? 0), 0),
    [tracks],
  );
  const resumeTrack = useMemo(() => {
    if (currentTrackId !== null || !savedSession) {
      return null;
    }
    return tracks.find((item) => item.id === savedSession.trackId) ?? null;
  }, [currentTrackId, savedSession, tracks]);
  const safeMostPlayed = useMemo(
    () => (mostPlayedTracks ?? []).slice(0, HOME_PREVIEW_LIMIT),
    [mostPlayedTracks],
  );
  const safeListeningStats = listeningStats ?? { totalPlays: 0, uniqueTracksPlayed: 0 };

  const historyTracks = useMemo(() => {
    const sourceTracks =
      playHistory.length > 0 ? playHistory.map((item) => item.track) : recentTracks;
    const seenIds = new Set<string>();
    const unique: Track[] = [];
    for (const track of sourceTracks) {
      if (!seenIds.has(track.id)) {
        seenIds.add(track.id);
        unique.push(track);
      }
      if (unique.length >= HOME_PREVIEW_LIMIT) {
        break;
      }
    }
    return unique;
  }, [playHistory, recentTracks]);

  const favoritePreviewTracks = useMemo(
    () => favoriteTracks.slice(0, HOME_PREVIEW_LIMIT),
    [favoriteTracks],
  );

  return (
    <ScreenContainer title={STRINGS.home.title} subtitle={STRINGS.home.subtitle}>
      {errorMessage ? (
        <FeedbackBanner tone="error" message={errorMessage} onDismiss={clearMessages} />
      ) : null}
      {statusMessage ? (
        <FeedbackBanner tone="info" message={statusMessage} onDismiss={clearMessages} />
      ) : null}

      <View style={styles.summaryCard}>
        <Text style={styles.summaryTitle}>{STRINGS.home.librarySummaryTitle}</Text>
        <Text style={styles.summaryStats}>
          {STRINGS.home.librarySummaryStats(tracks.length, artists.length, albums.length)}
        </Text>
        <Text style={styles.offlineStats}>
          {STRINGS.home.offlineReadySummary(localTrackCount, remoteTrackCount)}
        </Text>
        {tracks.length > 0 ? (
          <Text style={styles.listeningStatsText}>
            {STRINGS.home.listeningStatsSummary(
              safeListeningStats.totalPlays,
              formatTotalDuration(totalLibraryDurationMs),
            )}
          </Text>
        ) : null}

        <View style={styles.statGrid}>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{tracks.length}</Text>
            <Text style={styles.statLabel}>{STRINGS.home.statTracksLabel}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{localTrackCount}</Text>
            <Text style={styles.statLabel}>{STRINGS.home.statLocalLabel}</Text>
          </View>
          <View style={styles.statBox}>
            <Text style={styles.statValue}>{playlists.length}</Text>
            <Text style={styles.statLabel}>{STRINGS.home.statPlaylistsLabel}</Text>
          </View>
        </View>

        <View style={styles.summaryActionsRow}>
          <View style={styles.summaryActionCell}>
            <ActionButton
              label={STRINGS.home.openLibraryAction}
              icon="albums-outline"
              onPress={() => navigation.navigate('Library')}
            />
          </View>
          <View style={styles.summaryActionCell}>
            <ActionButton
              label={STRINGS.home.librarySummaryAction}
              icon="musical-notes-outline"
              variant="secondary"
              loading={isScanning}
              onPress={() => void scanDeviceLibrary()}
              accessibilityLabel={STRINGS.accessibility.scanMediaButton}
            />
          </View>
        </View>

        {tracks.length > 0 ? (
          <ActionButton
            label={STRINGS.home.shuffleAllButton}
            icon="shuffle"
            variant="secondary"
            onPress={() => void playShuffled(tracks)}
            accessibilityLabel={STRINGS.accessibility.shuffleAllLibraryButton}
          />
        ) : null}
      </View>

      {resumeTrack && savedSession ? (
        <View style={styles.resumeCard}>
          <View style={styles.resumeHeaderRow}>
            <View style={styles.resumeTitleRow}>
              <Ionicons name="play-circle-outline" size={18} color={COLORS.accent} />
              <Text style={styles.resumeHeading}>{STRINGS.home.resumeTitle}</Text>
            </View>
            <Pressable
              onPress={dismissSavedSession}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.dismissResumeButton}
              style={styles.dismissResumeBtn}
            >
              <Ionicons name="close" size={18} color={COLORS.textSecondary} />
            </Pressable>
          </View>
          <Text style={styles.resumeTrackTitle} numberOfLines={1}>
            {resumeTrack.title}
          </Text>
          <Text style={styles.resumeTrackMeta} numberOfLines={1}>
            {`${resumeTrack.artist ?? STRINGS.common.unknownArtist} · ${STRINGS.home.resumePositionLabel(
              formatDurationMs(savedSession.positionMs),
              formatDurationMs(resumeTrack.durationMs),
            )}`}
          </Text>
          <ActionButton
            label={STRINGS.home.resumeButton}
            icon="play"
            onPress={() => void restoreSavedSession(tracks, true)}
            accessibilityLabel={STRINGS.accessibility.resumePlaybackButton(resumeTrack.title)}
          />
        </View>
      ) : null}

      {playlists.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>{STRINGS.home.playlistsTitle}</Text>
            <Pressable
              onPress={() => navigation.navigate('Playlists')}
              accessibilityRole="button"
              style={({ pressed }) => [styles.inlineAction, pressed ? styles.pressed : null]}
            >
              <Text style={styles.inlineActionText}>{STRINGS.home.playlistsViewAll}</Text>
            </Pressable>
          </View>

          <View style={styles.playlistPreviewGrid}>
            {playlists.slice(0, 4).map((playlist) => (
              <Pressable
                key={playlist.id}
                onPress={() => {
                  void openPlaylist(playlist.id);
                  navigation.navigate('Playlists');
                }}
                accessibilityRole="button"
                accessibilityLabel={playlist.name}
                style={({ pressed }) => [styles.playlistChipCard, pressed ? styles.pressed : null]}
              >
                <Ionicons name="list-outline" size={18} color={COLORS.accent} />
                <View style={styles.playlistChipTextCol}>
                  <Text style={styles.playlistChipTitle} numberOfLines={1}>
                    {playlist.name}
                  </Text>
                  <Text style={styles.playlistChipCount}>
                    {STRINGS.common.trackCount(playlist.trackCount)}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {historyTracks.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>{STRINGS.home.recentTitle}</Text>
            <Pressable
              onPress={() => void clearHistory()}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.clearHistoryButton}
              style={({ pressed }) => [styles.inlineAction, pressed ? styles.pressed : null]}
            >
              <Text style={styles.inlineActionText}>{STRINGS.home.historyClearButton}</Text>
            </Pressable>
          </View>
          {historyTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={track.id === currentTrackId}
              isPlaying={isPlaying}
              isFavorite={favoriteSet.has(track.id)}
              isMissingFile={missingTrackIdSet.has(track.id)}
              onPress={(selected) => void playTrack(selected, historyTracks)}
              onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
              onAddToPlaylist={setPlaylistModalTrack}
              onAddToQueue={(selected) => void addToQueue(selected)}
              onManageTrack={setManagedTrack}
            />
          ))}
        </View>
      ) : (
        <EmptyStateCard
          icon="time-outline"
          title={STRINGS.home.recentTitle}
          description={STRINGS.home.recentDescription}
        />
      )}

      {safeMostPlayed.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>{STRINGS.home.mostPlayedTitle}</Text>
            <Pressable
              onPress={() => {
                const topQueue = safeMostPlayed.map((entry) => entry.track);
                const first = topQueue[0];
                if (first) {
                  void playTrack(first, topQueue);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.home.mostPlayedPlayAll}
              style={({ pressed }) => [styles.inlineAction, pressed ? styles.pressed : null]}
            >
              <Text style={styles.inlineActionText}>{STRINGS.home.mostPlayedPlayAll}</Text>
            </Pressable>
          </View>

          {safeMostPlayed.map((entry, idx) => {
            const isActive = entry.track.id === currentTrackId;
            return (
              <Pressable
                key={`top_${entry.track.id}`}
                onPress={() =>
                  void playTrack(
                    entry.track,
                    safeMostPlayed.map((item) => item.track),
                  )
                }
                onLongPress={() => setManagedTrack(entry.track)}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.mostPlayedTrackRow(
                  entry.track.title,
                  entry.playCount,
                )}
                style={({ pressed }) => [
                  styles.mostPlayedRow,
                  isActive ? styles.mostPlayedRowActive : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text style={styles.mostPlayedRank}>{idx + 1}</Text>
                <View style={styles.mostPlayedMeta}>
                  <Text
                    style={[styles.mostPlayedTitle, isActive ? styles.mostPlayedTitleActive : null]}
                    numberOfLines={1}
                  >
                    {entry.track.title}
                  </Text>
                  <Text style={styles.mostPlayedSubtitle} numberOfLines={1}>
                    {entry.track.artist ?? STRINGS.common.unknownArtist}
                  </Text>
                </View>
                <View style={styles.playCountBadge}>
                  <Text style={styles.playCountBadgeText}>
                    {STRINGS.home.playCountBadge(entry.playCount)}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {favoritePreviewTracks.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>{STRINGS.home.favoritesTitle}</Text>
            <Pressable
              onPress={() => {
                const firstFavorite = favoriteTracks[0];
                if (firstFavorite) {
                  void playTrack(firstFavorite, favoriteTracks);
                }
              }}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.home.favoritesPlayAll}
              style={({ pressed }) => [styles.inlineAction, pressed ? styles.pressed : null]}
            >
              <Text style={styles.inlineActionText}>{STRINGS.home.favoritesPlayAll}</Text>
            </Pressable>
          </View>
          {favoritePreviewTracks.map((track) => (
            <TrackRow
              key={track.id}
              track={track}
              isActive={track.id === currentTrackId}
              isPlaying={isPlaying}
              isFavorite={favoriteSet.has(track.id)}
              isMissingFile={missingTrackIdSet.has(track.id)}
              onPress={(selected) => void playTrack(selected, favoriteTracks)}
              onToggleFavorite={(selected) => void toggleFavorite(selected.id)}
              onAddToPlaylist={setPlaylistModalTrack}
              onAddToQueue={(selected) => void addToQueue(selected)}
              onManageTrack={setManagedTrack}
            />
          ))}
        </View>
      ) : (
        <EmptyStateCard
          icon="heart-outline"
          title={STRINGS.home.favoritesTitle}
          description={STRINGS.home.favoritesEmptyDescription}
        />
      )}

      <PlaylistPickerModal
        visible={playlistModalTrack !== null}
        track={playlistModalTrack}
        onClose={() => setPlaylistModalTrack(null)}
      />

      <TrackManagementModal
        visible={managedTrack !== null}
        track={managedTrack}
        isFavorite={managedTrack ? favoriteSet.has(managedTrack.id) : false}
        isMissingFile={managedTrack ? missingTrackIdSet.has(managedTrack.id) : false}
        onClose={() => setManagedTrack(null)}
        onAddToPlaylist={setPlaylistModalTrack}
        onPlayTrack={(target) => void playTrack(target, tracks)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  summaryTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  summaryStats: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  offlineStats: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '600',
  },
  listeningStatsText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  resumeCard: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.xs,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  resumeHeaderRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  resumeTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  resumeHeading: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  dismissResumeBtn: {
    alignItems: 'center',
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  resumeTrackTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  resumeTrackMeta: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    marginBottom: SPACING.xs,
  },
  mostPlayedRow: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.xs,
    minHeight: LAYOUT.minTouchTarget + 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  mostPlayedRowActive: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
  },
  mostPlayedRank: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
    textAlign: 'center',
    width: 20,
  },
  mostPlayedMeta: {
    flex: 1,
    gap: 2,
  },
  mostPlayedTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  mostPlayedTitleActive: {
    color: COLORS.accent,
  },
  mostPlayedSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  playCountBadge: {
    backgroundColor: COLORS.accentMuted,
    borderRadius: RADII.pill,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
  },
  playCountBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.accent,
  },
  statGrid: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginVertical: SPACING.xs,
  },
  statBox: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flex: 1,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.sm,
  },
  statValue: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  summaryActionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  summaryActionCell: {
    flex: 1,
  },
  section: {
    marginBottom: SPACING.md,
  },
  sectionHeaderRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  sectionTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  inlineAction: {
    justifyContent: 'center',
    minHeight: LAYOUT.minTouchTarget - 12,
    paddingHorizontal: SPACING.sm,
  },
  inlineActionText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  playlistPreviewGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  playlistChipCard: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexBasis: '48%',
    flexDirection: 'row',
    flexGrow: 1,
    gap: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget + 6,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  playlistChipTextCol: {
    flex: 1,
    gap: 1,
  },
  playlistChipTitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  playlistChipCount: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  pressed: {
    opacity: 0.75,
  },
});
