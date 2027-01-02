import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { STRINGS } from '@/constants/strings';
import type { RootStackParamList } from '@/navigation/types';
import { isAppOwnedLocalFileUri } from '@/services/documentImportService';
import { formatDurationMs } from '@/services/metadataParser';
import { useAppShellStore } from '@/store/useAppShellStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaybackStore } from '@/store/usePlaybackStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { Track } from '@/types/music';

interface TrackManagementModalProps {
  readonly visible: boolean;
  readonly track: Track | null;
  readonly isFavorite: boolean;
  readonly isMissingFile?: boolean;
  readonly onClose: () => void;
  readonly onAddToPlaylist: (track: Track) => void;
  readonly onPlayTrack?: (track: Track) => void;
}

interface ActionItemRowProps {
  readonly icon: React.ComponentProps<typeof Ionicons>['name'];
  readonly label: string;
  readonly tone?: 'default' | 'accent' | 'danger';
  readonly onPress: () => void;
}

function ActionItemRow({ icon, label, tone = 'default', onPress }: ActionItemRowProps) {
  const color =
    tone === 'danger' ? COLORS.error : tone === 'accent' ? COLORS.accent : COLORS.textPrimary;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.actionRow, pressed ? styles.pressed : null]}
    >
      <Ionicons name={icon} size={20} color={color} />
      <Text style={[styles.actionRowText, { color }]}>{label}</Text>
    </Pressable>
  );
}

function resolveSourceStatusText(track: Track, isMissingFile: boolean): string {
  if (isMissingFile) {
    return STRINGS.trackManagement.sourceMissingFile;
  }
  if (track.playbackMode !== 'local_file') {
    return STRINGS.trackManagement.sourceRemoteSaved;
  }
  return track.providerId === 'local_file'
    ? STRINGS.trackManagement.sourceImportedApp
    : STRINGS.trackManagement.sourceLocalDevice;
}

interface TrackManagementModalContentProps {
  readonly track: Track;
  readonly isFavorite: boolean;
  readonly isMissingFile: boolean;
  readonly onClose: () => void;
  readonly onAddToPlaylist: (track: Track) => void;
  readonly onPlayTrack?: (track: Track) => void;
}

function TrackManagementModalContent({
  track,
  isFavorite,
  isMissingFile,
  onClose,
  onAddToPlaylist,
  onPlayTrack,
}: TrackManagementModalContentProps) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const isAppOwnedFile = isAppOwnedLocalFileUri(track.localUri);
  const [mode, setMode] = useState<'menu' | 'edit' | 'confirmDelete'>('menu');
  const [titleInput, setTitleInput] = useState(track.title);
  const [artistInput, setArtistInput] = useState(track.artist ?? '');
  const [albumInput, setAlbumInput] = useState(track.album ?? '');
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteAppFile, setDeleteAppFile] = useState(isAppOwnedFile);

  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const updateTrackInfo = useLibraryStore((state) => state.updateTrackInfo);
  const deleteTracks = useLibraryStore((state) => state.deleteTracks);
  const setLibraryFilter = useAppShellStore((state) => state.setLibraryFilter);
  const setSelectedArtist = useAppShellStore((state) => state.setSelectedArtist);
  const setSelectedAlbum = useAppShellStore((state) => state.setSelectedAlbum);

  const playTrack = usePlaybackStore((state) => state.playTrack);
  const playNextInQueue = usePlaybackStore((state) => state.playNextInQueue);
  const addToQueue = usePlaybackStore((state) => state.addToQueue);

  const artistDisplay = track.artist ?? STRINGS.common.unknownArtist;
  const durationLabel = formatDurationMs(track.durationMs);
  const trimmedArtist = track.artist?.trim() ?? '';
  const trimmedAlbum = track.album?.trim() ?? '';

  const handleGoToArtist = () => {
    if (!trimmedArtist) {
      return;
    }
    onClose();
    setLibraryFilter('artists');
    setSelectedArtist(trimmedArtist);
    navigation.navigate('MainTabs', { screen: 'Library' });
  };

  const handleGoToAlbum = () => {
    if (!trimmedAlbum) {
      return;
    }
    onClose();
    setLibraryFilter('albums');
    setSelectedAlbum({
      title: trimmedAlbum,
      artist: trimmedArtist || null,
    });
    navigation.navigate('MainTabs', { screen: 'Library' });
  };

  const handleSaveEdit = async () => {
    const trimmedTitle = titleInput.trim();
    if (!trimmedTitle) {
      setEditError(STRINGS.trackManagement.emptyTitleError);
      return;
    }
    setEditError(null);
    const updated = await updateTrackInfo(track.id, {
      title: trimmedTitle,
      artist: artistInput.trim() || null,
      album: albumInput.trim() || null,
    });
    if (updated) {
      onClose();
    }
  };

  const handleConfirmDelete = async () => {
    await deleteTracks([track.id], {
      deleteAppFiles: isAppOwnedFile && deleteAppFile,
    });
    onClose();
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.card} onPress={(event) => event.stopPropagation()}>
          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text style={styles.sheetLabel}>{STRINGS.trackManagement.sheetTitle}</Text>
              <Text style={styles.trackTitle} numberOfLines={1}>
                {track.title}
              </Text>
              <Text style={styles.trackSubtitle} numberOfLines={1}>
                {`${artistDisplay} · ${durationLabel}`}
              </Text>
              <Text style={styles.sourceStatus} numberOfLines={1}>
                {resolveSourceStatusText(track, isMissingFile)}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.playlists.closeButton}
              style={({ pressed }) => [styles.closeButton, pressed ? styles.pressed : null]}
            >
              <Ionicons name="close" size={20} color={COLORS.textSecondary} />
            </Pressable>
          </View>

          {mode === 'edit' ? (
            <View style={styles.formSection}>
              <Text style={styles.inputLabel}>{STRINGS.trackManagement.editTitleLabel}</Text>
              <TextInput
                value={titleInput}
                onChangeText={(value) => {
                  setTitleInput(value);
                  if (editError) {
                    setEditError(null);
                  }
                }}
                placeholder={STRINGS.trackManagement.editTitleLabel}
                placeholderTextColor={COLORS.textMuted}
                accessibilityLabel={STRINGS.trackManagement.editTitleLabel}
                style={styles.input}
              />

              <Text style={styles.inputLabel}>{STRINGS.trackManagement.editArtistLabel}</Text>
              <TextInput
                value={artistInput}
                onChangeText={setArtistInput}
                placeholder={STRINGS.common.unknownArtist}
                placeholderTextColor={COLORS.textMuted}
                accessibilityLabel={STRINGS.trackManagement.editArtistLabel}
                style={styles.input}
              />

              <Text style={styles.inputLabel}>{STRINGS.trackManagement.editAlbumLabel}</Text>
              <TextInput
                value={albumInput}
                onChangeText={setAlbumInput}
                placeholder={STRINGS.common.unknownAlbum}
                placeholderTextColor={COLORS.textMuted}
                accessibilityLabel={STRINGS.trackManagement.editAlbumLabel}
                style={styles.input}
              />

              {editError ? <Text style={styles.errorText}>{editError}</Text> : null}

              <View style={styles.buttonRow}>
                <View style={styles.buttonCell}>
                  <ActionButton
                    label={STRINGS.trackManagement.cancelEditButton}
                    variant="secondary"
                    onPress={() => {
                      setMode('menu');
                      setEditError(null);
                    }}
                  />
                </View>
                <View style={styles.buttonCell}>
                  <ActionButton
                    label={STRINGS.trackManagement.saveMetadataButton}
                    icon="checkmark-outline"
                    onPress={() => void handleSaveEdit()}
                  />
                </View>
              </View>
            </View>
          ) : mode === 'confirmDelete' ? (
            <View style={styles.formSection}>
              <Text style={styles.confirmTitle}>{STRINGS.trackManagement.deleteConfirmTitle}</Text>
              <Text style={styles.confirmDescription}>
                {STRINGS.trackManagement.deleteConfirmDescription(track.title)}
              </Text>

              {isAppOwnedFile ? (
                <Pressable
                  onPress={() => setDeleteAppFile((prev) => !prev)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: deleteAppFile }}
                  style={styles.checkboxRow}
                >
                  <Ionicons
                    name={deleteAppFile ? 'checkbox' : 'square-outline'}
                    size={20}
                    color={deleteAppFile ? COLORS.accent : COLORS.textMuted}
                  />
                  <Text style={styles.checkboxLabel}>
                    {STRINGS.trackManagement.deleteAppFileToggle}
                  </Text>
                </Pressable>
              ) : null}

              <View style={styles.buttonRow}>
                <View style={styles.buttonCell}>
                  <ActionButton
                    label={STRINGS.trackManagement.cancelEditButton}
                    variant="secondary"
                    onPress={() => setMode('menu')}
                  />
                </View>
                <View style={styles.buttonCell}>
                  <ActionButton
                    label={STRINGS.trackManagement.confirmDeleteButton}
                    icon="trash-outline"
                    onPress={() => void handleConfirmDelete()}
                  />
                </View>
              </View>
            </View>
          ) : (
            <ScrollView style={styles.actionsList} showsVerticalScrollIndicator={false}>
              <ActionItemRow
                icon="play-outline"
                label={STRINGS.trackManagement.playNowAction}
                tone="accent"
                onPress={() => {
                  onClose();
                  if (onPlayTrack) {
                    onPlayTrack(track);
                  } else {
                    void playTrack(track, [track]);
                  }
                }}
              />
              <ActionItemRow
                icon="play-skip-forward-outline"
                label={STRINGS.trackManagement.playNextAction}
                onPress={() => {
                  onClose();
                  void playNextInQueue(track);
                }}
              />
              <ActionItemRow
                icon="add-circle-outline"
                label={STRINGS.trackManagement.addToQueueAction}
                onPress={() => {
                  onClose();
                  void addToQueue(track);
                }}
              />
              <ActionItemRow
                icon={isFavorite ? 'heart' : 'heart-outline'}
                label={
                  isFavorite
                    ? STRINGS.trackManagement.removeFavoriteAction
                    : STRINGS.trackManagement.addFavoriteAction
                }
                onPress={() => {
                  onClose();
                  void toggleFavorite(track.id);
                }}
              />
              <ActionItemRow
                icon="list-outline"
                label={STRINGS.trackManagement.addToPlaylistAction}
                onPress={() => {
                  onClose();
                  onAddToPlaylist(track);
                }}
              />
              {trimmedArtist ? (
                <ActionItemRow
                  icon="person-outline"
                  label={STRINGS.trackManagement.goToArtistAction}
                  onPress={handleGoToArtist}
                />
              ) : null}
              {trimmedAlbum ? (
                <ActionItemRow
                  icon="disc-outline"
                  label={STRINGS.trackManagement.goToAlbumAction}
                  onPress={handleGoToAlbum}
                />
              ) : null}
              <ActionItemRow
                icon="create-outline"
                label={STRINGS.trackManagement.editMetadataAction}
                onPress={() => setMode('edit')}
              />
              <ActionItemRow
                icon="trash-outline"
                label={STRINGS.trackManagement.deleteFromLibraryAction}
                tone="danger"
                onPress={() => setMode('confirmDelete')}
              />
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function TrackManagementModal({
  visible,
  track,
  isFavorite,
  isMissingFile = false,
  onClose,
  onAddToPlaylist,
  onPlayTrack,
}: TrackManagementModalProps) {
  if (!visible || !track) {
    return null;
  }

  return (
    <TrackManagementModalContent
      key={track.id}
      track={track}
      isFavorite={isFavorite}
      isMissingFile={isMissingFile}
      onClose={onClose}
      onAddToPlaylist={onAddToPlaylist}
      onPlayTrack={onPlayTrack}
    />
  );
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(11, 13, 18, 0.82)',
    flex: 1,
    justifyContent: 'center',
    padding: SPACING.md,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderColor: COLORS.border,
    borderRadius: RADII.lg,
    borderWidth: 1,
    gap: SPACING.md,
    maxHeight: '85%',
    padding: SPACING.md,
    width: '100%',
  },
  header: {
    alignItems: 'flex-start',
    borderBottomColor: COLORS.border,
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'space-between',
    paddingBottom: SPACING.sm,
  },
  headerMeta: {
    flex: 1,
    gap: 2,
  },
  sheetLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.accent,
    fontWeight: '700',
  },
  trackTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  trackSubtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  sourceStatus: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textMuted,
  },
  closeButton: {
    alignItems: 'center',
    borderRadius: RADII.pill,
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: LAYOUT.minTouchTarget,
  },
  actionsList: {
    maxHeight: 360,
  },
  actionRow: {
    alignItems: 'center',
    borderRadius: RADII.md,
    flexDirection: 'row',
    gap: SPACING.md,
    minHeight: LAYOUT.minTouchTarget,
    paddingHorizontal: SPACING.sm,
  },
  actionRowText: {
    ...TYPOGRAPHY.body,
    fontWeight: '500',
  },
  formSection: {
    gap: SPACING.sm,
  },
  inputLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    fontWeight: '700',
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
  confirmTitle: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  confirmDescription: {
    ...TYPOGRAPHY.body,
    color: COLORS.textSecondary,
  },
  checkboxRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget,
  },
  checkboxLabel: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textPrimary,
    flex: 1,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.xs,
  },
  buttonCell: {
    flex: 1,
  },
  pressed: {
    opacity: 0.78,
  },
});
