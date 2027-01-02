import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { EmptyStateCard } from '@/components/EmptyStateCard';
import { FeedbackBanner } from '@/components/FeedbackBanner';
import { PlaylistPickerModal } from '@/components/PlaylistPickerModal';
import { ScreenContainer } from '@/components/ScreenContainer';
import { TrackManagementModal } from '@/components/TrackManagementModal';
import { STRINGS } from '@/constants/strings';
import { formatDurationMs, formatTotalDuration } from '@/services/metadataParser';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { PlaylistSummary, Track } from '@/types/music';

export function PlaylistsScreen() {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameName, setRenameName] = useState('');
  const [renameDescription, setRenameDescription] = useState('');
  const [showAddTracksModal, setShowAddTracksModal] = useState(false);
  const [modalSearchQuery, setModalSearchQuery] = useState('');
  const [playlistQuery, setPlaylistQuery] = useState('');
  const [pendingDeletePlaylist, setPendingDeletePlaylist] = useState<PlaylistSummary | null>(null);
  const [managedTrack, setManagedTrack] = useState<Track | null>(null);
  const [playlistModalTrack, setPlaylistModalTrack] = useState<Track | null>(null);

  const tracks = useLibraryStore((state) => state.tracks);
  const playlists = useLibraryStore((state) => state.playlists);
  const favoriteTrackIds = useLibraryStore((state) => state.favoriteTrackIds);
  const activePlaylistId = useLibraryStore((state) => state.activePlaylistId);
  const activePlaylistTracks = useLibraryStore((state) => state.activePlaylistTracks);
  const statusMessage = useLibraryStore((state) => state.statusMessage);
  const errorMessage = useLibraryStore((state) => state.errorMessage);
  const createPlaylist = useLibraryStore((state) => state.createPlaylist);
  const renamePlaylist = useLibraryStore((state) => state.renamePlaylist);
  const deletePlaylist = useLibraryStore((state) => state.deletePlaylist);
  const openPlaylist = useLibraryStore((state) => state.openPlaylist);
  const closePlaylist = useLibraryStore((state) => state.closePlaylist);
  const addTrackToPlaylist = useLibraryStore((state) => state.addTrackToPlaylist);
  const removeTrackFromPlaylist = useLibraryStore((state) => state.removeTrackFromPlaylist);
  const movePlaylistTrack = useLibraryStore((state) => state.movePlaylistTrack);
  const duplicatePlaylist = useLibraryStore((state) => state.duplicatePlaylist);
  const exportPlaylistM3u = useLibraryStore((state) => state.exportPlaylistM3u);
  const clearMessages = useLibraryStore((state) => state.clearMessages);

  const currentTrackId = usePlaybackStore((state) => state.currentTrack?.id ?? null);
  const isPlaying = usePlaybackStore((state) => state.isPlaying);
  const playTrack = usePlaybackStore((state) => state.playTrack);
  const playShuffled = usePlaybackStore((state) => state.playShuffled);

  const activePlaylist = useMemo(
    () => playlists.find((item) => item.id === activePlaylistId) ?? null,
    [activePlaylistId, playlists],
  );
  const activePlaylistTrackIdSet = useMemo(
    () => new Set(activePlaylistTracks.map((item) => item.id)),
    [activePlaylistTracks],
  );
  const favoriteSet = useMemo(() => new Set(favoriteTrackIds), [favoriteTrackIds]);
  const totalPlaylistDurationMs = useMemo(
    () => activePlaylistTracks.reduce((sum, item) => sum + (item.durationMs ?? 0), 0),
    [activePlaylistTracks],
  );
  const filteredPlaylists = useMemo(() => {
    const q = playlistQuery.trim().toLocaleLowerCase('tr');
    if (!q) {
      return playlists;
    }
    return playlists.filter(
      (pl) =>
        pl.name.toLocaleLowerCase('tr').includes(q) ||
        (pl.description ?? '').toLocaleLowerCase('tr').includes(q),
    );
  }, [playlistQuery, playlists]);
  const filteredModalTracks = useMemo(() => {
    const q = modalSearchQuery.trim().toLocaleLowerCase('tr');
    if (!q) {
      return tracks;
    }
    return tracks.filter(
      (item) =>
        item.title.toLocaleLowerCase('tr').includes(q) ||
        (item.artist ?? '').toLocaleLowerCase('tr').includes(q) ||
        (item.album ?? '').toLocaleLowerCase('tr').includes(q),
    );
  }, [modalSearchQuery, tracks]);

  const handleCreatePlaylist = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setFormError(STRINGS.playlists.emptyNameError);
      return;
    }
    setFormError(null);
    const created = await createPlaylist(trimmed, newDescription.trim() || null);
    if (created) {
      setNewName('');
      setNewDescription('');
      setShowCreateForm(false);
    }
  };

  const handleStartRename = () => {
    if (!activePlaylist) {
      return;
    }
    setRenameName(activePlaylist.name);
    setRenameDescription(activePlaylist.description ?? '');
    setFormError(null);
    setIsRenaming(true);
  };

  const handleSaveRename = async () => {
    if (!activePlaylist) {
      return;
    }
    const trimmed = renameName.trim();
    if (!trimmed) {
      setFormError(STRINGS.playlists.emptyNameError);
      return;
    }
    setFormError(null);
    await renamePlaylist(activePlaylist.id, trimmed, renameDescription.trim() || null);
    setIsRenaming(false);
  };

  const handleCloseDetail = () => {
    setIsRenaming(false);
    setFormError(null);
    setShowAddTracksModal(false);
    setModalSearchQuery('');
    closePlaylist();
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeletePlaylist) {
      return;
    }
    const targetId = pendingDeletePlaylist.id;
    setPendingDeletePlaylist(null);
    setIsRenaming(false);
    await deletePlaylist(targetId);
  };

  return (
    <ScreenContainer title={STRINGS.playlists.title} subtitle={STRINGS.playlists.subtitle}>
      {errorMessage ? (
        <FeedbackBanner tone="error" message={errorMessage} onDismiss={clearMessages} />
      ) : null}
      {statusMessage ? (
        <FeedbackBanner tone="info" message={statusMessage} onDismiss={clearMessages} />
      ) : null}

      {activePlaylist ? (
        <View>
          <View style={styles.detailCard}>
            <Pressable
              onPress={handleCloseDetail}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.playlists.backToPlaylists}
              style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}
            >
              <Ionicons name="arrow-back" size={18} color={COLORS.accent} />
              <Text style={styles.backButtonText}>{STRINGS.playlists.backToPlaylists}</Text>
            </Pressable>

            {isRenaming ? (
              <View style={styles.formGap}>
                <TextInput
                  value={renameName}
                  onChangeText={(value) => {
                    setRenameName(value);
                    if (formError) {
                      setFormError(null);
                    }
                  }}
                  placeholder={STRINGS.playlists.namePlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                  style={styles.input}
                  accessibilityLabel={STRINGS.playlists.namePlaceholder}
                />
                <TextInput
                  value={renameDescription}
                  onChangeText={setRenameDescription}
                  placeholder={STRINGS.playlists.descriptionPlaceholder}
                  placeholderTextColor={COLORS.textMuted}
                  style={styles.input}
                  accessibilityLabel={STRINGS.playlists.descriptionPlaceholder}
                />
                {formError ? <Text style={styles.errorText}>{formError}</Text> : null}
                <View style={styles.actionsRow}>
                  <View style={styles.actionCell}>
                    <ActionButton
                      label={STRINGS.playlists.saveButton}
                      icon="checkmark-outline"
                      onPress={() => void handleSaveRename()}
                    />
                  </View>
                  <View style={styles.actionCell}>
                    <ActionButton
                      label={STRINGS.playlists.cancelButton}
                      variant="secondary"
                      onPress={() => {
                        setIsRenaming(false);
                        setFormError(null);
                      }}
                    />
                  </View>
                </View>
              </View>
            ) : (
              <View style={styles.detailMeta}>
                <Text style={styles.detailTitle}>{activePlaylist.name}</Text>
                {activePlaylist.description ? (
                  <Text style={styles.detailDescription}>{activePlaylist.description}</Text>
                ) : null}
                <Text style={styles.detailCount}>
                  {totalPlaylistDurationMs > 0
                    ? STRINGS.playlists.playlistDurationLabel(
                        activePlaylistTracks.length,
                        formatTotalDuration(totalPlaylistDurationMs),
                      )
                    : STRINGS.common.trackCount(activePlaylistTracks.length)}
                </Text>
              </View>
            )}

            <View style={styles.actionsRow}>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.playAllButton}
                  icon="play"
                  disabled={activePlaylistTracks.length === 0}
                  onPress={() => {
                    const firstTrack = activePlaylistTracks[0];
                    if (firstTrack) {
                      void playTrack(firstTrack, activePlaylistTracks);
                    }
                  }}
                  accessibilityLabel={STRINGS.accessibility.playAllPlaylistButton}
                />
              </View>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.shufflePlayButton}
                  icon="shuffle"
                  variant="secondary"
                  disabled={activePlaylistTracks.length === 0}
                  onPress={() => void playShuffled(activePlaylistTracks)}
                  accessibilityLabel={STRINGS.accessibility.shufflePlaylistButton}
                />
              </View>
            </View>

            <View style={styles.actionsRow}>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.addTracksButton}
                  icon="add-outline"
                  variant="secondary"
                  onPress={() => setShowAddTracksModal(true)}
                  accessibilityLabel={STRINGS.accessibility.addTracksToPlaylistButton}
                />
              </View>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.duplicateButton}
                  icon="copy-outline"
                  variant="secondary"
                  onPress={() => void duplicatePlaylist(activePlaylist.id)}
                  accessibilityLabel={STRINGS.accessibility.duplicatePlaylistButton}
                />
              </View>
            </View>

            <View style={styles.actionsRow}>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.exportM3uButton}
                  icon="share-outline"
                  variant="secondary"
                  disabled={activePlaylistTracks.length === 0}
                  onPress={() => void exportPlaylistM3u(activePlaylist.id)}
                  accessibilityLabel={STRINGS.accessibility.exportPlaylistM3uButton}
                />
              </View>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.renameButton}
                  icon="create-outline"
                  variant="secondary"
                  onPress={handleStartRename}
                  accessibilityLabel={STRINGS.accessibility.renamePlaylistButton}
                />
              </View>
            </View>

            <ActionButton
              label={STRINGS.playlists.deleteButton}
              icon="trash-outline"
              variant="secondary"
              onPress={() => setPendingDeletePlaylist(activePlaylist)}
              accessibilityLabel={STRINGS.accessibility.deletePlaylistButton(activePlaylist.name)}
            />
          </View>

          {activePlaylistTracks.length === 0 ? (
            <EmptyStateCard
              icon="musical-notes-outline"
              title={STRINGS.playlists.emptyTracksTitle}
              description={STRINGS.playlists.emptyTracksDescription}
            />
          ) : (
            <View>
              {activePlaylistTracks.map((track, index) => {
                const isActive = track.id === currentTrackId;
                const isFirst = index === 0;
                const isLast = index === activePlaylistTracks.length - 1;
                const artistName = track.artist ?? STRINGS.common.unknownArtist;
                return (
                  <View
                    key={track.id}
                    style={[styles.trackRow, isActive ? styles.trackRowActive : null]}
                  >
                    <Pressable
                      onPress={() => void playTrack(track, activePlaylistTracks)}
                      onLongPress={() => setManagedTrack(track)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive }}
                      accessibilityLabel={STRINGS.accessibility.trackRow(track.title, artistName)}
                      style={({ pressed }) => [styles.trackMain, pressed ? styles.pressed : null]}
                    >
                      <Text style={styles.positionIndex}>{index + 1}</Text>
                      <View style={styles.trackInfo}>
                        <Text
                          style={[styles.trackTitle, isActive ? styles.trackTitleActive : null]}
                          numberOfLines={1}
                        >
                          {track.title}
                        </Text>
                        <Text style={styles.trackSubtitle} numberOfLines={1}>
                          {`${artistName} · ${formatDurationMs(track.durationMs)}`}
                        </Text>
                      </View>
                      {isActive && isPlaying ? (
                        <Ionicons name="volume-high" size={16} color={COLORS.accent} />
                      ) : null}
                    </Pressable>

                    <View style={styles.trackActions}>
                      <Pressable
                        onPress={() => void movePlaylistTrack(activePlaylist.id, index, index - 1)}
                        disabled={isFirst}
                        accessibilityRole="button"
                        accessibilityLabel={STRINGS.accessibility.movePlaylistTrackUp(track.title)}
                        style={[styles.iconAction, isFirst ? styles.iconDisabled : null]}
                      >
                        <Ionicons name="arrow-up" size={18} color={COLORS.textSecondary} />
                      </Pressable>
                      <Pressable
                        onPress={() => void movePlaylistTrack(activePlaylist.id, index, index + 1)}
                        disabled={isLast}
                        accessibilityRole="button"
                        accessibilityLabel={STRINGS.accessibility.movePlaylistTrackDown(
                          track.title,
                        )}
                        style={[styles.iconAction, isLast ? styles.iconDisabled : null]}
                      >
                        <Ionicons name="arrow-down" size={18} color={COLORS.textSecondary} />
                      </Pressable>
                      <Pressable
                        onPress={() => void removeTrackFromPlaylist(activePlaylist.id, track.id)}
                        accessibilityRole="button"
                        accessibilityLabel={STRINGS.accessibility.removeTrackFromPlaylistButton(
                          track.title,
                        )}
                        style={styles.iconAction}
                      >
                        <Ionicons name="trash-outline" size={18} color={COLORS.textSecondary} />
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          <Modal
            visible={showAddTracksModal}
            transparent
            animationType="fade"
            onRequestClose={() => {
              setShowAddTracksModal(false);
              setModalSearchQuery('');
            }}
          >
            <Pressable
              style={styles.modalBackdrop}
              onPress={() => {
                setShowAddTracksModal(false);
                setModalSearchQuery('');
              }}
            >
              <Pressable style={styles.modalCard} onPress={(event) => event.stopPropagation()}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle}>{STRINGS.playlists.addFromLibraryTitle}</Text>
                  <Pressable
                    onPress={() => {
                      setShowAddTracksModal(false);
                      setModalSearchQuery('');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={STRINGS.playlists.closeButton}
                    style={styles.iconAction}
                  >
                    <Ionicons name="close" size={20} color={COLORS.textSecondary} />
                  </Pressable>
                </View>

                {tracks.length > 0 ? (
                  <TextInput
                    value={modalSearchQuery}
                    onChangeText={setModalSearchQuery}
                    placeholder={STRINGS.playlists.searchTracksPlaceholder}
                    placeholderTextColor={COLORS.textMuted}
                    style={styles.input}
                  />
                ) : null}

                {filteredModalTracks.length === 0 ? (
                  <Text style={styles.modalEmptyText}>
                    {STRINGS.playlists.noLibraryTracksDescription}
                  </Text>
                ) : (
                  <ScrollView
                    style={styles.modalList}
                    contentContainerStyle={styles.modalListContent}
                  >
                    {filteredModalTracks.map((track) => {
                      const alreadyAdded = activePlaylistTrackIdSet.has(track.id);
                      const artistName = track.artist ?? STRINGS.common.unknownArtist;
                      return (
                        <Pressable
                          key={track.id}
                          onPress={() =>
                            void (alreadyAdded
                              ? removeTrackFromPlaylist(activePlaylist.id, track.id)
                              : addTrackToPlaylist(activePlaylist.id, track.id))
                          }
                          accessibilityRole="button"
                          accessibilityState={{ selected: alreadyAdded }}
                          accessibilityLabel={STRINGS.accessibility.trackRow(
                            track.title,
                            artistName,
                          )}
                          style={({ pressed }) => [
                            styles.modalTrackRow,
                            pressed ? styles.pressed : null,
                          ]}
                        >
                          <View style={styles.trackInfo}>
                            <Text style={styles.trackTitle} numberOfLines={1}>
                              {track.title}
                            </Text>
                            <Text style={styles.trackSubtitle} numberOfLines={1}>
                              {artistName}
                            </Text>
                          </View>
                          <Ionicons
                            name={alreadyAdded ? 'checkmark-circle' : 'add-circle-outline'}
                            size={20}
                            color={alreadyAdded ? COLORS.accent : COLORS.textSecondary}
                          />
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </Pressable>
            </Pressable>
          </Modal>
        </View>
      ) : (
        <View>
          <View style={styles.topActionWrap}>
            <ActionButton
              label={STRINGS.playlists.newPlaylistButton}
              icon={showCreateForm ? 'close-outline' : 'add-outline'}
              onPress={() => {
                setShowCreateForm((prev) => !prev);
                setFormError(null);
              }}
              accessibilityLabel={STRINGS.accessibility.createPlaylistButton}
            />
          </View>

          {showCreateForm ? (
            <View style={styles.createCard}>
              <TextInput
                value={newName}
                onChangeText={(value) => {
                  setNewName(value);
                  if (formError) {
                    setFormError(null);
                  }
                }}
                placeholder={STRINGS.playlists.namePlaceholder}
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                accessibilityLabel={STRINGS.playlists.namePlaceholder}
              />
              <TextInput
                value={newDescription}
                onChangeText={setNewDescription}
                placeholder={STRINGS.playlists.descriptionPlaceholder}
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                accessibilityLabel={STRINGS.playlists.descriptionPlaceholder}
              />
              {formError ? <Text style={styles.errorText}>{formError}</Text> : null}
              <View style={styles.actionsRow}>
                <View style={styles.actionCell}>
                  <ActionButton
                    label={STRINGS.playlists.createButton}
                    icon="checkmark-outline"
                    onPress={() => void handleCreatePlaylist()}
                  />
                </View>
                <View style={styles.actionCell}>
                  <ActionButton
                    label={STRINGS.playlists.cancelButton}
                    variant="secondary"
                    onPress={() => {
                      setShowCreateForm(false);
                      setFormError(null);
                    }}
                  />
                </View>
              </View>
            </View>
          ) : null}

          {playlists.length > 3 ? (
            <View style={styles.searchWrap}>
              <TextInput
                value={playlistQuery}
                onChangeText={setPlaylistQuery}
                placeholder={STRINGS.playlists.searchPlaylistsPlaceholder}
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
                accessibilityLabel={STRINGS.playlists.searchPlaylistsPlaceholder}
              />
            </View>
          ) : null}

          {playlists.length === 0 ? (
            <EmptyStateCard
              icon="list-outline"
              title={STRINGS.playlists.emptyTitle}
              description={STRINGS.playlists.emptyDescription}
            />
          ) : (
            <View>
              {filteredPlaylists.map((playlist) => (
                <View key={playlist.id} style={styles.playlistCard}>
                  <Pressable
                    onPress={() => void openPlaylist(playlist.id)}
                    accessibilityRole="button"
                    accessibilityLabel={playlist.name}
                    style={({ pressed }) => [styles.playlistMain, pressed ? styles.pressed : null]}
                  >
                    <View style={styles.playlistIcon}>
                      <Ionicons name="list-outline" size={20} color={COLORS.accent} />
                    </View>
                    <View style={styles.playlistMeta}>
                      <Text style={styles.playlistTitle} numberOfLines={1}>
                        {playlist.name}
                      </Text>
                      {playlist.description ? (
                        <Text style={styles.playlistDescription} numberOfLines={1}>
                          {playlist.description}
                        </Text>
                      ) : null}
                      <Text style={styles.playlistCount}>
                        {STRINGS.common.trackCount(playlist.trackCount)}
                      </Text>
                    </View>
                  </Pressable>
                  <Pressable
                    onPress={() => setPendingDeletePlaylist(playlist)}
                    accessibilityRole="button"
                    accessibilityLabel={STRINGS.accessibility.deletePlaylistButton(playlist.name)}
                    style={styles.iconAction}
                  >
                    <Ionicons name="trash-outline" size={18} color={COLORS.textSecondary} />
                  </Pressable>
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      <Modal
        visible={pendingDeletePlaylist !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingDeletePlaylist(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setPendingDeletePlaylist(null)}>
          <Pressable style={styles.modalCard} onPress={(event) => event.stopPropagation()}>
            <Text style={styles.modalTitle}>{STRINGS.playlists.deleteConfirmTitle}</Text>
            <Text style={styles.modalEmptyText}>
              {pendingDeletePlaylist
                ? STRINGS.playlists.deleteConfirmDescription(pendingDeletePlaylist.name)
                : ''}
            </Text>
            <View style={styles.actionsRow}>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.cancelButton}
                  variant="secondary"
                  onPress={() => setPendingDeletePlaylist(null)}
                  accessibilityLabel={STRINGS.accessibility.cancelDeletePlaylistButton}
                />
              </View>
              <View style={styles.actionCell}>
                <ActionButton
                  label={STRINGS.playlists.confirmDeleteButton}
                  icon="trash-outline"
                  onPress={() => void handleConfirmDelete()}
                  accessibilityLabel={STRINGS.accessibility.confirmDeletePlaylistButton}
                />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <TrackManagementModal
        visible={managedTrack !== null}
        track={managedTrack}
        isFavorite={managedTrack ? favoriteSet.has(managedTrack.id) : false}
        onClose={() => setManagedTrack(null)}
        onAddToPlaylist={setPlaylistModalTrack}
        onPlayTrack={(target) => void playTrack(target, activePlaylistTracks)}
      />

      <PlaylistPickerModal
        visible={playlistModalTrack !== null}
        track={playlistModalTrack}
        onClose={() => setPlaylistModalTrack(null)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  topActionWrap: {
    marginBottom: SPACING.md,
  },
  searchWrap: {
    marginBottom: SPACING.md,
  },
  createCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  detailCard: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  backButton: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: SPACING.xs,
    minHeight: 36,
    paddingVertical: SPACING.xs,
  },
  backButtonText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  formGap: {
    gap: SPACING.sm,
  },
  input: {
    ...TYPOGRAPHY.body,
    backgroundColor: COLORS.background,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    color: COLORS.textPrimary,
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  errorText: {
    ...TYPOGRAPHY.caption,
    color: COLORS.error,
  },
  detailMeta: {
    gap: SPACING.xs,
  },
  detailTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  detailDescription: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  detailCount: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  actionCell: {
    flex: 1,
  },
  playlistCard: {
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: SPACING.sm,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.xs,
  },
  playlistMain: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.md,
    paddingVertical: SPACING.md,
  },
  playlistIcon: {
    alignItems: 'center',
    backgroundColor: COLORS.accentMuted,
    borderRadius: RADII.sm,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  playlistMeta: {
    flex: 1,
    gap: 2,
  },
  playlistTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  playlistDescription: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  playlistCount: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
  },
  trackRow: {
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
  trackRowActive: {
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.accent,
  },
  trackMain: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  positionIndex: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
    textAlign: 'center',
    width: 22,
  },
  trackInfo: {
    flex: 1,
    gap: 2,
  },
  trackTitle: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  trackTitleActive: {
    color: COLORS.accent,
  },
  trackSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  trackActions: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  iconAction: {
    alignItems: 'center',
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: 38,
  },
  iconDisabled: {
    opacity: 0.3,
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
    maxHeight: '80%',
    padding: SPACING.md,
    width: '100%',
  },
  modalHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  modalTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  modalEmptyText: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  modalList: {
    maxHeight: 320,
  },
  modalListContent: {
    gap: SPACING.xs,
  },
  modalTrackRow: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  pressed: {
    opacity: 0.82,
  },
});
