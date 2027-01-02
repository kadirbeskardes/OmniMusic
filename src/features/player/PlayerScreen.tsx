import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { PlaylistPickerModal } from '@/components/PlaylistPickerModal';
import { SeekBar } from '@/components/SeekBar';
import { TrackManagementModal } from '@/components/TrackManagementModal';
import { STRINGS } from '@/constants/strings';
import { formatDurationMs } from '@/services/metadataParser';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import { PLAYBACK_RATES, type RepeatMode, type Track } from '@/types/music';

const SLEEP_TIMER_PRESETS = [15, 30, 45, 60] as const;

function getRepeatLabel(mode: RepeatMode): string {
  switch (mode) {
    case 'all':
      return STRINGS.player.repeatAllLabel;
    case 'one':
      return STRINGS.player.repeatOneLabel;
    default:
      return STRINGS.player.repeatOffLabel;
  }
}

export function PlayerScreen() {
  const navigation = useNavigation();
  const { height: windowHeight } = useWindowDimensions();
  const [showQueue, setShowQueue] = useState(false);
  const [playlistModalTracks, setPlaylistModalTracks] = useState<readonly Track[]>([]);
  const [showSpeedModal, setShowSpeedModal] = useState(false);
  const [showSleepModal, setShowSleepModal] = useState(false);
  const [showTrackManagement, setShowTrackManagement] = useState(false);
  const [queueSaveWarning, setQueueSaveWarning] = useState<string | null>(null);
  const artworkMaxWidth = windowHeight < 700 ? 210 : 280;

  const favoriteTrackIds = useLibraryStore((state) => state.favoriteTrackIds);
  const missingTrackIds = useLibraryStore((state) => state.missingTrackIds);
  const libraryStatusMessage = useLibraryStore((state) => state.statusMessage);
  const libraryErrorMessage = useLibraryStore((state) => state.errorMessage);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const clearLibraryMessages = useLibraryStore((state) => state.clearMessages);

  const currentTrack = usePlaybackStore((state) => state.currentTrack);
  const isCurrentFavorite = currentTrack ? favoriteTrackIds.includes(currentTrack.id) : false;
  const queue = usePlaybackStore((state) => state.queue);
  const currentIndex = usePlaybackStore((state) => state.currentIndex);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const isResolvingStream = usePlaybackStore((state) => state.isResolvingStream);
  const positionMs = usePlaybackStore((state) => state.positionMs);
  const durationMs = usePlaybackStore((state) => state.durationMs);
  const isShuffleEnabled = usePlaybackStore((state) => state.isShuffleEnabled);
  const repeatMode = usePlaybackStore((state) => state.repeatMode);
  const playbackRate = usePlaybackStore((state) => state.playbackRate);
  const sleepTimerMode = usePlaybackStore((state) => state.sleepTimerMode);
  const sleepTimerRemainingMs = usePlaybackStore((state) => state.sleepTimerRemainingMs);
  const infoMessage = usePlaybackStore((state) => state.infoMessage);
  const errorMessage = usePlaybackStore((state) => state.errorMessage);
  const togglePlayPause = usePlaybackStore((state) => state.togglePlayPause);
  const playNext = usePlaybackStore((state) => state.playNext);
  const playPrevious = usePlaybackStore((state) => state.playPrevious);
  const seekToMs = usePlaybackStore((state) => state.seekToMs);
  const seekByMs = usePlaybackStore((state) => state.seekByMs);
  const toggleShuffle = usePlaybackStore((state) => state.toggleShuffle);
  const cycleRepeatMode = usePlaybackStore((state) => state.cycleRepeatMode);
  const setPlaybackRate = usePlaybackStore((state) => state.setPlaybackRate);
  const setSleepTimerMinutes = usePlaybackStore((state) => state.setSleepTimerMinutes);
  const setSleepTimerEndOfTrack = usePlaybackStore((state) => state.setSleepTimerEndOfTrack);
  const cancelSleepTimer = usePlaybackStore((state) => state.cancelSleepTimer);
  const playFromQueueIndex = usePlaybackStore((state) => state.playFromQueueIndex);
  const moveQueueItem = usePlaybackStore((state) => state.moveQueueItem);
  const removeFromQueue = usePlaybackStore((state) => state.removeFromQueue);
  const clearQueue = usePlaybackStore((state) => state.clearQueue);
  const clearInfoMessage = usePlaybackStore((state) => state.clearInfoMessage);
  const clearError = usePlaybackStore((state) => state.clearError);

  const effectiveDurationMs = durationMs > 0 ? durationMs : (currentTrack?.durationMs ?? 0);
  const hasNext =
    (currentIndex >= 0 && currentIndex + 1 < queue.length) ||
    (repeatMode === 'all' && queue.length > 0);
  const nextUpTrack = useMemo(() => {
    if (queue.length === 0 || currentIndex < 0) {
      return null;
    }
    if (currentIndex + 1 < queue.length) {
      return queue[currentIndex + 1] ?? null;
    }
    if (repeatMode === 'all') {
      return queue[0] ?? null;
    }
    return null;
  }, [currentIndex, queue, repeatMode]);

  const queueSummary =
    queue.length > 0 && currentIndex >= 0
      ? STRINGS.player.queueCount(currentIndex + 1, queue.length)
      : null;

  const shuffleLabel = isShuffleEnabled
    ? STRINGS.player.shuffleOnLabel
    : STRINGS.player.shuffleOffLabel;
  const repeatLabel = getRepeatLabel(repeatMode);

  const sleepBadgeText =
    sleepTimerMode === 'end_of_track'
      ? STRINGS.player.sleepTimerEndOfTrackBadge
      : sleepTimerMode === 'duration' && sleepTimerRemainingMs > 0
        ? formatDurationMs(sleepTimerRemainingMs)
        : null;

  const handleSaveQueueToPlaylist = () => {
    const persistedQueueTracks = queue.filter(
      (item) => !item.id.startsWith('stream_') && item.providerId !== 'direct_audio_url',
    );
    if (persistedQueueTracks.length === 0) {
      setQueueSaveWarning(STRINGS.player.saveQueueNoPersistedError);
      return;
    }
    setQueueSaveWarning(null);
    setPlaylistModalTracks(persistedQueueTracks);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom', 'left', 'right']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel={STRINGS.accessibility.closeFullPlayer}
          style={styles.headerButton}
        >
          <Ionicons name="chevron-down" size={24} color={COLORS.textPrimary} />
        </Pressable>

        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} accessibilityRole="header">
            {showQueue ? STRINGS.player.queueTitle : STRINGS.player.nowPlayingTitle}
          </Text>
          {queueSummary ? <Text style={styles.headerSubtitle}>{queueSummary}</Text> : null}
        </View>

        <Pressable
          onPress={() => setShowQueue((prev) => !prev)}
          accessibilityRole="button"
          accessibilityState={{ selected: showQueue }}
          accessibilityLabel={STRINGS.accessibility.toggleQueueView}
          style={[styles.headerButton, showQueue ? styles.headerButtonActive : null]}
        >
          <Ionicons name="list" size={22} color={showQueue ? COLORS.accent : COLORS.textPrimary} />
        </Pressable>
      </View>

      {errorMessage ? (
        <View style={styles.bannerWrap}>
          <FeedbackBanner
            tone="error"
            message={errorMessage}
            actionLabel={STRINGS.accessibility.dismissError}
            onAction={clearError}
          />
        </View>
      ) : null}

      {libraryErrorMessage ? (
        <View style={styles.bannerWrap}>
          <FeedbackBanner
            tone="error"
            message={libraryErrorMessage}
            onDismiss={clearLibraryMessages}
          />
        </View>
      ) : null}

      {infoMessage ? (
        <View style={styles.bannerWrap}>
          <FeedbackBanner tone="info" message={infoMessage} onDismiss={clearInfoMessage} />
        </View>
      ) : null}

      {queueSaveWarning ? (
        <View style={styles.bannerWrap}>
          <FeedbackBanner
            tone="warning"
            message={queueSaveWarning}
            onDismiss={() => setQueueSaveWarning(null)}
          />
        </View>
      ) : null}

      {libraryStatusMessage ? (
        <View style={styles.bannerWrap}>
          <FeedbackBanner
            tone="info"
            message={libraryStatusMessage}
            onDismiss={clearLibraryMessages}
          />
        </View>
      ) : null}

      {!currentTrack && queue.length === 0 ? (
        <View style={styles.emptyWrap}>
          <EmptyStateCard
            icon="musical-notes-outline"
            title={STRINGS.player.queueEmptyTitle}
            description={STRINGS.player.queueEmptyDescription}
          />
        </View>
      ) : showQueue ? (
        <ScrollView
          contentContainerStyle={styles.queueContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.queueTopActions}>
            <Pressable
              onPress={handleSaveQueueToPlaylist}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.saveQueueAsPlaylistButton}
              style={({ pressed }) => [styles.queueTopBtn, pressed ? styles.controlPressed : null]}
            >
              <Ionicons name="list-outline" size={16} color={COLORS.accent} />
              <Text style={styles.saveQueueText}>{STRINGS.player.saveQueueButton}</Text>
            </Pressable>

            <Pressable
              onPress={clearQueue}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.clearQueueButton}
              style={({ pressed }) => [styles.queueTopBtn, pressed ? styles.controlPressed : null]}
            >
              <Ionicons name="trash-outline" size={16} color={COLORS.error} />
              <Text style={styles.clearQueueText}>{STRINGS.player.clearQueueButton}</Text>
            </Pressable>
          </View>
          {queue.map((item, index) => {
            const isCurrent = index === currentIndex;
            const artist = item.artist ?? STRINGS.common.unknownArtist;
            const canMoveUp = index > 0;
            const canMoveDown = index < queue.length - 1;

            return (
              <View
                key={`${item.id}-${index}`}
                style={[styles.queueRow, isCurrent ? styles.queueRowActive : null]}
              >
                <Pressable
                  onPress={() => void playFromQueueIndex(index)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isCurrent }}
                  accessibilityLabel={STRINGS.accessibility.playQueueTrack(item.title)}
                  style={styles.queueMainButton}
                >
                  <Text style={[styles.queueIndex, isCurrent ? styles.queueIndexActive : null]}>
                    {index + 1}
                  </Text>
                  <View style={styles.queueTextColumn}>
                    <Text
                      style={[styles.queueTitle, isCurrent ? styles.queueTitleActive : null]}
                      numberOfLines={1}
                    >
                      {item.title}
                    </Text>
                    <Text style={styles.queueSubtitle} numberOfLines={1}>
                      {`${artist} · ${formatDurationMs(item.durationMs)}`}
                    </Text>
                  </View>
                </Pressable>

                <View style={styles.queueActions}>
                  <Pressable
                    onPress={() => moveQueueItem(index, index - 1)}
                    disabled={!canMoveUp}
                    accessibilityRole="button"
                    accessibilityLabel={STRINGS.accessibility.moveQueueTrackUp(item.title)}
                    style={[styles.queueIconBtn, !canMoveUp ? styles.controlDisabled : null]}
                  >
                    <Ionicons name="arrow-up" size={16} color={COLORS.textSecondary} />
                  </Pressable>
                  <Pressable
                    onPress={() => moveQueueItem(index, index + 1)}
                    disabled={!canMoveDown}
                    accessibilityRole="button"
                    accessibilityLabel={STRINGS.accessibility.moveQueueTrackDown(item.title)}
                    style={[styles.queueIconBtn, !canMoveDown ? styles.controlDisabled : null]}
                  >
                    <Ionicons name="arrow-down" size={16} color={COLORS.textSecondary} />
                  </Pressable>
                  <Pressable
                    onPress={() => void removeFromQueue(index)}
                    accessibilityRole="button"
                    accessibilityLabel={STRINGS.accessibility.removeQueueTrack(item.title)}
                    style={styles.queueIconBtn}
                  >
                    <Ionicons name="close" size={18} color={COLORS.error} />
                  </Pressable>
                </View>
              </View>
            );
          })}
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={styles.playerContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.artworkCard, { maxWidth: artworkMaxWidth }]}>
            {currentTrack?.artworkUri ? (
              <Image source={{ uri: currentTrack.artworkUri }} style={styles.artworkImage} />
            ) : (
              <Ionicons
                name={currentTrack?.playbackMode === 'local_file' ? 'musical-notes' : 'radio'}
                size={68}
                color={COLORS.accent}
              />
            )}
          </View>

          <View style={styles.metaBlock}>
            <Text style={styles.trackTitle} numberOfLines={2}>
              {currentTrack?.title ?? STRINGS.player.noTrackSelected}
            </Text>
            <Text style={styles.trackArtist} numberOfLines={1}>
              {currentTrack?.artist ?? STRINGS.common.unknownArtist}
            </Text>
            <Text style={styles.trackAlbum} numberOfLines={1}>
              {currentTrack?.album ?? STRINGS.common.unknownAlbum}
            </Text>
            {currentTrack ? (
              <View style={styles.sourceBadge}>
                <Text style={styles.sourceBadgeText}>
                  {currentTrack.playbackMode === 'local_file'
                    ? STRINGS.providers.modeBadges.local_file
                    : STRINGS.providers.modeBadges[currentTrack.playbackMode]}
                </Text>
              </View>
            ) : null}
          </View>

          {currentTrack ? (
            <View style={styles.quickActionsRow}>
              <Pressable
                onPress={() => void toggleFavorite(currentTrack.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: isCurrentFavorite }}
                accessibilityLabel={STRINGS.accessibility.toggleFavoriteButton(
                  currentTrack.title,
                  isCurrentFavorite,
                )}
                style={[styles.modeButton, isCurrentFavorite ? styles.modeButtonActive : null]}
              >
                <Ionicons
                  name={isCurrentFavorite ? 'heart' : 'heart-outline'}
                  size={22}
                  color={isCurrentFavorite ? COLORS.accent : COLORS.textSecondary}
                />
              </Pressable>

              <Pressable
                onPress={() => setPlaylistModalTracks([currentTrack])}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.addToPlaylistButton(currentTrack.title)}
                style={styles.modeButton}
              >
                <Ionicons name="list-outline" size={22} color={COLORS.textSecondary} />
              </Pressable>

              <Pressable
                onPress={() => setShowSpeedModal(true)}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.playbackSpeedButton(playbackRate)}
                style={[styles.pillQuickBtn, playbackRate !== 1 ? styles.pillQuickBtnActive : null]}
              >
                <Ionicons
                  name="speedometer-outline"
                  size={16}
                  color={playbackRate !== 1 ? COLORS.accent : COLORS.textSecondary}
                />
                <Text
                  style={[
                    styles.pillQuickText,
                    playbackRate !== 1 ? styles.pillQuickTextActive : null,
                  ]}
                >
                  {STRINGS.player.speedBadge(playbackRate)}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setShowSleepModal(true)}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.sleepTimerButton}
                style={[
                  styles.pillQuickBtn,
                  sleepTimerMode !== 'off' ? styles.pillQuickBtnActive : null,
                ]}
              >
                <Ionicons
                  name={sleepTimerMode !== 'off' ? 'moon' : 'moon-outline'}
                  size={16}
                  color={sleepTimerMode !== 'off' ? COLORS.accent : COLORS.textSecondary}
                />
                <Text
                  style={[
                    styles.pillQuickText,
                    sleepTimerMode !== 'off' ? styles.pillQuickTextActive : null,
                  ]}
                >
                  {sleepBadgeText ?? STRINGS.player.sleepTimerLabel}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setShowTrackManagement(true)}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.manageTrackButton(currentTrack.title)}
                style={styles.modeButton}
              >
                <Ionicons name="ellipsis-vertical" size={20} color={COLORS.textSecondary} />
              </Pressable>
            </View>
          ) : null}

          <View style={styles.seekSection}>
            <SeekBar
              positionMs={positionMs}
              durationMs={effectiveDurationMs}
              disabled={!currentTrack || effectiveDurationMs <= 0}
              onSeek={(targetMs) => void seekToMs(targetMs)}
            />
          </View>

          <View style={styles.controlsRow}>
            <Pressable
              onPress={toggleShuffle}
              accessibilityRole="button"
              accessibilityState={{ selected: isShuffleEnabled }}
              accessibilityLabel={STRINGS.accessibility.shuffleButton(isShuffleEnabled)}
              style={[styles.modeButton, isShuffleEnabled ? styles.modeButtonActive : null]}
            >
              <Ionicons
                name="shuffle"
                size={22}
                color={isShuffleEnabled ? COLORS.accent : COLORS.textSecondary}
              />
            </Pressable>

            <Pressable
              onPress={() => void playPrevious()}
              disabled={!currentTrack}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.previousTrackButton}
              style={[styles.transportButton, !currentTrack ? styles.controlDisabled : null]}
            >
              <Ionicons name="play-skip-back" size={28} color={COLORS.textPrimary} />
            </Pressable>

            <Pressable
              onPress={() => void togglePlayPause()}
              disabled={!currentTrack || isResolvingStream}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.playPauseButton(isPlaying)}
              style={[styles.playPauseButton, !currentTrack ? styles.controlDisabled : null]}
            >
              {isResolvingStream ? (
                <ActivityIndicator size="small" color={COLORS.background} />
              ) : (
                <Ionicons name={isPlaying ? 'pause' : 'play'} size={32} color={COLORS.background} />
              )}
            </Pressable>

            <Pressable
              onPress={() => void playNext()}
              disabled={!hasNext}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.accessibility.nextTrackButton}
              style={[styles.transportButton, !hasNext ? styles.controlDisabled : null]}
            >
              <Ionicons name="play-skip-forward" size={28} color={COLORS.textPrimary} />
            </Pressable>

            <Pressable
              onPress={cycleRepeatMode}
              accessibilityRole="button"
              accessibilityState={{ selected: repeatMode !== 'off' }}
              accessibilityLabel={STRINGS.accessibility.repeatButton(repeatMode)}
              style={[styles.modeButton, repeatMode !== 'off' ? styles.modeButtonActive : null]}
            >
              <Ionicons
                name="repeat"
                size={22}
                color={repeatMode !== 'off' ? COLORS.accent : COLORS.textSecondary}
              />
              {repeatMode === 'one' ? <Text style={styles.repeatOneBadge}>1</Text> : null}
            </Pressable>
          </View>

          {currentTrack ? (
            <View style={styles.skipButtonsRow}>
              <Pressable
                onPress={() => void seekByMs(-10_000)}
                disabled={!currentTrack}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.seekBackwardButton}
                style={({ pressed }) => [
                  styles.skipChipBtn,
                  pressed ? styles.controlPressed : null,
                ]}
              >
                <Ionicons name="play-back-outline" size={15} color={COLORS.textSecondary} />
                <Text style={styles.skipChipText}>{STRINGS.player.seekBackwardLabel}</Text>
              </Pressable>

              <Pressable
                onPress={() => void seekByMs(10_000)}
                disabled={!currentTrack}
                accessibilityRole="button"
                accessibilityLabel={STRINGS.accessibility.seekForwardButton}
                style={({ pressed }) => [
                  styles.skipChipBtn,
                  pressed ? styles.controlPressed : null,
                ]}
              >
                <Text style={styles.skipChipText}>{STRINGS.player.seekForwardLabel}</Text>
                <Ionicons name="play-forward-outline" size={15} color={COLORS.textSecondary} />
              </Pressable>
            </View>
          ) : null}

          <Text style={styles.modeSummary}>
            {isResolvingStream
              ? STRINGS.player.resolvingStreamStatus
              : `${shuffleLabel} · ${repeatLabel}`}
          </Text>
          {nextUpTrack ? (
            <Text style={styles.nextUpPreview} numberOfLines={1}>
              {STRINGS.player.upNextLabel(nextUpTrack.title)}
            </Text>
          ) : null}
        </ScrollView>
      )}

      <PlaylistPickerModal
        visible={playlistModalTracks.length > 0}
        track={playlistModalTracks.length === 1 ? (playlistModalTracks[0] ?? null) : null}
        tracks={playlistModalTracks}
        onClose={() => setPlaylistModalTracks([])}
      />

      <TrackManagementModal
        visible={showTrackManagement}
        track={currentTrack}
        isFavorite={isCurrentFavorite}
        isMissingFile={currentTrack ? missingTrackIds.includes(currentTrack.id) : false}
        onClose={() => setShowTrackManagement(false)}
        onAddToPlaylist={(target) => setPlaylistModalTracks([target])}
      />

      <Modal
        visible={showSpeedModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSpeedModal(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setShowSpeedModal(false)}>
          <Pressable style={styles.modalCard} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.modalTitle}>{STRINGS.player.speedModalTitle}</Text>
            <View style={styles.modalOptionsWrap}>
              {PLAYBACK_RATES.map((rate) => {
                const selected = playbackRate === rate;
                return (
                  <Pressable
                    key={rate}
                    onPress={() => {
                      setPlaybackRate(rate);
                      setShowSpeedModal(false);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={STRINGS.accessibility.playbackSpeedOption(rate)}
                    style={[styles.modalOptionChip, selected ? styles.modalOptionChipActive : null]}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        selected ? styles.modalOptionTextActive : null,
                      ]}
                    >
                      {STRINGS.player.speedBadge(rate)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <ActionButton
              label={STRINGS.playlists.closeButton}
              variant="secondary"
              onPress={() => setShowSpeedModal(false)}
            />
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={showSleepModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSleepModal(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setShowSleepModal(false)}>
          <Pressable style={styles.modalCard} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.modalTitle}>{STRINGS.player.sleepTimerModalTitle}</Text>
            <Text style={styles.modalSubtitle}>{STRINGS.player.sleepTimerModalDescription}</Text>

            <View style={styles.modalOptionsList}>
              {SLEEP_TIMER_PRESETS.map((minutes) => {
                const label = STRINGS.player.sleepTimerMinutesOption(minutes);
                return (
                  <Pressable
                    key={minutes}
                    onPress={() => {
                      setSleepTimerMinutes(minutes);
                      setShowSleepModal(false);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={STRINGS.accessibility.sleepTimerOption(label)}
                    style={styles.modalListOption}
                  >
                    <Ionicons name="time-outline" size={18} color={COLORS.accent} />
                    <Text style={styles.modalOptionText}>{label}</Text>
                  </Pressable>
                );
              })}

              <Pressable
                onPress={() => {
                  setSleepTimerEndOfTrack();
                  setShowSleepModal(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: sleepTimerMode === 'end_of_track' }}
                accessibilityLabel={STRINGS.accessibility.sleepTimerOption(
                  STRINGS.player.sleepTimerEndOfTrackOption,
                )}
                style={[
                  styles.modalListOption,
                  sleepTimerMode === 'end_of_track' ? styles.modalOptionChipActive : null,
                ]}
              >
                <Ionicons name="musical-note-outline" size={18} color={COLORS.accent} />
                <Text style={styles.modalOptionText}>
                  {STRINGS.player.sleepTimerEndOfTrackOption}
                </Text>
              </Pressable>

              {sleepTimerMode !== 'off' ? (
                <Pressable
                  onPress={() => {
                    cancelSleepTimer();
                    setShowSleepModal(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={STRINGS.accessibility.sleepTimerOption(
                    STRINGS.player.sleepTimerOffOption,
                  )}
                  style={styles.modalListOption}
                >
                  <Ionicons name="close-circle-outline" size={18} color={COLORS.error} />
                  <Text style={[styles.modalOptionText, { color: COLORS.error }]}>
                    {STRINGS.player.sleepTimerOffOption}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <ActionButton
              label={STRINGS.playlists.closeButton}
              variant="secondary"
              onPress={() => setShowSleepModal(false)}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: COLORS.background,
    flex: 1,
  },
  header: {
    alignItems: 'center',
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  headerButton: {
    alignItems: 'center',
    borderRadius: RADII.md,
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: LAYOUT.minTouchTarget,
  },
  headerButtonActive: {
    backgroundColor: COLORS.accentMuted,
  },
  headerCenter: {
    alignItems: 'center',
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  headerSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  bannerWrap: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.md,
  },
  playerContent: {
    alignItems: 'center',
    padding: SPACING.lg,
    paddingBottom: SPACING.xl,
  },
  artworkCard: {
    alignItems: 'center',
    aspectRatio: 1,
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    borderWidth: 1,
    justifyContent: 'center',
    marginBottom: SPACING.lg,
    maxWidth: 300,
    overflow: 'hidden',
    width: '82%',
  },
  artworkImage: {
    height: '100%',
    width: '100%',
  },
  metaBlock: {
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: SPACING.lg,
    width: '100%',
  },
  trackTitle: {
    ...TYPOGRAPHY.screenTitle,
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  trackArtist: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  trackAlbum: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  sourceBadge: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    marginTop: SPACING.xs,
    paddingHorizontal: SPACING.sm + 4,
    paddingVertical: 2,
  },
  sourceBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  queueTopActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'flex-end',
    marginBottom: SPACING.sm,
  },
  queueTopBtn: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    minHeight: 36,
    paddingHorizontal: SPACING.md,
  },
  saveQueueText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  clearQueueText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.error,
    fontWeight: '700',
  },
  controlPressed: {
    opacity: 0.78,
  },
  quickActionsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  pillQuickBtn: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: SPACING.sm + 4,
  },
  pillQuickBtnActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  pillQuickText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '700',
  },
  pillQuickTextActive: {
    color: COLORS.accent,
  },
  skipButtonsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  skipChipBtn: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 5,
    minHeight: 36,
    paddingHorizontal: SPACING.md,
  },
  skipChipText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '600',
  },
  nextUpPreview: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
    marginTop: SPACING.xs,
    textAlign: 'center',
  },
  modalBackdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(11, 13, 18, 0.8)',
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.md,
  },
  modalCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
    padding: SPACING.md,
    width: '100%',
  },
  modalTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  modalSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  modalOptionsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  modalOptionChip: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.pill,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
  },
  modalOptionChipActive: {
    backgroundColor: COLORS.accentMuted,
    borderColor: COLORS.accent,
  },
  modalOptionText: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  modalOptionTextActive: {
    color: COLORS.accent,
  },
  modalOptionsList: {
    gap: SPACING.xs,
  },
  modalListOption: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: SPACING.md,
  },
  seekSection: {
    marginBottom: SPACING.lg,
    width: '100%',
  },
  controlsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
    maxWidth: 340,
    width: '100%',
  },
  modeButton: {
    alignItems: 'center',
    borderRadius: RADII.pill,
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    position: 'relative',
    width: LAYOUT.minTouchTarget,
  },
  modeButtonActive: {
    backgroundColor: COLORS.accentMuted,
  },
  repeatOneBadge: {
    color: COLORS.accent,
    fontSize: 10,
    fontWeight: '700',
    position: 'absolute',
    right: 8,
    top: 8,
  },
  transportButton: {
    alignItems: 'center',
    borderRadius: RADII.pill,
    height: 52,
    justifyContent: 'center',
    width: 52,
  },
  playPauseButton: {
    alignItems: 'center',
    backgroundColor: COLORS.accent,
    borderRadius: RADII.pill,
    height: 68,
    justifyContent: 'center',
    width: 68,
  },
  controlDisabled: {
    opacity: 0.35,
  },
  modeSummary: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  queueContent: {
    padding: SPACING.md,
    paddingBottom: SPACING.xl,
  },
  queueRow: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget + 10,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
  },
  queueRowActive: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
  },
  queueMainButton: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  queueIndex: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
    textAlign: 'center',
    width: 24,
  },
  queueIndexActive: {
    color: COLORS.accent,
    fontWeight: '700',
  },
  queueTextColumn: {
    flex: 1,
    gap: 2,
  },
  queueTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  queueTitleActive: {
    color: COLORS.accent,
  },
  queueSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  queueActions: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  queueIconBtn: {
    alignItems: 'center',
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: 36,
  },
});
