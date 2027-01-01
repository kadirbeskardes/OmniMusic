import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { STRINGS } from '@/constants/strings';
import { useLibraryStore } from '@/store/useLibraryStore';
import { COLORS, LAYOUT, RADII, SPACING, TYPOGRAPHY } from '@/theme';
import type { Track } from '@/types/music';

interface PlaylistPickerModalProps {
  readonly visible: boolean;
  readonly track: Track | null;
  readonly tracks?: readonly Track[];
  readonly onClose: () => void;
}

interface PlaylistPickerModalContentProps {
  readonly targetTracks: readonly Track[];
  readonly onClose: () => void;
}

function PlaylistPickerModalContent({ targetTracks, onClose }: PlaylistPickerModalContentProps) {
  const playlists = useLibraryStore((state) => state.playlists);
  const createPlaylist = useLibraryStore((state) => state.createPlaylist);
  const addTrackToPlaylist = useLibraryStore((state) => state.addTrackToPlaylist);
  const addTracksToPlaylist = useLibraryStore((state) => state.addTracksToPlaylist);

  const [newName, setNewName] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredPlaylists = useMemo(() => {
    const q = filterQuery.trim().toLocaleLowerCase('tr');
    if (!q) {
      return playlists;
    }
    return playlists.filter((pl) => pl.name.toLocaleLowerCase('tr').includes(q));
  }, [filterQuery, playlists]);

  const handleClose = () => {
    setNewName('');
    setFilterQuery('');
    setNameError(null);
    onClose();
  };

  const addAllTargetTracks = async (playlistId: string) => {
    if (targetTracks.length === 1 && targetTracks[0]) {
      await addTrackToPlaylist(playlistId, targetTracks[0].id);
      return;
    }
    await addTracksToPlaylist(
      playlistId,
      targetTracks.map((item) => item.id),
    );
  };

  const handleSelectPlaylist = async (playlistId: string) => {
    if (isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setNameError(null);
    try {
      await addAllTargetTracks(playlistId);
      const storeError = useLibraryStore.getState().errorMessage;
      if (storeError) {
        setNameError(storeError);
        return;
      }
      handleClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateAndAdd = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setNameError(STRINGS.playlists.emptyNameError);
      return;
    }
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setNameError(null);
    try {
      const created = await createPlaylist(trimmed);
      if (!created) {
        setNameError(useLibraryStore.getState().errorMessage ?? STRINGS.errors.libraryActionFailed);
        return;
      }
      await addAllTargetTracks(created.id);
      const storeError = useLibraryStore.getState().errorMessage;
      if (storeError) {
        setNameError(storeError);
        return;
      }
      handleClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const singleTrack = targetTracks.length === 1 ? targetTracks[0] : null;
  const headerSubtitle = singleTrack
    ? `${singleTrack.title} · ${singleTrack.artist ?? STRINGS.common.unknownArtist}`
    : STRINGS.common.trackCount(targetTracks.length);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={handleClose}>
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Pressable style={styles.card} onPress={(event) => event.stopPropagation()}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>{STRINGS.playlists.pickerTitle}</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {headerSubtitle}
              </Text>
            </View>
            <Pressable
              onPress={handleClose}
              accessibilityRole="button"
              accessibilityLabel={STRINGS.playlists.closeButton}
              style={({ pressed }) => [styles.closeButton, pressed ? styles.pressed : null]}
            >
              <Ionicons name="close" size={20} color={COLORS.textSecondary} />
            </Pressable>
          </View>

          <View style={styles.createSection}>
            <TextInput
              value={newName}
              onChangeText={(value) => {
                setNewName(value);
                if (nameError) {
                  setNameError(null);
                }
              }}
              placeholder={STRINGS.playlists.namePlaceholder}
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
              accessibilityLabel={STRINGS.playlists.namePlaceholder}
            />
            {nameError ? <Text style={styles.errorText}>{nameError}</Text> : null}
            <ActionButton
              label={STRINGS.playlists.createButton}
              icon="add-outline"
              variant="secondary"
              loading={isSubmitting}
              onPress={() => void handleCreateAndAdd()}
              accessibilityLabel={STRINGS.accessibility.createPlaylistButton}
            />
          </View>

          {playlists.length > 4 ? (
            <TextInput
              value={filterQuery}
              onChangeText={setFilterQuery}
              placeholder={STRINGS.library.searchPlaceholder}
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
          ) : null}

          {filteredPlaylists.length > 0 ? (
            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {filteredPlaylists.map((playlist) => (
                <Pressable
                  key={playlist.id}
                  onPress={() => void handleSelectPlaylist(playlist.id)}
                  accessibilityRole="button"
                  accessibilityLabel={playlist.name}
                  style={({ pressed }) => [styles.playlistRow, pressed ? styles.pressed : null]}
                >
                  <View style={styles.playlistIcon}>
                    <Ionicons name="list-outline" size={18} color={COLORS.accent} />
                  </View>
                  <View style={styles.playlistInfo}>
                    <Text style={styles.playlistName} numberOfLines={1}>
                      {playlist.name}
                    </Text>
                    <Text style={styles.playlistMeta}>
                      {STRINGS.common.trackCount(playlist.trackCount)}
                    </Text>
                  </View>
                  <Ionicons name="add-circle-outline" size={20} color={COLORS.textSecondary} />
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <Text style={styles.emptyHint}>{STRINGS.playlists.pickerEmptyDescription}</Text>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function PlaylistPickerModal({ visible, track, tracks, onClose }: PlaylistPickerModalProps) {
  const targetTracks = tracks && tracks.length > 0 ? tracks : track ? [track] : [];
  if (!visible || targetTracks.length === 0) {
    return null;
  }
  return <PlaylistPickerModalContent targetTracks={targetTracks} onClose={onClose} />;
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(11, 13, 18, 0.8)',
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
    maxHeight: '80%',
    padding: SPACING.md,
    width: '100%',
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'space-between',
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    ...TYPOGRAPHY.sectionTitle,
    color: COLORS.textPrimary,
  },
  subtitle: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  closeButton: {
    alignItems: 'center',
    borderRadius: RADII.pill,
    height: LAYOUT.minTouchTarget,
    justifyContent: 'center',
    width: LAYOUT.minTouchTarget,
  },
  createSection: {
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
  list: {
    maxHeight: 260,
  },
  listContent: {
    gap: SPACING.xs,
  },
  playlistRow: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceElevated,
    borderColor: COLORS.border,
    borderRadius: RADII.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: LAYOUT.minTouchTarget + 8,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  playlistIcon: {
    alignItems: 'center',
    backgroundColor: COLORS.accentMuted,
    borderRadius: RADII.sm,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  playlistInfo: {
    flex: 1,
    gap: 2,
  },
  playlistName: {
    ...TYPOGRAPHY.body,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  playlistMeta: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
  },
  emptyHint: {
    ...TYPOGRAPHY.caption,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.84,
  },
});
